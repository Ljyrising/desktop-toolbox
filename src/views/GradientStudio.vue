<script setup lang="ts">
import { computed, ref } from "vue";
import AppIcon from "../components/AppIcon.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusBanner from "../components/StatusBanner.vue";
import { copyText } from "../lib/clipboard";
import { normalizeError, type UiError } from "../lib/errors";
import { clamp } from "../lib/format";
import {
  addGradient,
  gradientNameExists,
  persistGradients,
  removeGradient,
  store,
} from "../lib/store";
import { pushToast } from "../lib/toast";
import type { GradientStop } from "../lib/types";

const PALETTE = ["#6366f1", "#8b5cf6", "#ec4899", "#f59e0b", "#10b981", "#0ea5e9"];

const stops = ref<GradientStop[]>([
  { color: "#6366f1", pos: 0 },
  { color: "#a855f7", pos: 100 },
]);
const angle = ref(135);
const nameInput = ref("");
const nameError = ref("");
const copied = ref(false);
const error = ref<UiError | null>(null);
const deletingId = ref("");
const saveError = ref("");

const sortedStops = computed(() =>
  [...stops.value].sort((a, b) => clamp(a.pos, 0, 100) - clamp(b.pos, 0, 100)),
);

const cssValue = computed(
  () =>
    `linear-gradient(${angle.value}deg, ${sortedStops.value
      .map((stop) => `${stop.color} ${clamp(stop.pos, 0, 100)}%`)
      .join(", ")})`,
);

function addStop(): void {
  if (stops.value.length >= 5) {
    pushToast("info", "最多 5 个色标", "已达到 v1 支持的上限");
    return;
  }
  const used = new Set(stops.value.map((stop) => stop.color));
  const color = PALETTE.find((item) => !used.has(item)) ?? PALETTE[stops.value.length % PALETTE.length];
  stops.value.push({ color, pos: 50 });
}

function removeStop(index: number): void {
  if (stops.value.length <= 2) {
    pushToast("info", "至少保留 2 个色标", "渐变需要两个端点颜色");
    return;
  }
  stops.value.splice(index, 1);
}

async function copyCss(): Promise<void> {
  const ok = await copyText(cssValue.value);
  if (!ok) {
    pushToast("error", "复制失败", "系统剪贴板不可用，请手动选中复制");
    return;
  }
  copied.value = true;
  window.setTimeout(() => (copied.value = false), 1500);
  pushToast("success", "已复制 CSS", "可直接粘贴到样式表中");
}

async function saveScheme(): Promise<void> {
  nameError.value = "";
  saveError.value = "";
  const name = nameInput.value.trim();
  if (!name) {
    nameError.value = "方案名称不能为空";
    return;
  }
  if (name.length > 30) {
    nameError.value = "方案名称不能超过 30 个字符";
    return;
  }
  if (gradientNameExists(name)) {
    nameError.value = "已存在同名方案，请换一个名称";
    return;
  }

  addGradient({
    name,
    angle: angle.value,
    stops: sortedStops.value.map((stop) => ({ ...stop, pos: clamp(stop.pos, 0, 100) })),
  });
  const res = await persistGradients();
  if (!res.ok) {
    saveError.value = "方案已加入列表，但写入本地文件失败，重启后可能丢失。";
    pushToast("warn", "保存到本地失败", "请检查磁盘空间或应用数据目录权限");
  } else {
    pushToast("success", "方案已保存", name);
  }
  nameInput.value = "";
}

function loadScheme(id: string): void {
  const scheme = store.gradients.find((item) => item.id === id);
  if (!scheme) return;
  stops.value = scheme.stops.map((stop) => ({ ...stop }));
  angle.value = scheme.angle;
  nameInput.value = "";
  nameError.value = "";
  pushToast("info", "已载入配色方案", scheme.name);
}

async function deleteScheme(id: string): Promise<void> {
  removeGradient(id);
  deletingId.value = "";
  const res = await persistGradients();
  if (!res.ok) {
    error.value = normalizeError({ code: "STORE_WRITE_FAIL", message: "删除后写入本地文件失败" });
  } else {
    pushToast("success", "已删除方案", "");
  }
}

function previewStyle(items: GradientStop[], deg: number): Record<string, string> {
  const list = [...items]
    .sort((a, b) => a.pos - b.pos)
    .map((stop) => `${stop.color} ${clamp(stop.pos, 0, 100)}%`)
    .join(", ");
  return { background: `linear-gradient(${deg}deg, ${list})` };
}
</script>

<template>
  <div class="page">
    <PageHeader title="渐变配色生成器" desc="2–5 个色标自由组合，实时预览并复制可直接使用的 CSS。" />

    <div class="card">
      <div class="card-head">
        <h2>实时预览</h2>
        <span class="badge">{{ stops.length }} 个色标</span>
        <span class="badge accent">{{ angle }}°</span>
        <span class="spacer" />
        <button class="btn sm" @click="addStop">
          <AppIcon name="plus" :size="13" />
          添加色标
        </button>
      </div>

      <div class="gradient-preview" :style="{ background: cssValue }" />

      <div class="grid-2" style="margin-top: 14px">
        <div class="field">
          <span class="field-label">渐变角度：{{ angle }}°</span>
          <input v-model.number="angle" class="range-input" type="range" min="0" max="360" step="1" />
        </div>
        <div class="field">
          <span class="field-label">CSS 代码</span>
          <div class="code-block">{{ cssValue }}</div>
          <button class="btn sm" style="align-self: flex-start" @click="copyCss">
            <AppIcon name="copy" :size="13" />
            {{ copied ? "已复制" : "复制 CSS" }}
          </button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>色标</h2>
        <span class="spacer" />
        <span class="hint">位置 0–100，可拖动数值调整顺序</span>
      </div>

      <div class="gradient-stops">
        <div v-for="(stop, index) in stops" :key="index" class="stop-row">
          <input v-model="stop.color" class="stop-color" type="color" />
          <input v-model.number="stop.pos" class="range-input" type="range" min="0" max="100" />
          <input v-model.number="stop.pos" class="input mono" type="number" min="0" max="100" />
          <button class="btn ghost icon" :disabled="stops.length <= 2" title="删除色标" @click="removeStop(index)">
            <AppIcon name="trash" :size="14" />
          </button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>保存配色方案</h2>
      </div>
      <div class="row">
        <input v-model="nameInput" class="input" placeholder="输入方案名称，例如「品牌主色」" style="max-width: 300px" />
        <button class="btn primary" @click="saveScheme">保存到本地</button>
        <span v-if="nameError" class="badge err">{{ nameError }}</span>
      </div>
      <div v-if="saveError" class="banner warn" style="margin-top: 10px">
        <AppIcon name="info" :size="15" />
        <div class="banner-body">{{ saveError }}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>已保存方案</h2>
        <span class="badge">{{ store.gradients.length }}</span>
      </div>

      <div v-if="store.gradients.length === 0" class="empty">
        <AppIcon name="gradient" :size="24" :stroke-width="1.4" />
        <div>还没有保存任何方案</div>
        <div class="drop-hint">调整好渐变后输入名称并保存</div>
      </div>

      <div v-else class="scheme-list">
        <div v-for="scheme in store.gradients" :key="scheme.id" class="scheme-card">
          <div class="scheme-thumb" :style="previewStyle(scheme.stops, scheme.angle)" />
          <div class="scheme-body">
            <span class="scheme-name" :title="scheme.name">{{ scheme.name }}</span>
            <template v-if="deletingId === scheme.id">
              <button class="btn sm danger" @click="deleteScheme(scheme.id)">确认</button>
              <button class="btn sm ghost" @click="deletingId = ''">取消</button>
            </template>
            <template v-else>
              <button class="btn sm" @click="loadScheme(scheme.id)">载入</button>
              <button class="btn sm ghost" @click="deletingId = scheme.id">删除</button>
            </template>
          </div>
        </div>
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
