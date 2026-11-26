<template>
  <view class="settings-page">
    <!-- 1. 每日定时任务与安卓防休眠保活向导 -->
    <view class="card">
      <view class="sec-header">
        <text class="sec-title">⏰ 每日定时任务 &amp; 后台防杀保活</text>
      </view>

      <view class="setting-row">
        <view>
          <text class="s-name">启用每日自动定时运行</text>
          <text class="s-desc">下次计划: {{ schedulerState.nextRunText }}</text>
        </view>
        <switch
          :checked="form.scheduleEnabled"
          color="#ff6a00"
          @change="(e) => onScheduleToggle(e.detail.value)"
        />
      </view>

      <view class="setting-row">
        <text class="s-name">每日定时触发时间</text>
        <picker mode="time" :value="form.scheduleTime" @change="onTimePicked">
          <view class="time-Badge">{{ form.scheduleTime }} ▾</view>
        </picker>
      </view>

      <view class="setting-row">
        <view>
          <text class="s-name">锁屏 CPU / Wi-Fi 唤醒锁 (WakeLock)</text>
          <text class="s-desc">开启常驻通知与底层硬件唤醒锁，防止息屏断网或杀定时器</text>
        </view>
        <switch
          :checked="form.keepWakeLock"
          color="#ff6a00"
          @change="(e) => onWakeLockToggle(e.detail.value)"
        />
      </view>

      <view class="keepalive-guide">
        <view class="ka-status-row">
          <text class="ka-title">🛡️ 安卓系统省电白名单状态：</text>
          <text :class="batteryWhiteListed ? 'ka-ok' : 'ka-warn'">
            {{ batteryWhiteListed ? '已豁免电池优化' : '未加入白名单（易被杀后台）' }}
          </text>
        </view>
        <text class="ka-tips">
          安卓各厂商系统（MIUI/HyperOS、ColorOS、OriginOS、鸿蒙）默认会在锁屏 5~15 分钟后冻结后台定时器。请务必点击下方按钮授权「无限制/忽略电池优化」，并在多任务界面给本 App 加上「小锁」！
        </text>
        <view class="ka-btns">
          <button class="ka-btn primary" @click="handleIgnoreBattery">⚡ 一键加入电池白名单</button>
          <button class="ka-btn" @click="handleOpenAppSettings">⚙️ 系统自启动/后台设置</button>
        </view>
      </view>
    </view>

    <!-- 2. 任务模块勾选（对应原青龙变量 kstask / ksdailytask） -->
    <view class="card">
      <view class="sec-header">
        <text class="sec-title">🎯 执行任务模块配置</text>
      </view>

      <text class="sub-label">激励广告任务 (kstask)</text>
      <checkbox-group class="chk-grid" @change="onAdTasksChange">
        <label v-for="t in adTaskOptions" :key="t.value" class="chk-item">
          <checkbox :value="t.value" :checked="form.kstask.includes(t.value)" color="#ff6a00" />
          <text>{{ t.label }}</text>
        </label>
      </checkbox-group>

      <text class="sub-label" style="margin-top: 22rpx">日常签到宝箱任务 (ksdailytask)</text>
      <checkbox-group class="chk-grid" @change="onDailyTasksChange">
        <label v-for="d in dailyTaskOptions" :key="d.value" class="chk-item">
          <checkbox :value="d.value" :checked="form.ksdailytask.includes(d.value)" color="#ff6a00" />
          <text>{{ d.label }}</text>
        </label>
      </checkbox-group>
    </view>

    <!-- 3. 次数、上限与风控开关（对应原青龙全部数值/布尔变量） -->
    <view class="card">
      <view class="sec-header">
        <text class="sec-title">⚙️ 详细运行参数 (1:1 映射原脚本变量)</text>
      </view>

      <view class="input-row">
        <text class="i-label">📺 看广告次数 (ksmaxtask_look)</text>
        <input v-model.number="form.ksmaxtask_look" type="number" class="i-box" />
      </view>

      <view class="input-row">
        <text class="i-label">🔍 搜索广告次数 (ksmaxtask_search)</text>
        <input v-model.number="form.ksmaxtask_search" type="number" class="i-box" />
      </view>

      <view class="input-row">
        <text class="i-label">🍚 饭补广告次数 (ksmaxtask_food)</text>
        <input v-model.number="form.ksmaxtask_food" type="number" class="i-box" />
      </view>

      <view class="input-row">
        <text class="i-label">📦 宝箱广告次数 (ksmaxtask_box)</text>
        <input v-model.number="form.ksmaxtask_box" type="number" class="i-box" />
      </view>

      <view class="input-row">
        <text class="i-label">💰 单号最大金币上限 (ksmaxreward)</text>
        <input v-model.number="form.ksmaxreward" type="number" class="i-box wide" />
      </view>

      <view class="input-row">
        <text class="i-label">👥 多账号并发数 (ksTaskNum)</text>
        <input v-model.number="form.ksTaskNum" type="number" class="i-box" />
      </view>

      <view class="block-row">
        <text class="i-label">🔤 搜索广告关键词 (kssearch，英文逗号分隔)</text>
        <input
          v-model="form.kssearch"
          class="i-full"
          placeholder="短剧,好货,百度极速版"
        />
      </view>

      <view class="block-row">
        <text class="i-label">🔗 自定义签名服务地址 (选填，留空自动使用云端候选池)</text>
        <input
          v-model="form.customSignApiUrl"
          class="i-full"
          placeholder="如 http://192.168.1.100:9999"
        />
      </view>

      <view class="setting-row">
        <view>
          <text class="s-name">⚡ 跳过直播间广告 (ksispasslive)</text>
          <text class="s-desc">默认开启，遇到直播流广告自动跳过</text>
        </view>
        <switch
          :checked="form.ksispasslive"
          color="#ff6a00"
          @change="(e) => (form.ksispasslive = e.detail.value)"
        />
      </view>

      <view class="setting-row">
        <view>
          <text class="s-name">🔄 开启追加广告模式 (ksisadadd)</text>
          <text class="s-desc">触发弹窗二段追加奖励，显著提升单次收益</text>
        </view>
        <switch
          :checked="form.ksisadadd"
          color="#ff6a00"
          @change="(e) => (form.ksisadadd = e.detail.value)"
        />
      </view>

      <view class="setting-row">
        <view>
          <text class="s-name">🔧 开启额外任务奖励 (ksextratask)</text>
          <text class="s-desc">自动上报 taskType=3 叠加奖励，若频繁提示已领完可关闭</text>
        </view>
        <switch
          :checked="form.ksextratask"
          color="#ff6a00"
          @change="(e) => (form.ksextratask = e.detail.value)"
        />
      </view>

      <view class="setting-row">
        <view>
          <text class="s-name">🚨 强制无视小额风控继续刷 (ksnoDelay)</text>
          <text class="s-desc">关闭时遇到 1/10 金币自动停刷防黑号；谨慎开启</text>
        </view>
        <switch
          :checked="form.ksnoDelay"
          color="#ef4444"
          @change="(e) => (form.ksnoDelay = e.detail.value)"
        />
      </view>

      <view class="save-bar">
        <button class="btn-secondary reset-btn" @click="resetToDefaults">恢复默认</button>
        <button class="btn-primary save-btn" @click="saveAllParams">💾 保存全部参数配置</button>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import {
  DEFAULT_SETTINGS,
  getSettings,
  saveSettings
} from '../../utils/storage.js';
import {
  schedulerState,
  updateScheduleConfig,
  computeNextRunDesc
} from '../../utils/scheduler.js';
import {
  acquireWakeLock,
  releaseWakeLock,
  isIgnoringBatteryOptimizations,
  requestIgnoreBatteryOptimizations,
  openAppDetailSettings
} from '../../utils/keepAlive.js';

const adTaskOptions = [
  { value: 'look', label: '📺 看广告 (look)' },
  { value: 'food', label: '🍚 饭补广 (food)' },
  { value: 'box', label: '📦 宝箱广 (box)' },
  { value: 'search', label: '🔍 搜索广 (search)' }
];

const dailyTaskOptions = [
  { value: 'signin', label: '📅 每日签到 (signin)' },
  { value: 'box', label: '🎁 开宝箱 (box)' },
  { value: 'huge', label: '🏆 打卡挑战 (huge)' }
];

const form = ref({ ...DEFAULT_SETTINGS });
const batteryWhiteListed = ref(true);

onShow(() => {
  form.value = getSettings();
  batteryWhiteListed.value = isIgnoringBatteryOptimizations();
  computeNextRunDesc();
});

function onScheduleToggle(val) {
  form.value.scheduleEnabled = val;
  updateScheduleConfig({
    enabled: val,
    time: form.value.scheduleTime
  });
  uni.showToast({
    title: val ? `已开启每日 ${form.value.scheduleTime} 定时执行` : '已关闭定时任务',
    icon: 'none'
  });
}

function onTimePicked(e) {
  form.value.scheduleTime = e.detail.value;
  updateScheduleConfig({
    enabled: form.value.scheduleEnabled,
    time: form.value.scheduleTime
  });
}

function onWakeLockToggle(val) {
  form.value.keepWakeLock = val;
  saveSettings({ keepWakeLock: val });
  if (val) {
    acquireWakeLock();
    uni.showToast({ title: '已激活防休眠唤醒锁', icon: 'none' });
  } else {
    releaseWakeLock();
    uni.showToast({ title: '已释放唤醒锁', icon: 'none' });
  }
}

function handleIgnoreBattery() {
  requestIgnoreBatteryOptimizations();
  setTimeout(() => {
    batteryWhiteListed.value = isIgnoringBatteryOptimizations();
  }, 1500);
}

function handleOpenAppSettings() {
  openAppDetailSettings();
}

function onAdTasksChange(e) {
  form.value.kstask = e.detail.value;
}

function onDailyTasksChange(e) {
  form.value.ksdailytask = e.detail.value;
}

function saveAllParams() {
  saveSettings({ ...form.value });
  updateScheduleConfig({
    enabled: form.value.scheduleEnabled,
    time: form.value.scheduleTime
  });
  uni.showToast({ title: '参数配置已保存', icon: 'success' });
}

function resetToDefaults() {
  form.value = { ...DEFAULT_SETTINGS };
  saveSettings(form.value);
  updateScheduleConfig({
    enabled: form.value.scheduleEnabled,
    time: form.value.scheduleTime
  });
  uni.showToast({ title: '已恢复默认参数', icon: 'none' });
}
</script>

<style scoped>
.settings-page {
  padding: 24rpx;
  padding-bottom: 60rpx;
}

.sec-header {
  margin-bottom: 20rpx;
  padding-bottom: 14rpx;
  border-bottom: 1px solid #334155;
}
.sec-title {
  font-size: 30rpx;
  font-weight: 700;
  color: #f8fafc;
}

.setting-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 18rpx 0;
  border-bottom: 1px solid rgba(51, 65, 85, 0.55);
}
.s-name {
  display: block;
  font-size: 27rpx;
  color: #f1f5f9;
}
.s-desc {
  display: block;
  font-size: 22rpx;
  color: #94a3b8;
  margin-top: 4rpx;
  max-width: 500rpx;
}

.time-Badge {
  background: #0f172a;
  border: 1px solid #ff6a00;
  color: #ff8c42;
  padding: 10rpx 26rpx;
  border-radius: 12rpx;
  font-size: 30rpx;
  font-weight: 700;
}

.keepalive-guide {
  margin-top: 22rpx;
  background: rgba(15, 23, 42, 0.7);
  border: 1px solid #334155;
  border-radius: 16rpx;
  padding: 22rpx;
}
.ka-status-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 10rpx;
}
.ka-title {
  font-size: 25rpx;
  font-weight: 600;
}
.ka-ok {
  font-size: 24rpx;
  color: #4ade80;
  font-weight: 600;
}
.ka-warn {
  font-size: 24rpx;
  color: #fbbf24;
  font-weight: 600;
}
.ka-tips {
  display: block;
  font-size: 22rpx;
  color: #94a3b8;
  line-height: 1.55;
  margin-bottom: 18rpx;
}
.ka-btns {
  display: flex;
  gap: 14rpx;
}
.ka-btn {
  flex: 1;
  background: #334155;
  color: #e2e8f0;
  font-size: 23rpx;
  border-radius: 12rpx;
  padding: 6rpx 0;
}
.ka-btn.primary {
  background: #0284c7;
  color: #ffffff;
  font-weight: 600;
}

.sub-label {
  display: block;
  font-size: 25rpx;
  color: #cbd5e1;
  margin-bottom: 14rpx;
}
.chk-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 16rpx;
}
.chk-item {
  width: calc(50% - 10rpx);
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 12rpx;
  padding: 14rpx 16rpx;
  display: flex;
  align-items: center;
  gap: 8rpx;
  font-size: 24rpx;
}

.input-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16rpx 0;
  border-bottom: 1px solid rgba(51, 65, 85, 0.5);
}
.i-label {
  font-size: 25rpx;
  color: #e2e8f0;
}
.i-box {
  width: 150rpx;
  height: 64rpx;
  background: #0f172a;
  border: 1px solid #475569;
  border-radius: 10rpx;
  text-align: center;
  color: #ff8c42;
  font-weight: 600;
  font-size: 27rpx;
}
.i-box.wide {
  width: 200rpx;
}

.block-row {
  padding: 18rpx 0;
  border-bottom: 1px solid rgba(51, 65, 85, 0.5);
}
.i-full {
  width: 100%;
  height: 70rpx;
  background: #0f172a;
  border: 1px solid #475569;
  border-radius: 10rpx;
  padding: 0 18rpx;
  margin-top: 12rpx;
  color: #f8fafc;
  font-size: 25rpx;
}

.save-bar {
  display: flex;
  gap: 18rpx;
  margin-top: 28rpx;
}
.reset-btn {
  width: 200rpx;
}
.save-btn {
  flex: 1;
}
</style>
