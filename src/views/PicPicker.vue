<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import AppIcon from "../components/AppIcon.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusBanner from "../components/StatusBanner.vue";
import { baseName, fileExt, pickImages, statFile } from "../lib/bridge";
import { copyText } from "../lib/clipboard";
import { normalizeError, type UiError } from "../lib/errors";
import { formatBytes, isLightColor, rgbToHex } from "../lib/format";
import { loadImageFromPath } from "../lib/image";
import { pushToast } from "../lib/toast";

const MAX_SAMPLE_PIXELS = 40_000_000;
const LENS_SIZE = 112;
const LENS_RADIUS = 7;

const canvasRef = ref<HTMLCanvasElement | null>(null);
const lensRef = ref<HTMLCanvasElement | null>(null);
const wrapRef = ref<HTMLElement | null>(null);

const hasImage = ref(false);
const busy = ref(false);
const error = ref<UiError | null>(null);
const fileName = ref("");
const filePath = ref("");
const fileSize = ref(0);
const naturalW = ref(0);
const naturalH = ref(0);
const approx = ref(false);
const picked = ref<{ hex: string; r: number; g: number; b: number; x: number; y: number } | null>(null);
const recent = ref<{ hex: string; r: number; g: number; b: number }[]>([]);
const copiedKey = ref("");
const lens = ref({ visible: false, left: 0, top: 0 });

let sample: HTMLCanvasElement | null = null;
let imageElement: HTMLImageElement | null = null;

const rgbText = computed(() => {
  if (!picked.value) return "—";
  return `rgb(${picked.value.r}, ${picked.value.g}, ${picked.value.b})`;
});

const pickedStyle = computed(() => ({
  background: picked.value?.hex ?? "#eef0f7",
  color: picked.value && isLightColor(picked.value.hex) ? "#1b1f31" : "#ffffff",
}));

async function choose(): Promise<void> {
  error.value = null;
  let paths: string[] | null = null;
  try {
    paths = await pickImages();
  } catch (e) {
    error.value = normalizeError(e);
    return;
  }
  if (!paths || paths.length === 0) return;
  const path = paths[0];
  const ext = fileExt(path);
  if (!["png", "jpg", "jpeg", "webp"].includes(ext)) {
    error.value = normalizeError({
      code: "FILE_UNSUPPORTED",
      message: `${baseName(path)} 不是 png / jpg / webp 图片`,
    });
    return;
  }

  busy.value = true;
  try {
    const img = await loadImageFromPath(path);
    const stat = await statFile(path).catch(() => null);
    imageElement = img;
    fileName.value = baseName(path);
    filePath.value = path;
    naturalW.value = img.naturalWidth;
    naturalH.value = img.naturalHeight;
    fileSize.value = stat?.size ?? 0;
    approx.value = img.naturalWidth * img.naturalHeight > MAX_SAMPLE_PIXELS;

    // 取样画布：优先使用原图尺寸，超大图按比例降采样以避免内存溢出
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    if (approx.value) {
      const factor = Math.sqrt(MAX_SAMPLE_PIXELS / (sw * sh));
      sw = Math.max(1, Math.round(sw * factor));
      sh = Math.max(1, Math.round(sh * factor));
    }
    const sampling = document.createElement("canvas");
    sampling.width = sw;
    sampling.height = sh;
    const sctx = sampling.getContext("2d", { willReadFrequently: true });
    sctx?.drawImage(img, 0, 0, sw, sh);
    sample = sampling;

    hasImage.value = true;
    picked.value = null;
    recent.value = [];
    await nextTick();
    drawDisplay();
  } catch (e) {
    hasImage.value = false;
    error.value = normalizeError(e);
  } finally {
    busy.value = false;
  }
}

function drawDisplay(): void {
  const canvas = canvasRef.value;
  if (!canvas || !imageElement) return;
  const wrapWidth = Math.max(240, (wrapRef.value?.clientWidth ?? 520) - 18);
  const maxHeight = 430;
  const scale = Math.min(1, wrapWidth / imageElement.naturalWidth, maxHeight / imageElement.naturalHeight);
  canvas.width = Math.max(1, Math.round(imageElement.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(imageElement.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  ctx?.drawImage(imageElement, 0, 0, canvas.width, canvas.height);
}

function toSampleCoords(event: MouseEvent): { sx: number; sy: number } | null {
  const canvas = canvasRef.value;
  if (!canvas || !sample) return null;
  const rect = canvas.getBoundingClientRect();
  const ratioX = (event.clientX - rect.left) / rect.width;
  const ratioY = (event.clientY - rect.top) / rect.height;
  const sx = Math.min(sample.width - 1, Math.max(0, Math.round(ratioX * sample.width)));
  const sy = Math.min(sample.height - 1, Math.max(0, Math.round(ratioY * sample.height)));
  return { sx, sy };
}

function pickAt(event: MouseEvent): void {
  if (!sample) return;
  const coords = toSampleCoords(event);
  if (!coords) return;
  const ctx = sample.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  const data = ctx.getImageData(coords.sx, coords.sy, 1, 1).data;
  const hex = rgbToHex(data[0], data[1], data[2]);
  // 映射回原图坐标，保证显示缩放后取色位置准确
  const scaleX = naturalW.value / sample.width;
  const scaleY = naturalH.value / sample.height;
  picked.value = {
    hex,
    r: data[0],
    g: data[1],
    b: data[2],
    x: Math.round(coords.sx * scaleX),
    y: Math.round(coords.sy * scaleY),
  };
  const exists = recent.value.some((item) => item.hex === hex);
  if (!exists) {
    recent.value = [{ hex, r: data[0], g: data[1], b: data[2] }, ...recent.value].slice(0, 6);
  }
}

function updateLens(event: MouseEvent): void {
  if (!sample) return;
  const coords = toSampleCoords(event);
  const wrap = wrapRef.value;
  if (!coords || !wrap) return;
  const wrapRect = wrap.getBoundingClientRect();
  lens.value = {
    visible: true,
    left: event.clientX - wrapRect.left - LENS_SIZE / 2,
    top: event.clientY - wrapRect.top - LENS_SIZE / 2,
  };

  const lensCanvas = lensRef.value;
  if (!lensCanvas) return;
  lensCanvas.width = LENS_SIZE;
  lensCanvas.height = LENS_SIZE;
  const ctx = lensCanvas.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, LENS_SIZE, LENS_SIZE);
  const size = LENS_RADIUS * 2 + 1;
  ctx.drawImage(
    sample,
    coords.sx - LENS_RADIUS,
    coords.sy - LENS_RADIUS,
    size,
    size,
    0,
    0,
    LENS_SIZE,
    LENS_SIZE,
  );
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 1;
  const center = LENS_SIZE / 2;
  ctx.strokeRect(center - LENS_SIZE / (size * 2) - 0.5, center - LENS_SIZE / (size * 2) - 0.5, LENS_SIZE / size, LENS_SIZE / size);
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.strokeRect(center - LENS_SIZE / (size * 2) + 0.5, center - LENS_SIZE / (size * 2) + 0.5, LENS_SIZE / size, LENS_SIZE / size);
}

function hideLens(): void {
  lens.value.visible = false;
}

async function copy(value: string, key: string, label: string): Promise<void> {
  const ok = await copyText(value);
  if (ok) {
    copiedKey.value = key;
    window.setTimeout(() => {
      if (copiedKey.value === key) copiedKey.value = "";
    }, 1400);
    pushToast("success", `已复制${label}`, value);
  } else {
    pushToast("error", "复制失败", "系统剪贴板不可用，请手动选中文本复制");
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="图片取色器" desc="点击图片任意位置获取颜色，显示 HEX 与 RGB，并支持一键复制。">
      <template #actions>
        <button class="btn" :disabled="busy" @click="choose">
          <AppIcon name="image" :size="15" />
          {{ hasImage ? "更换图片" : "选择图片" }}
        </button>
      </template>
    </PageHeader>

    <div class="card">
      <div class="card-head">
        <h2>取色画布</h2>
        <span v-if="hasImage" class="badge">{{ naturalW }} × {{ naturalH }}</span>
        <span v-if="hasImage" class="badge">{{ fileName }}</span>
        <span class="spacer" />
        <span v-if="hasImage" class="hint">点击取色，鼠标移动可放大定位</span>
      </div>

      <div v-if="!hasImage" class="empty">
        <AppIcon name="picker" :size="26" :stroke-width="1.4" />
        <div>尚未选择图片</div>
        <div class="drop-hint">支持 png、jpg、jpeg、webp</div>
      </div>

      <div v-else class="picker-layout">
        <div ref="wrapRef" class="canvas-wrap">
          <canvas
            ref="canvasRef"
            @click="pickAt"
            @mousemove="updateLens"
            @mouseleave="hideLens"
          />
          <canvas
            v-show="lens.visible"
            ref="lensRef"
            class="magnifier"
            :style="{ left: `${lens.left}px`, top: `${lens.top}px` }"
          />
        </div>

        <div style="display: flex; flex-direction: column; gap: 10px">
          <div class="swatch" :style="pickedStyle" style="display: grid; place-items: center; font-family: var(--mono); font-size: 13px">
            {{ picked ? picked.hex : "点击图片取色" }}
          </div>

          <div class="color-code">
            <span class="label">HEX</span>
            <span style="flex: 1">{{ picked ? picked.hex : "—" }}</span>
            <button class="btn sm" :disabled="!picked" @click="copy(picked!.hex, 'hex', 'HEX')">
              {{ copiedKey === "hex" ? "已复制" : "复制" }}
            </button>
          </div>

          <div class="color-code">
            <span class="label">RGB</span>
            <span style="flex: 1">{{ rgbText }}</span>
            <button class="btn sm" :disabled="!picked" @click="copy(rgbText, 'rgb', 'RGB')">
              {{ copiedKey === "rgb" ? "已复制" : "复制" }}
            </button>
          </div>

          <div v-if="picked" class="hint">原图坐标：{{ picked.x }}, {{ picked.y }}</div>

          <div v-if="recent.length" class="field">
            <span class="field-label">最近取色</span>
            <div style="display: flex; gap: 6px; flex-wrap: wrap">
              <button
                v-for="item in recent"
                :key="item.hex"
                class="btn sm"
                style="padding: 0 6px; gap: 5px"
                @click="copy(item.hex, item.hex, 'HEX')"
              >
                <span
                  :style="{ background: item.hex }"
                  style="width: 12px; height: 12px; border-radius: 3px; border: 1px solid rgba(0,0,0,0.08)"
                />
                {{ item.hex }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="approx" class="note" style="margin-top: 12px">
        <AppIcon name="info" :size="15" />
        <div>图片像素超过 4000 万，已按比例降采样取样，取色结果为近似值（坐标仍按原图计算）。</div>
      </div>
      <div v-if="hasImage" class="hint" style="margin-top: 8px">
        文件体积 {{ fileSize ? formatBytes(fileSize) : "未知" }} · 路径：{{ filePath }}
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
  </div>
</template>
