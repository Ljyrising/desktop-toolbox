<script setup lang="ts">
import { computed, ref } from "vue";
import AppIcon from "../components/AppIcon.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusBanner from "../components/StatusBanner.vue";
import {
  baseName,
  composePath,
  fileExt,
  pdfInspect,
  pdfMerge,
  pickPdfs,
  pickSavePath,
  revealPath,
} from "../lib/bridge";
import { normalizeError, type UiError } from "../lib/errors";
import { formatBytes } from "../lib/format";
import { addRecord, effectiveOutputDir } from "../lib/store";
import { pushToast } from "../lib/toast";

interface MergeItem {
  path: string;
  name: string;
  pages: number;
  size: number;
}

const PDF_FILTER = [{ name: "PDF 文档", extensions: ["pdf"] }];

const items = ref<MergeItem[]>([]);
const skipped = ref<string[]>([]);
const busy = ref(false);
const stage = ref("");
const error = ref<UiError | null>(null);
const result = ref<{ out: string; pages: number; size: number } | null>(null);

const totalPages = computed(() => items.value.reduce((sum, item) => sum + item.pages, 0));
const totalSize = computed(() => items.value.reduce((sum, item) => sum + item.size, 0));

async function addFiles(): Promise<void> {
  error.value = null;
  skipped.value = [];
  let paths: string[] | null = null;
  try {
    paths = await pickPdfs();
  } catch (e) {
    error.value = normalizeError(e);
    return;
  }
  if (!paths) return; // 用户取消，不提示错误

  busy.value = true;
  stage.value = "正在读取文件信息…";
  try {
    for (const path of paths) {
      if (fileExt(path) !== "pdf") {
        skipped.value.push(`${baseName(path)}：不是 PDF 文件，已跳过`);
        continue;
      }
      if (items.value.some((item) => item.path === path)) {
        skipped.value.push(`${baseName(path)}：已在列表中，已跳过重复项`);
        continue;
      }
      try {
        const info = await pdfInspect(path);
        if (info.encrypted) {
          skipped.value.push(`${info.name}：已加密，v1 无法处理`);
          continue;
        }
        items.value.push({ path: info.path, name: info.name, pages: info.pages, size: info.size });
      } catch (e) {
        const err = normalizeError(e);
        skipped.value.push(`${baseName(path)}：${err.what}`);
      }
    }
  } finally {
    busy.value = false;
    stage.value = "";
  }
}

function move(index: number, delta: number): void {
  const target = index + delta;
  if (target < 0 || target >= items.value.length) return;
  const list = items.value.slice();
  [list[index], list[target]] = [list[target], list[index]];
  items.value = list;
  result.value = null;
}

function remove(index: number): void {
  items.value.splice(index, 1);
  result.value = null;
}

function clearAll(): void {
  items.value = [];
  result.value = null;
  error.value = null;
  skipped.value = [];
}

function stamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours(),
  )}${pad(now.getMinutes())}`;
}

async function merge(): Promise<void> {
  error.value = null;
  result.value = null;
  if (items.value.length < 2) {
    error.value = {
      code: "VALIDATION",
      what: "至少需要 2 个 PDF 才能合并",
      why: "当前列表中的文件数量不足",
      how: "请点击「添加 PDF」继续选择文件",
    };
    return;
  }

  let out: string | null = null;
  try {
    const dir = effectiveOutputDir();
    const name = `合并结果_${stamp()}.pdf`;
    const suggestion = dir ? await composePath(dir, name) : name;
    out = await pickSavePath(suggestion, PDF_FILTER);
  } catch (e) {
    error.value = normalizeError(e);
    return;
  }
  if (!out) return;

  busy.value = true;
  stage.value = `正在合并 ${items.value.length} 个文件（共 ${totalPages.value} 页）…`;
  const source = `${items.value[0].name} 等 ${items.value.length} 个文件`;
  try {
    const merged = await pdfMerge(
      items.value.map((item) => item.path),
      out,
    );
    result.value = merged;
    pushToast("success", "合并完成", `共 ${merged.pages} 页，已保存`);
    await addRecord({
      type: "PDF 合并",
      source,
      output: merged.out,
      status: "success",
      message: `共 ${merged.pages} 页`,
    });
  } catch (e) {
    const err = normalizeError(e);
    error.value = err;
    pushToast("error", "合并失败", err.what);
    await addRecord({
      type: "PDF 合并",
      source,
      output: "—",
      status: "failed",
      message: err.what,
    });
  } finally {
    busy.value = false;
    stage.value = "";
  }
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
    <PageHeader
      title="PDF 合并"
      desc="按列表顺序拼接多个 PDF，输出为新的文件，不会修改源文件。"
    >
      <template #actions>
        <button class="btn ghost" :disabled="busy || items.length === 0" @click="clearAll">清空列表</button>
        <button class="btn" :disabled="busy" @click="addFiles">
          <AppIcon name="plus" :size="15" />
          添加 PDF
        </button>
      </template>
    </PageHeader>

    <StatusBanner
      v-if="skipped.length"
      tone="warn"
      title="部分文件未加入列表"
      :lines="skipped.map((text) => ['·', text])"
    />

    <div class="card">
      <div class="card-head">
        <h2>合并列表</h2>
        <span class="badge">{{ items.length }} 个文件</span>
        <span v-if="items.length" class="badge accent">{{ totalPages }} 页</span>
        <span v-if="items.length" class="badge">{{ formatBytes(totalSize) }}</span>
        <span class="spacer" />
        <span class="hint">使用 ↑ ↓ 调整顺序，顺序即合并顺序</span>
      </div>

      <div v-if="items.length === 0" class="empty">
        <AppIcon name="merge" :size="26" :stroke-width="1.4" />
        <div>还没有添加文件</div>
        <div class="drop-hint">点击右上角「添加 PDF」，一次可选择多个文件</div>
      </div>

      <div v-else class="file-list">
        <div v-for="(item, index) in items" :key="item.path" class="file-row">
          <span class="index">{{ index + 1 }}</span>
          <div class="file-meta">
            <div class="file-name" :title="item.path">{{ item.name }}</div>
            <div class="file-sub">{{ item.pages }} 页 · {{ formatBytes(item.size) }}</div>
          </div>
          <div class="file-actions">
            <button class="btn ghost icon" :disabled="busy || index === 0" title="上移" @click="move(index, -1)">
              <AppIcon name="up" :size="14" />
            </button>
            <button
              class="btn ghost icon"
              :disabled="busy || index === items.length - 1"
              title="下移"
              @click="move(index, 1)"
            >
              <AppIcon name="down" :size="14" />
            </button>
            <button class="btn ghost icon" :disabled="busy" title="移除" @click="remove(index)">
              <AppIcon name="trash" :size="14" />
            </button>
          </div>
        </div>
      </div>

      <div class="btn-row" style="margin-top: 14px">
        <button class="btn primary" :disabled="busy || items.length < 2" @click="merge">
          <span v-if="busy" class="spinner" />
          {{ busy ? "正在合并…" : `合并为 1 个 PDF（${totalPages} 页）` }}
        </button>
        <span v-if="busy" class="hint">{{ stage }}</span>
        <span v-else-if="items.length === 1" class="hint">至少需要 2 个文件</span>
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
        <h2>合并结果</h2>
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
          <dt>总页数</dt>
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
