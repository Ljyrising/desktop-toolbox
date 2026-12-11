/**
 * 一键构建 Windows 安装包（离线方案）。
 *
 * 流程：
 *   1. tauri build --no-bundle  → 生成发布版 exe
 *   2. cargo build --release（installer/）→ 生成内嵌 exe 的安装程序
 *   3. 复制产物到 dist-installer/
 */
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(ROOT, "dist-installer");
const TARGET_NAME = "桌面工具箱_安装程序_v1.0.0.exe";

function run(command, args, options = {}) {
  console.log(`\n$ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(`命令执行失败（退出码 ${result.status}）：${command}`);
  }
}

function resolveCargo() {
  if (process.env.CARGO && existsSync(process.env.CARGO)) return process.env.CARGO;
  const candidates = [
    path.join(process.env.USERPROFILE ?? "", ".cargo", "bin", "cargo.exe"),
    "D:\\rustup\\.cargo\\bin\\cargo.exe",
    "C:\\Users\\Public\\.cargo\\bin\\cargo.exe",
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return "cargo";
}

async function main() {
  console.log("=== 步骤 1/3：构建发布版应用 ===");
  run("npx", ["tauri", "build", "--no-bundle"]);

  console.log("\n=== 步骤 2/3：构建安装程序 ===");
  const cargo = resolveCargo();
  run(cargo, ["build", "--release", "--manifest-path", "installer/Cargo.toml"]);

  console.log("\n=== 步骤 3/3：收集产物 ===");
  await mkdir(OUT_DIR, { recursive: true });
  const setupSource = path.join(ROOT, "installer", "target", "release", "DesktopToolbox-Setup.exe");
  if (!existsSync(setupSource)) throw new Error(`未找到安装程序：${setupSource}`);
  const setupTarget = path.join(OUT_DIR, TARGET_NAME);
  await copyFile(setupSource, setupTarget);

  const appExe = ["desktop-toolbox.exe", "DesktopToolbox.exe"]
    .map((name) => path.join(ROOT, "src-tauri", "target", "release", name))
    .find((file) => existsSync(file));
  if (appExe) {
    await copyFile(appExe, path.join(OUT_DIR, "DesktopToolbox.exe"));
  }

  const setupInfo = await stat(setupTarget);
  console.log("\n构建完成：");
  console.log(`  安装包：${setupTarget}`);
  console.log(`  体积：${(setupInfo.size / 1024 / 1024).toFixed(1)} MB`);
  if (appExe) {
    const appInfo = await stat(appExe);
    console.log(`  便携版 exe：${path.join(OUT_DIR, "DesktopToolbox.exe")}（${(appInfo.size / 1024 / 1024).toFixed(1)} MB）`);
  }
}

main().catch((error) => {
  console.error(`\n构建失败：${error.message}`);
  process.exit(1);
});
