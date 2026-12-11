<script setup lang="ts">
import { ref } from "vue";
import AppIcon from "../components/AppIcon.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusBanner from "../components/StatusBanner.vue";
import {
  baseName,
  composePath,
  fileExt,
  pdfExtractText,
  pdfInspect,
  pickPdfs,
  pickSavePath,
  revealPath,
  stripExt,
} from "../lib/bridge";
import { normalizeError, type UiError } from "../lib/errors";
import { formatBytes } from "../lib/format";
import { addRecord, effectiveOutputDir } from "../lib/store";
import { pushToast } from "../lib/toast";
import type { ExtractResult, PdfInfo } from "../lib/types";

const file = ref<PdfInfo | null>(null);
const busy = ref(false);
const error = ref<UiError | null>(null);
const result = ref<ExtractResult | null>(null);
const emptyPrompt = ref(false);
const pendingOut = ref("");

async function chooseFile(): Promise<void> {
  error.value = null;
  result.value = null;
  emptyPrompt.value = false;
  let paths: string[] | null = null;
  try {
    paths = await pickPdfs();
  } catch (e) {
    error.value = normalizeError(e);
    return;
  }
  if (!paths || paths.length === 0) return;
  const path = paths[0];
  if (fileExt(path) !== "pdf") {
    error.value = normalizeError({ code: "FILE_UNSUPPORTED", message: `${baseName(path)} 不是 PDF 文件` });
    return;
  }
  busy.value = true;
  try {
    const info = await pdfInspect(path);
    if (info.encrypted) {
      file.value = null;
      error.value = normalizeError({ code: "PDF_ENCRYPTED", message: `${info.name} 已加密` });
      return;
    }
    file.value = info;
  } catch (e) {
    file.value = null;
    error.value = normalizeError(e);
  } finally {
    busy.value = false;
  }
}

async function run(allowEmpty = false): Promise<void> {
  if (!file.value) return;
  error.value = null;
  result.value = null;

  let out = pendingOut.value;
  if (!allowEmpty) {
    try {
      const dir = effectiveOutputDir();
      const name = `${stripExt(file.value.name)}.txt`;
      const suggestion = dir ? await composePath(dir, name) : name;
      const picked = await pickSavePath(suggestion, [{ name: "文本文件", extensions: ["txt"] }]);
      if (!picked) {
        pendingOut.value = "";
        return;
      }
      out = picked;
    } catch (e) {
      error.value = normalizeError(e);
      return;
    }
  }

  busy.value = true;
  const source = file.value.name;
  try {
    const res = await pdfExtractText(file.value.path, out, allowEmpty);
    result.value = res;
    emptyPrompt.value = false;
    pendingOut.value = "";
    pushToast("success", "导出完成", `共 ${res.chars} 个字符`);
    await addRecord({
      type: "PDF 提取文字",
      source,
      output: res.out,
      status: "success",
      message: `${res.chars} 字符 / ${res.pages} 页`,
    });
  } catch (e) {
    const err = normalizeError(e);
    if (err.code === "PDF_EMPTY_TEXT") {
      emptyPrompt.value = true;
      pendingOut.value = out;
      error.value = err;
      return;
    }
    error.value = err;
    pushToast("error", "提取失败", err.what);
    await addRecord({
      type: "PDF 提取文字",
      source,
      output: "—",
      status: "failed",
      message: err.what,
    });
  } finally {
    busy.value = false;
  }
}

async function confirmEmpty(): Promise<void> {
  await run(true);
}

function cancelEmpty(): void {
  emptyPrompt.value = false;
  pendingOut.value = "";
  error.value = null;
  pushToast("info", "已取消", "未生成任何文件");
}

async function openFolder(path: string): Promise<void> {
  try {
    await revealPath(path);
  } catch (e) {
    pushToast("warn", "无法打开所在文件夹", normalizeError(e).what);
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="PDF 提取文字" desc="把 PDF 中的文字层导出为 UTF-8 编码的 .txt 文件。">
      <template #actions>
        <button class="btn" :disabled="busy" @click="chooseFile">
          <AppIcon name="file" :size="15" />
          {{ file ? "更换 PDF" : "选择 PDF" }}
        </button>
      </template>
    </PageHeader>

    <div class="card">
      <div class="card-head">
        <h2>源文件</h2>
        <span v-if="file" class="badge accent">{{ file.pages }} 页</span>
        <span v-if="file" class="badge">{{ formatBytes(file.size) }}</span>
      </div>

      <div v-if="!file" class="empty">
        <AppIcon name="text" :size="26" :stroke-width="1.4" />
        <div>尚未选择 PDF 文件</div>
        <div class="drop-hint">点击右上角「选择 PDF」开始</div>
      </div>

      <template v-else>
        <div class="file-list">
          <div class="file-row">
            <span class="index">1</span>
            <div class="file-meta">
              <div class="file-name" :title="file.path">{{ file.name }}</div>
              <div class="file-sub">{{ file.pages }} 页 · {{ formatBytes(file.size) }}</div>
            </div>
          </div>
        </div>
        <div class="btn-row" style="margin-top: 14px">
          <button class="btn primary" :disabled="busy" @click="run()">
            <span v-if="busy" class="spinner" />
            {{ busy ? "正在提取…" : "导出为 TXT" }}
          </button>
          <span class="hint">编码 UTF-8；换行按 Windows 习惯转换为 CRLF</span>
        </div>
      </template>
    </div>

    <div class="note">
      <AppIcon name="info" :size="15" />
      <div>
        <strong>不含 OCR 能力。</strong>扫描件或图片型 PDF 没有文字层，无法提取文字，工具会提示「未检测到可提取文本」并询问是否仍要生成提示性的空白 TXT。
      </div>
    </div>

    <StatusBanner
      v-if="error && !emptyPrompt"
      tone="error"
      :title="error.what"
      :lines="[
        ['可能原因', error.why],
        ['建议操作', error.how],
      ]"
      :detail="error.detail"
    />

    <div v-if="emptyPrompt" class="card">
      <StatusBanner tone="warn" :title="error?.what ?? '未检测到可提取文本'" :lines="[['可能原因', error?.why ?? ''], ['建议操作', '确认后仍可生成一个带说明文字的 TXT 文件']]" />
      <div class="btn-row" style="margin-top: 12px">
        <button class="btn primary" :disabled="busy" @click="confirmEmpty">
          <span v-if="busy" class="spinner" />
          仍要生成空白 TXT
        </button>
        <button class="btn" :disabled="busy" @click="cancelEmpty">取消</button>
      </div>
    </div>

    <div v-if="result" class="card">
      <div class="card-head">
        <h2>导出结果</h2>
        <span class="badge ok">{{ result.empty ? "已生成提示文件" : "成功" }}</span>
      </div>
      <div class="result-box">
        <dl class="kv">
          <dt>输出文件</dt>
          <dd style="min-width: 0">
            <div class="result-path">{{ result.out }}</div>
          </dd>
        </dl>
        <dl class="kv">
          <dt>文本量</dt>
          <dd>{{ result.chars }} 个字符 · 源文件 {{ result.pages }} 页</dd>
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
