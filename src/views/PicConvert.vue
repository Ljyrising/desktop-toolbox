<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppIcon from "../components/AppIcon.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusBanner from "../components/StatusBanner.vue";
import {
  baseName,
  composePath,
  fileExt,
  pickImages,
  pickSavePath,
  revealPath,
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

type TargetExt = "jpg" | "png" | "webp";

const TARGETS: { ext: TargetExt; label: string; format: ImageFormat }[] = [
  { ext: "jpg", label: "JPG", format: "image/jpeg" },
  { ext: "png", label: "PNG", format: "image/png" },
  { ext: "webp", label: "WebP", format: "image/webp" },
];

const path = ref("");
const name = ref("");
const origSize = ref(0);
const width = ref(0);
const height = ref(0);
const sourceFormat = ref<ImageFormat>("image/jpeg");
const target = ref<TargetExt>("jpg");
const fillColor = ref("#ffffff");
const quality = ref(90);
const converted = ref<{ size: number; blob: Blob } | null>(null);
const loading = ref(false);
const converting = ref(false);
const saving = ref(false);
const error = ref<UiError | null>(null);
const result = ref<{ out: string; size: number } | null>(null);

let imageElement: HTMLImageElement | null = null;
let timer = 0;

const targetFormat = computed<ImageFormat>(
  () => TARGETS.find((item) => item.ext === target.value)?.format ?? "image/jpeg",
);
const needsFill = computed(() => target.value === "jpg" && sourceFormat.value !== "image/jpeg");
const qualityEnabled = computed(() => target.value !== "png");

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
  const fmt = extToFormat(fileExt(first));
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
    sourceFormat.value = fmt;
    origSize.value = stat?.size ?? 0;
    width.value = img.naturalWidth;
    height.value = img.naturalHeight;
    target.value = fmt === "image/png" ? "jpg" : "png";
    converted.value = null;
    await runConvert();
  } catch (e) {
    error.value = normalizeError(e);
  } finally {
    loading.value = false;
  }
}

async function runConvert(): Promise<void> {
  if (!imageElement) return;
  converting.value = true;
  try {
    const blob = await encodeImage(imageElement, {
      format: targetFormat.value,
      quality: quality.value,
      background: fillColor.value,
    });
    if (blob.type !== targetFormat.value) {
      throw {
        code: "INTERNAL",
        message: `当前环境无法编码为 ${target.value.toUpperCase()}，实际输出为 ${blob.type || "未知"}`,
      };
    }
    converted.value = { size: blob.size, blob };
  } catch (e) {
    converted.value = null;
    error.value = normalizeError(e);
  } finally {
    converting.value = false;
  }
}

watch([target, fillColor, quality], () => {
  window.clearTimeout(timer);
  timer = window.setTimeout(runConvert, 340);
});

async function save(): Promise<void> {
  if (!imageElement || !path.value) return;
  error.value = null;
  result.value = null;

  const ext = target.value;
  let out = "";
  try {
    const dir = effectiveOutputDir();
    const suggestionName = `${stripExt(name.value)}.${ext}`;
    const suggestion = dir ? await composePath(dir, suggestionName) : suggestionName;
    const picked = await pickSavePath(suggestion, [{ name: ext.toUpperCase(), extensions: [ext] }]);
    if (!picked) return;
    out = picked;
  } catch (e) {
    error.value = normalizeError(e);
    return;
  }

  saving.value = true;
  try {
    const blob =
      converted.value?.blob ??
      (await encodeImage(imageElement, {
        format: targetFormat.value,
        quality: quality.value,
        background: fillColor.value,
      }));
    const size = await saveBlob(blob, out);
    result.value = { out, size };
    pushToast("success", "转换完成", `${formatToExt(targetFormat.value).toUpperCase()} · ${formatBytes(size)}`);
    await addRecord({
      type: "图片格式转换",
      source: name.value,
      output: out,
      status: "success",
      message: `${formatToExt(sourceFormat.value).toUpperCase()} → ${ext.toUpperCase()}，${formatBytes(size)}`,
    });
  } catch (e) {
    const err = normalizeError(e);
    error.value = err;
    pushToast("error", "保存失败", err.what);
    await addRecord({
      type: "图片格式转换",
      source: name.value,
      output: "—",
      status: "failed",
      message: err.what,
    });
  } finally {
    saving.value = false;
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
    <PageHeader title="图片格式转换" desc="在 JPG / PNG / WebP 之间互转，输出扩展名与真实编码一致。">
      <template #actions>
        <button class="btn" :disabled="loading" @click="choose">
          <AppIcon name="convert" :size="15" />
          {{ path ? "更换图片" : "选择图片" }}
        </button>
      </template>
    </PageHeader>

    <div class="card">
      <div class="card-head">
        <h2>源图片</h2>
        <span v-if="width" class="badge">{{ width }} × {{ height }}</span>
        <span v-if="origSize" class="badge">{{ formatBytes(origSize) }}</span>
        <span v-if="path" class="badge accent">{{ formatToExt(sourceFormat).toUpperCase() }}</span>
      </div>

      <div v-if="!path" class="empty">
        <AppIcon name="convert" :size="26" :stroke-width="1.4" />
        <div>尚未选择图片</div>
        <div class="drop-hint">支持 jpg、png、webp 互转</div>
      </div>

      <template v-else>
        <div class="grid-3">
          <div class="field">
            <span class="field-label">目标格式</span>
            <select v-model="target" class="select">
              <option v-for="item in TARGETS" :key="item.ext" :value="item.ext">{{ item.label }}</option>
            </select>
          </div>

          <div class="field">
            <span class="field-label">透明区域填充色</span>
            <div class="row">
              <input v-model="fillColor" class="stop-color" type="color" :disabled="!needsFill" />
              <span class="hint">{{ needsFill ? fillColor : "仅 PNG → JPG 时需要" }}</span>
            </div>
          </div>

          <div class="field">
            <span class="field-label">质量：{{ quality }}</span>
            <input
              v-model.number="quality"
              class="range-input"
              type="range"
              min="1"
              max="100"
              :disabled="!qualityEnabled"
            />
            <span class="hint">{{ qualityEnabled ? "PNG 为无损格式，不受质量影响" : "当前目标为 PNG，滑块不生效" }}</span>
          </div>
        </div>

        <div class="result-box" style="margin-top: 14px">
          <div class="row">
            <span class="hint">转换后体积</span>
            <strong>{{ converting ? "计算中…" : converted ? formatBytes(converted.size) : "—" }}</strong>
            <span v-if="converting" class="spinner dark" />
            <span class="spacer" />
            <span class="badge">{{ formatToExt(sourceFormat).toUpperCase() }} → {{ target.toUpperCase() }}</span>
          </div>
        </div>

        <div class="note" style="margin-top: 12px">
          <AppIcon name="info" :size="15" />
          <div>
            输出为新文件，不覆盖原图。PNG 转 JPG 时透明区域会按上方填充色（默认白色）合成；JPG 不支持透明，请注意边缘锯齿。
          </div>
        </div>

        <div class="btn-row" style="margin-top: 14px">
          <button class="btn primary" :disabled="saving || converting" @click="save">
            <span v-if="saving" class="spinner" />
            {{ saving ? "正在保存…" : `转换为 ${target.toUpperCase()} 并保存` }}
          </button>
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
        <h2>转换结果</h2>
        <span class="badge ok">成功</span>
      </div>
      <div class="result-box">
        <dl class="kv">
          <dt>输出文件</dt>
          <dd style="min-width: 0"><div class="result-path">{{ result.out }}</div></dd>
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
