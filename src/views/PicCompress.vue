<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import AppIcon from "../components/AppIcon.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusBanner from "../components/StatusBanner.vue";
import {
  baseName,
  composePath,
  fileExt,
  pickImages,
  pickSavePath,
  statFile,
  stripExt,
} from "../lib/bridge";
import { normalizeError, type UiError } from "../lib/errors";
import { formatBytes } from "../lib/format";
import {
  encodeImage,
  extToFormat,
  formatToExt,
  loadImageFromPath,
  saveBlob,
  type ImageFormat,
} from "../lib/image";
import { addRecord, effectiveOutputDir } from "../lib/store";
import { pushToast } from "../lib/toast";

const path = ref("");
const name = ref("");
const origSize = ref(0);
const width = ref(0);
const height = ref(0);
const format = ref<ImageFormat>("image/jpeg");
const quality = ref(80);
const estimate = ref<{ size: number; blob: Blob } | null>(null);
const loading = ref(false);
const estimating = ref(false);
const saving = ref(false);
const error = ref<UiError | null>(null);
const result = ref<{ out: string; size: number } | null>(null);

let imageElement: HTMLImageElement | null = null;
let timer = 0;

const isPng = computed(() => format.value === "image/png");
const ratio = computed(() => {
  if (!estimate.value || !origSize.value) return 0;
  return estimate.value.size / origSize.value;
});

const ratioText = computed(() => {
  if (!estimate.value) return "—";
  const percent = Math.round((1 - ratio.value) * 100);
  if (percent > 0) return `减少 ${percent}%`;
  if (percent < 0) return `增加 ${Math.abs(percent)}%`;
  return "基本持平";
});

async function choose(): Promise<void> {
  error.value = null;
  result.value = null;
  let paths: string[] | null = null;
  try {
    paths = await pickImages();
  } catch (e) {
    error.value = normalizeError(e);
    return;
  }
  if (!paths || paths.length === 0) return;
  const first = paths[0];
  const ext = fileExt(first);
  const fmt = extToFormat(ext);
  if (!fmt) {
    error.value = normalizeError({ code: "FILE_UNSUPPORTED", message: `${baseName(first)} 格式不支持` });
    return;
  }

  loading.value = true;
  try {
    const img = await loadImageFromPath(first);
    const stat = await statFile(first).catch(() => null);
    imageElement = img;
    path.value = first;
    name.value = baseName(first);
    origSize.value = stat?.size ?? 0;
    width.value = img.naturalWidth;
    height.value = img.naturalHeight;
    format.value = fmt;
    quality.value = 80;
    estimate.value = null;
    await runEstimate();
  } catch (e) {
    error.value = normalizeError(e);
  } finally {
    loading.value = false;
  }
}

async function runEstimate(): Promise<void> {
  if (!imageElement) return;
  estimating.value = true;
  try {
    const blob = await encodeImage(imageElement, {
      format: format.value,
      quality: quality.value,
    });
    estimate.value = { size: blob.size, blob };
  } catch (e) {
    error.value = normalizeError(e);
  } finally {
    estimating.value = false;
  }
}

watch(quality, () => {
  window.clearTimeout(timer);
  timer = window.setTimeout(runEstimate, 320);
});

async function save(): Promise<void> {
  if (!imageElement || !path.value) return;
  error.value = null;
  result.value = null;

  const ext = formatToExt(format.value);
  let out = "";
  try {
    const dir = effectiveOutputDir();
    const suggestionName = `${stripExt(name.value)}_compressed.${ext}`;
    const suggestion = dir ? await composePath(dir, suggestionName) : suggestionName;
    const picked = await pickSavePath(suggestion, [{ name: "图片", extensions: [ext] }]);
    if (!picked) return;
    out = picked;
  } catch (e) {
    error.value = normalizeError(e);
    return;
  }

  saving.value = true;
  try {
    const blob =
      estimate.value?.blob ??
      (await encodeImage(imageElement, { format: format.value, quality: quality.value }));
    const size = await saveBlob(blob, out);
    result.value = { out, size };
    pushToast("success", "压缩完成", `${formatBytes(origSize.value)} → ${formatBytes(size)}`);
    await addRecord({
      type: "图片压缩",
      source: name.value,
      output: out,
      status: "success",
      message: `${formatBytes(origSize.value)} → ${formatBytes(size)}`,
    });
  } catch (e) {
    const err = normalizeError(e);
    error.value = err;
    pushToast("error", "保存失败", err.what);
    await addRecord({
      type: "图片压缩",
      source: name.value,
      output: "—",
      status: "failed",
      message: err.what,
    });
  } finally {
    saving.value = false;
  }
}

onBeforeUnmount(() => window.clearTimeout(timer));
</script>

<template>
  <div class="page">
    <PageHeader title="图片压缩" desc="调整质量参数并预估输出体积，结果保存为新文件，不覆盖原图。">
      <template #actions>
        <button class="btn" :disabled="loading" @click="choose">
          <AppIcon name="image" :size="15" />
          {{ path ? "更换图片" : "选择图片" }}
        </button>
      </template>
    </PageHeader>

    <div class="card">
      <div class="card-head">
        <h2>源图片</h2>
        <span v-if="width" class="badge">{{ width }} × {{ height }}</span>
        <span v-if="origSize" class="badge">{{ formatBytes(origSize) }}</span>
        <span v-if="path" class="badge accent">{{ formatToExt(format).toUpperCase() }}</span>
      </div>

      <div v-if="!path" class="empty">
        <AppIcon name="compress" :size="26" :stroke-width="1.4" />
        <div>尚未选择图片</div>
        <div class="drop-hint">支持 jpg、jpeg、png、webp</div>
      </div>

      <template v-else>
        <div class="grid-2">
          <div class="field">
            <span class="field-label">
              质量：{{ quality }}
              <span v-if="isPng" class="hint">（PNG 为无损格式，滑块不生效）</span>
            </span>
            <input v-model.number="quality" class="range-input" type="range" min="1" max="100" :disabled="isPng" />
            <span class="hint">数值越低体积越小，画质损失越明显；建议 60–85。</span>
          </div>

          <div class="field">
            <span class="field-label">体积预估</span>
            <div class="result-box" style="padding: 10px 12px; gap: 4px">
              <div class="row">
                <span class="hint">原始</span>
                <strong>{{ origSize ? formatBytes(origSize) : "未知" }}</strong>
                <span class="spacer" />
                <span class="hint">预计输出</span>
                <strong>{{ estimating ? "计算中…" : estimate ? formatBytes(estimate.size) : "—" }}</strong>
              </div>
              <div class="row">
                <span class="badge" :class="ratio <= 0.99 ? 'ok' : 'warn'">{{ ratioText }}</span>
                <span v-if="estimating" class="spinner dark" />
              </div>
            </div>
          </div>
        </div>

        <div v-if="isPng" class="note" style="margin-top: 12px">
          <AppIcon name="info" :size="15" />
          <div>
            <strong>PNG 压缩策略：无损。</strong>重新编码会去除元数据、统一编码参数，像素数据完全不变，因此不一定变小；
            如原图已优化过，输出可能变大，此时建议改用 JPG 或 WebP。
          </div>
        </div>
        <div v-else-if="estimate && ratio >= 1" class="banner warn" style="margin-top: 12px">
          <AppIcon name="info" :size="15" />
          <div class="banner-body">
            <div class="banner-title">当前质量下体积不会变小</div>
            <div>原图可能已经高度压缩，建议把质量调低到 50–70，或改用 WebP 格式。</div>
          </div>
        </div>

        <div class="btn-row" style="margin-top: 14px">
          <button class="btn primary" :disabled="saving || estimating" @click="save">
            <span v-if="saving" class="spinner" />
            {{ saving ? "正在保存…" : "压缩并保存" }}
          </button>
          <span class="hint">输出文件名为「原文件名_compressed.扩展名」</span>
        </div>
      </template>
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
        <h2>压缩结果</h2>
        <span class="badge ok">成功</span>
      </div>
      <div class="result-box">
        <dl class="kv">
          <dt>输出文件</dt>
          <dd style="min-width: 0"><div class="result-path">{{ result.out }}</div></dd>
        </dl>
        <dl class="kv">
          <dt>体积变化</dt>
          <dd>{{ formatBytes(origSize) }} → {{ formatBytes(result.size) }}</dd>
        </dl>
      </div>
    </div>
  </div>
</template>
