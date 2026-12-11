// 与 Rust 侧结构体一一对应的类型定义
export interface AppErrorPayload {
  code: string;
  message: string;
  detail?: string | null;
}

export interface PdfInfo {
  path: string;
  name: string;
  pages: number;
  size: number;
  encrypted: boolean;
  version: string;
}

export interface MergeResult {
  out: string;
  pages: number;
  size: number;
}

export interface SplitFile {
  out: string;
  pages: number;
  label: string;
}

export interface SplitResult {
  files: SplitFile[];
  totalPages: number;
}

export interface ExtractResult {
  out: string;
  chars: number;
  pages: number;
  empty: boolean;
}

export interface FileStat {
  path: string;
  name: string;
  ext: string;
  size: number;
  exists: boolean;
}

export type RecordStatus = "success" | "failed";

export interface OperationRecord {
  id: string;
  type: string;
  source: string;
  output: string;
  timestamp: string;
  status: RecordStatus;
  message: string;
}

export interface AppSettings {
  /** 用户自定义输出目录；null 表示使用系统默认目录 */
  outputDir: string | null;
}

export interface GradientStop {
  color: string;
  pos: number;
}

export interface GradientScheme {
  id: string;
  name: string;
  angle: number;
  stops: GradientStop[];
  createdAt: string;
}
