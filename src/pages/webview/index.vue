<template>
  <view class="wv-page">
    <view class="wv-topbar">
      <view class="url-tabs">
        <text
          v-for="tab in entryUrls"
          :key="tab.url"
          class="url-tab"
          :class="{ active: currentUrl === tab.url }"
          @click="switchWebUrl(tab.url)"
        >
          {{ tab.label }}
        </text>
      </view>

      <view class="capture-bar">
        <view class="cap-status">
          <text class="dot" :class="hasCapturedToken ? 'green' : 'amber'"></text>
          <text class="cap-text">
            {{
              hasCapturedToken
                ? `已捕获登录态 (UID: ${capturedUid || '已识别'})`
                : '登录快手账号后，系统自动拦截提取全域名 HttpOnly Cookie'
            }}
          </text>
        </view>
        <view class="cap-btns">
          <button class="cap-btn clear" @click="clearWebCookies">清缓存换号</button>
          <button class="cap-btn save" @click="openSaveSheet">提取填入</button>
        </view>
      </view>
    </view>

    <!-- Android Studio 原生容器模式下提供全屏原生登录抓包窗口唤起卡片 -->
    <view v-if="isNativeAndroidBridge" class="native-launch-card card">
      <text class="fb-title">🔐 原生登录与 HttpOnly Cookie 提取器</text>
      <text class="fb-desc">
        点击下方按钮将打开安卓原生登录浏览器窗口。登录成功后点击顶部绿色的「一键提取并返回」，即可自动拦截提取包含 kuaishou.api_st、passToken、userId、did 在内的全量 Cookie！
      </text>
      <view style="display: flex; gap: 16rpx; margin-top: 24rpx">
        <button class="btn-primary flex-1" @click="launchNativeCookieActivity">
          🚀 打开原生快手登录窗口
        </button>
        <button v-if="capturedCookie" class="btn-secondary" @click="openSaveSheet">
          查看已提取CK
        </button>
      </view>
    </view>

    <view v-else class="native-launch-card card">
      <text class="fb-title">🌐 内置网页抓包提取说明</text>
      <text class="fb-desc">
        在打包后的 Android APK 中运行本页，系统通过安卓底层 CookieManager 自动实时拦截快手全域名 Cookie 并填入配置框。
      </text>
    </view>

    <!-- 提取确认与补充 Salt 弹窗 -->
    <view v-if="showConfirmModal" class="modal-mask" @click.self="showConfirmModal = false">
      <view class="modal-box">
        <text class="m-title">✅ 已提取 Cookie 与 Salt 密钥</text>
        <text class="m-tip">
          已自动合并极速版设备指纹参数，并自动完成 32 位客户端 Salt 密钥提取/生成（确认无误直接点击保存即可）：
        </text>

        <view class="f-row">
          <text class="f-label">账号备注</text>
          <input v-model="saveForm.remark" class="f-input" placeholder="如：网页提取账号" />
        </view>

        <view class="f-row">
          <text class="f-label">提取到的 Cookie</text>
          <textarea v-model="saveForm.ck" class="f-area" maxlength="-1" />
        </view>

        <view class="f-row">
          <view style="display: flex; justify-content: space-between; align-items: center">
            <text class="f-label">客户端 Salt 密钥 (已自动获取)</text>
            <text style="font-size: 23rpx; color: #38bdf8; margin-bottom: 8rpx" @click="refreshAutoSalt">
              🔄 重新获取 Salt
            </text>
          </view>
          <input v-model="saveForm.salt" class="f-input" placeholder="32 位客户端签名 salt" />
        </view>

        <view class="m-actions">
          <button class="btn-secondary flex-1" @click="showConfirmModal = false">返回修改</button>
          <button class="btn-primary flex-1" @click="confirmSaveExtracted">保存并返回</button>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed } from 'vue';
import { onReady, onUnload } from '@dcloudio/uni-app';
import { upsertAccount, extractCookieField } from '../../utils/storage.js';
import { autoAcquireSalt } from '../../utils/saltHelper.js';
import { appendLog } from '../../utils/logger.js';

const entryUrls = [
  {
    label: '1. 快手登录',
    url: 'https://passport.kuaishou.com/pc/account/login/?sid=kuaishou.server.webday7&callback=https%3A%2F%2Fwww.kuaishou.com%2Frest%2Finfra%2Fsts&redirectURL=https%3A%2F%2Fwww.kuaishou.com%2F'
  },
  {
    label: '2. 极速版任务',
    url: 'https://nebula.kuaishou.com/nebula/task/earning?layoutType=4&hyId=nebula_earning_ug_cdn&source=bottom_guide_second'
  },
  {
    label: '3. 触屏首页',
    url: 'https://m.kuaishou.com/'
  }
];

const isNativeAndroidBridge = computed(
  () => typeof window !== 'undefined' && !!window.KsNativeBridge
);

const currentUrl = ref(entryUrls[0].url);
const capturedCookie = ref('');
const showConfirmModal = ref(false);
const saveForm = ref({
  remark: '',
  ck: '',
  salt: ''
});

let childWebview = null;
let pollTimer = null;

const capturedUid = computed(
  () =>
    extractCookieField(capturedCookie.value, 'userId') ||
    extractCookieField(capturedCookie.value, 'bUserId')
);

const hasCapturedToken = computed(() => {
  const ck = capturedCookie.value;
  return (
    ck.includes('kuaishou.api_st=') ||
    ck.includes('kuaishou.server.webday7_st=') ||
    ck.includes('kuaishou.server.web_st=') ||
    ck.includes('passToken=') ||
    ck.includes('kuaishou.live.bfb1s=') ||
    ck.includes('userId=')
  );
});

function randomHex(len) {
  const chars = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * 16)];
  return out;
}

function harvestNativeCookies() {
  if (typeof window !== 'undefined' && window.KsNativeBridge?.getKuaishouCookies) {
    const ck = window.KsNativeBridge.getKuaishouCookies() || '';
    if (ck) capturedCookie.value = ck;
    return ck;
  }

  // #ifdef APP-PLUS
  if (typeof plus === 'undefined' || !plus.navigator) return '';
  const domains = [
    'https://nebula.kuaishou.com',
    'https://id.kuaishou.com',
    'https://www.kuaishou.com',
    'https://m.kuaishou.com',
    'https://api.e.kuaishou.com',
    'https://encourage.kuaishou.com'
  ];

  const mergedMap = {};
  for (const domain of domains) {
    const raw = plus.navigator.getCookie(domain) || '';
    raw.split(';').forEach((pair) => {
      const idx = pair.indexOf('=');
      if (idx > 0) {
        const k = pair.slice(0, idx).trim();
        const v = pair.slice(idx + 1).trim();
        if (k && v) mergedMap[k] = v;
      }
    });
  }

  if (!mergedMap['kuaishou.api_st'] && mergedMap['kuaishou.nebula.at']) {
    mergedMap['kuaishou.api_st'] = mergedMap['kuaishou.nebula.at'];
  }

  const combined = Object.entries(mergedMap)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  if (combined) capturedCookie.value = combined;
  return combined;
  // #endif
  return '';
}

function enrichWithNebulaDefaults(rawCk) {
  const map = {};
  String(rawCk || '')
    .split(';')
    .forEach((seg) => {
      const idx = seg.indexOf('=');
      if (idx > 0) {
        map[seg.slice(0, idx).trim()] = seg.slice(idx + 1).trim();
      }
    });

  if (!map['kuaishou.api_st']) {
    if (map['kuaishou.nebula.at']) {
      map['kuaishou.api_st'] = map['kuaishou.nebula.at'];
    } else if (map['kuaishou.server.webday7_st']) {
      map['kuaishou.api_st'] = map['kuaishou.server.webday7_st'];
    } else if (map['kuaishou.server.web_st']) {
      map['kuaishou.api_st'] = map['kuaishou.server.web_st'];
    }
  }

  const defaults = {
    kpn: 'NEBULA',
    kpf: 'ANDROID_PHONE',
    did: map.did || `ANDROID_${randomHex(16)}`,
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

  for (const [k, v] of Object.entries(defaults)) {
    if (!map[k]) map[k] = v;
  }

  return Object.entries(map)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function launchNativeCookieActivity() {
  if (typeof window !== 'undefined' && window.KsNativeBridge?.openCookieLogin) {
    window.KsNativeBridge.openCookieLogin(currentUrl.value);
  }
}

function switchWebUrl(url) {
  currentUrl.value = url;
  if (isNativeAndroidBridge.value) {
    launchNativeCookieActivity();
    return;
  }
  // #ifdef APP-PLUS
  if (childWebview) childWebview.loadURL(url);
  // #endif
}

function clearWebCookies() {
  if (typeof window !== 'undefined' && window.KsNativeBridge?.clearKuaishouCookies) {
    window.KsNativeBridge.clearKuaishouCookies();
    capturedCookie.value = '';
    uni.showToast({ title: '已清空网页登录缓存，可登录新账号', icon: 'none' });
    return;
  }
  // #ifdef APP-PLUS
  plus.navigator.removeAllCookie();
  capturedCookie.value = '';
  if (childWebview) childWebview.reload(true);
  uni.showToast({ title: '已清空网页登录缓存，可登录新账号', icon: 'none' });
  // #endif
}

async function openSaveSheet() {
  harvestNativeCookies();
  const enriched = enrichWithNebulaDefaults(capturedCookie.value);
  const uid = extractCookieField(enriched, 'userId') || '';

  // #ifdef APP-PLUS
  if (childWebview) childWebview.hide();
  // #endif

  const saltRes = await autoAcquireSalt(enriched);

  saveForm.value = {
    remark: uid ? `网页提取_${uid}` : '网页提取账号',
    ck: saltRes.ck || enriched,
    salt: saltRes.salt || ''
  };
  showConfirmModal.value = true;
}

async function refreshAutoSalt() {
  const res = await autoAcquireSalt(saveForm.value.ck || capturedCookie.value);
  if (res.salt) {
    saveForm.value.salt = res.salt;
    if (res.ck) saveForm.value.ck = res.ck;
    uni.showToast({ title: '已自动获取 32 位 Salt', icon: 'success' });
  } else {
    uni.showToast({ title: '请先确保 Cookie 已包含登录信息', icon: 'none' });
  }
}

function confirmSaveExtracted() {
  if (!saveForm.value.ck.trim()) {
    uni.showToast({ title: 'Cookie 不能为空', icon: 'none' });
    return;
  }
  const uid = extractCookieField(saveForm.value.ck, 'userId');
  upsertAccount({
    remark: saveForm.value.remark || '网页提取账号',
    ck: saveForm.value.ck.trim(),
    salt: saveForm.value.salt.trim(),
    userId: uid,
    enabled: true
  });
  appendLog(`🌐 已从内置浏览器成功提取并保存账号 [${saveForm.value.remark}]`);
  showConfirmModal.value = false;
  uni.showToast({ title: '提取并保存成功', icon: 'success' });
  setTimeout(() => {
    uni.navigateBack();
  }, 500);
}

onReady(() => {
  if (typeof window !== 'undefined') {
    window.__onKsCookieCaptured = function (cookieStr) {
      if (cookieStr) {
        capturedCookie.value = cookieStr;
        openSaveSheet();
      }
    };
  }
  if (isNativeAndroidBridge.value) {
    harvestNativeCookies();
    launchNativeCookieActivity();
    return;
  }

  // #ifdef APP-PLUS
  const sysInfo = uni.getSystemInfoSync();
  const topOffsetPx = Math.round((sysInfo.statusBarHeight || 24) + 44 + 98);
  const pages = getCurrentPages();
  const currentPage = pages[pages.length - 1];
  const parentWebview = currentPage.$getAppWebview();

  childWebview = plus.webview.create(currentUrl.value, 'ks-login-wv', {
    top: `${topOffsetPx}px`,
    bottom: '0px',
    scalable: true,
    useragent:
      'Mozilla/5.0 (Linux; Android 12; MI 8 Lite Build/QKQ1.190910.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/121.0.6167.212 KsWebView/1.8.121.896 Mobile Safari/537.36 ksNebula/13.9.30.10756'
  });
  parentWebview.append(childWebview);
  childWebview.addEventListener('loaded', () => harvestNativeCookies());
  pollTimer = setInterval(() => harvestNativeCookies(), 1500);
  // #endif
});

onUnload(() => {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  // #ifdef APP-PLUS
  if (childWebview) {
    childWebview.close();
    childWebview = null;
  }
  // #endif
});
</script>

<style scoped>
.wv-page {
  min-height: 100vh;
  background: #0f172a;
}
.wv-topbar {
  background: #1e293b;
  border-bottom: 1px solid #334155;
  padding: 14rpx 20rpx;
}
.url-tabs {
  display: flex;
  gap: 12rpx;
  margin-bottom: 14rpx;
}
.url-tab {
  flex: 1;
  text-align: center;
  font-size: 22rpx;
  padding: 10rpx 6rpx;
  border-radius: 10rpx;
  background: #0f172a;
  color: #94a3b8;
}
.url-tab.active {
  background: #ff6a00;
  color: #ffffff;
  font-weight: 600;
}
.capture-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
}
.cap-status {
  display: flex;
  align-items: center;
  flex: 1;
  overflow: hidden;
}
.dot {
  width: 16rpx;
  height: 16rpx;
  border-radius: 50%;
  margin-right: 12rpx;
  flex-shrink: 0;
}
.dot.green {
  background: #4ade80;
}
.dot.amber {
  background: #fbbf24;
}
.cap-text {
  font-size: 22rpx;
  color: #e2e8f0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cap-btns {
  display: flex;
  gap: 10rpx;
}
.cap-btn {
  font-size: 22rpx;
  padding: 0 18rpx;
  height: 56rpx;
  line-height: 56rpx;
  border-radius: 10rpx;
}
.cap-btn.clear {
  background: #334155;
  color: #cbd5e1;
}
.cap-btn.save {
  background: #22c55e;
  color: #052e16;
  font-weight: 700;
}
.native-launch-card {
  margin: 30rpx;
}
.fb-title {
  display: block;
  font-size: 30rpx;
  font-weight: 700;
  margin-bottom: 14rpx;
  color: #38bdf8;
}
.fb-desc {
  display: block;
  font-size: 25rpx;
  color: #cbd5e1;
  line-height: 1.65;
}
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(2, 6, 23, 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
  padding: 28rpx;
}
.modal-box {
  width: 100%;
  background: #1e293b;
  border: 1px solid #475569;
  border-radius: 22rpx;
  padding: 30rpx;
}
.m-title {
  display: block;
  font-size: 32rpx;
  font-weight: 700;
  margin-bottom: 12rpx;
}
.m-tip {
  display: block;
  font-size: 23rpx;
  color: #94a3b8;
  line-height: 1.5;
  margin-bottom: 20rpx;
}
.f-row {
  margin-bottom: 18rpx;
}
.f-label {
  display: block;
  font-size: 23rpx;
  color: #cbd5e1;
  margin-bottom: 8rpx;
}
.f-input {
  width: 100%;
  height: 72rpx;
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 10rpx;
  padding: 0 18rpx;
  color: #f8fafc;
  font-size: 25rpx;
}
.f-area {
  width: 100%;
  height: 170rpx;
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 10rpx;
  padding: 14rpx;
  color: #f8fafc;
  font-size: 23rpx;
}
.m-actions {
  display: flex;
  gap: 18rpx;
  margin-top: 22rpx;
}
.flex-1 {
  flex: 1;
}
</style>
