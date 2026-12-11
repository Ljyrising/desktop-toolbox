/**
 * 页码范围解析：支持 `1-3,5,8-10`
 * 校验非法字符、起止倒置、重复/空段，并给出行内定位（第几个字符）。
 */

export interface RangeIssue {
  kind: "syntax" | "reversed" | "zero" | "empty" | "oob";
  /** 面向用户的说明，含具体位置 */
  message: string;
  /** 出错片段的起始下标（0 基），用于界面高亮 */
  index?: number;
  length?: number;
}

export interface ParsedRange {
  ok: boolean;
  /** 归一化后的页码序列（1 基，保持输入顺序，去重） */
  pages: number[];
  /** 每段对应的标签，例如 p1-3 / p5 */
  labels: string[];
  issues: RangeIssue[];
}

const TOKEN_PATTERN = /^\d+(-\d+)?$/;

export function parsePageRange(input: string, totalPages: number): ParsedRange {
  const issues: RangeIssue[] = [];
  const pages: number[] = [];
  const labels: string[] = [];
  const seen = new Set<number>();
  const raw = input ?? "";

  if (!raw.trim()) {
    return {
      ok: false,
      pages: [],
      labels: [],
      issues: [{ kind: "empty", message: "页码范围为空，请输入如 1-3,5 的内容" }],
    };
  }

  const segments: { text: string; start: number }[] = [];
  let cursor = 0;
  for (const chunk of raw.split(",")) {
    const start = cursor;
    segments.push({ text: chunk, start });
    cursor += chunk.length + 1; // +1 为逗号
  }

  for (const segment of segments) {
    const text = segment.text.trim();
    const leading = segment.text.length - segment.text.trimStart().length;
    const pos = segment.start + leading;

    if (!text) {
      issues.push({
        kind: "syntax",
        message: `第 ${pos + 1} 个字符处存在多余的分隔符（空片段），请删除重复的逗号`,
        index: pos,
        length: 1,
      });
      continue;
    }

    if (!TOKEN_PATTERN.test(text)) {
      const badChar = findBadChar(text, pos);
      issues.push({
        kind: "syntax",
        message: `第 ${badChar.index + 1} 个字符「${badChar.char}」不合法，只允许数字、逗号与连字符`,
        index: badChar.index,
        length: 1,
      });
      continue;
    }

    const [fromText, toText] = text.split("-");
    const from = Number(fromText);
    const to = toText === undefined ? from : Number(toText);

    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) {
      issues.push({ kind: "syntax", message: `「${text}」不是有效页码`, index: pos, length: text.length });
      continue;
    }
    if (from <= 0 || to <= 0) {
      issues.push({
        kind: "zero",
        message: `第 ${pos + 1} 个字符处的「${text}」包含 0，页码从 1 开始`,
        index: pos,
        length: text.length,
      });
      continue;
    }
    if (from > to) {
      issues.push({
        kind: "reversed",
        message: `第 ${pos + 1} 个字符处的「${text}」起止倒置，应写作 ${to}-${from}`,
        index: pos,
        length: text.length,
      });
      continue;
    }
    if (to > totalPages) {
      issues.push({
        kind: "oob",
        message: `第 ${pos + 1} 个字符处的「${text}」超出范围，该文档共 ${totalPages} 页`,
        index: pos,
        length: text.length,
      });
      continue;
    }

    for (let p = from; p <= to; p += 1) {
      if (!seen.has(p)) {
        seen.add(p);
        pages.push(p);
      }
    }
    labels.push(from === to ? `p${from}` : `p${from}-${to}`);
  }

  return { ok: issues.length === 0, pages, labels, issues };
}

function findBadChar(text: string, offset: number): { index: number; char: string } {
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (!/[0-9-]/.test(ch)) return { index: offset + i, char: ch };
  }
  if ((text.match(/-/g) ?? []).length > 1) {
    const idx = text.indexOf("-", text.indexOf("-") + 1);
    return { index: offset + idx, char: "-" };
  }
  return { index: offset, char: text[0] ?? "?" };
}

/** 每页一个文件的快捷模式：为每页生成独立标签 */
export function perPageLabels(totalPages: number): string[] {
  return Array.from({ length: totalPages }, (_, i) => `p${i + 1}`);
}
