/**
 * 真实桌面端端到端验证（Tauri + WebView2）。
 *
 * 以 --remote-debugging-port 启动发布版应用，通过页面级 CDP 接管 WebView：
 * - 仅拦截原生文件对话框（plugin:dialog|open / save）
 * - 其余全部走真实 IPC 与磁盘读写，产物落盘后再做断言
 *
 * 运行前提：npm run build:portable 已完成。
 */
import WebSocket from "ws";
import { spawn } from "node:child_process";
import { mkdir, readFile, stat, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXE = path.join(ROOT, "src-tauri", "target", "release", "desktop-toolbox.exe");
const TESTDATA = path.join(ROOT, "testdata");
const OUT_DIR = path.join(TESTDATA, "desktop-out");
const SHOT_DIR = path.join(ROOT, "screenshots");
const PORT = 9333;
const APP_DATA = path.join(process.env.APPDATA ?? os.homedir(), "com.desktoptoolbox.app", "store");

const results = [];
const problems = [];

function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) problems.push(`${name}${detail ? `：${detail}` : ""}`);
}

const p = (name) => path.join(TESTDATA, name);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.id = 0;
    this.pending = new Map();
    socket.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      }
    });
  }

  static async attach(port) {
    for (let i = 0; i < 80; i += 1) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const target = list.find((item) => item.type === "page" && item.webSocketDebuggerUrl);
        if (target) {
          const socket = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
          await new Promise((resolve, reject) => {
            socket.once("open", resolve);
            socket.once("error", reject);
          });
          return new Cdp(socket);
        }
      } catch {
        /* 应用尚未就绪 */
      }
      await sleep(500);
    }
    throw new Error("未能连接到 WebView2 调试端口");
  }

  send(method, params = {}) {
    const id = (this.id += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP 超时：${method}`));
        }
      }, 300_000);
    });
  }

  async eval(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        `页面脚本异常：${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`,
      );
    }
    return result.result?.value;
  }

  async waitFor(expression, label, timeout = 30000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await this.eval(`(() => { try { return Boolean(${expression}); } catch (e) { return false; } })()`)) {
        return true;
      }
      await sleep(250);
    }
    throw new Error(`等待超时：${label}`);
  }

  async click(pattern) {
    const ok = await this.eval(`
      (() => {
        const re = new RegExp(${JSON.stringify(pattern)});
        const nodes = [...document.querySelectorAll("button")];
        const target = nodes.find((node) => re.test(node.textContent.trim()) && !node.disabled);
        if (!target) return false;
        target.click();
        return true;
      })()
    `);
    if (!ok) throw new Error(`未找到可点击按钮：${pattern}`);
    await sleep(120);
  }

  async setValue(selector, value) {
    const ok = await this.eval(`
      (() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        el.value = ${JSON.stringify(value)};
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      })()
    `);
    if (!ok) throw new Error(`未找到输入框：${selector}`);
    await sleep(120);
  }

  async shot(name, width = 1180, height = 760) {
    await this.eval(`document.querySelectorAll(".toast-host .btn").forEach((n) => n.click())`);
    await sleep(220);
    const { data } = await this.send("Page.captureScreenshot", {
      format: "png",
      clip: { x: 0, y: 0, width, height, scale: 2 },
    });
    await writeFile(path.join(SHOT_DIR, name), Buffer.from(data, "base64"));
    console.log(`      截图 ${name}`);
  }

  close() {
    this.socket.close();
  }
}

async function main() {
  if (!existsSync(EXE)) throw new Error(`未找到发布版应用：${EXE}\n请先执行 npm run build:portable`);

  await mkdir(OUT_DIR, { recursive: true });
  await mkdir(SHOT_DIR, { recursive: true });
  await mkdir(APP_DATA, { recursive: true });
  await writeFile(
    path.join(APP_DATA, "settings.json"),
    JSON.stringify({ outputDir: OUT_DIR }, null, 2),
    "utf8",
  );
  await writeFile(path.join(APP_DATA, "history.json"), "[]", "utf8");
  await rm(path.join(APP_DATA, "gradients.json"), { force: true });

  const child = spawn(EXE, [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
    stdio: "ignore",
  });

  let cdp;
  try {
    cdp = await Cdp.attach(PORT);
    await cdp.waitFor(`document.querySelector(".nav-item")`, "应用首屏", 60000);
    await sleep(800);

    // 仅拦截文件对话框，保证其余链路真实
    await cdp.eval(`
      (() => {
        const internals = window.__TAURI_INTERNALS__;
        if (!internals.__patched) {
          const original = internals.invoke.bind(internals);
          window.__stub = { open: null, save: null };
          internals.invoke = (cmd, args, options) => {
            if (cmd === "plugin:dialog|open") return Promise.resolve(window.__stub.open);
            if (cmd === "plugin:dialog|save") return Promise.resolve(window.__stub.save);
            return original(cmd, args, options);
          };
          internals.__patched = true;
        }
        return true;
      })()
    `);
    const stub = (values) => cdp.eval(`Object.assign(window.__stub, ${JSON.stringify(values)})`);

    /* 1. PDF 合并 */
    const mergeOut = path.join(OUT_DIR, "合并结果_e2e.pdf");
    await rm(mergeOut, { force: true });
    await stub({ open: [p("产品需求文档_v3.pdf"), p("季度财务摘要.pdf"), p("合同附件A.pdf")], save: mergeOut });
    await cdp.click("^添加 PDF$");
    await cdp.waitFor(`document.querySelectorAll(".file-row").length >= 3`, "合并列表加载", 60000);
    const badgeText = await cdp.eval(`document.querySelector(".card .badge.accent")?.textContent ?? ""`);
    check("PDF 合并：读取真实页数", badgeText.includes("11"), `列表合计 ${badgeText.trim()}`);
    await cdp.shot("01-pdf-merge.png");
    await cdp.click("合并为 1 个 PDF");
    await cdp.waitFor(`document.querySelector(".result-path")`, "合并结果", 120000);
    check("PDF 合并：生成新文件", existsSync(mergeOut), mergeOut);
    if (existsSync(mergeOut)) {
      check("PDF 合并：文件非空", (await stat(mergeOut)).size > 20_000);
    }
    await cdp.shot("02-pdf-merge-result.png");

    /* 2. PDF 拆分 */
    await cdp.click("^PDF 拆分$");
    await stub({ open: [p("产品需求文档_v3.pdf")] });
    await cdp.click("^选择 PDF$");
    await cdp.waitFor(`document.querySelector("#range-input")`, "拆分页加载", 60000);
    await cdp.setValue("#range-input", "1-3,5");
    await sleep(400);
    await cdp.shot("03-pdf-split.png");
    await cdp.click("^开始拆分");
    await cdp.waitFor(`document.querySelectorAll(".card .badge.ok").length > 0`, "拆分完成", 120000);
    check(
      "PDF 拆分：按范围生成文件",
      existsSync(path.join(OUT_DIR, "产品需求文档_v3_p1-3.pdf")) &&
        existsSync(path.join(OUT_DIR, "产品需求文档_v3_p5.pdf")),
      "p1-3 与 p5",
    );
    await cdp.shot("04-pdf-split-result.png");

    /* 3. PDF 提取文字 */
    await cdp.click("提取文字");
    const txtOut = path.join(OUT_DIR, "提取文本_e2e.txt");
    await rm(txtOut, { force: true });
    await stub({ open: [p("产品需求文档_v3.pdf")], save: txtOut });
    await cdp.click("^选择 PDF$");
    await cdp.waitFor(`document.querySelector(".file-row")`, "提取页加载", 60000);
    await cdp.click("导出为 TXT");
    await cdp.waitFor(`document.querySelector(".card .badge.ok")`, "文本导出", 120000);
    const txt = existsSync(txtOut) ? await readFile(txtOut, "utf8") : "";
    check("PDF 提取文字：生成 UTF-8 中文文本", txt.includes("产品需求文档"), `${txt.length} 字符`);
    await cdp.shot("05-pdf-extract.png");

    /* 4. docx 转 PDF */
    await cdp.click("docx 转 PDF");
    const docxOut = path.join(OUT_DIR, "示例文档_e2e.pdf");
    await rm(docxOut, { force: true });
    await stub({ open: [p("示例文档.docx")], save: docxOut });
    await cdp.click("^选择 \\.docx$");
    await sleep(500);
    await cdp.click("^转换为 PDF$");
    await cdp.waitFor(`document.querySelector(".card .badge.ok")`, "docx 转换", 240000);
    const docxOk = existsSync(docxOut);
    check("docx 转 PDF：生成 PDF", docxOk, docxOk ? `${((await stat(docxOut)).size / 1024).toFixed(0)} KB` : "");
    await cdp.shot("06-docx-to-pdf.png");

    const longOut = path.join(OUT_DIR, "长文档_e2e.pdf");
    await rm(longOut, { force: true });
    await stub({ open: [p("长文档.docx")], save: longOut });
    await cdp.click("更换文档");
    await sleep(400);
    await cdp.click("^转换为 PDF$");
    await cdp.waitFor(`document.querySelector(".card .badge.ok")`, "长文档转换", 240000);
    check("docx 转 PDF：长文档分页", existsSync(longOut), longOut);

    /* 5. 图片取色器 */
    await cdp.click("图片取色器");
    await stub({ open: [p("photo.jpg")] });
    await cdp.click("^选择图片$");
    await cdp.waitFor(`document.querySelector(".canvas-wrap canvas")`, "图片画布", 60000);
    await sleep(600);
    const hexText = await cdp.eval(`
      (() => {
        const canvas = document.querySelector(".canvas-wrap canvas");
        const rect = canvas.getBoundingClientRect();
        canvas.dispatchEvent(new MouseEvent("click", {
          bubbles: true,
          clientX: rect.left + rect.width * 0.3,
          clientY: rect.top + rect.height * 0.35
        }));
        return new Promise((resolve) => setTimeout(() => {
          resolve(document.querySelector(".color-code")?.textContent ?? "");
        }, 400));
      })()
    `);
    check("图片取色器：取到颜色值", /#[0-9a-f]{6}/i.test(hexText), hexText.replace(/\s+/g, " ").trim());
    await cdp.shot("07-color-picker.png");

    /* 6. 图片压缩 */
    await cdp.click("^图片压缩$");
    const compressOut = path.join(OUT_DIR, "photo_compressed.jpg");
    await rm(compressOut, { force: true });
    await stub({ open: [p("photo.jpg")], save: compressOut });
    await cdp.click("^选择图片$");
    await cdp.waitFor(`document.querySelector(".range-input")`, "压缩页加载", 60000);
    await sleep(1500);
    await cdp.setValue(".range-input", "55");
    await sleep(1800);
    await cdp.shot("08-image-compress.png");
    await cdp.click("压缩并保存");
    await cdp.waitFor(`document.querySelector(".card .badge.ok")`, "压缩完成", 120000);
    check("图片压缩：输出新文件", existsSync(compressOut), compressOut);
    if (existsSync(compressOut)) {
      const before = (await stat(p("photo.jpg"))).size;
      const after = (await stat(compressOut)).size;
      check("图片压缩：体积下降", after < before, `${(before / 1024).toFixed(0)} KB → ${(after / 1024).toFixed(0)} KB`);
    }

    /* 7. 图片格式转换 */
    await cdp.click("^格式转换$");
    const convertOut = path.join(OUT_DIR, "cover_converted.webp");
    await rm(convertOut, { force: true });
    await stub({ open: [p("cover.png")], save: convertOut });
    await cdp.click("^选择图片$");
    await cdp.waitFor(`document.querySelector(".select")`, "转换页加载", 60000);
    await cdp.setValue(".select", "webp");
    await sleep(1600);
    await cdp.click("转换为 WEBP 并保存");
    await cdp.waitFor(`document.querySelector(".card .badge.ok")`, "格式转换", 120000);
    check("格式转换：PNG → WebP", existsSync(convertOut), convertOut);
    await cdp.shot("09-image-convert.png");

    /* 8. 渐变配色 */
    await cdp.click("渐变配色");
    await cdp.click("添加色标");
    const nameSelector = 'input[placeholder*="方案名称"]';
    await cdp.setValue(nameSelector, "E2E 测试方案");
    await cdp.click("保存到本地");
    await sleep(700);
    const gradientsFile = path.join(APP_DATA, "gradients.json");
    const gradientsRaw = existsSync(gradientsFile) ? await readFile(gradientsFile, "utf8") : "";
    check("渐变配色：方案写入本地 JSON", gradientsRaw.includes("E2E 测试方案"));
    await cdp.shot("10-gradient.png");

    /* 9. 重名校验 */
    await cdp.setValue(nameSelector, "E2E 测试方案");
    await cdp.click("保存到本地");
    await sleep(400);
    const dupHint = await cdp.eval(`document.body.innerText.includes("已存在同名方案")`);
    check("渐变配色：重名拦截", dupHint === true);

    /* 10. 记录与设置 */
    await cdp.click("^转换记录$");
    await sleep(600);
    const rows = await cdp.eval(`document.querySelectorAll(".record-table tbody tr").length`);
    check("转换记录：记录本次操作", rows >= 5, `${rows} 条`);
    await cdp.shot("11-records.png");

    await cdp.click("^设置$");
    await sleep(500);
    const dirText = await cdp.eval(`document.querySelector(".result-path")?.textContent ?? ""`);
    check("设置：显示生效输出目录", dirText.includes("desktop-out"), dirText.trim());
    await cdp.shot("12-settings.png");

    /* 11. 异常用例 */
    await cdp.click("^PDF 合并$");
    await stub({ open: [p("加密文档.pdf")] });
    await cdp.click("添加 PDF");
    await sleep(900);
    const encryptedHint = await cdp.eval(`document.querySelector(".banner.warn")?.textContent ?? ""`);
    check("异常：加密 PDF 被拦截", encryptedHint.includes("加密"), encryptedHint.replace(/\s+/g, " ").trim());
    await cdp.shot("13-encrypted-error.png");

    await stub({ open: [p("损坏文件.pdf")] });
    await cdp.click("添加 PDF");
    await sleep(900);
    const brokenHint = await cdp.eval(`document.querySelector(".banner.warn")?.textContent ?? ""`);
    check(
      "异常：损坏 PDF 给出提示",
      brokenHint.includes("解析") || brokenHint.includes("损坏"),
      brokenHint.replace(/\s+/g, " ").trim(),
    );

    /* 12. 取消操作不报错 */
    await stub({ open: null });
    await cdp.click("添加 PDF");
    await sleep(700);
    const errorBanner = await cdp.eval(`document.querySelectorAll(".banner.error").length`);
    check("异常：用户取消不弹错误", errorBanner === 0);
  } finally {
    if (cdp) cdp.close();
    child.kill();
  }

  const failed = results.filter((item) => !item.ok).length;
  console.log(`\n共 ${results.length} 项检查，通过 ${results.length - failed} 项，失败 ${failed} 项。`);
  if (problems.length) {
    console.log("\n失败项：");
    problems.forEach((item) => console.log(`  ! ${item}`));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("桌面端 E2E 失败：", error);
  process.exit(1);
});
