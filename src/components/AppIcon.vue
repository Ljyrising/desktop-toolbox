<script setup lang="ts">
import { computed } from "vue";

const props = withDefaults(
  defineProps<{
    name: string;
    size?: number;
    strokeWidth?: number;
  }>(),
  { size: 18, strokeWidth: 1.7 },
);

const ICONS: Record<string, string> = {
  merge:
    '<path d="M7 4h7l4 4v12H7z"/><path d="M14 4v4h4"/><path d="M4 8v12h3"/>',
  split:
    '<path d="M5 4h6l3 3v13H5z"/><path d="M11 4v3h3"/><path d="M17 9h3v11h-6"/>',
  text: '<path d="M6 4h9l3 3v13H6z"/><path d="M9 11h6M9 14h6M9 17h4"/>',
  docx: '<path d="M6 4h8l4 4v12H6z"/><path d="M14 4v4h4"/><path d="M9 12l1 5 1-3 1 3 1-5"/>',
  picker:
    '<path d="M15 4l5 5-3 3-5-5z"/><path d="M12 7l-7 7v4h4l7-7"/><circle cx="10.5" cy="13.5" r="1.2"/>',
  compress:
    '<path d="M4 9V5h4M20 15v4h-4"/><path d="M4 15v4h4M20 9V5h-4"/><path d="M9 12h6"/>',
  convert:
    '<path d="M4 8h12l-3-3"/><path d="M20 16H8l3 3"/>',
  gradient:
    '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 16l16-8M4 20l16-8"/>',
  history:
    '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M4.2 7.5l1.7 1M18.1 15.5l1.7 1M4.2 16.5l1.7-1M18.1 8.5l1.7-1"/>',
  toolbox:
    '<path d="M4 9h16v10H4z"/><path d="M9 9V6h6v3"/><path d="M10 13h4"/>',
  up: '<path d="M12 19V6M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v13M6 13l6 6 6-6"/>',
  trash: '<path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/>',
  plus: '<path d="M12 6v12M6 12h12"/>',
  folder: '<path d="M4 7h6l2 2h8v10H4z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5H6v9"/>',
  check: '<path d="M5 13l4 4L19 7"/>',
  info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8h.01"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  file: '<path d="M7 4h7l4 4v12H7z"/><path d="M14 4v4h4"/>',
  image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M5 17l4-4 3 3 3-2 4 3"/>',
};

const markup = computed(() => ICONS[props.name] ?? ICONS.file);
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    v-html="markup"
  />
</template>
