<script setup lang="ts">
import { ref } from "vue";
import { renderAsync } from "docx-preview";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import AppIcon from "../components/AppIcon.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusBanner from "../components/StatusBanner.vue";
import {
  baseName,
  composePath,
  fileExt,
  pickSavePath,
  pickWordFile,
  readBinaryBase64,
  revealPath,
  statFile,
  stripExt,
  writeBinaryBase64,
} from "../lib/bridge";
import { normalizeError, type UiError } from "../lib/errors";
import { arrayBufferToBase64, base64ToArrayBuffer } from "../lib/image";
import { formatBytes } from "../lib/format";
import { addRecord, effectiveOutputDir } from "../lib/store";
import { pushToast } from "../lib/toast";

const MAX_DOCX_BYTES = 60 * 1024 * 1024;
const A4_RATIO = 841.89 / 595.28;

const path = ref("");
const name = ref("");
const size = ref(0);
const busy = ref(false);
const stage = ref("");
const progress = ref(0);
const error = ref<UiError | null>(null);
const result = ref<{ out: string; pages: number; size: number } | null>(null);

/**
 * 在目标行附近寻找一行「全白」的像素作为分页位置，避免把文字行切断。
 * 找不到空白行时退回按页高切割。
 */
function findSafeCut(canvas: HTMLCanvasElement, from: number, to: number, target: number): number {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return target;
  const top = Math.max(0, Math.floor(from));
  const bottom = Math.min(canvas.height, Math.ceil(to));
  if (bottom - top < 4) return target;

  const strip = ctx.getImageData(0, top, canvas.width, bottom - top);
  const { data, width } = strip;
  let bestRow = target;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let row = 0; row < bottom - top; row += 1) {
    let inked = 0;
    const offset = row * width * 4;
    for (let x = 0; x < width; x += 3) {
      const i = offset + x * 4;
      const luminance = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (luminance < 243) inked += 1;
    }
    // 优先纯白行，其次墨点更少的行，同等条件下靠近目标页高
    const score = inked * 1000 + Math.abs(top + row - target);
    if (score < bestScore) {
      bestScore = score;
      bestRow = top + row;
    }
  }
  return bestRow;
}

/** 把渲染出的长画布按 A4 比例切片，输出每页的 JPEG dataURL */
function sliceToPages(canvas: HTMLCanvasElement): string[] {
  const pageHeight = Math.round(canvas.width * A4_RATIO);
  const margin = Math.round(pageHeight * 0.035);
  const usable = pageHeight - margin * 2;
  const pages: string[] = [];
  let cursor = 0;

  while (cursor < canvas.height) {
    let end = cursor + usable;
    if (end < canvas.height - 2) {
      end = findSafeCut(canvas, end - Math.round(usable * 0.12), end + 40, end);
      if (end <= cursor + usable * 0.4) end = Math.min(canvas.height, cursor + usable);
    } else {
      end = canvas.height;
    }

    const slice = document.createElement("canvas");
    slice.width = canvas.width;
    slice.height = pageHeight;
    const ctx = slice.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, slice.width, slice.height);
    ctx.drawImage(canvas, 0, cursor, canvas.width, end - cursor, 0, margin, canvas.width, end - cursor);
    pages.push(slice.toDataURL("image/jpeg", 0.92));
    slice.width = 0;
    slice.height = 0;
    cursor = end;
  }
  return pages;
}

async function chooseFile(): Promise<void> {
  error.value = null;
  result.value = null;
  let picked: string | null = null;
  try {
    picked = await pickWordFile();
  } catch (e) {
    error.value = normalizeError(e);
    return;
  }
  if (!picked) return;

  const ext = fileExt(picked);
  if (ext === "doc") {
    path.value = "";
    error.value = {
      code: "FILE_UNSUPPORTED",
      what: "v1 暂不支持 .doc，请另存为 .docx",
      why: "旧版 .doc 是二进制复合文档格式，v1 仅解析 OOXML 的 .docx",
      how: "用 Word 或 WPS 打开该文件，选择「另存为」→ 格式选择 .docx，再重新选择",
    };
    return;
  }
  if (ext !== "docx") {
    path.value = "";
    error.value = normalizeError({ code: "FILE_UNSUPPORTED", message: `${baseName(picked)} 不是 .docx 文件` });
    return;
  }

  try {
    const stat = await statFile(picked);
    if (stat.size > MAX_DOCX_BYTES) {
      path.value = "";
      error.value = normalizeError({
        code: "FILE_TOO_LARGE",
        message: `${baseName(picked)} 体积 ${formatBytes(stat.size)}，超过 60 MB 上限`,
      });
      return;
    }
    path.value = picked;
    name.value = stat.name;
    size.value = stat.size;
  } catch (e) {
    error.value = normalizeError(e);
  }
}

function stamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours(),
  )}${pad(now.getMinutes())}`;
}

async function convert(): Promise<void> {
  if (!path.value) return;
  error.value = null;
  result.value = null;

  let out = "";
  try {
    const dir = effectiveOutputDir();
    const suggestionName = `${stripExt(name.value)}_${stamp()}.pdf`;
    const suggestion = dir ? await composePath(dir, suggestionName) : suggestionName;
    const picked = await pickSavePath(suggestion, [{ name: "PDF 文档", extensions: ["pdf"] }]);
    if (!picked) return;
    out = picked;
  } catch (e) {
    error.value = normalizeError(e);
    return;
  }

  busy.value = true;
  progress.value = 0;
  stage.value = "正在读取文档…";
  const host = document.createElement("div");
  const styleHost = document.createElement("div");
  const styleEl = document.createElement("style");
  host.style.cssText =
    "position:fixed;left:-12000px;top:0;width:940px;background:#ffffff;pointer-events:none;";
  styleHost.style.display = "none";
  styleEl.textContent =
    ".docx-wrapper{background:#fff!important;padding:0!important;gap:0!important} .docx-wrapper>section.docx{box-shadow:none!important;margin:0 auto!important;}";

  try {
    const data = base64ToArrayBuffer(await readBinaryBase64(path.value));
    document.head.appendChild(styleEl);
    document.body.appendChild(host);
    document.body.appendChild(styleHost);

    // 样式容器必须独立，不能传 document.head（docx-preview 会清空该容器）
    await renderAsync(data, host, styleHost, {
      className: "docx",
      inWrapper: true,
      breakPages: true,
      ignoreLastRenderedPageBreak: false,
      experimental: true,
      useBase64URL: true,
      renderHeaders: true,
      renderFooters: true,
    });

    const sections = Array.from(host.querySelectorAll("section.docx")) as HTMLElement[];
    if (sections.length === 0) {
      throw { code: "CONVERT_FAILED", message: "文档中没有可渲染的页面" };
    }

    const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    let pageCount = 0;

    for (let index = 0; index < sections.length; index += 1) {
      const section = sections[index];
      stage.value = `正在渲染第 ${index + 1} / ${sections.length} 段…`;
      progress.value = 20 + Math.round((index / sections.length) * 60);
      await new Promise((resolve) => window.setTimeout(resolve, 16));

      const sectionWidth = section.offsetWidth || 794;
      const sectionHeight = Math.max(section.scrollHeight, section.offsetHeight, 1);
      let scale = 2;
      if (sectionHeight * scale > 13000) scale = Math.max(1, 13000 / sectionHeight);
      if (sectionWidth * scale > 4000) scale = 4000 / sectionWidth;

      const canvas = await html2canvas(section, {
        scale,
        backgroundColor: "#ffffff",
        logging: false,
        useCORS: false,
      });

      // 长内容按 A4 比例切片分页，切点优先落在空白行，避免截断文字
      const pageImages = sliceToPages(canvas);
      canvas.width = 0;
      canvas.height = 0;

      for (const image of pageImages) {
        if (pageCount > 0) pdf.addPage();
        pdf.addImage(image, "JPEG", 0, 0, pageWidth, pageHeight, undefined, "FAST");
        pageCount += 1;
      }
      progress.value = 20 + Math.round(((index + 1) / sections.length) * 60);
    }

    if (pageCount === 0) {
      throw { code: "CONVERT_FAILED", message: "文档中没有可导出的页面内容" };
    }

    stage.value = "正在写入 PDF 文件…";
    progress.value = 90;
    const buffer = pdf.output("arraybuffer") as ArrayBuffer;
    const written = await writeBinaryBase64(out, arrayBufferToBase64(buffer));

    result.value = { out, pages: pageCount, size: written };
    progress.value = 100;
    pushToast("success", "转换完成", `共 ${pageCount} 页`);
    await addRecord({
      type: "docx 转 PDF",
      source: name.value,
      output: out,
      status: "success",
      message: `共 ${pageCount} 页`,
    });
  } catch (e) {
    const err = normalizeError(e);
    const keepCodes = [
      "FILE_TOO_LARGE",
      "FILE_UNSUPPORTED",
      "IO_PERMISSION",
      "IO_NOT_FOUND",
      "IO_DISK_FULL",
      "IO_LOCKED",
      "IO_GENERIC",
      "OUT_DIR_MISSING",
      "OUT_SAME_AS_SOURCE",
      "STORE_WRITE_FAIL",
      "CONVERT_FAILED",
    ];
    error.value = keepCodes.includes(err.code)
      ? err
      : normalizeError({ code: "CONVERT_FAILED", message: err.what });
    pushToast("error", "转换失败", error.value.what);
    await addRecord({
      type: "docx 转 PDF",
      source: name.value,
      output: "—",
      status: "failed",
      message: error.value.what,
    });
  } finally {
    host.remove();
    styleHost.remove();
    styleEl.remove();
    busy.value = false;
    stage.value = "";
    if (!result.value) progress.value = 0;
  }
}

async function openFolder(target: string): Promise<void> {
  try {
    await revealPath(target);
  } catch (e) {
    pushToast("warn", "无法打开所在文件夹", normalizeError(e).what);
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="docx 转 PDF" desc="把 Word（.docx）文档导出为 PDF，保留段落、标题、列表与基础表格。">
      <template #actions>
        <button class="btn" :disabled="busy" @click="chooseFile">
          <AppIcon name="docx" :size="15" />
          {{ path ? "更换文档" : "选择 .docx" }}
        </button>
      </template>
    </PageHeader>

    <div class="card">
      <div class="card-head">
        <h2>源文档</h2>
        <span v-if="path" class="badge">{{ formatBytes(size) }}</span>
      </div>

      <div v-if="!path" class="empty">
        <AppIcon name="docx" :size="26" :stroke-width="1.4" />
        <div>尚未选择 Word 文档</div>
        <div class="drop-hint">仅支持 .docx；选择 .doc 会提示先另存为 .docx</div>
      </div>

      <template v-else>
        <div class="file-list">
          <div class="file-row">
            <span class="index">1</span>
            <div class="file-meta">
              <div class="file-name" :title="path">{{ name }}</div>
              <div class="file-sub">{{ formatBytes(size) }} · .docx</div>
            </div>
          </div>
        </div>

        <div class="btn-row" style="margin-top: 14px">
          <button class="btn primary" :disabled="busy" @click="convert">
            <span v-if="busy" class="spinner" />
            {{ busy ? "正在转换…" : "转换为 PDF" }}
          </button>
          <span v-if="busy" class="hint">{{ stage }}</span>
        </div>

        <div v-if="busy || (progress > 0 && !result)" class="progress" style="margin-top: 12px">
          <span :style="{ width: `${progress}%` }" />
        </div>
      </template>
    </div>

    <div class="note">
      <AppIcon name="info" :size="15" />
      <div>
        <strong>支持范围：</strong>正文段落、标题、列表、基础表格、页眉页脚与内嵌图片。<br />
        <strong>不保证：</strong>复杂排版（分栏、文本框、艺术字、公式）、宏、嵌入的 OLE 对象、批注与修订痕迹。
        输入的 PDF 由页面渲染生成，文字不可直接选中复制。
      </div>
    </div>

    <StatusBanner
      v-if="error"
      tone="error"
      :title="error.what"
      :lines="[
        ['可能原因', error.why],
        ['建议操作', error.how],
      ]"
      :detail="error.detail"
    />

    <div v-if="result" class="card">
      <div class="card-head">
        <h2>转换结果</h2>
        <span class="badge ok">成功</span>
      </div>
      <div class="result-box">
        <dl class="kv">
          <dt>输出文件</dt>
          <dd style="min-width: 0">
            <div class="result-path">{{ result.out }}</div>
          </dd>
        </dl>
        <dl class="kv">
          <dt>页数</dt>
          <dd>{{ result.pages }} 页</dd>
        </dl>
        <dl class="kv">
          <dt>文件大小</dt>
          <dd>{{ formatBytes(result.size) }}</dd>
        </dl>
        <div class="btn-row">
          <button class="btn sm" @click="openFolder(result.out)">
            <AppIcon name="folder" :size="13" />
            打开所在文件夹
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
