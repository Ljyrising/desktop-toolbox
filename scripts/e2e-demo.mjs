/**
 * 浏览器演示模式端到端校验 + 截图生成。
 * 前置：另开进程运行 `npx vite --port 4173 --strictPort`
 * 运行：node scripts/e2e-demo.mjs
 */
import { chromium } from "playwright";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";

const BASE = "http://127.0.0.1:4173/?demo=1";
const ROOT = path.resolve(import.meta.dirname, "..");
const SHOT_DIR = path.join(ROOT, "screenshots");
const OUT_DIR = path.join(ROOT, "testdata", "output");

const steps = [];
const problems = [];

function log(message) {
  console.log(`[e2e] ${message}`);
}

async function shot(page, name) {
  // 关闭演示模式提示等浮层，保持截图干净
  await page.evaluate(() => {
    document.querySelectorAll(".toast-host .btn").forEach((node) => node instanceof HTMLElement && node.click());
  });
  await page.waitForTimeout(160);
  const file = path.join(SHOT_DIR, name);
  await page.screenshot({ path: file });
  const info = await stat(file);
  log(`截图 ${name} (${Math.round(info.size / 1024)} KB)`);
  steps.push(`截图 ${name}`);
}

function makeDownloadWaiter(page, queue) {
  return async function waitForDownload(targetName) {
    const start = Date.now();
    while (queue.length === 0) {
      if (Date.now() - start > 240000) throw new Error("等待下载超时");
      await page.waitForTimeout(250);
    }
    const download = queue.shift();
    const target = path.join(OUT_DIR, targetName ?? download.suggestedFilename());
    await download.saveAs(target);
    const info = await stat(target);
    log(`产物 ${path.basename(target)} (${Math.round(info.size / 1024)} KB)`);
    steps.push(`产物 ${path.basename(target)}`);
    return target;
  };
}

async function main() {
  await mkdir(SHOT_DIR, { recursive: true });
  await mkdir(OUT_DIR, { recursive: true });

  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({
    viewport: { width: 1180, height: 800 },
    deviceScaleFactor: 2,
    acceptDownloads: true,
    locale: "zh-CN",
  });
  const page = await context.newPage();
  const queue = [];
  page.on("download", (download) => queue.push(download));
  page.on("console", (msg) => {
    if (msg.type() === "error") problems.push(`console: ${msg.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  const waitForDownload = makeDownloadWaiter(page, queue);

  await page.goto(BASE, { waitUntil: "networkidle" });

  // 1. PDF 合并
  await page.getByRole("button", { name: "添加 PDF" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".file-row").length >= 3, null, {
    timeout: 20000,
  });
  await page.waitForTimeout(400);
  await shot(page, "01-pdf-merge.png");

  // 2. PDF 拆分
  await page.getByRole("button", { name: "PDF 拆分" }).click();
  await page.getByRole("button", { name: "选择 PDF" }).click();
  await page.waitForSelector("#range-input", { timeout: 20000 });
  await page.fill("#range-input", "1-3,5");
  await page.waitForTimeout(300);
  await shot(page, "02-pdf-split.png");

  // 3. 图片取色器
  await page.getByRole("button", { name: "图片取色器" }).click();
  await page.getByRole("button", { name: "选择图片" }).click();
  const canvas = page.locator(".canvas-wrap canvas").first();
  await canvas.waitFor({ timeout: 20000 });
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.32);
  await page.waitForTimeout(250);
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.32);
  await page.waitForTimeout(400);
  await shot(page, "03-color-picker.png");

  // 4. 图片压缩
  await page.getByRole("button", { name: "图片压缩" }).click();
  await page.getByRole("button", { name: "选择图片" }).click();
  await page.waitForSelector(".range-input", { timeout: 20000 });
  await page.waitForTimeout(1800);
  await page.locator(".range-input").first().fill("62");
  await page.waitForTimeout(2000);
  await shot(page, "04-image-compress.png");
  await page.getByRole("button", { name: "压缩并保存" }).click();
  await waitForDownload("photo_compressed.jpg");

  // 5. 格式转换（PNG → WebP）
  await page.getByRole("button", { name: "格式转换" }).click();
  await page.getByRole("button", { name: "选择图片" }).click();
  await page.waitForSelector(".select", { timeout: 20000 });
  await page.selectOption(".select", "webp");
  await page.waitForTimeout(1800);
  await shot(page, "05-image-convert.png");
  await page.getByRole("button", { name: /转换为 WEBP 并保存/ }).click();
  await waitForDownload("photo_converted.webp");

  // 6. 渐变配色
  await page.getByRole("button", { name: "渐变配色" }).click();
  await page.getByRole("button", { name: "添加色标" }).click();
  await page.waitForTimeout(400);
  await shot(page, "06-gradient.png");

  // 7. docx 转 PDF（真实渲染链路）
  await page.getByRole("button", { name: "docx 转 PDF" }).click();
  await page.getByRole("button", { name: "选择 .docx" }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "转换为 PDF" }).click();
  await waitForDownload("示例文档_converted.pdf");
  await page.waitForTimeout(600);
  await shot(page, "07-docx-to-pdf.png");

  // 8. 转换记录
  await page.getByRole("button", { name: "转换记录" }).click();
  await page.waitForTimeout(600);
  await shot(page, "08-records.png");

  // 9. 设置
  await page.getByRole("button", { name: "设置" }).click();
  await page.waitForTimeout(400);
  await shot(page, "09-settings.png");

  // 10. 长文档分页校验
  await page.goto(`${BASE}&docx=/testdata/长文档.docx`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "docx 转 PDF" }).click();
  await page.getByRole("button", { name: "选择 .docx" }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "转换为 PDF" }).click();
  const longPdf = await waitForDownload("长文档_converted.pdf");
  await page.waitForTimeout(600);
  await shot(page, "10-long-docx.png");

  await browser.close();

  console.log("\n执行步骤：");
  steps.forEach((item) => console.log(`  - ${item}`));
  if (problems.length) {
    console.log("\n发现问题：");
    problems.forEach((item) => console.log(`  ! ${item}`));
    process.exitCode = 1;
  } else {
    console.log("\n无控制台错误。");
  }
}

main().catch((error) => {
  console.error("E2E 失败：", error);
  process.exit(1);
});
