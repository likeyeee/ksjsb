import { reactive } from 'vue';
import { getSettings, saveSettings } from './storage.js';
import { appendLog, logStore } from './logger.js';
import { acquireWakeLock, updatePersistentNotification } from './keepAlive.js';
import { runAllAccountsTask } from '../engine/ksEngine.js';

let timerId = null;

export const schedulerState = reactive({
  enabled: false,
  scheduleTime: '08:30',
  nextRunText: '未开启',
  lastScheduleRunDate: ''
});

function getTodayDateStr(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function parseTimeHM(hm = '08:30') {
  const [hStr, mStr] = String(hm || '08:30').split(':');
  return {
    hour: Math.min(23, Math.max(0, parseInt(hStr, 10) || 8)),
    minute: Math.min(59, Math.max(0, parseInt(mStr, 10) || 30))
  };
}

export function computeNextRunDesc() {
  const settings = getSettings();
  schedulerState.enabled = !!settings.scheduleEnabled;
  schedulerState.scheduleTime = settings.scheduleTime || '08:30';
  schedulerState.lastScheduleRunDate = settings.lastScheduleRunDate || '';

  if (!settings.scheduleEnabled) {
    schedulerState.nextRunText = '定时任务未开启';
    return schedulerState.nextRunText;
  }

  const now = new Date();
  const todayStr = getTodayDateStr(now);
  const { hour, minute } = parseTimeHM(settings.scheduleTime);
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);

  if (now >= target || settings.lastScheduleRunDate === todayStr) {
    target.setDate(target.getDate() + 1);
  }

  const diffMin = Math.max(1, Math.round((target.getTime() - now.getTime()) / 60000));
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  const label = h > 0 ? `约 ${h}小时${m}分后 (${settings.scheduleTime})` : `约 ${m}分钟后 (${settings.scheduleTime})`;
  schedulerState.nextRunText = label;
  return label;
}

async function checkAndTrigger(isResumeCompensation = false) {
  const settings = getSettings();
  computeNextRunDesc();

  if (!settings.scheduleEnabled) return;
  if (logStore.running) return;

  const now = new Date();
  const todayStr = getTodayDateStr(now);
  if (settings.lastScheduleRunDate === todayStr) return;

  const { hour, minute } = parseTimeHM(settings.scheduleTime);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const targetMinutes = hour * 60 + minute;

  // 到达设定时间（含锁屏唤醒后当日补偿窗口：设定时间后 120 分钟内若当日尚未运行则自动补跑）
  const reachedExact = nowMinutes === targetMinutes;
  const withinCompensation =
    isResumeCompensation && nowMinutes >= targetMinutes && nowMinutes <= targetMinutes + 120;

  if (reachedExact || withinCompensation) {
    saveSettings({ lastScheduleRunDate: todayStr });
    schedulerState.lastScheduleRunDate = todayStr;
    appendLog(
      `⏰ [定时调度器] 已到达每日预设时间 ${settings.scheduleTime}${
        withinCompensation && !reachedExact ? ' (息屏唤醒补偿触发)' : ''
      }，自动启动全账号任务！`
    );
    updatePersistentNotification(
      '快手极速版助手 · 定时任务执行中',
      `正在执行 ${todayStr} ${settings.scheduleTime} 每日自动任务`
    );
    await runAllAccountsTask({ triggerSource: 'schedule' });
    computeNextRunDesc();
    updatePersistentNotification('快手极速版助手 · 定时守护中', `下次运行: ${schedulerState.nextRunText}`);
  }
}

export function initScheduler() {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
  const settings = getSettings();
  computeNextRunDesc();

  if (settings.scheduleEnabled) {
    acquireWakeLock();
    updatePersistentNotification('快手极速版助手 · 定时守护中', `下次运行: ${schedulerState.nextRunText}`);
  }

  // 每 20 秒轮询一次系统时钟，配合 Partial WakeLock 保证息屏下依然精确触发
  timerId = setInterval(() => {
    checkAndTrigger(false);
  }, 20000);
}

export function checkMissedScheduleOnResume() {
  checkAndTrigger(true);
}

export function updateScheduleConfig({ enabled, time }) {
  const next = saveSettings({
    scheduleEnabled: !!enabled,
    scheduleTime: time || '08:30'
  });
  if (next.scheduleEnabled) {
    acquireWakeLock();
  }
  initScheduler();
  return next;
}
