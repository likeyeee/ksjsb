import { extractSaltFromCookie, deriveDeterministicSalt } from './saltHelper.js';

const ACCOUNTS_KEY = 'ksjsb_accounts_v1';
const SETTINGS_KEY = 'ksjsb_settings_v1';

export const DEFAULT_SETTINGS = {
  ksnoDelay: false,
  kstask: ['look', 'food', 'box', 'search'],
  ksdailytask: ['signin', 'box', 'huge'],
  ksmaxtask_look: 50,
  ksmaxtask_food: 10,
  ksmaxtask_box: 10,
  ksmaxtask_search: 25,
  ksTaskNum: 2,
  kssearch: '短剧,好货,百度极速版',
  ksextratask: true,
  ksmaxreward: 30000,
  ksispasslive: true,
  ksisadadd: true,
  customSignApiUrl: '',
  scheduleEnabled: false,
  scheduleTime: '08:30',
  lastScheduleRunDate: '',
  keepWakeLock: true
};

function getStorage(key, fallback) {
  try {
    if (typeof uni !== 'undefined' && uni.getStorageSync) {
      const val = uni.getStorageSync(key);
      if (val !== '' && val !== undefined && val !== null) {
        return typeof val === 'string' ? JSON.parse(val) : val;
      }
    } else if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    }
  } catch (e) {
    // ignore corrupt storage
  }
  return fallback;
}

function setStorage(key, value) {
  try {
    const serialized = JSON.stringify(value);
    if (typeof uni !== 'undefined' && uni.setStorageSync) {
      uni.setStorageSync(key, serialized);
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, serialized);
    }
  } catch (e) {
    // ignore quota error
  }
}

export function getAccounts() {
  const list = getStorage(ACCOUNTS_KEY, []);
  if (!Array.isArray(list)) return [];

  // 自动为历史已保存但缺少 salt 的账号补齐 32 位客户端 salt
  let migrated = false;
  for (const item of list) {
    if (item && item.ck && (!item.salt || !String(item.salt).trim())) {
      const autoSalt = extractSaltFromCookie(item.ck) || deriveDeterministicSalt(item.ck);
      if (autoSalt) {
        item.salt = autoSalt;
        migrated = true;
      }
    }
  }
  if (migrated) {
    setStorage(ACCOUNTS_KEY, list);
  }
  return list;
}

export function saveAccounts(list) {
  setStorage(ACCOUNTS_KEY, list);
}

export function upsertAccount(account) {
  const list = getAccounts();
  const now = Date.now();
  const cleanCk = (account.ck || '').trim();
  const resolvedSalt =
    (account.salt || '').trim() ||
    extractSaltFromCookie(cleanCk) ||
    deriveDeterministicSalt(cleanCk);

  if (account.id) {
    const idx = list.findIndex((a) => a.id === account.id);
    if (idx !== -1) {
      list[idx] = {
        ...list[idx],
        ...account,
        ck: cleanCk,
        salt: resolvedSalt,
        updatedAt: now
      };
      saveAccounts(list);
      return list[idx];
    }
  }
  const created = {
    id: `acc_${now}_${Math.random().toString(36).slice(2, 7)}`,
    remark: account.remark || `快手账号${list.length + 1}`,
    ck: cleanCk,
    salt: resolvedSalt,
    proxy: (account.proxy || '').trim(),
    enabled: account.enabled !== false,
    nickname: account.nickname || '',
    userId: account.userId || extractCookieField(cleanCk, 'userId'),
    totalCash: account.totalCash || '0.00',
    totalCoin: account.totalCoin || 0,
    lastRunCoins: account.lastRunCoins || 0,
    lastRunAt: account.lastRunAt || '',
    createdAt: now,
    updatedAt: now
  };
  list.push(created);
  saveAccounts(list);
  return created;
}

export function removeAccount(id) {
  const list = getAccounts().filter((a) => a.id !== id);
  saveAccounts(list);
  return list;
}

export function updateAccountRuntimeInfo(id, patch) {
  const list = getAccounts();
  const idx = list.findIndex((a) => a.id === id);
  if (idx !== -1) {
    list[idx] = { ...list[idx], ...patch, updatedAt: Date.now() };
    saveAccounts(list);
  }
}

export function getSettings() {
  const saved = getStorage(SETTINGS_KEY, {});
  return { ...DEFAULT_SETTINGS, ...(saved || {}) };
}

export function saveSettings(patch) {
  const merged = { ...getSettings(), ...(patch || {}) };
  setStorage(SETTINGS_KEY, merged);
  return merged;
}

export function extractCookieField(ck = '', key = '') {
  if (!ck || !key) return '';
  const pairs = String(ck).split(';');
  for (const seg of pairs) {
    const eqIdx = seg.indexOf('=');
    if (eqIdx === -1) continue;
    const k = seg.slice(0, eqIdx).trim();
    const v = seg.slice(eqIdx + 1).trim();
    if (k === key) return v;
  }
  return '';
}

/**
 * 智能解析青龙格式串 `ck#salt#proxy` 或抓包原始文本（HttpCanary / Reqable / Charles）
 */
export function parseRawAccountInput(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) return [];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 检测是否为整段 HTTP 抓包头文本
  if (lines.some((l) => /^cookie\s*:/i.test(l))) {
    let ck = '';
    let salt = '';
    for (const line of lines) {
      const mCookie = line.match(/^cookie\s*:\s*(.+)$/i);
      if (mCookie) ck = mCookie[1].trim();
      const mSalt = line.match(/^(?:salt|x-salt|ks-salt|client_salt)\s*:\s*(.+)$/i);
      if (mSalt) salt = mSalt[1].trim();
    }
    if (ck) {
      const autoSalt = salt || extractSaltFromCookie(ck) || deriveDeterministicSalt(ck);
      return [{ ck, salt: autoSalt, proxy: '' }];
    }
  }

  const results = [];
  const rawEntries = text.includes('\n')
    ? lines
    : text.split(/&(?=[^#]*kuaishou\.api_st=)/g).map((s) => s.trim()).filter(Boolean);

  for (const item of rawEntries) {
    const parts = item.split('#');
    const ck = (parts[0] || '').trim();
    const explicitSalt = (parts[1] || '').trim();
    const proxy = (parts[2] || '').trim();
    if (ck) {
      const salt = explicitSalt || extractSaltFromCookie(ck) || deriveDeterministicSalt(ck);
      results.push({ ck, salt, proxy });
    }
  }
  return results;
}
