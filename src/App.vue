<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import AppIcon from "./components/AppIcon.vue";
import ToastHost from "./components/ToastHost.vue";
import { initStore, store } from "./lib/store";
import { isTauriRuntime } from "./lib/bridge";
import { pushToast } from "./lib/toast";

import DocMerge from "./views/DocMerge.vue";
import DocSplit from "./views/DocSplit.vue";
import DocExtract from "./views/DocExtract.vue";
import DocxToPdf from "./views/DocxToPdf.vue";
import PicPicker from "./views/PicPicker.vue";
import PicCompress from "./views/PicCompress.vue";
import PicConvert from "./views/PicConvert.vue";
import GradientStudio from "./views/GradientStudio.vue";
import RecordsPage from "./views/RecordsPage.vue";
import SettingsPage from "./views/SettingsPage.vue";

interface NavItem {
  id: string;
  label: string;
  icon: string;
  component: unknown;
  title: string;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV: NavGroup[] = [
  {
    label: "文档",
    items: [
      { id: "pdf-merge", label: "PDF 合并", icon: "merge", component: DocMerge, title: "PDF 合并" },
      { id: "pdf-split", label: "PDF 拆分", icon: "split", component: DocSplit, title: "PDF 拆分" },
      { id: "pdf-text", label: "提取文字", icon: "text", component: DocExtract, title: "PDF 提取文字" },
      { id: "docx-pdf", label: "docx 转 PDF", icon: "docx", component: DocxToPdf, title: "docx 转 PDF" },
    ],
  },
  {
    label: "图片",
    items: [
      { id: "pic-picker", label: "图片取色器", icon: "picker", component: PicPicker, title: "图片取色器" },
      { id: "pic-compress", label: "图片压缩", icon: "compress", component: PicCompress, title: "图片压缩" },
      { id: "pic-convert", label: "格式转换", icon: "convert", component: PicConvert, title: "图片格式转换" },
      { id: "gradient", label: "渐变配色", icon: "gradient", component: GradientStudio, title: "渐变配色生成器" },
    ],
  },
  {
    label: "其他",
    items: [
      { id: "records", label: "转换记录", icon: "history", component: RecordsPage, title: "转换记录" },
      { id: "settings", label: "设置", icon: "settings", component: SettingsPage, title: "设置" },
    ],
  },
];

const allItems = NAV.flatMap((group) => group.items);
const currentId = ref("pdf-merge");
const current = computed(() => allItems.find((item) => item.id === currentId.value) ?? allItems[0]);
const currentComponent = computed(() => current.value.component);

function selectPage(id: string): void {
  currentId.value = id;
}

onMounted(async () => {
  try {
    await initStore();
  } catch (error) {
    pushToast("warn", "本地设置读取失败", "已使用默认设置，功能可正常使用");
    void error;
  }
  if (!isTauriRuntime) {
    pushToast("info", "浏览器预览模式", "界面可浏览，文件读写需在桌面端运行");
  }
});
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-mark">
          <AppIcon name="toolbox" :size="20" :stroke-width="1.8" />
        </div>
        <div>
          <div class="brand-name">桌面工具箱</div>
          <div class="brand-sub">v1 · 离线可用</div>
        </div>
      </div>

      <nav v-for="group in NAV" :key="group.label" class="nav-group">
        <div class="nav-group-label">{{ group.label }}</div>
        <button
          v-for="item in group.items"
          :key="item.id"
          class="nav-item"
          :class="{ active: item.id === currentId }"
          type="button"
          @click="selectPage(item.id)"
        >
          <AppIcon :name="item.icon" :size="17" />
          <span>{{ item.label }}</span>
        </button>
      </nav>

      <div class="sidebar-footer">
        全部处理在本机完成<br />
        文件不会上传网络
      </div>
    </aside>

    <div class="main">
      <header class="topbar">
        <span class="topbar-title">{{ current.title }}</span>
        <span class="topbar-spacer" />
        <span class="chip plain" :title="store.settings.outputDir || store.systemDefaultDir">
          输出目录：{{ store.settings.outputDir || store.systemDefaultDir || "读取中…" }}
        </span>
        <span class="chip">
          <AppIcon name="check" :size="13" :stroke-width="2.2" />
          本机处理
        </span>
      </header>

      <div class="content">
        <KeepAlive>
          <component :is="currentComponent" />
        </KeepAlive>
      </div>
    </div>

    <ToastHost />
  </div>
</template>
