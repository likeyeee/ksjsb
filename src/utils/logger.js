import { reactive } from 'vue';

const MAX_LOGS = 800;

export const logStore = reactive({
  logs: [],
  running: false,
  stats: {
    totalAccounts: 0,
    finishedAccounts: 0,
    totalCoins: 0,
    estimatedCash: '0.00',
    lastRunTime: ''
  }
});

function formatTime(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function detectLevel(text) {
  if (/❌|失败|异常|错误|风控|不可用/.test(text)) return 'error';
  if (/⚠️|⏸️|⏹️|冷却|暂停|未找到|缺少|未完成/.test(text)) return 'warn';
  if (/✅|🎉|🎊|成功|获得/.test(text)) return 'success';
  return 'info';
}

export function appendLog(...args) {
  const text = args
    .map((item) => {
      if (typeof item === 'string') return item;
      try {
        return JSON.stringify(item);
      } catch (e) {
        return String(item);
      }
    })
    .join(' ');

  const lines = text.split('\n');
  const time = formatTime();
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line && lines.length > 1) continue;
    const entry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      time,
      level: detectLevel(line),
      text: line || ' '
    };
    logStore.logs.push(entry);
  }

  if (logStore.logs.length > MAX_LOGS) {
    logStore.logs.splice(0, logStore.logs.length - MAX_LOGS);
  }

  // 同步输出到系统调试控制台便于真机联调
  // eslint-disable-next-line no-console
  console.log(`[KSJSB ${time}]`, text);
}

export function clearLogs() {
  logStore.logs.splice(0, logStore.logs.length);
}

export function exportLogsText() {
  return logStore.logs.map((item) => `[${item.time}] ${item.text}`).join('\n');
}

export function updateRunStats(partial) {
  Object.assign(logStore.stats, partial);
}

export function setRunningState(running) {
  logStore.running = running;
}
