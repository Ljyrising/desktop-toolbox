<script setup lang="ts">
withDefaults(
  defineProps<{
    tone: "info" | "success" | "warn" | "error";
    title: string;
    lines?: [string, string][];
    detail?: string;
  }>(),
  { lines: () => [], detail: "" },
);
</script>

<template>
  <div class="banner" :class="tone" role="status">
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      style="margin-top: 2px; flex: none"
    >
      <template v-if="tone === 'success'">
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12.5l2.5 2.5L16 9.5" />
      </template>
      <template v-else-if="tone === 'info'">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </template>
      <template v-else>
        <path d="M12 4l9 16H3z" />
        <path d="M12 10v4M12 17h.01" />
      </template>
    </svg>
    <div class="banner-body">
      <div class="banner-title">{{ title }}</div>
      <div v-for="line in lines" :key="line[0]" class="banner-line">
        <b>{{ line[0] }}</b><span>{{ line[1] }}</span>
      </div>
      <slot />
      <div v-if="detail" class="banner-detail">{{ detail }}</div>
    </div>
  </div>
</template>
