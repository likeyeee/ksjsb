<template>
  <view class="console-page">
    <!-- 实时收益仪表盘 -->
    <view class="dash-card">
      <view class="dash-grid">
        <view class="dash-cell">
          <text class="d-val status-txt" :class="{ active: logStore.running }">
            {{ logStore.running ? '执行中' : '空闲' }}
          </text>
          <text class="d-lbl">引擎状态</text>
        </view>
        <view class="dash-cell">
          <text class="d-val">{{ logStore.stats.finishedAccounts }}/{{ logStore.stats.totalAccounts }}</text>
          <text class="d-lbl">账号进度</text>
        </view>
        <view class="dash-cell">
          <text class="d-val gold">+{{ logStore.stats.totalCoins }}</text>
          <text class="d-lbl">本轮金币</text>
        </view>
        <view class="dash-cell">
          <text class="d-val cash">¥{{ logStore.stats.estimatedCash }}</text>
          <text class="d-lbl">折合现金</text>
        </view>
      </view>

      <view class="ctrl-row">
        <button
          v-if="!logStore.running"
          class="btn-primary ctrl-main"
          @click="handleStartAll"
        >
          🚀 立即启动全量任务
        </button>
        <button
          v-else
          class="btn-stop ctrl-main"
          @click="handleStop"
        >
          ⏹️ 安全停止当前任务
        </button>
        <button class="btn-secondary ctrl-sub" @click="copyAllLogs">复制</button>
        <button class="btn-secondary ctrl-sub" @click="handleClear">清空</button>
      </view>
    </view>

    <!-- 日志级别筛选与自动滚动开关 -->
    <view class="filter-bar">
      <view class="level-pills">
        <text
          v-for="lv in levels"
          :key="lv.key"
          class="lv-pill"
          :class="{ active: activeLevel === lv.key }"
          @click="activeLevel = lv.key"
        >
          {{ lv.name }}
        </text>
      </view>
      <view class="scroll-toggle" @click="autoScroll = !autoScroll">
        <text :class="autoScroll ? 'on' : 'off'">
          {{ autoScroll ? '● 自动滚屏' : '○ 锁定视图' }}
        </text>
      </view>
    </view>

    <!-- 终端黑底实时滚动日志窗口 -->
    <scroll-view
      scroll-y
      class="terminal-window"
      :scroll-into-view="scrollTargetId"
      :scroll-with-animation="false"
    >
      <view v-if="filteredLogs.length === 0" class="term-empty">
        <text>[系统就绪] 等待任务启动，原脚本所有 console.log 将实时重定向至此...</text>
      </view>

      <view
        v-for="item in filteredLogs"
        :id="`log_${item.id}`"
        :key="item.id"
        class="log-line"
        :class="`lv-${item.level}`"
      >
        <text class="log-time">[{{ item.time }}]</text>
        <text class="log-msg" selectable>{{ item.text }}</text>
      </view>

      <view id="terminal_bottom_anchor" style="height: 24rpx"></view>
    </scroll-view>
  </view>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import {
  logStore,
  clearLogs,
  exportLogsText
} from '../../utils/logger.js';
import {
  runAllAccountsTask,
  requestStopAllTasks
} from '../../engine/ksEngine.js';

const levels = [
  { key: 'all', name: '全部' },
  { key: 'success', name: '收益/成功' },
  { key: 'warn', name: '冷却/提示' },
  { key: 'error', name: '报错/风控' }
];

const activeLevel = ref('all');
const autoScroll = ref(true);
const scrollTargetId = ref('');

const filteredLogs = computed(() => {
  if (activeLevel.value === 'all') return logStore.logs;
  return logStore.logs.filter((l) => l.level === activeLevel.value);
});

watch(
  () => logStore.logs.length,
  async () => {
    if (!autoScroll.value) return;
    await nextTick();
    const list = filteredLogs.value;
    if (list.length > 0) {
      scrollTargetId.value = `log_${list[list.length - 1].id}`;
    }
  }
);

function handleStartAll() {
  runAllAccountsTask({ triggerSource: 'manual' });
}

function handleStop() {
  requestStopAllTasks();
}

function handleClear() {
  clearLogs();
}

function copyAllLogs() {
  const txt = exportLogsText();
  if (!txt) {
    uni.showToast({ title: '当前暂无日志', icon: 'none' });
    return;
  }
  uni.setClipboardData({
    data: txt,
    success() {
      uni.showToast({ title: '运行日志已复制', icon: 'success' });
    }
  });
}
</script>

<style scoped>
.console-page {
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--window-bottom, 0px));
  padding: 20rpx;
}

.dash-card {
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 20rpx;
  padding: 22rpx;
  margin-bottom: 16rpx;
}

.dash-grid {
  display: flex;
  justify-content: space-between;
  margin-bottom: 20rpx;
}
.dash-cell {
  flex: 1;
  text-align: center;
}
.d-val {
  display: block;
  font-size: 30rpx;
  font-weight: 700;
  color: #f1f5f9;
}
.d-val.status-txt.active {
  color: #4ade80;
}
.d-val.gold {
  color: #fbbf24;
}
.d-val.cash {
  color: #4ade80;
}
.d-lbl {
  font-size: 21rpx;
  color: #94a3b8;
}

.ctrl-row {
  display: flex;
  gap: 14rpx;
}
.ctrl-main {
  flex: 1;
  height: 74rpx;
  line-height: 74rpx;
  font-size: 27rpx;
}
.btn-stop {
  background: linear-gradient(135deg, #ef4444 0%, #b91c1c 100%);
  color: #ffffff;
  border: none;
  border-radius: 14rpx;
  font-weight: 600;
}
.ctrl-sub {
  width: 120rpx;
  height: 74rpx;
  line-height: 74rpx;
  padding: 0;
  font-size: 24rpx;
}

.filter-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14rpx;
}
.level-pills {
  display: flex;
  gap: 10rpx;
}
.lv-pill {
  padding: 6rpx 18rpx;
  border-radius: 999rpx;
  font-size: 22rpx;
  background: #1e293b;
  color: #94a3b8;
  border: 1px solid #334155;
}
.lv-pill.active {
  background: #ff6a00;
  color: #ffffff;
  border-color: #ff6a00;
}
.scroll-toggle {
  font-size: 22rpx;
}
.scroll-toggle .on {
  color: #4ade80;
}
.scroll-toggle .off {
  color: #94a3b8;
}

.terminal-window {
  flex: 1;
  min-height: 400rpx;
  background: #090d16;
  border: 1px solid #1e293b;
  border-radius: 18rpx;
  padding: 20rpx;
  font-family: 'JetBrains Mono', Consolas, Monaco, monospace;
}

.term-empty {
  color: #64748b;
  font-size: 24rpx;
  padding: 30rpx 10rpx;
}

.log-line {
  margin-bottom: 8rpx;
  line-height: 1.5;
  word-break: break-all;
  font-size: 23rpx;
}
.log-time {
  color: #64748b;
  margin-right: 10rpx;
}
.lv-info .log-msg {
  color: #cbd5e1;
}
.lv-success .log-msg {
  color: #4ade80;
  font-weight: 500;
}
.lv-warn .log-msg {
  color: #fbbf24;
}
.lv-error .log-msg {
  color: #f87171;
}
</style>
