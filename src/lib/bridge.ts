import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import type {
  ExtractResult,
  FileStat,
  MergeResult,
  PdfInfo,
  SplitResult,
} from "./types";

/** 是否运行在 Tauri 容器中（浏览器预览时为 false） */
export const isTauriRuntime =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** 演示模式：仅在浏览器预览且带 ?demo=1 时启用，用于生成界面截图 */
export const isDemoMode =
  !isTauriRuntime &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("demo");

const IMAGE_EXT = ["png", "jpg", "jpeg", "webp"];
const PDF_FILTER = { name: "PDF 文档", extensions: ["pdf"] };
const DOC_FILTER = { name: "Word 文档", extensions: ["docx", "doc"] };
const IMAGE_FILTER = { name: "图片", extensions: IMAGE_EXT };

function runtimeGuard(): void {
  if (!isTauriRuntime) {
    throw { code: "RUNTIME_UNAVAILABLE", message: "浏览器预览模式不支持文件系统操作" };
  }
}

/** 打开文件对话框：返回绝对路径数组，用户取消返回 null */
export async function pickFiles(
  filters: { name: string; extensions: string[] }[],
  multiple: boolean,
): Promise<string[] | null> {
  if (isDemoMode) return demoFiles(filters);
  runtimeGuard();
  const result = await open({ multiple, directory: false, filters });
  if (result === null || result === undefined) return null;
  if (Array.isArray(result)) return result.length > 0 ? (result as string[]) : null;
  return [result as string];
}

export async function pickPdfs(): Promise<string[] | null> {
  return pickFiles([PDF_FILTER], true);
}

export async function pickImages(): Promise<string[] | null> {
  return pickFiles([IMAGE_FILTER], true);
}
export async function pickWordFile(): Promise<string | null> {
  if (isDemoMode) {
    const override = new URLSearchParams(window.location.search).get("docx");
    return override || "/testdata/示例文档.docx";
  }
  const files = await pickFiles([DOC_FILTER], false);
  return files && files.length ? files[0] : null;
}

/** 保存对话框：返回目标绝对路径，用户取消返回 null */
export async function pickSavePath(
  defaultPath: string,
  filters: { name: string; extensions: string[] }[],
): Promise<string | null> {
  if (isDemoMode) return defaultPath;
  runtimeGuard();
  const result = await save({ defaultPath, filters });
  return result ?? null;
}

export async function pickDirectory(title: string, defaultPath?: string): Promise<string | null> {
  if (isDemoMode) return defaultPath ?? "C:\\Users\\Public\\Documents";
  runtimeGuard();
  const result = await open({ directory: true, multiple: false, title, defaultPath });
  if (Array.isArray(result)) return result[0] ?? null;
  return (result as string | null) ?? null;
}

export async function pdfInspect(path: string): Promise<PdfInfo> {
  if (isDemoMode) return demoInspect(path);
  return invoke<PdfInfo>("pdf_inspect", { path });
}

export async function pdfMerge(paths: string[], out: string): Promise<MergeResult> {
  if (isDemoMode) return demoPromise({ out, pages: 27, size: 3_512_064 });
  return invoke<MergeResult>("pdf_merge", { paths, out });
}

export async function pdfSplit(
  path: string,
  outDir: string,
  mode: "ranges" | "per_page",
  spec: string,
): Promise<SplitResult> {
  if (isDemoMode) {
    return demoPromise({
      files: [
        { out: `${outDir}\\示例文档_p1-3.pdf`, pages: 3, label: "p1-3" },
        { out: `${outDir}\\示例文档_p5.pdf`, pages: 1, label: "p5" },
      ],
      totalPages: 4,
    });
  }
  return invoke<SplitResult>("pdf_split", { path, outDir, mode, spec });
}

export async function pdfExtractText(
  path: string,
  out: string,
  allowEmpty: boolean,
): Promise<ExtractResult> {
  if (isDemoMode) return demoPromise({ out, chars: 12_480, pages: 6, empty: false });
  return invoke<ExtractResult>("pdf_extract_text", { path, out, allowEmpty });
}

/** 写入二进制文件（前端生成图片 / PDF 后保存） */
export async function writeBinaryBase64(path: string, base64: string): Promise<number> {
  if (isDemoMode) {
    // 演示模式：改为触发浏览器下载，便于自动化验证产物
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes]);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = baseName(path);
    document.body.appendChild(link);
    link.click();
    link.remove();
    return bytes.length;
  }
  runtimeGuard();
  return invoke<number>("write_binary_b64", { path, data: base64 });
}

/** 读取二进制文件为 base64（用于 docx 解析） */
export async function readBinaryBase64(path: string): Promise<string> {
  if (isDemoMode) {
    const response = await fetch(path);
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
  runtimeGuard();
  return invoke<string>("read_binary_b64", { path });
}

/** 应用数据目录（存放 settings/history/gradients JSON） */
export async function storeLocation(): Promise<string> {
  if (isDemoMode) return "C:\\Users\\LEGION\\AppData\\Roaming\\com.desktoptoolbox.app\\store";
  return invoke<string>("store_dir_path");
}

export async function statFile(path: string): Promise<FileStat> {
  if (isDemoMode) {
    if (path.toLowerCase().endsWith(".pdf")) {
      const info = demoInspect(path);
      return { path, name: info.name, ext: "pdf", size: info.size, exists: true };
    }
    try {
      const blob = await (await fetch(path)).blob();
      return { path, name: baseName(path), ext: fileExt(path), size: blob.size, exists: true };
    } catch {
      return { path, name: baseName(path), ext: fileExt(path), size: 0, exists: false };
    }
  }
  return invoke<FileStat>("stat_file", { path });
}

export async function composePath(dir: string, fileName: string): Promise<string> {
  if (isDemoMode) return `${dir}\\${fileName}`;
  return invoke<string>("compose_path", { dir, fileName });
}

export async function uniquePath(dir: string, fileName: string): Promise<string> {
  if (isDemoMode) return `${dir}\\${fileName}`;
  return invoke<string>("unique_path", { dir, fileName });
}

export async function ensureDir(path: string): Promise<void> {
  if (isDemoMode) return;
  return invoke<void>("ensure_dir", { path });
}

export async function pathExists(path: string): Promise<boolean> {
  if (isDemoMode) return true;
  return invoke<boolean>("path_exists", { path });
}

export async function defaultOutputDir(): Promise<string> {
  if (isDemoMode) return "C:\\Users\\LEGION\\Downloads";
  return invoke<string>("default_output_dir");
}

export async function storeRead(fileName: string): Promise<string> {
  if (isDemoMode) return demoStore(fileName);
  return invoke<string>("store_read", { name: fileName });
}

export async function storeWrite(fileName: string, content: string): Promise<void> {
  if (isDemoMode) return;
  return invoke<void>("store_write", { name: fileName, content });
}

export async function revealPath(path: string): Promise<void> {
  if (isDemoMode) return;
  await revealItemInDir(path);
}

export function baseName(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  return normalized.slice(normalized.lastIndexOf("/") + 1);
}

export function dirName(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx <= 0 ? path : path.slice(0, idx).replace(/\//g, "\\");
}

export function fileExt(path: string): string {
  const name = baseName(path);
  const idx = name.lastIndexOf(".");
  return idx < 0 ? "" : name.slice(idx + 1).toLowerCase();
}

export function stripExt(path: string): string {
  const name = baseName(path);
  const idx = name.lastIndexOf(".");
  return idx <= 0 ? name : name.slice(0, idx);
}

/* ------------------------------------------------------------------ */
/* 演示数据：仅用于浏览器截图与样式预览，不参与桌面端逻辑               */
/* ------------------------------------------------------------------ */

const DEMO_PDF_FILES = [
  "C:\\Users\\LEGION\\Documents\\产品需求文档_v3.pdf",
  "C:\\Users\\LEGION\\Documents\\季度财务摘要.pdf",
  "C:\\Users\\LEGION\\Downloads\\合同附件 A.pdf",
];

interface DemoMeta {
  pages: number;
  size: number;
}

const DEMO_META: Record<string, DemoMeta> = {
  [DEMO_PDF_FILES[0]]: { pages: 14, size: 2_180_096 },
  [DEMO_PDF_FILES[1]]: { pages: 8, size: 986_112 },
  [DEMO_PDF_FILES[2]]: { pages: 5, size: 745_472 },
};

function demoFiles(filters: { name: string; extensions: string[] }[]): string[] | null {
  const exts = filters.flatMap((f) => f.extensions);
  if (exts.includes("pdf")) return DEMO_PDF_FILES;
  if (exts.includes("png") || exts.includes("jpg") || exts.includes("webp")) {
    return ["/testdata/photo.jpg"];
  }
  return null;
}

function demoInspect(path: string): PdfInfo {
  const meta = DEMO_META[path] ?? { pages: 6, size: 1_048_576 };
  return {
    path,
    name: baseName(path),
    pages: meta.pages,
    size: meta.size,
    encrypted: false,
    version: "1.7",
  };
}

function demoStore(fileName: string): string {
  if (fileName === "settings.json") {
    return JSON.stringify({ outputDir: "C:\\Users\\LEGION\\Documents\\工具箱输出" });
  }
  if (fileName === "history.json") {
    return JSON.stringify([
      {
        id: "demo-1",
        type: "PDF 合并",
        source: "产品需求文档_v3.pdf 等 3 个文件",
        output: "C:\\Users\\LEGION\\Documents\\工具箱输出\\合并结果.pdf",
        timestamp: "2026-12-11T14:32:10+08:00",
        status: "success",
        message: "共 27 页",
      },
      {
        id: "demo-2",
        type: "图片压缩",
        source: "封面banner.png",
        output: "C:\\Users\\LEGION\\Documents\\工具箱输出\\封面banner_compressed.jpg",
        timestamp: "2026-12-11T14:05:47+08:00",
        status: "success",
        message: "1.84 MB → 412 KB",
      },
      {
        id: "demo-3",
        type: "PDF 拆分",
        source: "加密合同.pdf",
        output: "—",
        timestamp: "2026-12-11T13:58:02+08:00",
        status: "failed",
        message: "该 PDF 已加密，v1 无法处理",
      },
    ]);
  }
  if (fileName === "gradients.json") {
    return JSON.stringify([
      {
        id: "g-demo-1",
        name: "暮光紫",
        angle: 135,
        stops: [
          { color: "#6366f1", pos: 0 },
          { color: "#a855f7", pos: 55 },
          { color: "#ec4899", pos: 100 },
        ],
        createdAt: "2026-12-10T09:12:00+08:00",
      },
    ]);
  }
  return "";
}

function demoPromise<T>(value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), 650));
}
