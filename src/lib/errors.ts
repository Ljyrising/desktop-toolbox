import type { AppErrorPayload } from "./types";

export interface UiError {
  code: string;
  /** 发生了什么 */
  what: string;
  /** 可能原因 */
  why: string;
  /** 建议操作 */
  how: string;
  /** 原始技术细节，折叠显示 */
  detail?: string;
}

interface CatalogEntry {
  what: string;
  why: string;
  how: string;
}

/**
 * 错误码目录：与 src-tauri/src/error.rs 中的 code 保持一致。
 * 每条提示都必须回答「发生了什么 / 可能原因 / 建议操作」。
 */
const CATALOG: Record<string, CatalogEntry> = {
  IO_NOT_FOUND: {
    what: "找不到指定的文件或目录",
    why: "文件可能已被移动、重命名或删除，也可能是路径中的文件夹不存在",
    how: "请确认文件仍然存在，重新选择文件后再试",
  },
  IO_PERMISSION: {
    what: "没有访问该位置的权限",
    why: "文件可能被其他程序占用，或当前用户对该目录没有写权限（例如系统盘根目录、受保护的文件夹）",
    how: "请关闭占用该文件的程序，或改用「文档」「下载」等个人目录作为输出位置",
  },
  IO_DISK_FULL: {
    what: "磁盘空间不足，写入未能完成",
    why: "目标磁盘剩余空间小于输出文件所需空间",
    how: "请清理磁盘空间或更换输出位置后重试",
  },
  IO_LOCKED: {
    what: "文件被其他程序占用",
    why: "目标文件正在被 Office、PDF 阅读器等程序打开",
    how: "请关闭占用该文件的程序，或换一个输出文件名",
  },
  IO_GENERIC: {
    what: "读写文件时发生错误",
    why: "磁盘或文件系统返回了异常，常见于移动硬盘被拔出、路径过长",
    how: "请确认磁盘连接正常，或更换输出目录后重试",
  },
  PDF_INVALID: {
    what: "无法解析该 PDF 文件",
    why: "文件已损坏、下载不完整，或实际并不是 PDF（扩展名被手动改过）",
    how: "请用 PDF 阅读器打开确认文件是否正常，必要时重新获取该文件",
  },
  PDF_ENCRYPTED: {
    what: "该 PDF 已加密，v1 无法处理",
    why: "文件设置了打开密码或权限密码，内容被加密保护",
    how: "请先用 PDF 阅读器的「另存为/打印为 PDF」去掉密码，再使用本工具",
  },
  PDF_EMPTY_TEXT: {
    what: "未检测到可提取文本",
    why: "该 PDF 很可能是扫描件或图片型 PDF，页面里没有文字层（v1 不含 OCR 能力）",
    how: "如需文本，请先使用 OCR 工具识别；或确认后再生成空白 TXT 文件",
  },
  PDF_PAGE_OOB: {
    what: "页码范围超出该文档的页数",
    why: "输入的页码大于文档实际页数",
    how: "请按界面显示的页数范围重新输入页码范围",
  },
  RANGE_SYNTAX: {
    what: "页码范围格式不正确",
    why: "只支持数字、逗号与连字符，例如 1-3,5,8-10",
    how: "请检查提示中标注的位置，改正非法字符或多余的分隔符",
  },
  RANGE_REVERSED: {
    what: "页码范围起止顺序颠倒",
    why: "区间写成 5-2 这类起始页大于结束页的形式",
    how: "请将较小的页码写在前面，例如把 5-2 改为 2-5",
  },
  RANGE_EMPTY: {
    what: "没有可导出的页面",
    why: "页码范围为空，或未选择任何页",
    how: "请输入至少一个页码或区间后再执行",
  },
  OUT_DIR_MISSING: {
    what: "输出目录不存在",
    why: "目标文件夹可能在选择之后被删除或移动，外接磁盘可能已被拔出",
    how: "请在设置页重新选择输出目录，或重新指定保存位置",
  },
  OUT_SAME_AS_SOURCE: {
    what: "输出路径与源文件相同，已阻止覆盖",
    why: "为保护原始文件，v1 禁止把结果写回源文件",
    how: "请改用其他文件名或保存到其他目录",
  },
  FILE_UNSUPPORTED: {
    what: "不支持的文件格式",
    why: "当前功能只接受指定扩展名的文件",
    how: "请按界面提示选择正确格式的文件",
  },
  FILE_TOO_LARGE: {
    what: "文件过大，超出本次处理上限",
    why: "为避免界面卡死或内存不足，对单文件体积做了限制",
    how: "请先压缩或拆分该文件后再处理",
  },
  STORE_READ_FAIL: {
    what: "本地记录读取失败",
    why: "记录文件被占用、权限不足或内容被手工改坏",
    how: "不影响当前功能，可继续使用；如需修复请在设置页重置本地数据",
  },
  STORE_WRITE_FAIL: {
    what: "本地记录保存失败",
    why: "应用数据目录不可写，或磁盘空间不足",
    how: "本次操作结果不受影响，但记录可能丢失；请检查磁盘空间",
  },
  INTERNAL: {
    what: "处理过程中出现未预期的错误",
    why: "程序内部异常，通常由特殊文件结构触发",
    how: "请重试一次；若持续出现，请更换文件或反馈具体文件名与操作步骤",
  },
  VALIDATION: {
    what: "输入内容不合法",
    why: "填写的内容不满足当前功能的格式要求",
    how: "请按提示修正后重试",
  },
  USER_CANCEL: {
    what: "操作已取消",
    why: "你取消了文件选择或保存对话框",
    how: "如需继续，请重新发起操作",
  },
  RUNTIME_UNAVAILABLE: {
    what: "当前环境不支持该操作",
    why: "正在浏览器中预览界面，文件系统能力只在桌面端可用",
    how: "请通过 npm run app:dev 或安装包启动桌面应用后使用",
  },
  CONVERT_FAILED: {
    what: "转换未能完成",
    why: "文档结构超出 v1 支持范围，或渲染过程被中断",
    how: "可尝试在 Word 中先另存为新的 .docx，简化复杂排版后再转换",
  },
};

const FALLBACK: CatalogEntry = {
  what: "操作失败",
  why: "发生了未归类的错误",
  how: "请重试，或更换文件后再试",
};

export function isAppErrorPayload(value: unknown): value is AppErrorPayload {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as AppErrorPayload).code === "string" &&
    typeof (value as AppErrorPayload).message === "string"
  );
}

/** 将任意异常统一转换为界面可展示的三段式错误 */
export function normalizeError(error: unknown): UiError {
  let code = "INTERNAL";
  let message = "";
  let detail: string | undefined;

  if (isAppErrorPayload(error)) {
    code = error.code;
    message = error.message;
    detail = error.detail ?? undefined;
  } else if (error instanceof Error) {
    message = error.message;
    detail = error.stack;
    if (/denied|forbidden/i.test(message)) code = "IO_PERMISSION";
    else if (/too large/i.test(message)) code = "FILE_TOO_LARGE";
  } else if (typeof error === "string") {
    message = error;
  }

  const entry = CATALOG[code] ?? FALLBACK;
  return {
    code,
    what: entry.what,
    why: entry.why,
    how: entry.how,
    detail: [message, detail].filter(Boolean).join("\n") || undefined,
  };
}

export function describeCode(code: string): CatalogEntry {
  return CATALOG[code] ?? FALLBACK;
}
