<script setup lang="ts">
import { useToasts } from "../lib/toast";

const { toasts, dismissToast } = useToasts();
</script>

<template>
  <div class="toast-host">
    <div v-for="item in toasts" :key="item.id" class="toast" :class="item.kind">
      <span class="dot" />
      <div style="flex: 1; min-width: 0">
        <div style="font-weight: 550">{{ item.title }}</div>
        <div v-if="item.text" class="toast-text">{{ item.text }}</div>
      </div>
      <button class="btn ghost icon sm" style="height: 20px; width: 20px" @click="dismissToast(item.id)">
        ×
      </button>
    </div>
  </div>
</template>
