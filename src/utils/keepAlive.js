import { getSettings } from './storage.js';
import { appendLog } from './logger.js';

let wakeLockObj = null;
let wifiLockObj = null;
const NOTIFY_ID = 9527;
const CHANNEL_ID = 'ksjsb_foreground_channel';

function hasNativeBridge() {
  return typeof window !== 'undefined' && !!window.KsNativeBridge;
}

export function isAndroidApp() {
  if (hasNativeBridge()) return true;
  // #ifdef APP-PLUS
  if (typeof plus !== 'undefined' && plus.os && plus.os.name === 'Android') {
    return true;
  }
  // #endif
  return false;
}

/**
 * 启动原生 Android ForegroundService + CPU Partial WakeLock + 高性能 Wi-Fi 锁
 */
export function acquireWakeLock() {
  if (hasNativeBridge()) {
    try {
      window.KsNativeBridge.startKeepAliveService(
        '快手极速版助手 · 后台保活运行中',
        'CPU/Wi-Fi 防休眠前台服务已激活，保障定时任务准点执行'
      );
      return true;
    } catch (e) {
      appendLog(`⚠️ 启动原生前台保活服务异常: ${e.message || e}`);
      return false;
    }
  }

  // #ifdef APP-PLUS
  if (!isAndroidApp()) return false;
  try {
    const main = plus.android.runtimeMainActivity();
    const Context = plus.android.importClass('android.content.Context');
    const PowerManager = plus.android.importClass('android.os.PowerManager');

    if (!wakeLockObj) {
      const pm = main.getSystemService(Context.POWER_SERVICE);
      wakeLockObj = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, 'KSJSB::TaskWakeLock');
      wakeLockObj.setReferenceCounted(false);
    }
    if (!wakeLockObj.isHeld()) wakeLockObj.acquire();

    if (!wifiLockObj) {
      const wm = main.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
      wifiLockObj = wm.createWifiLock(3, 'KSJSB::WifiLock');
      wifiLockObj.setReferenceCounted(false);
    }
    if (!wifiLockObj.isHeld()) wifiLockObj.acquire();

    updatePersistentNotification('快手极速版助手 · 后台保活运行中', 'CPU/Wi-Fi 防休眠锁已激活，保障定时任务准点执行');
    return true;
  } catch (e) {
    appendLog(`⚠️ 获取安卓唤醒锁异常: ${e.message || e}`);
    return false;
  }
  // #endif
  return false;
}

export function releaseWakeLock() {
  if (hasNativeBridge()) {
    try {
      window.KsNativeBridge.stopKeepAliveService();
    } catch (e) {
      // ignore
    }
    return;
  }

  // #ifdef APP-PLUS
  if (!isAndroidApp()) return;
  try {
    if (wakeLockObj && wakeLockObj.isHeld()) wakeLockObj.release();
    if (wifiLockObj && wifiLockObj.isHeld()) wifiLockObj.release();
    cancelPersistentNotification();
  } catch (e) {
    // ignore
  }
  // #endif
}

export function isIgnoringBatteryOptimizations() {
  if (hasNativeBridge()) {
    try {
      return !!window.KsNativeBridge.isIgnoringBatteryOptimizations();
    } catch (e) {
      return false;
    }
  }

  // #ifdef APP-PLUS
  if (!isAndroidApp()) return true;
  try {
    const Build = plus.android.importClass('android.os.Build');
    if (Build.VERSION.SDK_INT < 23) return true;
    const main = plus.android.runtimeMainActivity();
    const Context = plus.android.importClass('android.content.Context');
    const pm = main.getSystemService(Context.POWER_SERVICE);
    plus.android.importClass(pm);
    return !!pm.isIgnoringBatteryOptimizations(main.getPackageName());
  } catch (e) {
    return false;
  }
  // #endif
  return true;
}

export function requestIgnoreBatteryOptimizations() {
  if (hasNativeBridge()) {
    try {
      const already = window.KsNativeBridge.isIgnoringBatteryOptimizations();
      if (already) {
        uni.showToast({ title: '已在电池优化白名单中', icon: 'success' });
      } else {
        window.KsNativeBridge.requestIgnoreBatteryOptimizations();
      }
    } catch (e) {
      openAppDetailSettings();
    }
    return;
  }

  // #ifdef APP-PLUS
  if (!isAndroidApp()) return;
  try {
    const main = plus.android.runtimeMainActivity();
    const pkg = main.getPackageName();
    if (isIgnoringBatteryOptimizations()) {
      uni.showToast({ title: '已在电池优化白名单中', icon: 'success' });
      return;
    }
    const Intent = plus.android.importClass('android.content.Intent');
    const Settings = plus.android.importClass('android.provider.Settings');
    const Uri = plus.android.importClass('android.net.Uri');
    const intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
    intent.setData(Uri.parse(`package:${pkg}`));
    main.startActivity(intent);
  } catch (e) {
    openAppDetailSettings();
  }
  // #endif
}

export function openAppDetailSettings() {
  if (hasNativeBridge()) {
    try {
      window.KsNativeBridge.openAppDetailSettings();
    } catch (e) {
      // ignore
    }
    return;
  }

  // #ifdef APP-PLUS
  if (!isAndroidApp()) return;
  try {
    const main = plus.android.runtimeMainActivity();
    const Intent = plus.android.importClass('android.content.Intent');
    const Settings = plus.android.importClass('android.provider.Settings');
    const Uri = plus.android.importClass('android.net.Uri');
    const intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
    intent.setData(Uri.fromParts('package', main.getPackageName(), null));
    main.startActivity(intent);
  } catch (e) {
    uni.showToast({ title: '无法打开系统设置', icon: 'none' });
  }
  // #endif
}

export function updatePersistentNotification(title, content) {
  if (hasNativeBridge()) {
    try {
      window.KsNativeBridge.updateNotification(title, content);
    } catch (e) {
      // ignore
    }
    return;
  }

  // #ifdef APP-PLUS
  if (!isAndroidApp()) return;
  try {
    const main = plus.android.runtimeMainActivity();
    const Context = plus.android.importClass('android.content.Context');
    const Build = plus.android.importClass('android.os.Build');
    const NotificationManager = plus.android.importClass('android.app.NotificationManager');
    const PendingIntent = plus.android.importClass('android.app.PendingIntent');
    const Intent = plus.android.importClass('android.content.Intent');

    const nm = main.getSystemService(Context.NOTIFICATION_SERVICE);
    const intent = new Intent(main, main.getClass());
    const flags = Build.VERSION.SDK_INT >= 31 ? 0x04000000 | 0x08000000 : 0x08000000;
    const pi = PendingIntent.getActivity(main, 0, intent, flags);

    let builder = null;
    if (Build.VERSION.SDK_INT >= 26) {
      const NotificationChannel = plus.android.importClass('android.app.NotificationChannel');
      const Notification = plus.android.importClass('android.app.Notification');
      const channel = new NotificationChannel(
        CHANNEL_ID,
        '快手极速版后台任务服务',
        NotificationManager.IMPORTANCE_LOW
      );
      nm.createNotificationChannel(channel);
      builder = new Notification.Builder(main, CHANNEL_ID);
    } else {
      const Notification = plus.android.importClass('android.app.Notification');
      builder = new Notification.Builder(main);
    }

    const appInfo = main.getApplicationInfo();
    plus.android.importClass(appInfo);
    builder
      .setContentTitle(title)
      .setContentText(content)
      .setSmallIcon(appInfo.icon)
      .setContentIntent(pi)
      .setOngoing(true);
    nm.notify(NOTIFY_ID, builder.build());
  } catch (e) {
    // ignore
  }
  // #endif
}

export function cancelPersistentNotification() {
  if (hasNativeBridge()) {
    try {
      window.KsNativeBridge.stopKeepAliveService();
    } catch (e) {
      // ignore
    }
    return;
  }
  // #ifdef APP-PLUS
  if (!isAndroidApp()) return;
  try {
    const main = plus.android.runtimeMainActivity();
    const Context = plus.android.importClass('android.content.Context');
    const nm = main.getSystemService(Context.NOTIFICATION_SERVICE);
    plus.android.importClass(nm);
    nm.cancel(NOTIFY_ID);
  } catch (e) {
    // ignore
  }
  // #endif
}

export function syncKeepAliveOnLaunch() {
  const settings = getSettings();
  if (settings.keepWakeLock || settings.scheduleEnabled) {
    acquireWakeLock();
  }
}
