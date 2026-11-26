<template>
  <view class="page-wrap">
    <!-- 顶部总览横幅 -->
    <view class="hero-card">
      <view class="hero-top">
        <view>
          <text class="hero-title">快手极速版 · 本地引擎</text>
          <text class="hero-sub">脱离青龙面板 · 纯本地加密签名 · 多账号并发</text>
        </view>
        <view class="status-pill" :class="logStore.running ? 'running' : 'idle'">
          {{ logStore.running ? '运行中' : '待机中' }}
        </view>
      </view>

      <view class="stats-row">
        <view class="stat-item">
          <text class="stat-num">{{ accounts.length }}</text>
          <text class="stat-label">总账号数</text>
        </view>
        <view class="stat-item">
          <text class="stat-num">{{ enabledCount }}</text>
          <text class="stat-label">已启用</text>
        </view>
        <view class="stat-item">
          <text class="stat-num">{{ schedulerState.enabled ? schedulerState.scheduleTime : '关闭' }}</text>
          <text class="stat-label">每日定时</text>
        </view>
      </view>

      <view class="hero-actions">
        <button class="btn-primary flex-1" @click="runAllNow">
          {{ logStore.running ? '查看实时运行日志' : '🚀 立即运行全部账号' }}
        </button>
        <button class="btn-webview" @click="goWebViewLogin">🌐 网页登录提取CK</button>
      </view>
    </view>

    <!-- 工具栏 -->
    <view class="toolbar">
      <button class="btn-secondary tool-btn" @click="openAddModal">+ 添加账号</button>
      <button class="btn-secondary tool-btn" @click="showBatchModal = true">📥 批量导入</button>
      <button class="btn-secondary tool-btn canary-btn" @click="openSnifferToolModal">🐤 小黄鸟下载</button>
      <button class="btn-secondary tool-btn" @click="exportAllKsck">📤 导出配置</button>
    </view>

    <!-- 空状态 -->
    <view v-if="accounts.length === 0" class="card empty-box">
      <text class="empty-icon">📭</text>
      <text class="empty-title">暂无快手极速版账号配置</text>
      <text class="empty-desc">
        点击上方「🌐 网页登录提取CK」免抓包登录自动获取，或点击「📥 批量导入 ksck」粘贴原青龙环境变量（格式：ck#salt#代理可选）
      </text>
    </view>

    <!-- 账号卡片列表 -->
    <view v-for="(item, idx) in accounts" :key="item.id" class="card acc-card">
      <view class="acc-header">
        <view class="acc-title-row">
          <text class="acc-badge">#{{ idx + 1 }}</text>
          <text class="acc-name">{{ item.nickname || item.remark }}</text>
          <text v-if="item.userId" class="acc-uid">UID: {{ item.userId }}</text>
        </view>
        <switch
          :checked="item.enabled !== false"
          color="#ff6a00"
          style="transform: scale(0.8)"
          @change="(e) => toggleAccountEnabled(item, e.detail.value)"
        />
      </view>

      <view class="acc-metrics">
        <view class="metric-cell">
          <text class="m-label">账户现金</text>
          <text class="m-val highlight">¥{{ item.totalCash || '0.00' }}</text>
        </view>
        <view class="metric-cell">
          <text class="m-label">当前金币</text>
          <text class="m-val">{{ item.totalCoin || 0 }}</text>
        </view>
        <view class="metric-cell">
          <text class="m-label">上次收益</text>
          <text class="m-val">+{{ item.lastRunCoins || 0 }}</text>
        </view>
      </view>

      <view class="acc-meta">
        <text class="meta-tag" :class="hasApiSt(item.ck) ? 'ok' : 'warn'">
          {{ hasApiSt(item.ck) ? 'api_st 已就绪' : '缺少 api_st' }}
        </text>
        <text class="meta-tag" :class="item.salt ? 'ok' : 'warn'">
          {{ item.salt ? 'salt 已配置' : '缺少 salt' }}
        </text>
        <text v-if="item.lastRunAt" class="meta-time">最近运行: {{ item.lastRunAt }}</text>
      </view>

      <view class="acc-footer">
        <button class="mini-btn run" @click="runSingleAccount(item)">▶ 单号运行</button>
        <button class="mini-btn" @click="openEditModal(item)">✏️ 编辑</button>
        <button class="mini-btn danger" @click="confirmDelete(item)">🗑️ 删除</button>
      </view>
    </view>

    <!-- 添加 / 编辑账号弹窗 -->
    <view v-if="showEditModal" class="modal-mask" @click.self="showEditModal = false">
      <view class="modal-panel">
        <view class="modal-header">
          <text class="modal-title">{{ form.id ? '编辑账号配置' : '添加快手极速版账号' }}</text>
          <text class="modal-close" @click="showEditModal = false">✕</text>
        </view>

        <scroll-view scroll-y class="modal-body">
          <view class="form-group">
            <text class="form-label">账号备注名称</text>
            <input v-model="form.remark" class="form-input" placeholder="如：主力大号 / 备用号1" />
          </view>

          <view class="form-group">
            <view class="label-row">
              <text class="form-label">Cookie (必填，含 kuaishou.api_st 等)</text>
              <text class="link-action" @click="fillDeviceDefaults">✨ 补全设备指纹参数</text>
            </view>
            <textarea
              v-model="form.ck"
              class="form-textarea"
              maxlength="-1"
              placeholder="粘贴完整 Cookie 字符串，或直接粘贴 ck#salt 连体串自动拆分"
              @blur="autoSplitIfCombined"
            />
          </view>

          <view class="form-group">
            <view class="label-row">
              <text class="form-label">Salt 密钥 (32 位客户端签名密钥)</text>
              <text class="link-action" @click="autoFillSaltInForm">⚡ 自动获取 Salt</text>
            </view>
            <input
              v-model="form.salt"
              class="form-input"
              placeholder="自动获取或粘贴 32 位客户端 salt 字符串"
            />
          </view>

          <view class="form-group">
            <text class="form-label">代理备注 (选填，兼容 socks5:// 或 ip|port|user|pass)</text>
            <input
              v-model="form.proxy"
              class="form-input"
              placeholder="可留空，手机端默认使用本机网络直连"
            />
          </view>
        </scroll-view>

        <view class="modal-footer">
          <button class="btn-secondary flex-1" @click="showEditModal = false">取消</button>
          <button class="btn-primary flex-1" @click="submitAccountForm">保存配置</button>
        </view>
      </view>
    </view>

    <!-- 批量导入弹窗 -->
    <view v-if="showBatchModal" class="modal-mask" @click.self="showBatchModal = false">
      <view class="modal-panel">
        <view class="modal-header">
          <text class="modal-title">批量导入青龙 ksck / 抓包原文</text>
          <text class="modal-close" @click="showBatchModal = false">✕</text>
        </view>
        <view class="modal-body">
          <view class="label-row" style="margin-bottom: 10rpx">
            <text class="helper-tip" style="margin-bottom: 0; flex: 1">
              支持直接粘贴青龙 ksck（ck#salt#代理），或直接整段粘贴小黄鸟 / Reqable 抓包请求头原文自动拆解。
            </text>
          </view>
          <view style="margin-bottom: 16rpx">
            <text class="link-action" @click="showBatchModal = false; openSnifferToolModal()">
              🐤 还没装抓包软件？点击打开内置小黄鸟安装地址 →
            </text>
          </view>
          <textarea
            v-model="batchText"
            class="form-textarea tall"
            maxlength="-1"
            placeholder="kpn=NEBULA; userId=xxx; kuaishou.api_st=xxx;#你的salt&#10;kpn=NEBULA; userId=yyy; kuaishou.api_st=yyy;#你的salt2"
          />
        </view>
        <view class="modal-footer">
          <button class="btn-secondary flex-1" @click="showBatchModal = false">取消</button>
          <button class="btn-primary flex-1" @click="handleBatchImport">解析并导入</button>
        </view>
      </view>
    </view>

    <!-- 内置小黄鸟（Reqable / HttpCanary）安装与抓包向导弹窗 -->
    <view v-if="showSnifferModal" class="modal-mask" @click.self="showSnifferModal = false">
      <view class="modal-panel">
        <view class="modal-header">
          <text class="modal-title">🐤 小黄鸟抓包软件安装与使用</text>
          <text class="modal-close" @click="showSnifferModal = false">✕</text>
        </view>

        <scroll-view scroll-y class="modal-body">
          <!-- 推荐：官方新一代小黄鸟 Reqable -->
          <view class="sniffer-card recommend">
            <view class="sniffer-head">
              <text class="sniffer-name">🐤 新一代小黄鸟 · Reqable</text>
              <text class="sniffer-tag best">原作者官方升级 · 推荐</text>
            </view>
            <text class="sniffer-desc">
              小黄鸟原作者正统续作，免费无广告，完美兼容高版本 Android 12~16，支持一键复制请求头。
            </text>
            <text class="sniffer-url">官网地址：{{ REQABLE_WEB_URL }}</text>
            <text class="sniffer-url">APK直链：{{ REQABLE_APK_URL }}</text>
            <view class="sniffer-actions">
              <button class="mini-btn run" @click="downloadExternal(REQABLE_APK_URL)">
                ⬇ 直接下载 APK
              </button>
              <button class="mini-btn" @click="downloadExternal(REQABLE_WEB_URL)">
                🌐 打开官网下载页
              </button>
              <button class="mini-btn" @click="copyUrlText(REQABLE_WEB_URL)">📋 复制地址</button>
            </view>
            <button
              v-if="installedApps.reqable"
              class="btn-primary"
              style="margin-top: 14rpx; height: 66rpx; line-height: 66rpx; font-size: 24rpx"
              @click="launchSnifferApp('com.reqable.android')"
            >
              🚀 检测到本机已安装 Reqable，点击直接启动
            </button>
          </view>

          <!-- 经典版小黄鸟 HttpCanary -->
          <view class="sniffer-card">
            <view class="sniffer-head">
              <text class="sniffer-name">🐦 经典小黄鸟 · HttpCanary</text>
              <text class="sniffer-tag">v3.3.6 经典版</text>
            </view>
            <text class="sniffer-desc">
              经典轻量抓包工具（适用于习惯旧版界面的机型，Android 11+ 建议搭配虚拟大师/伏羲X使用）。
            </text>
            <text class="sniffer-url">官方发布页：{{ HTTPCANARY_GITHUB_URL }}</text>
            <text class="sniffer-url">镜像下载页：{{ HTTPCANARY_MIRROR_URL }}</text>
            <view class="sniffer-actions">
              <button class="mini-btn run" @click="downloadExternal(HTTPCANARY_MIRROR_URL)">
                🌐 镜像站下载 APK
              </button>
              <button class="mini-btn" @click="downloadExternal(HTTPCANARY_GITHUB_URL)">
                📦 GitHub发布页
              </button>
              <button class="mini-btn" @click="copyUrlText(HTTPCANARY_MIRROR_URL)">📋 复制地址</button>
            </view>
            <button
              v-if="installedApps.httpcanary"
              class="btn-primary"
              style="margin-top: 14rpx; height: 66rpx; line-height: 66rpx; font-size: 24rpx"
              @click="launchSnifferApp(installedApps.httpcanaryPkg)"
            >
              🚀 检测到本机已安装小黄鸟，点击直接启动
            </button>
          </view>

          <!-- 3 步提取说明 -->
          <view class="sniffer-guide">
            <text class="guide-title">📖 3 步提取快手极速版原生 kuaishou.api_st：</text>
            <text class="guide-step">1. 安装上方小黄鸟/Reqable，按提示安装证书，目标应用选择「快手极速版」开启抓包。</text>
            <text class="guide-step">2. 打开「快手极速版」进入底部「去赚钱」页面下拉刷新，切回抓包软件搜索关键词 kuaishou.api_st。</text>
            <text class="guide-step">3. 点开任意一条请求，长按「复制请求头 (Request Headers)」，回到本 App 点击「📥 批量导入」直接粘贴即可自动识别 Cookie 与 Salt！</text>
          </view>
        </scroll-view>

        <view class="modal-footer">
          <button class="btn-secondary flex-1" @click="showSnifferModal = false">关闭</button>
          <button
            class="btn-primary flex-1"
            @click="showSnifferModal = false; showBatchModal = true"
          >
            去粘贴抓包数据
          </button>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import {
  getAccounts,
  saveAccounts,
  upsertAccount,
  removeAccount,
  extractCookieField,
  parseRawAccountInput
} from '../../utils/storage.js';
import { autoAcquireSalt } from '../../utils/saltHelper.js';
import { logStore } from '../../utils/logger.js';
import { schedulerState, computeNextRunDesc } from '../../utils/scheduler.js';
import { runAllAccountsTask } from '../../engine/ksEngine.js';

const accounts = ref([]);
const showEditModal = ref(false);
const showBatchModal = ref(false);
const showSnifferModal = ref(false);
const batchText = ref('');

const REQABLE_WEB_URL = 'https://reqable.com/zh-CN/download/';
const REQABLE_APK_URL = 'https://app.reqable.com/download?platform=android&arch=arm64';
const HTTPCANARY_GITHUB_URL = 'https://github.com/MegatronKing/HttpCanary/releases';
const HTTPCANARY_MIRROR_URL =
  'https://apkpure.com/cn/httpcanary-http-sniffer-capture-analysis/com.guoshi.httpcanary';

const installedApps = ref({
  reqable: false,
  httpcanary: false,
  httpcanaryPkg: 'com.guoshi.httpcanary'
});

const form = ref({
  id: '',
  remark: '',
  ck: '',
  salt: '',
  proxy: '',
  enabled: true
});

const enabledCount = computed(() => accounts.value.filter((a) => a.enabled !== false).length);

function refreshList() {
  accounts.value = getAccounts();
  computeNextRunDesc();
}

onShow(() => {
  refreshList();
});

function hasApiSt(ck = '') {
  return /kuaishou\.api_st=[^;\s]+/.test(ck);
}

function openAddModal() {
  form.value = {
    id: '',
    remark: `快手账号${accounts.value.length + 1}`,
    ck: '',
    salt: '',
    proxy: '',
    enabled: true
  };
  showEditModal.value = true;
}

async function openEditModal(item) {
  let saltVal = item.salt || '';
  let ckVal = item.ck || '';
  if (!saltVal && ckVal) {
    const res = await autoAcquireSalt(ckVal);
    saltVal = res.salt || '';
    if (res.ck) ckVal = res.ck;
  }
  form.value = {
    id: item.id,
    remark: item.remark || '',
    ck: ckVal,
    salt: saltVal,
    proxy: item.proxy || '',
    enabled: item.enabled !== false
  };
  showEditModal.value = true;
}

async function autoFillSaltInForm() {
  autoSplitIfCombined();
  if (!form.value.ck.trim()) {
    uni.showToast({ title: '请先填写或提取 Cookie', icon: 'none' });
    return;
  }
  const res = await autoAcquireSalt(form.value.ck);
  if (res.salt) {
    form.value.salt = res.salt;
    if (res.ck) form.value.ck = res.ck;
    uni.showToast({ title: '已自动获取 32 位 Salt', icon: 'success' });
  } else {
    uni.showToast({ title: '未能从当前 Cookie 提取身份信息', icon: 'none' });
  }
}

function autoSplitIfCombined() {
  const raw = (form.value.ck || '').trim();
  if (raw.includes('#') && !form.value.salt) {
    const parts = raw.split('#');
    form.value.ck = (parts[0] || '').trim();
    form.value.salt = (parts[1] || '').trim();
    if (parts[2]) form.value.proxy = parts[2].trim();
    uni.showToast({ title: '已自动拆分 ck 与 salt', icon: 'none' });
  }
}

function randomHex(len) {
  const chars = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * 16)];
  return out;
}

function fillDeviceDefaults() {
  const ckStr = (form.value.ck || '').trim();
  const map = {};
  ckStr.split(';').forEach((seg) => {
    const eq = seg.indexOf('=');
    if (eq > 0) {
      map[seg.slice(0, eq).trim()] = seg.slice(eq + 1).trim();
    }
  });

  const synthDefaults = {
    kpn: 'NEBULA',
    kpf: 'ANDROID_PHONE',
    did: `ANDROID_${randomHex(16)}`,
    c: 'XIAOMI',
    appver: '13.9.30.10756',
    language: 'zh-cn',
    mod: 'Xiaomi(MI 8 Lite)',
    did_tag: '0',
    egid: `DFP${randomHex(58).toUpperCase()}`,
    oDid: randomHex(16),
    androidApiLevel: '29',
    newOc: 'XIAOMI',
    browseType: '3',
    socName: 'Qualcomm Snapdragon 660',
    ftt: '1',
    abi: 'arm64',
    userRecoBit: '0',
    device_abi: 'arm64',
    grant_browse_type: 'AUTHORIZED',
    iuid: '1',
    rdid: randomHex(16),
    oaid: randomHex(16),
    osVersion: '12'
  };

  let added = 0;
  for (const [k, v] of Object.entries(synthDefaults)) {
    if (!map[k]) {
      map[k] = v;
      added++;
    }
  }

  form.value.ck = Object.entries(map)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  uni.showToast({ title: `已智能补全 ${added} 项设备参数`, icon: 'none' });
}

function submitAccountForm() {
  autoSplitIfCombined();
  if (!form.value.ck.trim()) {
    uni.showToast({ title: '请填写 Cookie', icon: 'none' });
    return;
  }
  const uid = extractCookieField(form.value.ck, 'userId');
  upsertAccount({
    ...form.value,
    userId: uid
  });
  showEditModal.value = false;
  refreshList();
  uni.showToast({ title: '账号已保存', icon: 'success' });
}

function toggleAccountEnabled(item, val) {
  upsertAccount({ ...item, enabled: val });
  refreshList();
}

function confirmDelete(item) {
  uni.showModal({
    title: '确认删除',
    content: `确定删除「${item.nickname || item.remark}」吗？`,
    confirmColor: '#ef4444',
    success(res) {
      if (res.confirm) {
        removeAccount(item.id);
        refreshList();
      }
    }
  });
}

function handleBatchImport() {
  const parsed = parseRawAccountInput(batchText.value);
  if (parsed.length === 0) {
    uni.showToast({ title: '未识别到有效账号数据', icon: 'none' });
    return;
  }
  parsed.forEach((p, i) => {
    const uid = extractCookieField(p.ck, 'userId');
    upsertAccount({
      remark: uid ? `快手_${uid}` : `导入账号_${accounts.value.length + i + 1}`,
      ck: p.ck,
      salt: p.salt,
      proxy: p.proxy,
      userId: uid,
      enabled: true
    });
  });
  batchText.value = '';
  showBatchModal.value = false;
  refreshList();
  uni.showToast({ title: `成功导入 ${parsed.length} 个账号`, icon: 'success' });
}

function exportAllKsck() {
  if (accounts.value.length === 0) {
    uni.showToast({ title: '暂无账号可导出', icon: 'none' });
    return;
  }
  const text = accounts.value
    .map((a) => [a.ck, a.salt, a.proxy].filter(Boolean).join('#'))
    .join('\n');
  uni.setClipboardData({
    data: text,
    success() {
      uni.showToast({ title: '已复制全部 ksck 到剪贴板', icon: 'success' });
    }
  });
}

function goWebViewLogin() {
  uni.navigateTo({ url: '/pages/webview/index' });
}

function detectInstalledSniffers() {
  if (typeof window !== 'undefined' && window.KsNativeBridge?.isAppInstalled) {
    const hasReqable = !!window.KsNativeBridge.isAppInstalled('com.reqable.android');
    const hasCanaryFree = !!window.KsNativeBridge.isAppInstalled('com.guoshi.httpcanary');
    const hasCanaryPro = !!window.KsNativeBridge.isAppInstalled('com.guoshi.httpcanary.premium');
    installedApps.value = {
      reqable: hasReqable,
      httpcanary: hasCanaryFree || hasCanaryPro,
      httpcanaryPkg: hasCanaryPro ? 'com.guoshi.httpcanary.premium' : 'com.guoshi.httpcanary'
    };
  }
}

function openSnifferToolModal() {
  detectInstalledSniffers();
  showSnifferModal.value = true;
}

function downloadExternal(url) {
  if (typeof window !== 'undefined' && window.KsNativeBridge?.openExternalUrl) {
    window.KsNativeBridge.openExternalUrl(url);
    uni.showToast({ title: '正在调用系统浏览器打开下载...', icon: 'none' });
    return;
  }
  // #ifdef APP-PLUS
  if (typeof plus !== 'undefined' && plus.runtime) {
    plus.runtime.openURL(url);
    return;
  }
  // #endif
  if (typeof window !== 'undefined') {
    window.open(url, '_blank');
  }
}

function copyUrlText(url) {
  uni.setClipboardData({
    data: url,
    success() {
      uni.showToast({ title: '安装地址已复制到剪贴板', icon: 'success' });
    }
  });
}

function launchSnifferApp(pkg) {
  if (typeof window !== 'undefined' && window.KsNativeBridge?.launchExternalApp) {
    const ok = window.KsNativeBridge.launchExternalApp(pkg);
    if (!ok) {
      uni.showToast({ title: '未能拉起应用，请从桌面打开', icon: 'none' });
    }
  }
}

function runAllNow() {
  uni.switchTab({ url: '/pages/console/index' });
  if (!logStore.running) {
    setTimeout(() => {
      runAllAccountsTask({ triggerSource: 'manual' });
    }, 150);
  }
}

function runSingleAccount(item) {
  uni.switchTab({ url: '/pages/console/index' });
  if (!logStore.running) {
    setTimeout(() => {
      runAllAccountsTask({ targetAccountId: item.id, triggerSource: 'manual' });
    }, 150);
  } else {
    uni.showToast({ title: '当前已有任务在运行中', icon: 'none' });
  }
}
</script>

<style scoped>
.page-wrap {
  padding: 24rpx;
  padding-bottom: 60rpx;
}

.hero-card {
  background: linear-gradient(145deg, #1e293b 0%, #0f172a 100%);
  border: 1px solid #334155;
  border-radius: 24rpx;
  padding: 30rpx;
  margin-bottom: 24rpx;
  box-shadow: 0 10rpx 30rpx rgba(0, 0, 0, 0.35);
}

.hero-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 26rpx;
}

.hero-title {
  display: block;
  font-size: 34rpx;
  font-weight: 700;
  color: #f8fafc;
}

.hero-sub {
  display: block;
  font-size: 22rpx;
  color: #94a3b8;
  margin-top: 6rpx;
}

.status-pill {
  padding: 6rpx 18rpx;
  border-radius: 999rpx;
  font-size: 22rpx;
  font-weight: 600;
}
.status-pill.idle {
  background: rgba(148, 163, 184, 0.18);
  color: #cbd5e1;
}
.status-pill.running {
  background: rgba(34, 197, 94, 0.2);
  color: #4ade80;
}

.stats-row {
  display: flex;
  justify-content: space-between;
  background: rgba(15, 23, 42, 0.65);
  border-radius: 16rpx;
  padding: 20rpx;
  margin-bottom: 26rpx;
}

.stat-item {
  flex: 1;
  text-align: center;
}
.stat-num {
  display: block;
  font-size: 34rpx;
  font-weight: 700;
  color: #ff7849;
}
.stat-label {
  font-size: 22rpx;
  color: #94a3b8;
}

.hero-actions {
  display: flex;
  gap: 16rpx;
}

.flex-1 {
  flex: 1;
}

.btn-webview {
  background: #0284c7;
  color: #ffffff;
  border: none;
  border-radius: 14rpx;
  font-size: 26rpx;
  font-weight: 600;
  padding: 0 24rpx;
}

.toolbar {
  display: flex;
  gap: 14rpx;
  margin-bottom: 24rpx;
}
.tool-btn {
  flex: 1;
  padding: 12rpx 6rpx;
  font-size: 22rpx;
  line-height: 1.5;
}
.canary-btn {
  background: rgba(250, 204, 21, 0.16);
  color: #fde047;
  border: 1px solid rgba(250, 204, 21, 0.4);
}
.sniffer-card {
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 16rpx;
  padding: 22rpx;
  margin-bottom: 20rpx;
}
.sniffer-card.recommend {
  border-color: rgba(250, 204, 21, 0.55);
}
.sniffer-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10rpx;
}
.sniffer-name {
  font-size: 27rpx;
  font-weight: 700;
  color: #f8fafc;
}
.sniffer-tag {
  font-size: 20rpx;
  padding: 4rpx 12rpx;
  border-radius: 999rpx;
  background: #334155;
  color: #cbd5e1;
}
.sniffer-tag.best {
  background: rgba(250, 204, 21, 0.2);
  color: #fde047;
}
.sniffer-desc {
  display: block;
  font-size: 22rpx;
  color: #94a3b8;
  line-height: 1.5;
  margin-bottom: 10rpx;
}
.sniffer-url {
  display: block;
  font-size: 20rpx;
  color: #38bdf8;
  word-break: break-all;
  margin-bottom: 6rpx;
}
.sniffer-actions {
  display: flex;
  gap: 12rpx;
  margin-top: 14rpx;
}
.sniffer-guide {
  background: rgba(15, 23, 42, 0.7);
  border: 1px dashed #475569;
  border-radius: 14rpx;
  padding: 20rpx;
}
.guide-title {
  display: block;
  font-size: 24rpx;
  font-weight: 600;
  color: #e2e8f0;
  margin-bottom: 10rpx;
}
.guide-step {
  display: block;
  font-size: 22rpx;
  color: #94a3b8;
  line-height: 1.6;
  margin-bottom: 6rpx;
}

.empty-box {
  text-align: center;
  padding: 60rpx 36rpx;
}
.empty-icon {
  display: block;
  font-size: 72rpx;
  margin-bottom: 16rpx;
}
.empty-title {
  display: block;
  font-size: 30rpx;
  font-weight: 600;
  margin-bottom: 12rpx;
}
.empty-desc {
  display: block;
  font-size: 24rpx;
  color: #94a3b8;
  line-height: 1.6;
}

.acc-card {
  padding: 26rpx;
}
.acc-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 18rpx;
}
.acc-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12rpx;
}
.acc-badge {
  background: #334155;
  color: #f8fafc;
  font-size: 22rpx;
  padding: 4rpx 12rpx;
  border-radius: 8rpx;
}
.acc-name {
  font-size: 30rpx;
  font-weight: 600;
  color: #f8fafc;
}
.acc-uid {
  font-size: 22rpx;
  color: #94a3b8;
}

.acc-metrics {
  display: flex;
  background: #0f172a;
  border-radius: 14rpx;
  padding: 18rpx;
  margin-bottom: 18rpx;
}
.metric-cell {
  flex: 1;
  text-align: center;
}
.m-label {
  display: block;
  font-size: 22rpx;
  color: #64748b;
}
.m-val {
  display: block;
  font-size: 28rpx;
  font-weight: 600;
  color: #e2e8f0;
  margin-top: 4rpx;
}
.m-val.highlight {
  color: #4ade80;
}

.acc-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-bottom: 20rpx;
}
.meta-tag {
  font-size: 21rpx;
  padding: 4rpx 12rpx;
  border-radius: 6rpx;
}
.meta-tag.ok {
  background: rgba(34, 197, 94, 0.16);
  color: #4ade80;
}
.meta-tag.warn {
  background: rgba(245, 158, 11, 0.18);
  color: #fbbf24;
}
.meta-time {
  margin-left: auto;
  font-size: 22rpx;
  color: #64748b;
}

.acc-footer {
  display: flex;
  gap: 14rpx;
  border-top: 1px solid #334155;
  padding-top: 18rpx;
}
.mini-btn {
  flex: 1;
  background: #334155;
  color: #e2e8f0;
  font-size: 24rpx;
  border-radius: 10rpx;
  padding: 8rpx 0;
  line-height: 1.6;
}
.mini-btn.run {
  background: rgba(255, 106, 0, 0.2);
  color: #ff8c42;
  border: 1px solid rgba(255, 106, 0, 0.45);
}
.mini-btn.danger {
  background: rgba(239, 68, 68, 0.15);
  color: #f87171;
}

/* 弹窗样式 */
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(2, 6, 23, 0.78);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 999;
  padding: 30rpx;
}
.modal-panel {
  width: 100%;
  max-height: 86vh;
  background: #1e293b;
  border: 1px solid #475569;
  border-radius: 24rpx;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 28rpx 30rpx;
  border-bottom: 1px solid #334155;
}
.modal-title {
  font-size: 30rpx;
  font-weight: 700;
}
.modal-close {
  font-size: 32rpx;
  color: #94a3b8;
  padding: 4rpx 12rpx;
}
.modal-body {
  padding: 26rpx 30rpx;
  max-height: 62vh;
}
.modal-footer {
  display: flex;
  gap: 20rpx;
  padding: 22rpx 30rpx;
  border-top: 1px solid #334155;
}
.form-group {
  margin-bottom: 24rpx;
}
.label-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.form-label {
  display: block;
  font-size: 24rpx;
  color: #cbd5e1;
  margin-bottom: 10rpx;
}
.link-action {
  font-size: 23rpx;
  color: #38bdf8;
  margin-bottom: 10rpx;
}
.form-input {
  width: 100%;
  height: 76rpx;
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 12rpx;
  padding: 0 20rpx;
  color: #f8fafc;
  font-size: 26rpx;
}
.form-textarea {
  width: 100%;
  height: 180rpx;
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 12rpx;
  padding: 16rpx 20rpx;
  color: #f8fafc;
  font-size: 24rpx;
  line-height: 1.5;
}
.form-textarea.tall {
  height: 280rpx;
}
.helper-tip {
  display: block;
  font-size: 23rpx;
  color: #94a3b8;
  margin-bottom: 16rpx;
  line-height: 1.5;
}
</style>
