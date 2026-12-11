<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import AppIcon from "../components/AppIcon.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusBanner from "../components/StatusBanner.vue";
import { pickDirectory, revealPath, storeLocation } from "../lib/bridge";
import { normalizeError, type UiError } from "../lib/errors";
import { effectiveOutputDir, setOutputDir, store } from "../lib/store";
import { pushToast } from "../lib/toast";

const choosing = ref(false);
const error = ref<UiError | null>(null);
const dataDir = ref("");
const feedback = ref("");

const effective = computed(() => effectiveOutputDir());
const isCustom = computed(() => Boolean(store.settings.outputDir));

onMounted(async () => {
  try {
    dataDir.value = await storeLocation();
  } catch (e) {
    void e;
  }
});

async function chooseDir(): Promise<void> {
  error.value = null;
  feedback.value = "";
  choosing.value = true;
  try {
    const dir = await pickDirectory("选择默认输出目录", effective.value || undefined);
    if (!dir) return;
    const res = await setOutputDir(dir);
    if (!res.ok) {
      error.value = normalizeError(res.error);
      pushToast("warn", "目录已生效，但保存设置失败", "下次启动可能需要重新设置");
    } else {
      feedback.value = "默认输出目录已更新并保存";
      pushToast("success", "已更新输出目录", dir);
    }
  } catch (e) {
    error.value = normalizeError(e);
  } finally {
    choosing.value = false;
  }
}

async function resetDir(): Promise<void> {
  error.value = null;
  feedback.value = "";
  const res = await setOutputDir(null);
  if (!res.ok) {
    error.value = normalizeError(res.error);
    return;
  }
  feedback.value = "已恢复为系统默认目录";
  pushToast("success", "已恢复默认", store.systemDefaultDir);
}

async function openDataDir(): Promise<void> {
  if (!dataDir.value) return;
  try {
    await revealPath(dataDir.value);
  } catch (e) {
    pushToast("warn", "无法打开数据目录", normalizeError(e).what);
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="设置" desc="输出路径与本地数据的存放位置，修改后立即生效。" />

    <div class="card">
      <div class="card-head">
        <h2>输出文件默认保存路径</h2>
        <span class="badge" :class="isCustom ? 'accent' : ''">{{ isCustom ? "自定义" : "系统默认" }}</span>
      </div>
      <p class="card-desc" style="margin-bottom: 10px">
        合并、拆分、提取与转换时，保存对话框会默认定位到该目录。
      </p>

      <div class="field" style="margin-bottom: 12px">
        <span class="field-label">当前生效路径</span>
        <div class="result-path">{{ effective || "读取中…" }}</div>
      </div>

      <div class="grid-2">
        <div class="field">
          <span class="field-label">系统默认目录</span>
          <div class="hint" style="padding-top: 6px; word-break: break-all">
            {{ store.systemDefaultDir || "（未获取到）" }}
            <div style="margin-top: 2px">优先使用「下载」目录，其次「文档」目录。</div>
          </div>
        </div>
        <div class="field">
          <span class="field-label">说明</span>
          <div class="hint" style="padding-top: 6px">
            未自定义时使用系统默认目录；选择后写入本地 settings.json，重启后依然生效。
          </div>
        </div>
      </div>

      <div class="btn-row" style="margin-top: 14px">
        <button class="btn primary" :disabled="choosing" @click="chooseDir">
          <span v-if="choosing" class="spinner" />
          选择目录
        </button>
        <button class="btn" :disabled="!isCustom || choosing" @click="resetDir">恢复默认</button>
        <span v-if="feedback" class="badge ok">{{ feedback }}</span>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>本地数据</h2>
      </div>
      <div class="grid-2">
        <div class="field">
          <span class="field-label">数据目录</span>
          <div class="result-path">{{ dataDir || "读取中…" }}</div>
          <button class="btn sm" style="align-self: flex-start; margin-top: 6px" @click="openDataDir">
            <AppIcon name="folder" :size="13" />
            打开数据目录
          </button>
        </div>
        <div class="field">
          <span class="field-label">存储内容</span>
          <div class="hint" style="padding-top: 6px">
            store/settings.json（输出路径）<br />
            store/history.json（最近 10 条记录）<br />
            store/gradients.json（已保存配色方案）<br />
            均为明文 JSON，可直接备份或删除。
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>关于</h2>
      </div>
      <div class="grid-2">
        <div class="field">
          <span class="field-label">版本</span>
          <div class="hint" style="padding-top: 6px">桌面工具箱 v1.0.0（Tauri 2 + Vue 3 + TypeScript）</div>
        </div>
        <div class="field">
          <span class="field-label">隐私</span>
          <div class="hint" style="padding-top: 6px">
            应用不发起任何网络请求，不加载远程资源；仅在你主动选择文件时访问本地磁盘。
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
