import { convertFileSrc } from "@tauri-apps/api/core";
import { isTauriRuntime, readBinaryBase64, writeBinaryBase64 } from "./bridge";

export type ImageFormat = "image/jpeg" | "image/png" | "image/webp";

export function formatToExt(format: ImageFormat): "jpg" | "png" | "webp" {
  if (format === "image/jpeg") return "jpg";
  if (format === "image/webp") return "webp";
  return "png";
}

export function extToFormat(ext: string): ImageFormat | null {
  switch (ext.toLowerCase()) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    default:
      return null;
  }
}

/** 本地路径转可被 webview 加载的 URL；浏览器预览时使用演示图或同源测试图 */
export function imageSource(path: string): string {
  if (isTauriRuntime) return convertFileSrc(path);
  if (path.startsWith("/") || path.startsWith("http")) return path;
  return demoImageDataUrl();
}

let demoCache = "";
function demoImageDataUrl(): string {
  if (demoCache) return demoCache;
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 600;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 900, 600);
  grad.addColorStop(0, "#4f46e5");
  grad.addColorStop(0.5, "#a855f7");
  grad.addColorStop(1, "#f97316");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 900, 600);
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.beginPath();
  ctx.arc(680, 150, 70, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(15,23,42,0.35)";
  ctx.fillRect(0, 420, 900, 180);
  demoCache = canvas.toDataURL("image/png");
  return demoCache;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject({ code: "FILE_UNSUPPORTED", message: "图片解码失败，文件可能已损坏或格式不受支持" });
    img.src = src;
  });
}

/**
 * 加载本地图片：优先走 Tauri 资产协议（大图性能更好），
 * 失败时回退到 IPC 读取原始字节生成 Blob URL，避免因协议不可用导致图片空白。
 */
export async function loadImageFromPath(path: string): Promise<HTMLImageElement> {
  const direct = imageSource(path);
  try {
    return await loadImage(direct);
  } catch (error) {
    if (!isTauriRuntime) throw error;
    const base64 = await readBinaryBase64(path);
    const blob = new Blob([base64ToArrayBuffer(base64)]);
    const url = URL.createObjectURL(blob);
    try {
      return await loadImage(url);
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
  }
}

export function canvasToBlob(canvas: HTMLCanvasElement, format: ImageFormat, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject({ code: "INTERNAL", message: "图片编码失败，可能是画布尺寸超出浏览器限制" });
          return;
        }
        resolve(blob);
      },
      format,
      quality,
    );
  });
}

/**
 * 将图片重新编码为目标格式。
 * - JPEG 不支持透明：先铺底色（默认白色）
 * - PNG 为无损编码，quality 参数不生效
 */
export async function encodeImage(
  image: HTMLImageElement,
  options: { format: ImageFormat; quality: number; background?: string },
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw { code: "INTERNAL", message: "无法创建绘图上下文" };
  if (options.format === "image/jpeg") {
    ctx.fillStyle = options.background ?? "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(image, 0, 0);
  const quality = options.format === "image/png" ? undefined : options.quality / 100;
  return canvasToBlob(canvas, options.format, quality ?? 1);
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const index = result.indexOf(",");
      resolve(index >= 0 ? result.slice(index + 1) : result);
    };
    reader.onerror = () => reject({ code: "INTERNAL", message: "读取图片数据失败" });
    reader.readAsDataURL(blob);
  });
}

export async function saveBlob(blob: Blob, path: string): Promise<number> {
  const base64 = await blobToBase64(blob);
  return writeBinaryBase64(path, base64);
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}
