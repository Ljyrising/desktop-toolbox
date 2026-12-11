<script setup lang="ts">
import { ref } from "vue";
import AppIcon from "../components/AppIcon.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusBanner from "../components/StatusBanner.vue";
import { revealPath } from "../lib/bridge";
import { normalizeError, type UiError } from "../lib/errors";
import { formatTime } from "../lib/format";
import { clearHistory, store } from "../lib/store";
import { pushToast } from "../lib/toast";

const confirming = ref(false);
const busy = ref(false);
const error = ref<UiError | null>(null);

async function doClear(): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    const res = await clearHistory();
    if (!res.ok) {
      error.value = normalizeError(res.error);
      pushToast("warn", "记录已清空，但写入文件失败", "重启后可能恢复旧记录");
    } else {
      pushToast("success", "已清空转换记录", "");
    }
    confirming.value = false;
  } finally {
    busy.value = false;
  }
}

async function openRecordFolder(path: string): Promise<void> {
  if (!path || path === "—") return;
  try {
    await revealPath(path);
  } catch (e) {
    pushToast("warn", "无法打开所在位置", normalizeError(e).what);
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="转换记录" desc="保留最近 10 条操作记录，用于回溯输出位置与失败原因。">
      <template #actions>
        <template v-if="confirming">
          <span class="hint" style="align-self: center">确认清空全部记录？</span>
          <button class="btn danger" :disabled="busy" @click="doClear">确认清空</button>
          <button class="btn ghost" @click="confirming = false">取消</button>
        </template>
        <button v-else class="btn" :disabled="store.history.length === 0" @click="confirming = true">
          <AppIcon name="trash" :size="14" />
          清空记录
        </button>
      </template>
    </PageHeader>

    <div v-if="store.warning" class="banner warn">
      <AppIcon name="info" :size="15" />
      <div class="banner-body">{{ store.warning }}</div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>最近记录</h2>
        <span class="badge">{{ store.history.length }} / 10</span>
        <span class="spacer" />
        <span class="hint">记录保存在本地 JSON 文件，不会上传</span>
      </div>

      <div v-if="store.history.length === 0" class="empty">
        <AppIcon name="history" :size="26" :stroke-width="1.4" />
        <div>暂无操作记录</div>
        <div class="drop-hint">完成一次合并、拆分、转换后会自动记录</div>
      </div>

      <div v-else style="overflow-x: auto">
        <table class="record-table">
          <thead>
            <tr>
              <th style="width: 138px">时间</th>
              <th style="width: 104px">操作</th>
              <th>源文件</th>
              <th>输出</th>
              <th style="width: 66px">状态</th>
              <th style="width: 168px">说明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="record in store.history" :key="record.id">
              <td class="nowrap">{{ formatTime(record.timestamp) }}</td>
              <td>{{ record.type }}</td>
              <td>
                <div class="truncate" :title="record.source">{{ record.source }}</div>
              </td>
              <td>
                <div class="truncate" :title="record.output">{{ record.output }}</div>
                <button
                  v-if="record.output && record.output !== '—'"
                  class="btn ghost sm"
                  style="margin-top: 2px; padding: 0 4px"
                  @click="openRecordFolder(record.output)"
                >
                  打开位置
                </button>
              </td>
              <td>
                <span class="badge" :class="record.status === 'success' ? 'ok' : 'err'">
                  {{ record.status === "success" ? "成功" : "失败" }}
                </span>
              </td>
              <td>{{ record.message }}</td>
            </tr>
          </tbody>
        </table>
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
