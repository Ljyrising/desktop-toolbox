<script setup lang="ts">
import { computed, ref } from "vue";
import AppIcon from "../components/AppIcon.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusBanner from "../components/StatusBanner.vue";
import {
  baseName,
  fileExt,
  pdfInspect,
  pdfSplit,
  pickDirectory,
  pickPdfs,
  revealPath,
  stripExt,
} from "../lib/bridge";
import { normalizeError, type UiError } from "../lib/errors";
import { formatBytes } from "../lib/format";
import { parsePageRange } from "../lib/pdfRange";
import { addRecord, effectiveOutputDir } from "../lib/store";
import { pushToast } from "../lib/toast";
import type { PdfInfo, SplitResult } from "../lib/types";

const file = ref<PdfInfo | null>(null);
const mode = ref<"ranges" | "per_page">("ranges");
const spec = ref("");
const outDir = ref(effectiveOutputDir());
const busy = ref(false);
const error = ref<UiError | null>(null);
const result = ref<SplitResult | null>(null);
const rangeTouched = ref(false);

const parsed = computed(() => {
  if (!file.value) return null;
  return parsePageRange(spec.value, file.value.pages);
});

const issues = computed(() => {
  if (mode.value !== "ranges" || !parsed.value) return [];
  return parsed.value.issues;
});

const plannedLabels = computed(() => {
  if (!file.value) return [] as string[];
  if (mode.value === "per_page") {
    return Array.from({ length: file.value.pages }, (_, i) => `p${i + 1}`);
  }
  return parsed.value?.labels ?? [];
});

const plannedCount = computed(() => {
  if (!file.value) return 0;
  if (mode.value === "per_page") return file.value.pages;
  return parsed.value?.pages.length ?? 0;
});

async function chooseFile(): Promise<void> {
  error.value = null;
  result.value = null;
  rangeTouched.value = false;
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
    error.value = {
      code: "FILE_UNSUPPORTED",
      what: "不支持的文件格式",
      why: `${baseName(path)} 不是 PDF 文件`,
      how: "请选择扩展名为 .pdf 的文件",
    };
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
    spec.value = info.pages > 1 ? `1-${Math.min(3, info.pages)}` : "1";
  } catch (e) {
    file.value = null;
    error.value = normalizeError(e);
  } finally {
    busy.value = false;
  }
}

async function changeOutDir(): Promise<void> {
  try {
    const dir = await pickDirectory("选择拆分结果的保存目录", outDir.value || undefined);
    if (dir) outDir.value = dir;
  } catch (e) {
    error.value = normalizeError(e);
  }
}

async function run(): Promise<void> {
  error.value = null;
  result.value = null;
  rangeTouched.value = true;

  if (!file.value) {
    error.value = {
      code: "VALIDATION",
      what: "尚未选择文件",
      why: "拆分需要一个 PDF 源文件",
      how: "请先点击「选择 PDF」",
    };
    return;
  }
  if (!outDir.value) {
    error.value = {
      code: "OUT_DIR_MISSING",
      what: "尚未确定输出目录",
      why: "未设置输出目录，且系统默认目录不可用",
      how: "请点击「更改目录」选择一个保存位置",
    };
    return;
  }
  if (mode.value === "ranges") {
    const check = parsed.value;
    if (!check || !check.ok) {
      error.value = {
        code: check?.issues[0]?.kind === "reversed" ? "RANGE_REVERSED" : "RANGE_SYNTAX",
        what: "页码范围需要修正",
        why: check?.issues[0]?.message ?? "页码范围为空",
        how: "按 1-3,5,8-10 的格式填写，页码需在 1 到文档总页数之间",
      };
      return;
    }
  }

  busy.value = true;
  const source = file.value.name;
  try {
    const res = await pdfSplit(
      file.value.path,
      outDir.value,
      mode.value,
      mode.value === "ranges" ? spec.value : "",
    );
    result.value = res;
    pushToast("success", "拆分完成", `已生成 ${res.files.length} 个文件`);
    await addRecord({
      type: "PDF 拆分",
      source,
      output: outDir.value,
      status: "success",
      message: `生成 ${res.files.length} 个文件，共 ${res.totalPages} 页`,
    });
  } catch (e) {
    const err = normalizeError(e);
    error.value = err;
    pushToast("error", "拆分失败", err.what);
    await addRecord({
      type: "PDF 拆分",
      source,
      output: "—",
      status: "failed",
      message: err.what,
    });
  } finally {
    busy.value = false;
  }
}

async function openFolder(path: string): Promise<void> {
  try {
    await revealPath(path);
  } catch (e) {
    pushToast("warn", "无法打开所在文件夹", normalizeError(e).what);
  }
}

const namingExample = computed(() => {
  if (!file.value) return "原文件名_p1-3.pdf";
  const stem = stripExt(file.value.name);
  const label = plannedLabels.value[0] ?? "p1-3";
  return `${stem}_${label}.pdf`;
});
</script>

<template>
  <div class="page">
    <PageHeader title="PDF 拆分" desc="按页码范围或逐页拆分成多个新文件，源文件保持不变。">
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
        <AppIcon name="split" :size="26" :stroke-width="1.4" />
        <div>尚未选择 PDF 文件</div>
        <div class="drop-hint">点击右上角「选择 PDF」开始</div>
      </div>

      <div v-else class="file-list">
        <div class="file-row">
          <span class="index">1</span>
          <div class="file-meta">
            <div class="file-name" :title="file.path">{{ file.name }}</div>
            <div class="file-sub">{{ file.pages }} 页 · {{ formatBytes(file.size) }} · PDF {{ file.version }}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>拆分方式</h2>
        <span class="spacer" />
        <div class="segmented">
          <button :class="{ active: mode === 'ranges' }" @click="mode = 'ranges'">按页码范围</button>
          <button :class="{ active: mode === 'per_page' }" @click="mode = 'per_page'">每页一个文件</button>
        </div>
      </div>

      <div v-if="mode === 'ranges'" class="field" style="margin-bottom: 12px">
        <label class="field-label" for="range-input">页码范围</label>
        <input
          id="range-input"
          v-model="spec"
          class="input mono"
          :class="{ invalid: rangeTouched && issues.length > 0 }"
          placeholder="例如 1-3,5,8-10"
          style="max-width: 320px"
          @blur="rangeTouched = true"
        />
        <span class="hint">
          支持数字、逗号与连字符。当前文档共 {{ file?.pages ?? 0 }} 页，重复页码会自动去重。
        </span>
      </div>

      <div v-else class="note" style="margin-bottom: 12px">
        <AppIcon name="info" :size="15" />
        <div>
          将把 <strong>{{ file?.pages ?? 0 }}</strong> 页逐页导出为独立 PDF 文件，输出目录中会新增同样数量的文件。
        </div>
      </div>

      <StatusBanner
        v-if="rangeTouched && issues.length > 0"
        tone="error"
        title="页码范围存在以下问题"
        :lines="issues.map((issue) => ['·', issue.message] as [string, string])"
      />

      <div v-else-if="mode === 'ranges' && parsed?.ok" class="banner success">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="margin-top: 2px">
          <circle cx="12" cy="12" r="9" />
          <path d="M8 12.5l2.5 2.5L16 9.5" />
        </svg>
        <div class="banner-body">
          <div class="banner-title">
            将导出 {{ parsed.pages.length }} 页，拆成 {{ parsed.labels.length }} 个文件
          </div>
          <div>{{ parsed.labels.join("、") }}</div>
        </div>
      </div>

      <div class="grid-2" style="margin-top: 12px">
        <div class="field">
          <span class="field-label">输出目录</span>
          <div class="result-path" :title="outDir">{{ outDir || "（未设置）" }}</div>
        </div>
        <div class="field">
          <span class="field-label">文件命名规则</span>
          <div class="hint" style="padding-top: 6px">
            <code>{{ namingExample }}</code>
            <div style="margin-top: 2px">同名文件会自动追加 (2)(3)，不会覆盖已有文件。</div>
          </div>
        </div>
      </div>

      <div class="btn-row" style="margin-top: 14px">
        <button class="btn primary" :disabled="busy || !file || plannedCount === 0" @click="run">
          <span v-if="busy" class="spinner" />
          {{ busy ? "正在拆分…" : `开始拆分${plannedCount ? `（${plannedCount} 页）` : ""}` }}
        </button>
        <button class="btn" :disabled="busy" @click="changeOutDir">更改目录</button>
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
        <h2>拆分结果</h2>
        <span class="badge ok">已生成 {{ result.files.length }} 个文件</span>
        <span class="badge">{{ result.totalPages }} 页</span>
      </div>
      <div class="file-list">
        <div v-for="item in result.files" :key="item.out" class="file-row">
          <span class="badge accent">{{ item.label }}</span>
          <div class="file-meta">
            <div class="file-name" :title="item.out">{{ baseName(item.out) }}</div>
            <div class="file-sub">{{ item.pages }} 页</div>
          </div>
          <button class="btn ghost icon" title="打开所在文件夹" @click="openFolder(item.out)">
            <AppIcon name="folder" :size="14" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
