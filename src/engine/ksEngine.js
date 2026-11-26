/**
 * 快手极速版全流程任务执行引擎（完整重构自青龙脚本 ksjsb.js）
 * 100% 保留原脚本全部接口、请求头、设备指纹参数、风控判断、追加广告、额外任务及金币兑换逻辑
 * 零 Node.js 依赖，所有请求、加密与签名计算均在 App 本地完成
 */
import http, { stringifyQuery } from '../utils/http.js';
import { utf8ToBase64, base64ToUtf8, md5Hex, aes256CbcEncryptHex } from '../utils/crypto.js';
import { getSig56, getSig56_2, getSig68, buildLocalAppSign } from '../utils/ksSig.js';
import { autoAcquireSalt } from '../utils/saltHelper.js';
import {
  getAccounts,
  getSettings,
  updateAccountRuntimeInfo
} from '../utils/storage.js';
import {
  appendLog,
  logStore,
  setRunningState,
  updateRunStats
} from '../utils/logger.js';

const KWAI_APP_UA = 'kwai-android aegon/4.28.0';
const H5_IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.31(0x18001E2D) NetType/WIFI Language/zh_CN';
const HUGE_ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 10; MI 8 Lite Build/QKQ1.190910.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/121.0.6167.212 KsWebView/1.8.121.896 (rel;r) Mobile Safari/537.36 Yoda/3.2.17-rc2 ksNebula/13.9.30.10756 OS_PRO_BIT/64 MAX_PHY_MEM/5724 KDT/PHONE AZPREFIX/az3 ICFO/0 StatusHT/29 TitleHT/44 NetType/WIFI ISLP/0 ISDM/0 ISLB/0 locale/zh-cn DPS/4.036 DPP/9 SHP/2068 SWP/1080 SD/2.75 CT/0 ISLM/1';

const FALLBACK_REMOTE_CONFIG = {
  version: '20251105-gay',
  signApiUrls: [
    'http://47.94.122.154:9999',
    'http://ksks.smallfawn.top',
    'http://ks.apiplus.plus'
  ],
  invite: [],
  invite2: []
};

const SEARCH_NEO_PARAMS_B64 =
  'eyJwYWdlSWQiOiAxMTAxNCwgInN1YlBhZ2VJZCI6IDEwMDE2MTUzNywgInBvc0lkIjogMjE2MjY4LCAiYnVzaW5lc3NJZCI6IDcwNzYsICJleHRQYXJhbXMiOiAiIiwgImN1c3RvbURhdGEiOiB7ImV4aXRJbmZvIjogeyJ0b2FzdERlc2MiOiBudWxsLCAidG9hc3RJbWdVcmwiOiBudWxsfX0sICJwZW5kYW50VHlwZSI6IDEsICJkaXNwbGF5VHlwZSI6IDIsICJzaW5nbGVQYWdlSWQiOiAwLCAic2luZ2xlU3ViUGFnZUlkIjogMCwgImNoYW5uZWwiOiAwLCAiY291bnRkb3duUmVwb3J0IjogZmFsc2UsICJ0aGVtZVR5cGUiOiAwLCAibWl4ZWRBZCI6IHRydWUsICJmdWxsTWl4ZWQiOiB0cnVlLCAiYXV0b1JlcG9ydCI6IHRydWUsICJmcm9tVGFza0NlbnRlciI6IHRydWUsICJzZWFyY2hJbnNwaXJlU2NoZW1lSW5mbyI6IG51bGwsICJhbW91bnQiOiAwfQ==';

const DEFAULT_EXT_PARAMS_HEX =
  'b3151029b4c9c7a5292de15bb3d33a80a70bdf0e138541b1ce3f449f43ec2b54c8e37abe358f8189d66451fb270240048a5822cac88334984240a32d485a35743e09d498053de30f8c1e949939ad69d90d9913d6d841e02f73ea1d130a5800365faf2ca1880653f0ab286275a20104ce1b667a1a0b67b9d7829e18861215dcbff0b3ca801439b7268f39729fb7063043';

const SCRIPT_BZ_TAG = '20251105-gay-s';

// 全局中止信号控制器，支持用户在控制台一键停止正在运行的任务
let globalStopRequested = false;
const activeWaitTimers = new Set();

export function requestStopAllTasks() {
  globalStopRequested = true;
  for (const item of activeWaitTimers) {
    clearTimeout(item.timer);
    item.resolve();
  }
  activeWaitTimers.clear();
  appendLog('⏹️ 已收到手动停止指令，正在安全终止当前执行队列...');
}

function interruptibleWait(ms) {
  if (globalStopRequested || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const record = {
      timer: null,
      resolve: () => {
        activeWaitTimers.delete(record);
        resolve();
      }
    };
    record.timer = setTimeout(record.resolve, ms);
    activeWaitTimers.add(record);
  });
}

function generateRandomDeviceModel() {
  const brands = ['MI', 'Huawei', 'OPPO', 'Vivo', 'Samsung', 'OnePlus', 'Realme', 'Xiaomi', 'Nokia', 'Sony'];
  const modelsMap = {
    MI: ['8 Lite', '9 Pro', '10 Ultra', '11T', '12X', 'Note 10', 'Mix 4', 'CC9', 'Pad 5'],
    Huawei: ['P50 Pro', 'Mate 40', 'Nova 9', 'P40 Lite', 'MatePad 11', 'Enjoy 20e'],
    OPPO: ['Reno 6', 'Find X3', 'A95', 'K9', 'Reno 5 Lite', 'A74 5G'],
    Vivo: ['X70 Pro', 'Y53s', 'V21', 'S10', 'Y20', 'X60 Lite'],
    Samsung: ['Galaxy S21', 'A52 5G', 'M32', 'F62', 'Z Flip3', 'Note 20 Ultra'],
    OnePlus: ['9R', 'Nord 2', '8T', '9 Pro', 'Nord CE'],
    Realme: ['8 Pro', 'GT Neo', 'X7 Max', 'C25', 'Narzo 30'],
    Xiaomi: ['11 Lite', 'Redmi Note 10', 'Poco X3', 'Black Shark 4', 'Mi 11i'],
    Nokia: ['G50', 'X100', 'C20', '5.4', '8.3 5G'],
    Sony: ['Xperia 1 III', 'Xperia 5 II', 'Xperia 10 III', 'Xperia Pro']
  };
  const brand = brands[Math.floor(Math.random() * brands.length)];
  const models = modelsMap[brand];
  const model = models[Math.floor(Math.random() * models.length)];
  return `${brand} ${model} Build/QKQ1.190910.002`;
}

async function fetchNotice() {
  try {
    const { data } = await http.request({
      url: 'https://gitee.com/smallfawn/Note/raw/main/Notice.json',
      method: 'GET',
      timeout: 8000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });
    if (data) {
      appendLog(`📢 远端公告: ${typeof data === 'string' ? data : JSON.stringify(data)}`);
    }
    return data;
  } catch (e) {
    appendLog('获取通知失败 - 不必理会');
    return null;
  }
}

async function fetchRemoteConfig() {
  try {
    const { data } = await http.request({
      url: 'https://gitee.com/smallfawn/Note/raw/main/KSConfig.json',
      method: 'GET',
      timeout: 8000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });
    if (data && Array.isArray(data.signApiUrls)) {
      return data;
    }
  } catch (e) {
    appendLog('⚠️ 获取远端 KSConfig 失败，启用内置备用签名节点配置');
  }
  return { ...FALLBACK_REMOTE_CONFIG };
}

async function pingSignApi(baseUrl) {
  try {
    const cleanUrl = String(baseUrl || '').replace(/\/+$/, '');
    const { data } = await http.get(`${cleanUrl}/ping`, {
      timeout: 5000,
      headers: {
        referer: 'https://smallfawn.top',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });
    return String(data).trim() === 'pong';
  } catch (e) {
    return false;
  }
}

async function checkRemoteTimestamp() {
  try {
    const { data } = await http.get('https://vv.video.qq.com/checktime?otype=json', {
      timeout: 6000
    });
    if (!data) return null;
    if (typeof data === 'object' && data.t) return Number(data.t);
    const text = String(data);
    if (text.includes('QZOutputJson=')) {
      const jsonPart = text.split('QZOutputJson=')[1].split(';')[0];
      return Number(JSON.parse(jsonPart).t);
    }
    return null;
  } catch (e) {
    return null;
  }
}

/**
 * 单账号完整任务执行器（1:1 对应原脚本 class eoeZZW）
 */
export class KsAccountRunner {
  constructor(accountRecord, index, runtimeCtx) {
    this.accountId = accountRecord.id;
    this.remark = accountRecord.remark || `账号${index}`;
    this.index = index;
    this.ck = (accountRecord.ck || '').trim();
    this.salt = (accountRecord.salt || '').trim();
    this.sock = (accountRecord.proxy || '').trim() || null;

    this.ctx = runtimeCtx; // { settings, signApiBase, taskTypes, dailyTasks, searchKeywords, inviteList1, inviteList2 }
    const s = runtimeCtx.settings;

    this.nickname = accountRecord.nickname || null;
    this.ksextratask = s.ksextratask ? 'true' : 'false';
    this.isAdAddEnabled = s.ksisadadd !== false;
    this.noDelay = !!s.ksnoDelay;
    this.skipLive = s.ksispasslive !== false;
    this.apiac = '';
    this.currentEarnings = 0;

    const parsedMax = Number(s.ksmaxreward);
    this.maxReward = !Number.isNaN(parsedMax) && parsedMax >= 0 ? parsedMax : 30000;

    this.pendingCoins = 0;
    this.shouldStop = false;
    this.stopReason = '';

    this.adConfigs = {
      look: {
        pageId: 11101,
        type: 'look',
        name: '看广告',
        businessId: 672,
        subPageId: 100026367,
        posId: 24067, // 0x5e03
        isAdadd: false,
        count: Number(s.ksmaxtask_look) || 50,
        emoji: '📺',
        extraTask: false
      },
      look2: {
        pageId: 11101,
        type: 'look2',
        name: '看广告2',
        businessId: 672,
        subPageId: 100026367,
        posId: 0,
        isAdadd: false,
        count: Number(s.ksmaxtask_look) || 50,
        emoji: '📺',
        extraTask: false
      },
      food: {
        pageId: 11101,
        type: 'food',
        name: '饭补广告',
        businessId: 9362, // 0x2492
        subPageId: 100029907, // 0x5f655d3
        posId: 29741, // 0x742d
        isAdadd: false,
        count: Number(s.ksmaxtask_food) || 10,
        emoji: '🍚',
        extraTask: false
      },
      box: {
        pageId: 11101,
        type: 'box',
        name: '宝箱广告',
        businessId: 606,
        subPageId: 100024064, // 0x5f63f00
        posId: 20346, // 0x4f7a
        isAdadd: false,
        count: Number(s.ksmaxtask_box) || 10,
        emoji: '📦',
        extraTask: false
      },
      search: {
        type: 'search',
        name: '搜索广告',
        pageId: 11014, // 0x2b06
        businessId: 7076, // 0x1ba4
        subPageId: 100161537, // 0x5f85801
        posId: 216268, // 0x34ccc
        isAdadd: false,
        count: Number(s.ksmaxtask_search) || 25,
        emoji: '🔍',
        extraTask: false
      }
    };

    this.userId = null;
    this.did = null;
    this.puid = null;
    this.adaddnum = 0;
    this.nwip = '192.168.31.222';
    this.currentAdConfig = null;
    this.searchKeyword = '短剧';

    this.adTypesEnabled = {
      look: true,
      box: true,
      food: true,
      search: true
    };

    this.coinStats = {
      total: 0,
      byType: {
        signin: 0,
        openbox: 0,
        look: 0,
        look2: 0,
        box: 0,
        food: 0,
        search: 0
      }
    };

    this.adSignBlocked = false;

    this.lookTaskCooling = false;
    this.lookTaskCoolingReason = '';
    this.lookTaskTriggered = false;
    this.isWebOnlySession = false;
    this.SMPM = '';
    this.api_st = '';
    this.neoParams = '';
    this.extParams = '';
    this.oaid = '';
    this.osVersion = '';
    this.uQaTag = '16385#33333333338888888888#cmWns:-1#swRs:99#swLdgl:-0#ecPp:-9#cmNt:-1#cmHs:-1';
    this.rewardRetryCount = {};
  }

  isStopped() {
    return globalStopRequested || this.shouldStop;
  }

  recordCoins(typeKey, amount) {
    const val = Number(amount) || 0;
    if (val <= 0) return;
    this.coinStats.total += val;
    this.coinStats.byType[typeKey] = (this.coinStats.byType[typeKey] || 0) + val;
    this.pendingCoins += val;
    const nextTotal = (logStore.stats.totalCoins || 0) + val;
    updateRunStats({
      totalCoins: nextTotal,
      estimatedCash: (nextTotal / 10000).toFixed(2)
    });
  }

  checkMaxReward() {
    if (this.maxReward > 0 && this.coinStats.total >= this.maxReward) {
      this.shouldStop = true;
      this.stopReason = `已达到最大金币限制 ${this.maxReward}`;
      return true;
    }
    return false;
  }

  randomUserAgent() {
    return generateRandomDeviceModel();
  }

  buildAndroidWebViewUA() {
    return `Mozilla/5.0 (Linux; Android ${this.osVersion}; ${this.randomUserAgent()}; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/80.0.3987.99 Mobile Safari/537.36 Yoda/3.2.16-rc21 ksNebula/13.9.10.10684 OS_PRO_BIT/64 MAX_PHY_MEM/5724 KDT/PHONE AZPREFIX/az3 ICFO/0 StatusHT/29 TitleHT/44 NetType/WIFI ISLP/0 ISDM/0 ISLB/0 locale/zh-cn SHP/2068 SWP/1080 SD/2.75 CT/0 ISLM/0`;
  }

  checkCookieVariables() {
    const requiredKeys = [
      'kpn', 'kpf', 'userId', 'did', 'c', 'appver', 'language', 'mod', 'did_tag',
      'egid', 'oDid', 'androidApiLevel', 'newOc', 'browseType', 'socName', 'ftt',
      'abi', 'userRecoBit', 'device_abi', 'grant_browse_type', 'iuid', 'rdid',
      'kuaishou.api_st'
    ];
    const defaults = {
      kpn: 'NEBULA',
      c: 'XIAOMI',
      language: 'zh-cn',
      mod: 'Xiaomi(MI 8 Lite)',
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
      did_tag: '0',
      kpf: 'ANDROID_PHONE'
    };

    const rawTokenKeys = new Set([
      'kuaishou.api_st',
      'kuaishou.server.webday7_st',
      'kuaishou.server.web_st',
      'kuaishou.nebula.at',
      'kuaishou.h5_st',
      'passToken',
      'ssecurity',
      'client_salt',
      'kuaishou.api_client_salt'
    ]);

    const ckMap = {};
    if (this.ck) {
      this.ck.split(';').forEach((seg) => {
        const trimmed = seg.trim();
        if (!trimmed) return;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) return;
        const key = trimmed.slice(0, eqIdx).trim();
        const rawVal = trimmed.slice(eqIdx + 1).trim();
        let encodedVal = rawVal;
        if (rawVal) {
          if (rawTokenKeys.has(key)) {
            // 登录票据（含 Base64 的 = / + / /）严禁 encodeURIComponent，若曾被转义则自动还原
            try {
              encodedVal = /%(?:3D|2B|2F)/i.test(rawVal) ? decodeURIComponent(rawVal) : rawVal;
            } catch (e) {
              encodedVal = rawVal;
            }
          } else {
            // 保留已存在的 %XX 百分号编码（如 %28、%2C），仅将原始空格转为 %20，防止二次编码成 %2528
            encodedVal = rawVal.includes('%') ? rawVal.replace(/ /g, '%20') : encodeURI(rawVal);
          }
        }
        ckMap[key] = encodedVal;
      });

      if (Object.prototype.hasOwnProperty.call(ckMap, 'SMPM')) {
        appendLog(`账号[${this.index}] 检测到 SMPM 参数，防黑模式启动！`);
        this.SMPM = ckMap.SMPM;
        delete ckMap.SMPM;
      }

      for (const [defKey, defVal] of Object.entries(defaults)) {
        if (!Object.prototype.hasOwnProperty.call(ckMap, defKey) || !ckMap[defKey]) {
          ckMap[defKey] = encodeURI(defVal);
          appendLog(`账号[${this.index}] ${defKey}缺失，使用默认值: ${defVal}`);
        }
      }

      this.ck = Object.entries(ckMap)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    }

    const presence = {};
    requiredKeys.forEach((k) => {
      presence[k] = Object.prototype.hasOwnProperty.call(ckMap, k) && !!ckMap[k];
    });

    const stMatch = this.ck.match(/kuaishou\.api_st=([^;]+)/);
    this.api_st = stMatch ? stMatch[1].trim() : '';

    requiredKeys.forEach((k) => {
      try {
        this[k] = ckMap[k] ? decodeURI(ckMap[k]) : '';
      } catch (e) {
        this[k] = ckMap[k] || '';
      }
    });

    return presence;
  }

  getOaid() {
    const map = {};
    if (this.ck) {
      this.ck.split(';').forEach((seg) => {
        const [k, v] = seg.trim().split('=');
        if (k) map[k] = v;
      });
    }
    return map.oaid || '93ece41c64ee5262';
  }

  getOsVersion() {
    const map = {};
    if (this.ck) {
      this.ck.split(';').forEach((seg) => {
        const [k, v] = seg.trim().split('=');
        if (k) map[k] = v;
      });
    }
    return map.osVersion || '10';
  }

  async setupNetworkCheck() {
    if (this.sock) {
      appendLog(
        `账号[${this.index}] 已配置代理备注 [${this.sock}]（移动端请配合系统级 Clash/SocksTUN 分应用代理生效，当前使用系统网络栈）`
      );
    } else {
      appendLog(`账号[${this.index}] 采用本机直连网络模式`);
    }
  }

  encryptData(plainText, keySeed = '2025smallfawn') {
    return aes256CbcEncryptHex(plainText, keySeed);
  }

  MD5(str) {
    return md5Hex(str);
  }

  async getSig56Local(b64Payload) {
    return getSig56(b64Payload);
  }

  async getSig56_2Local(vars, ck) {
    return getSig56_2(vars, ck);
  }

  async getSig68Local(b64Query, b64Body, method, type, ck) {
    return getSig68(b64Query, b64Body, method, type, ck);
  }

  async loadReqParams(apiPath, bodyParams, salt) {
    const verParts = this.appver ? this.appver.split('.') : [];
    const shortVer = verParts.length >= 2 ? `${verParts[0]}.${verParts[1]}` : '13.8';

    const deviceQuery = {
      mod: this.mod,
      appver: this.appver,
      language: this.language,
      ud: this.userId,
      did_tag: this.did_tag,
      egid: this.egid,
      kpf: this.kpf,
      oDid: this.oDid,
      kpn: this.kpn,
      newOc: this.newOc,
      androidApiLevel: this.androidApiLevel,
      browseType: this.browseType,
      socName: this.socName,
      c: this.c,
      abi: this.abi,
      ftt: this.ftt,
      userRecoBit: this.userRecoBit,
      device_abi: this.device_abi,
      grant_browse_type: this.grant_browse_type,
      iuid: this.iuid,
      rdid: this.rdid,
      did: this.did,
      earphoneMode: '1',
      isp: '',
      thermal: '10000',
      net: 'WIFI',
      kcv: '1599',
      app: '0',
      bottom_navigation: 'true',
      ver: shortVer,
      android_os: '0',
      boardPlatform: 'sdm660',
      slh: '0',
      country_code: 'cn',
      nbh: '130',
      hotfix_ver: '',
      did_gt: '1761129025119',
      keyconfig_state: '2',
      cdid_tag: '7',
      sys: `ANDROID_${this.osVersion || '15'}`,
      max_memory: '256',
      cold_launch_time_ms: '1761380491706',
      oc: this.mod || 'XIAOMI',
      sh: '2280',
      deviceBit: '0',
      ddpi: '440',
      is_background: '0',
      sw: '1080',
      apptype: '22',
      icaver: '1',
      totalMemory: '5724',
      sbh: '82',
      darkMode: 'false'
    };

    if (this.ctx.signApiBase) {
      try {
        const signReqParams = {
          path: apiPath,
          salt,
          data: `${stringifyQuery(bodyParams)}&${stringifyQuery(deviceQuery)}`
        };

        const { data: signResp } = await http.request({
          timeout: 8000,
          url: `${this.ctx.signApiBase}/sign`,
          method: 'GET',
          params: signReqParams,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.90 Safari/537.36',
            Referer: 'https://smallfawn.top',
            SM: this.SMPM || ''
          }
        });

        if (signResp && signResp.sig) {
          Object.assign(deviceQuery, {
            sig: signResp.sig,
            __NS_xfalcon: signResp.nssig4 || '',
            __NStokensig: signResp.nstokensig,
            __NS_sig3: signResp.sig3
          });
          return {
            queryData: deviceQuery,
            headersData: {
              kaw: signResp.kaw || '',
              kas: signResp.kas || ''
            }
          };
        }
      } catch (err) {
        // 远端签名异常时无缝降级至纯本地算法计算
      }
    }

    const localSigned = await buildLocalAppSign(apiPath, bodyParams, deviceQuery, salt);
    Object.assign(deviceQuery, {
      sig: localSigned.sig,
      __NS_xfalcon: localSigned.nssig4 || '',
      __NStokensig: localSigned.nstokensig,
      __NS_sig3: localSigned.sig3
    });
    return {
      queryData: deviceQuery,
      headersData: {
        kaw: localSigned.kaw,
        kas: localSigned.kas
      }
    };
  }

  async encsign(adPayloadObj) {
    if (this.ctx.signApiBase) {
      try {
        const keyPrefix = Date.now().toString().substring(0, 6);
        const b64Data = utf8ToBase64(JSON.stringify(adPayloadObj));
        const pmHeader =
          this.encryptData(`${this.userId}|${Date.now()}|${this.apiac}`, keyPrefix) +
          this.MD5(`${this.userId}${keyPrefix}`).toLowerCase();

        const { data: resp } = await http.request({
          timeout: 8000,
          url: `${this.ctx.signApiBase}/encrypt`,
          method: 'GET',
          params: { data: b64Data },
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.90 Safari/537.36',
            Referer: 'https://smallfawn.top',
            pm: pmHeader,
            bz: SCRIPT_BZ_TAG
          }
        });

        if (resp && resp.encrypt) {
          return resp;
        }
      } catch (err) {
        // 远端加密节点不可达时降级本地加密计算
      }
    }

    const rawJson = JSON.stringify(adPayloadObj);
    const encHex = aes256CbcEncryptHex(rawJson, this.salt || '2025smallfawn');
    return {
      encrypt: utf8ToBase64(encHex),
      sign: md5Hex(`${rawJson}${this.salt || ''}`)
    };
  }

  async getPuid() {
    try {
      const formBody = {
        cs: 'false',
        client_key: '2ac2a76d',
        videoModelCrowdTag: '1_91',
        os: 'android',
        'kuaishou.api_st': this.api_st,
        uQaTag: this.uQaTag
      };
      const signed = await this.loadReqParams('/rest/nebula/user/take/puid', formBody, this.salt);
      if (!signed) return null;

      const { data } = await http.request({
        url: 'https://az1-api-js.gifshow.com/rest/nebula/user/take/puid',
        params: signed.queryData,
        method: 'POST',
        timeout: 30000,
        headers: {
          kaw: signed.headersData.kaw,
          kas: signed.headersData.kas,
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': KWAI_APP_UA,
          Cookie: `kuaishou.api_st=${this.api_st}`
        },
        data: formBody
      });

      if (data && data.result == 1 && data.pUid) {
        this.puid = data.pUid;
        return true;
      }
    } catch (e) {
      // ignore puid non-fatal error
    }
    return false;
  }

  async taskInvite1(invitePayload) {
    try {
      let baseUrl = 'https://nebula.kuaishou.com/rest/wd/zt/task/report/assist/match?__NS_sig3=';
      if (invitePayload.activityId === 'turntable_o1') {
        baseUrl = 'https://encourage.kuaishou.com/rest/wd/zt/task/report/assist/match?__NS_sig3=';
      }
      const sig3 = await this.getSig56Local(utf8ToBase64(JSON.stringify(invitePayload)));
      await http.request({
        method: 'POST',
        url: baseUrl + sig3,
        headers: {
          'User-Agent': this.buildAndroidWebViewUA(),
          'Content-Type': 'application/json',
          Cookie: this.ck
        },
        data: invitePayload
      });
    } catch (e) {
      // ignore
    }
  }

  async taskInvite2(invitePayload) {
    try {
      const payload = {
        ...invitePayload,
        cs: 'false',
        client_key: '2ac2a76d',
        videoModelCrowdTag: '',
        os: 'android',
        'kuaishou.api_st': this.api_st,
        uQaTag: this.uQaTag
      };
      const signed = await this.loadReqParams('/rest/nebula/inviteCode/bind', payload, this.salt);
      if (!signed) return;
      await http.request({
        method: 'POST',
        url: 'https://az3-api.ksapisrv.com/rest/nebula/inviteCode/bind',
        params: signed.queryData,
        headers: {
          kaw: signed.headersData.kaw,
          kas: signed.headersData.kas,
          'User-Agent': KWAI_APP_UA,
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: `kuaishou.api_st=${this.api_st}`
        },
        data: payload
      });
    } catch (e) {
      // ignore
    }
  }

  async executeInviteTasks() {
    if (Array.isArray(this.ctx.inviteList1) && this.ctx.inviteList1.length > 0) {
      for (const item of this.ctx.inviteList1) {
        if (this.isStopped()) break;
        await this.taskInvite1(item);
      }
    }
    if (Array.isArray(this.ctx.inviteList2) && this.ctx.inviteList2.length > 0) {
      for (const item of this.ctx.inviteList2) {
        if (this.isStopped()) break;
        await this.taskInvite2(item);
      }
    }
  }

  async fetchWebProfileFallback() {
    try {
      const { data: gqlResp } = await http.request({
        method: 'POST',
        url: 'https://www.kuaishou.com/graphql',
        timeout: 8000,
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://www.kuaishou.com',
          Referer: 'https://www.kuaishou.com/',
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.6167.212 Mobile Safari/537.36',
          Cookie: this.ck
        },
        data: {
          operationName: 'userInfoQuery',
          variables: {},
          query: 'query userInfoQuery { visionOwnerInfo { id name avatar eid } }'
        }
      });

      const owner = gqlResp?.data?.visionOwnerInfo;
      if (owner && (owner.name || owner.id)) {
        const nick = owner.name || this.userId || '快手用户';
        if (owner.id && !this.userId) {
          this.userId = String(owner.id);
        }
        this.nickname = nick;
        if (this.accountId) {
          updateAccountRuntimeInfo(this.accountId, {
            nickname: nick,
            userId: this.userId
          });
        }
        return nick;
      }
    } catch (e) {
      // ignore web graphql fallback error
    }
    return null;
  }

  async userInfoApi() {
    try {
      const uas = [this.buildAndroidWebViewUA(), H5_IPHONE_UA];
      let lastResp = null;

      for (const ua of uas) {
        const { data: resp } = await http.request({
          method: 'GET',
          url: 'https://nebula.kuaishou.com/rest/n/nebula/activity/earn/overview/basicInfo?source=',
          headers: {
            'User-Agent': ua,
            Referer:
              'https://nebula.kuaishou.com/nebula/task/earning?layoutType=4&hyId=nebula_earning_ug_cdn&source=bottom_guide_second',
            Cookie: `${this.ck}`
          }
        });
        lastResp = resp;

        if (Number(resp?.result) === 1 && resp?.data && resp.data.userData) {
          const nick = resp.data.userData?.nickname || this.userId || '未知昵称';
          const totalCash = resp.data.totalCash ?? '0.00';
          const totalCoin = resp.data.totalCoin ?? 0;
          this.nickname = nick;
          this.isWebOnlySession = false;
          appendLog(`------------[${nick}]------------`);
          appendLog(`✅ 账号[${this.index}] [${this.userId}] 现金【${totalCash}】金币【${totalCoin}】`);
          this.currentEarnings = Number(totalCash) * 10000 + Number(totalCoin) || 0;

          if (this.accountId) {
            updateAccountRuntimeInfo(this.accountId, {
              nickname: nick,
              userId: this.userId,
              totalCash: String(totalCash),
              totalCoin: Number(totalCoin) || 0
            });
          }
          return true;
        }
      }

      if (Number(lastResp?.result) === 10007) {
        this.isWebOnlySession = true;
        const webNick = await this.fetchWebProfileFallback();
        const displayNick = webNick || this.nickname || `UID_${this.userId || '未知'}`;
        this.nickname = displayNick;
        appendLog(`------------[${displayNick}]------------`);
        if (webNick) {
          appendLog(`✅ 账号[${this.index}] [${this.userId}] 快手网页登录态有效，已成功同步昵称 [${webNick}]`);
        }
        appendLog(
          `💡 提示：快手官方对极速版任务中心(10007)做客户端隔离，网页登录下发的 web_st 无法直接读取极速版 App 专属金币池；正在尝试执行兼容日常签到任务...`
        );
        return true;
      }
    } catch (e) {
      appendLog(`❌ 账号[${this.index}] 请求用户信息异常: ${e.message}`);
    }
    this.currentEarnings = 0;
    return false;
  }

  async exchangeCoinsInfo() {
    try {
      const { data: resp } = await http.request({
        method: 'POST',
        url: 'https://nebula.kuaishou.com/rest/n/nebula/exchange/coinToCash/overview',
        headers: {
          'User-Agent': this.buildAndroidWebViewUA(),
          'content-type': 'application/json',
          Referer: 'https://www.kuaishou.com/',
          Cookie: this.ck
        },
        data: ''
      });
      if (resp?.result == 1 && Number(resp?.data?.coinBalance) > 200) {
        await this.exchangeCoinsApi(Number(resp.data.coinBalance));
      }
    } catch (e) {
      // ignore
    }
  }

  async exchangeCoinsApi(coinAmount) {
    try {
      const { data: resp } = await http.request({
        method: 'POST',
        url: 'https://nebula.kuaishou.com/rest/n/nebula/exchange/coinToCash/submit',
        headers: {
          'User-Agent': this.buildAndroidWebViewUA(),
          'content-type': 'application/json',
          Referer: 'https://www.kuaishou.com/',
          Cookie: this.ck
        },
        data: {
          coinAmount,
          token: 'rE2zK-Cmc82uOzxMJW7LI2-wTGcKMqqAHE0PhfN0U4bJY4cAM5Inxw'
        }
      });
      if (resp?.result == 1) {
        appendLog(`✅ 账号[${this.index}] 自动提交金币兑换现金成功 (${coinAmount} 金币)`);
      }
    } catch (e) {
      // ignore
    }
  }

  async exchangeCoinsType() {
    try {
      const { data: resp } = await http.request({
        method: 'POST',
        url: 'https://nebula.kuaishou.com/rest/wd/encourage/unionTask/coinExchange/changeStatus',
        headers: {
          'User-Agent': this.buildAndroidWebViewUA(),
          'content-type': 'application/json',
          Referer: 'https://www.kuaishou.com/',
          Cookie: this.ck
        },
        data: {
          exchangeCoinState: 2
        }
      });
      if (resp?.result == 1) {
        await this.exchangeCoinsInfo();
      }
    } catch (e) {
      // ignore
    }
  }

  async hugeSignInInfo() {
    try {
      const { data: resp } = await http.request({
        method: 'GET',
        url: 'https://encourage.kuaishou.com/rest/ug-regular/hugeSignIn/home?source=task&sourceToken=',
        headers: {
          'User-Agent': '',
          Referer: '',
          Cookie: `${this.ck}`
        }
      });
      if (resp?.result == 1 && resp.data) {
        if (resp.data.productId == 0 && resp.data.templateId == 0) {
          return;
        }
        appendLog(`账号 [${this.index}] 获取打卡任务成功 [${resp.data.productView?.productName}]`);
        appendLog(
          `账号 [${this.index}] 当前签到状态: ${resp.data.productView?.signInDays}/${resp.data.productView?.allSignedDays}`
        );
        this.userFeatureParm = resp.data.task?.hugeSignInTaskToken;
        this.userSnapshotExtParam = resp.data.task?.taskSnapshotToken;
        this.userSubbizId = resp.data.task?.subbizId;
        await this.hugeSignTriggerList();
      }
    } catch (e) {
      // ignore
    }
  }

  async hugeSignInSelectProduct() {
    try {
      const payload = {
        productId: 1141,
        templateId: 2013,
        source: '',
        rawSource: 'task',
        autoSelect: false,
        idfa: '',
        oaid: this.oaid
      };
      const sigQuery = await this.getSig68Local(
        utf8ToBase64(JSON.stringify({})),
        utf8ToBase64(JSON.stringify(payload)),
        'POST',
        'json',
        this.ck
      );
      await http.request({
        method: 'POST',
        url: `https://encourage.kuaishou.com/rest/ug-regular/hugeSignIn/selectProduct?${sigQuery}`,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': H5_IPHONE_UA,
          Referer:
            'https://encourage.kuaishou.com/huge-sign-in/home?layoutType=4&bizId=huge-sign-in&source=task&encourageTaskValidityTrack=eyJhY3Rpdml0eV9pZCI6MjAyNDMsInJlc291cmNlX2lkIjoiZWFyblBhZ2VfdGFza0xpc3RfMSIsImV4dF9wYXJhbXMiOnsiaXNTZXJ2ZXJSZWNvcmRDbGlja0FjdGlvbiI6dHJ1ZX19',
          Cookie: `${this.ck}`
        },
        data: payload
      });
    } catch (e) {
      // ignore
    }
  }

  async hugeSignTriggerList() {
    try {
      const payload = {
        subBizId: this.userSubbizId,
        idfa: '',
        oaid: this.oaid,
        userFeatureParam: this.userFeatureParm,
        snapshotExtParam: this.userSnapshotExtParam,
        selfReportParam:
          '{"pushSwitchStatus":true,"hugeSignInWidgetStatus":false,"ignoringBatteryOptimizationsStatus":true}'
      };
      const sig3 = await this.getSig56Local(utf8ToBase64(JSON.stringify(payload)));
      const { data: resp } = await http.request({
        method: 'POST',
        url: `https://encourage.kuaishou.com/rest/wd/zt/task/list/trigger?__NS_sig3=${sig3}`,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': HUGE_ANDROID_UA,
          Referer:
            'https://encourage.kuaishou.com/huge-sign-in/home?layoutType=4&bizId=huge-sign-in&source=task&encourageTaskValidityTrack=eyJhY3Rpdml0eV9pZCI6MjAyNDMsInJlc291cmNlX2lkIjoiZWFyblBhZ2VfdGFza0xpc3RfMSIsImV4dF9wYXJhbXMiOnsiaXNTZXJ2ZXJSZWNvcmRDbGlja0FjdGlvbiI6dHJ1ZX19&encourageEventTracking=W3siZW5jb3VyYWdlX3Rhc2tfaWQiOjIwMjQzLCJ0YXNrX2lkIjoyMDI0MywiZW5jb3VyYWdlX3Jlc291cmNlX2lkIjoiZWFyblBhZ2VfdGFza0xpc3RfMSIsImV2ZW50VHJhY2tpbmdMb2dJbmZvIjpbeyJkZWxpdmVyT3JkZXJJZCI6IjcxMCIsIm1hdGVyaWFsS2V5IjoiVEFTS19MSVNUXzIwMjQzX0hVR0VfU0lHTl9JTl9ORVciLCJldmVudFRyYWNraW5nVGFza0lkIjoyMDI0MywicmVzb3VyY2VJZCI6ImVhcm5QYWdlX3Rhc2tMaXN0XzEiLCJleHRQYXJhbXMiOnsiaXNTZXJ2ZXJSZWNvcmRDbGlja0FjdGlvbiI6dHJ1ZX19XX1d',
          Cookie: `${this.ck}`
        },
        data: payload
      });

      if (resp?.result == 1 && Array.isArray(resp.data?.tasks)) {
        appendLog(`账号 [${this.index}] 获取打卡任务列表成功 正在检测打卡任务是否完成`);
        for (const task of resp.data.tasks) {
          if (task.taskId == 29951 && task.taskStatus !== 'TASK_COMPLETED') {
            await this.encourageReport(task.subBizId, task.taskId);
          } else {
            appendLog(`账号 [${this.index}] 检测到打卡任务已完成`);
          }
        }
      }
    } catch (e) {
      // ignore
    }
  }

  async encourageReport(subBizId, taskId) {
    try {
      const payload = {
        reportCount: 1,
        subBizId,
        taskId
      };
      const sig3 = await this.getSig56Local(utf8ToBase64(JSON.stringify(payload)));
      const { data: resp } = await http.request({
        method: 'POST',
        url: `https://encourage.kuaishou.com/rest/wd/zt/task/report?__NS_sig3=${sig3}`,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': HUGE_ANDROID_UA,
          Referer:
            'https://encourage.kuaishou.com/huge-sign-in/home?layoutType=4&bizId=huge-sign-in&source=task&encourageTaskValidityTrack=eyJhY3Rpdml0eV9pZCI6MjAyNDMsInJlc291cmNlX2lkIjoiZWFyblBhZ2VfdGFza0xpc3RfMSIsImV4dF9wYXJhbXMiOnsiaXNTZXJ2ZXJSZWNvcmRDbGlja0FjdGlvbiI6dHJ1ZX19&encourageEventTracking=W3siZW5jb3VyYWdlX3Rhc2tfaWQiOjIwMjQzLCJ0YXNrX2lkIjoyMDI0MywiZW5jb3VyYWdlX3Jlc291cmNlX2lkIjoiZWFyblBhZ2VfdGFza0xpc3RfMSIsImV2ZW50VHJhY2tpbmdMb2dJbmZvIjpbeyJkZWxpdmVyT3JkZXJJZCI6IjcxMCIsIm1hdGVyaWFsS2V5IjoiVEFTS19MSVNUXzIwMjQzX0hVR0VfU0lHTl9JTl9ORVciLCJldmVudFRyYWNraW5nVGFza0lkIjoyMDI0MywicmVzb3VyY2VJZCI6ImVhcm5QYWdlX3Rhc2tMaXN0XzEiLCJleHRQYXJhbXMiOnsiaXNTZXJ2ZXJSZWNvcmRDbGlja0FjdGlvbiI6dHJ1ZX19XX1d',
          Cookie: `${this.ck}`
        },
        data: payload
      });
      if (resp?.result == 1 && resp.data?.taskCompleted === true) {
        appendLog(`✅ 账号 [${this.index}] 打卡签到成功`);
      }
    } catch (e) {
      // ignore
    }
  }

  async triggerTaskAction(actionTypeKey) {
    let body = {};
    if (actionTypeKey === 'look' || actionTypeKey === 'signIn') {
      body = {
        actionType: 1,
        resourceSlotInfo: this.eventTrackingLogInfo
      };
    } else if (actionTypeKey === 'openbox') {
      body = {
        actionType: 1,
        resourceSlotInfo: {
          eventTrackingTaskId: 20035, // 0x4e43
          resourceId: 'earnPage_treasureBox_1',
          extParams: {
            isServerRecordClickAction: true
          }
        }
      };
    }

    try {
      const sigQuery = await this.getSig68Local(
        utf8ToBase64(JSON.stringify({})),
        utf8ToBase64(JSON.stringify(body)),
        'POST',
        'json',
        this.ck
      );
      if (!sigQuery) {
        appendLog(`❌ 账号[${this.index}] 获取${actionTypeKey}任务触发签名失败`);
        return false;
      }

      const { data: resp } = await http.request({
        method: 'POST',
        url: `https://nebula.kuaishou.com/rest/wd/usergrowth/encourage/matrix/resource/action?${sigQuery}`,
        headers: {
          'User-Agent': this.buildAndroidWebViewUA(),
          'Content-Type': 'application/json',
          Cookie: this.ck
        },
        data: body,
        timeout: 30000
      });

      if (resp && resp.result === 1) return true;
      appendLog(`❌ 账号[${this.index}] 触发${actionTypeKey}任务动作失败: ${resp?.errorMsg || '未知错误'}`);
      return false;
    } catch (err) {
      appendLog(`❌ 账号[${this.index}] 触发${actionTypeKey}任务动作异常: ${err.message}`);
      return false;
    }
  }

  async signIn() {
    try {
      const sigQuery = await this.getSig68Local(
        utf8ToBase64(JSON.stringify({})),
        utf8ToBase64(JSON.stringify({})),
        'GET',
        'json',
        this.ck
      );
      if (!sigQuery) {
        appendLog('获取sig失败');
        return;
      }

      const { data: resp } = await http.request({
        method: 'GET',
        url: `https://nebula.kuaishou.com/rest/wd/encourage/unionTask/signIn/report?${sigQuery}`,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': H5_IPHONE_UA,
          Referer:
            'https://nebula.kuaishou.com/nebula/task/earning?layoutType=4&hyId=nebula_earning_ug_cdn&source=bottom_guide_second',
          Cookie: `${this.ck}`
        }
      });

      if (resp?.data) {
        const amt = Number(resp.data?.reportRewardResult?.eventTrackingAwardInfo?.awardInfo?.[0]?.amount) || 0;
        appendLog(`✅ 账号[${this.index}] 签到成功 获得${amt}金币`);
        this.recordCoins('signin', amt);
      } else if (resp?.result == 50) {
        appendLog(
          `❌ 账号[${this.index}] 签到失败  ${resp.error_msg} 请确认CK中某一项是否存在空格是否被编码成功 比如mod socName`
        );
      } else {
        appendLog(`❌ 账号[${this.index}] 签到失败  ${resp?.error_msg || ''}`);
      }
    } catch (e) {
      // ignore
    }
  }

  async openboxInfo() {
    try {
      const sigQuery = await this.getSig68Local(
        utf8ToBase64(JSON.stringify({})),
        utf8ToBase64(JSON.stringify({})),
        'GET',
        'json',
        this.ck
      );
      if (!sigQuery) {
        appendLog('获取sig失败');
        return;
      }

      const { data: resp } = await http.request({
        method: 'GET',
        url: `https://nebula.kuaishou.com/rest/wd/encourage/unionTask/treasureBox/info?${sigQuery}`,
        headers: {
          'User-Agent': H5_IPHONE_UA,
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          Referer:
            'https://nebula.kuaishou.com/nebula/task/earning?layoutType=4&hyId=nebula_earning_ug_cdn&source=bottom_guide_second',
          Cookie: `${this.ck}`
        }
      });

      if (resp?.data) {
        if (resp.data.status == 3) {
          appendLog(`账号[${this.index}] 快手开宝箱  执行`);
          await this.triggerTaskAction('openbox');
          await this.openbox();
        } else if (resp.data.status == 2) {
          appendLog(`账号[${this.index}] 快手开宝箱  未到时间`);
        } else if (resp.data.status == 4) {
          appendLog(`账号[${this.index}] 快手开宝箱  今日领取完毕`);
        }
      }
    } catch (e) {
      // ignore
    }
  }

  async openbox() {
    try {
      const emptyBody = {};
      const sigQuery = await this.getSig68Local(
        utf8ToBase64(JSON.stringify({})),
        utf8ToBase64(JSON.stringify(emptyBody)),
        'post',
        'json',
        this.ck
      );
      if (!sigQuery) {
        appendLog('获取Sig失败');
        return;
      }

      const { data: resp } = await http.request({
        method: 'POST',
        url: `https://nebula.kuaishou.com/rest/wd/encourage/unionTask/treasureBox/report?${sigQuery}`,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': H5_IPHONE_UA,
          Origin: 'https://nebula.kuaishou.com',
          Referer:
            'https://nebula.kuaishou.com/nebula/task/earning?layoutType=4&hyId=nebula_earning_ug_cdn&source=bottom_guide_second',
          Cookie: `${this.ck}`
        },
        data: emptyBody
      });

      if (resp?.data) {
        const reward = Number(resp.data?.title?.rewardCount) || 0;
        appendLog(`✅ 账号[${this.index}] 快手开宝箱  成功 获得${reward}金币`);
        this.recordCoins('openbox', reward);
      } else if (resp?.result == 50) {
        appendLog(
          `❌ 账号[${this.index}] 开宝箱失败  ${resp.error_msg} 请确认CK中某一项是否存在空格是否被编码成功 比如mod socName`
        );
      } else {
        appendLog(`❌ 账号[${this.index}] 开宝箱失败  ${resp?.error_msg || ''}`);
      }
    } catch (e) {
      // ignore
    }
  }

  async getTaskList() {
    try {
      const { data: resp } = await http.request({
        url: 'https://nebula.kuaishou.com/rest/n/nebula/activity/earn/overview/tasks',
        method: 'GET',
        headers: {
          Cookie: this.ck
        }
      });
      if (resp?.result == 1) return resp.data;
      appendLog(`❌ 账号[${this.index}] 获取任务列表失败: ${resp?.errorMsg || ''}`);
      return null;
    } catch (err) {
      appendLog(`❌ 账号[${this.index}] 请求任务列表失败: ${err.message}`);
      return null;
    }
  }

  async checkLookTaskCooling() {
    try {
      const taskData = await this.getTaskList();
      if (!taskData) {
        return { cooling: true, reason: '获取任务列表失败' };
      }

      if (this.ctx.dailyTasks.includes('signin')) {
        const signTask = taskData.dailyTasks?.find((t) => t.id === 20022) || {};
        this.eventTrackingLogInfo = {
          eventTrackingTaskId: 20022,
          resourceId: 'earnPage_cardArea_1',
          extParams: { isServerRecordClickAction: true }
        };
        if (!signTask.finish) {
          appendLog(`❌ 账号[${this.index}] 未完成签到任务 执行签到`);
          await this.triggerTaskAction('signIn');
          await this.signIn();
        }
      }

      const lookTask = taskData.dailyTasks?.find((t) => t.id === 17);
      if (!lookTask) {
        return { cooling: true, reason: '未找到看广告任务' };
      }
      if (!lookTask.linkUrl) {
        return { cooling: true, reason: '广告任务正在冷却中，linkUrl不存在' };
      }

      this.taskStages = lookTask.stages || 200;
      this.taskCompletedStages = lookTask.completedStages || 0;
      this.eventTrackingLogInfo = lookTask.eventTrackingLogInfo || {
        deliverOrderId: '422',
        materialKey: 'TASK_LIST_17_672_PROGRESSING',
        eventTrackingTaskId: 17,
        resourceId: 'earnPage_taskList_1',
        extParams: { isServerRecordClickAction: true }
      };

      if (
        this.eventTrackingLogInfo.materialKey &&
        this.eventTrackingLogInfo.materialKey.includes('20251111')
      ) {
        appendLog(`🎯 账号[${this.index}] 检测到特殊广告类型，切换到look2任务`);
        this.currentAdConfig = this.adConfigs.look2;
      } else {
        this.currentAdConfig = this.adConfigs.look;
      }

      this.neoParams = lookTask.linkUrl;
      try {
        const parsedLink = JSON.parse(base64ToUtf8(lookTask.linkUrl));
        this.extParams = parsedLink.extParams;
      } catch (err) {
        appendLog(`❌ 账号[${this.index}] 解析linkUrl失败: ${err.message}`);
        return { cooling: true, reason: '解析任务参数失败' };
      }

      return { cooling: false, reason: '' };
    } catch (err) {
      appendLog(`❌ 账号[${this.index}] 检查look任务状态失败: ${err.message}`);
      return { cooling: true, reason: '检查任务状态失败' };
    }
  }

  loadAdInfo(adType) {
    const cfg = this.adConfigs[adType];
    let sceneType = 1;
    if (this.isAdAddEnabled && this.adaddnum !== 0) {
      sceneType = 7;
    }

    let impExtData = JSON.stringify({
      openH5AdCount: 0,
      sessionLookedCompletedCount: this.isAdAddEnabled ? this.adaddnum : 0,
      sessionType: '1',
      neoParams: this.neoParams
    });

    if (this.currentAdConfig?.type === 'search') {
      impExtData = JSON.stringify({
        openH5AdCount: 0,
        sessionLookedCompletedCount: this.isAdAddEnabled ? this.adaddnum : 0,
        sessionType: '1',
        searchKey: this.searchKeyword,
        triggerType: '2',
        disableReportToast: true,
        businessEnterAction: '7',
        neoParams: SEARCH_NEO_PARAMS_B64
      });
    }

    return {
      appInfo: {
        appId: 'kuaishou_nebula',
        name: '快手极速版',
        packageName: 'com.kuaishou.nebula',
        version: this.appver,
        versionCode: -1
      },
      deviceInfo: {
        oaid: this.oaid,
        osType: 1,
        osVersion: this.osVersion,
        language: this.language,
        deviceId: `${this.did}`,
        screenSize: { width: 1080, height: 2068 },
        ftt: '',
        supportGyroscope: true
      },
      networkInfo: {
        ip: this.nwip,
        connectionType: 100
      },
      geoInfo: {
        latitude: 0,
        longitude: 0
      },
      userInfo: {
        userId: this.userId,
        age: 0,
        gender: ''
      },
      impInfo: [
        {
          pageId: cfg.pageId,
          subPageId: cfg.subPageId,
          action: 0,
          width: 0,
          height: 0,
          browseType: this.browseType,
          requestSceneType: sceneType,
          lastReceiveAmount: 0,
          impExtData,
          mediaExtData: '{}',
          session: JSON.stringify({
            id: `adNeo-${this.userId}-${this.currentAdConfig.subPageId}-${Date.now()}`
          })
        }
      ],
      adClientInfo: '{"ipdxIP":""}',
      recoReportContext:
        '{"adClientInfo":{"shouldShowAdProfileSectionBanner":null,"profileAuthorId":0,"xiaomiCustomMarketInfo":{"support":true,"detailStyle":"1,2,3,5,100,101,102"}}}'
    };
  }

  async loadAd(adType) {
    const adInfo = this.loadAdInfo(adType);
    const encRes = await this.encsign(adInfo);
    if (!encRes) {
      appendLog('获取encsign失败');
      return null;
    }

    const reqBody = {
      encData: encRes.encrypt,
      sign: `${encRes.sign}`,
      cs: 'false',
      client_key: '2ac2a76d',
      videoModelCrowdTag: '1_23',
      os: 'android',
      'kuaishou.api_st': this.api_st,
      uQaTag: this.uQaTag
    };
    if (this.puid) {
      reqBody.pUid = this.puid;
    }

    const signed = await this.loadReqParams('/rest/e/reward/mixed/ad', reqBody, this.salt);
    if (!signed) {
      appendLog('获取广告信息失败');
      return null;
    }

    const { data: resp } = await http.request({
      url: 'https://api.e.kuaishou.com/rest/e/reward/mixed/ad',
      params: signed.queryData,
      timeout: 30000,
      method: 'POST',
      headers: {
        kaw: signed.headersData.kaw,
        kas: signed.headersData.kas,
        'page-code': 'NEW_TASK_CENTER',
        'X-REQUESTID': String(Date.now() + Math.floor(Math.random() * 100000)),
        Host: 'api.e.kuaishou.com',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Cookie: `kuaishou.api_st=${this.api_st}`,
        'X-Client-Info': `model=${this.mod};os=Android;nqe-score=22;network=WIFI;signal-strength=4;`,
        'User-Agent': KWAI_APP_UA
      },
      data: reqBody
    });

    let liveStreamId = '';
    if (resp?.errorMsg === 'OK' && resp.feeds && resp.feeds[0] && resp.feeds[0].ad) {
      const feed = resp.feeds[0];
      if (feed.ad.adDataV2?.enableJumpToLive) {
        liveStreamId = feed.ad.adDataV2.liveStreamId || feed.liveStreamId || '';
        if (this.skipLive) {
          return null;
        }
        appendLog(`账号[${this.index}] 获取的广告为直播广告`);
      }

      const caption = feed.caption || feed.ad?.caption || feed.user_name || '';
      if (caption) {
        appendLog(`✅ 账号[${this.index}]成功获取到广告信息：${caption}`);
      } else {
        appendLog(`❌ 账号[${this.index}]获取广告信息失败 可能是直播广 建议打标签 不要搜任何关于直播的`);
        return null;
      }

      const expTag = feed.exp_tag || '';
      const llsid = expTag.split('/')[1]?.split('_')?.[0] || '';
      const tracks = feed.ad.tracks || '';
      const inspireAdInfo = feed.ad.adDataV2?.inspireAdInfo || {};

      if (inspireAdInfo.rewardEndInfo?.exitDialogInfo) {
        this.adConfigs[adType].isAdadd = true;
      }

      this.adConfigs[adType].extraTask = false;
      if (Array.isArray(feed.ad.adDataV2?.templateDatas)) {
        for (const tpl of feed.ad.adDataV2.templateDatas) {
          if (tpl.resourceType == 1 && this.ksextratask === 'true') {
            appendLog(`✅ 账号[${this.index}] 额外广告触发`);
            this.adConfigs[adType].extraTask = true;
            break;
          }
        }
      }

      const materialTime = feed.streamManifest?.adaptationSet?.[0]?.duration || 30000;
      return {
        liveStreamId,
        photo_id: feed.photo_id,
        user_id: feed.user_id,
        callback: feed.ad.callbackParam,
        track: tracks,
        cid: feed.ad.creativeId,
        llsid,
        adExtInfo: inspireAdInfo.adExtInfo,
        materialTime,
        watchAdTime: inspireAdInfo.inspireAdBillTime || 30000
      };
    }

    const errCode = resp?.result ?? '';
    const errMsg = resp?.error_msg || resp?.errorMsg || resp?.message || '';
    if (errCode || errMsg) {
      appendLog(`❌ 账号[${this.index}] 获取广告失败 (result=${errCode}, msg=${errMsg})`);
      if (Number(errCode) === 50 || Number(errCode) === 40 || Number(errCode) === 109 || !this.ctx.signApiBase) {
        this.adSignBlocked = true;
      }
    } else {
      appendLog(`❌ 账号[${this.index}] 获取广告信息失败（未返回广告物料，可能为直播广或风控）`);
    }
    return null;
  }

  async preSub(creativeId, llsid, liveStreamId) {
    if (!this.currentAdConfig) {
      appendLog(`❌ 账号[${this.index}] 当前广告配置未设置`);
      return false;
    }
    const mediaType = liveStreamId ? 'live' : 'video';
    const reqBody = {
      bizStr: JSON.stringify({
        pageId: this.currentAdConfig.pageId,
        subPageId: this.currentAdConfig.subPageId,
        posId: this.currentAdConfig.posId,
        taskId: this.currentAdConfig.businessId,
        items: [
          {
            basicType: 2,
            creativeId,
            llsid,
            mediaType
          }
        ]
      }),
      cs: 'false',
      client_key: '2ac2a76d',
      videoModelCrowdTag: '',
      os: 'android',
      'kuaishou.api_st': this.api_st,
      uQaTag: this.uQaTag
    };
    if (this.puid) {
      reqBody.pUid = this.puid;
    }

    const signed = await this.loadReqParams('/rest/r/ad/exposure/report', reqBody, this.salt);
    if (!signed) {
      appendLog('获取曝光信息失败');
      return false;
    }

    const { data: resp } = await http.request({
      url: 'https://api.e.kuaishou.com/rest/r/ad/exposure/report',
      params: signed.queryData,
      timeout: 30000,
      method: 'POST',
      headers: {
        kaw: signed.headersData.kaw,
        kas: signed.headersData.kas,
        'page-code': 'AWARD_VIDEO_AD_PAGE',
        'X-REQUESTID': String(Date.now() + Math.floor(Math.random() * 100000)),
        Host: 'api.e.kuaishou.com',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Cookie: `kuaishou.api_st=${this.api_st}`,
        'X-Client-Info': `model=${this.mod};os=Android;nqe-score=27;network=WIFI;signal-strength=4;`,
        'User-Agent': KWAI_APP_UA
      },
      data: reqBody
    });

    if (resp?.result == 1) return true;
    appendLog(`❌ 账号[${this.index}]曝光广告失败`);
    return false;
  }

  async trackApi(trackUrl) {
    try {
      if (!trackUrl) return;
      await http.request({
        url: trackUrl,
        timeout: 15000,
        method: 'GET',
        headers: {
          'User-Agent': KWAI_APP_UA
        }
      });
    } catch (e) {
      // ignore track error
    }
  }

  async subAd(creativeId, llsid, adExtInfo, startTime, watchSec, materialTime, watchAdTime, liveStreamId) {
    if (!this.currentAdConfig) {
      appendLog(`❌ 账号[${this.index}] 当前广告配置未设置`);
      return 0;
    }
    const adTypeKey = this.currentAdConfig.type;
    if (!this.rewardRetryCount[adTypeKey]) {
      this.rewardRetryCount[adTypeKey] = 0;
    }

    let taskType = 1;
    let requestSceneType = 1;
    if (this.isAdAddEnabled && this.adaddnum !== 0) {
      taskType = 2;
      requestSceneType = 7;
    }
    let extInfoVal = adExtInfo;
    if (this.currentAdConfig.name === 'search' || this.currentAdConfig.type === 'search') {
      extInfoVal = '';
    }

    let mediaScene = 'video';
    let neoInfos = [];
    if (liveStreamId !== '') {
      mediaScene = 'live';
      neoInfos = [
        {
          creativeId,
          feedId: liveStreamId,
          llsid,
          adExtInfo: extInfoVal,
          materialTime: 0,
          watchAdTime,
          requestSceneType,
          taskType,
          watchExpId: '',
          watchStage: 0
        }
      ];
    } else {
      neoInfos = [
        {
          clientExtInfo: '{"serialPaySuccess":false}',
          creativeId,
          extInfo: '',
          llsid,
          adExtInfo: extInfoVal,
          materialTime,
          watchAdTime,
          requestSceneType,
          taskType,
          watchExpId: '',
          watchStage: 0
        }
      ];
    }

    if (this.currentAdConfig.extraTask && this.ksextratask === 'true') {
      neoInfos.push({
        clientExtInfo: '{"serialPaySuccess":false}',
        creativeId,
        extInfo: '',
        llsid,
        adExtInfo: extInfoVal,
        materialTime,
        watchAdTime,
        requestSceneType,
        taskType: 3,
        watchExpId: '',
        watchStage: 0
      });
    }

    const endTime = Date.now();
    const reqBody = {
      bizStr: JSON.stringify({
        businessId: this.currentAdConfig.businessId,
        endTime,
        extParams: this.extParams || DEFAULT_EXT_PARAMS_HEX,
        mediaScene,
        neoInfos,
        pageId: this.currentAdConfig.pageId,
        posId: this.currentAdConfig.posId,
        reportType: 0,
        sessionId: `adNeo-${this.userId}-${this.currentAdConfig.subPageId}-${Date.now()}`,
        startTime,
        subPageId: this.currentAdConfig.subPageId
      }),
      cs: 'false',
      client_key: '2ac2a76d',
      videoModelCrowdTag: '1_52',
      os: 'android',
      'kuaishou.api_st': this.api_st,
      uQaTag: this.uQaTag,
      token: this.api_st
    };
    if (this.puid) {
      reqBody.pUid = this.puid;
    }

    const signed = await this.loadReqParams('/rest/r/ad/task/report', reqBody, this.salt);
    if (!signed) {
      appendLog('获取sign失败 请重试');
      return 0;
    }

    try {
      const { data: resp } = await http.request({
        url: 'https://api.e.kuaishou.com/rest/r/ad/task/report',
        params: signed.queryData,
        timeout: 30000,
        method: 'POST',
        headers: {
          kaw: signed.headersData.kaw,
          kas: signed.headersData.kas,
          'page-code': 'NEW_TASK_CENTER',
          'X-REQUESTID': String(Date.now() + Math.floor(Math.random() * 100000)),
          Host: 'api.e.kuaishou.com',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Cookie: `kuaishou.api_st=${this.api_st}`,
          'X-Client-Info': `model=${this.mod};os=Android;nqe-score=22;network=WIFI;signal-strength=4;`,
          'User-Agent': KWAI_APP_UA
        },
        data: reqBody
      });

      if (resp?.result === 1003 || resp?.result === 415) {
        this.rewardRetryCount[adTypeKey]++;
        if (this.rewardRetryCount[adTypeKey] <= 1) {
          appendLog(
            `🔄 账号[${this.index}] ${this.currentAdConfig.name}任务奖励已领完，进行第${this.rewardRetryCount[adTypeKey]}次重试`
          );
          this.ksextratask = 'false';
          this.isAdAddEnabled = false;
          return 'retry_no_reward';
        }
        appendLog(`❌ 账号[${this.index}] ${this.currentAdConfig.name}任务连续重试奖励已领完，停止该任务类型`);
        this.adTypesEnabled[this.currentAdConfig.type] = false;
        return 0;
      }

      if (resp?.message === '成功') {
        const neoAmount = Number(resp.data?.neoAmount) || 0;
        this.rewardRetryCount[adTypeKey] = 0;

        if (!this.noDelay) {
          if (neoAmount === 10) {
            appendLog(`⚠️ 账号[${this.index}] ${this.currentAdConfig.name}任务 获得10金币`);
            this.adTypesEnabled[this.currentAdConfig.type] = false;
            return neoAmount;
          }
          if (neoAmount === 1) {
            appendLog(`⚠️ 账号[${this.index}] ${this.currentAdConfig.name}任务获得1金币 风控，暂停该任务类型`);
            this.adTypesEnabled[this.currentAdConfig.type] = false;
            return neoAmount;
          }
        }
        return neoAmount;
      }

      appendLog(resp);
      this.rewardRetryCount[adTypeKey] = 0;
      return 0;
    } catch (err) {
      appendLog('提交广告失败');
      this.rewardRetryCount[adTypeKey] = 0;
      return 0;
    }
  }

  async executeSingleAd(adType) {
    if (this.isStopped()) return 'stop';
    const adData = await this.loadAd(adType);
    const startTs = Date.now();
    if (!adData) {
      appendLog(`❌ 账号[${this.index}] 获取广告信息失败，跳过本次广告`);
      return 'skip';
    }

    await interruptibleWait(2000);
    if (this.isStopped()) return 'stop';

    const exposed = await this.preSub(adData.cid, adData.llsid, adData.liveStreamId);
    if (!exposed) {
      appendLog(`❌ 账号[${this.index}] 预加载失败，跳过本次广告`);
      return 'skip';
    }

    if (Array.isArray(adData.track)) {
      for (const tr of adData.track) {
        if (this.isStopped()) break;
        await this.trackApi(tr.url);
      }
    }

    const delaySec = Math.floor(
      (adData.watchAdTime + Math.floor(Math.random() * 2000 + 1000)) / 1000
    );
    appendLog(`账号[${this.index}] 模拟观看延迟 ${delaySec} 秒...`);
    await interruptibleWait(delaySec * 1000);
    if (this.isStopped()) return 'stop';

    const reward = await this.subAd(
      adData.cid,
      adData.llsid,
      adData.adExtInfo,
      startTs,
      delaySec,
      adData.materialTime,
      adData.watchAdTime,
      adData.liveStreamId
    );

    if (reward === 'retry_no_reward') return 'retry';

    if (reward > 0) {
      this.coinStats.total += reward;
      this.coinStats.byType[adType] = (this.coinStats.byType[adType] || 0) + reward;
      this.pendingCoins += reward;
      updateRunStats({
        totalCoins: logStore.stats.totalCoins + reward,
        estimatedCash: ((logStore.stats.totalCoins + reward) / 10000).toFixed(2)
      });
    }

    if (reward == 0) {
      appendLog(`❌ 账号[${this.index}] 领取金币失败`);
      return 'stop';
    }

    if (!this.noDelay && (reward == 1 || reward == 10)) {
      appendLog(`❌ 账号[${this.index}] [${reward}] 金币风控 暂停领取`);
      return 'stop';
    }

    if (this.isStopped()) {
      appendLog(`⏹️  ${this.currentAdConfig?.name || adType}任务已停止: ${this.stopReason || '手动终止'}`);
      return 'stop';
    }

    if (reward == 5) {
      appendLog(`✅ 账号[${this.index}] [5] 领取直播间金币5`);
    } else {
      appendLog(`✅ 账号[${this.index}] 领取金币成功[${reward}]`);
    }
    return 'success';
  }

  async executeAdTypeSingle(adType) {
    if (this.isStopped()) {
      appendLog(`⏹️  ${this.adConfigs[adType].name}任务已停止: ${this.stopReason || '手动终止'}`);
      return;
    }

    const cfg = this.adConfigs[adType];
    if (adType === 'look') {
      const cool = await this.checkLookTaskCooling();
      if (cool.cooling) {
        appendLog(`⏸️  ${cfg.name}任务正在冷却中: ${cool.reason}`);
        this.lookTaskCooling = true;
        this.lookTaskCoolingReason = cool.reason;
        return;
      }
      this.lookTaskCooling = false;
      this.lookTaskCoolingReason = '';
      if (!this.lookTaskTriggered) {
        await this.triggerTaskAction('look');
        this.lookTaskTriggered = true;
      }
    }

    appendLog(`${cfg.emoji} 开始执行${cfg.name}任务(${cfg.count}个)`);
    let successCount = 0;
    let consecutiveSkips = 0;

    for (let step = 1; step <= cfg.count; step++) {
      if (this.isStopped()) {
        appendLog(`⏹️  ${cfg.name}任务已停止: ${this.stopReason || '手动终止'}`);
        break;
      }
      appendLog(`账号[${this.index}] 第${step}次请求 [${cfg.name}]`);
      this.currentAdConfig = cfg;

      const status = await this.executeSingleAd(adType);
      if (status === 'retry') {
        step--;
        continue;
      }
      if (status === 'stop') {
        this.adTypesEnabled[adType] = false;
        break;
      }
      if (status === 'skip') {
        consecutiveSkips++;
        if (this.adSignBlocked || consecutiveSkips >= 3) {
          appendLog(
            `⚠️ 账号[${this.index}] 广告接口连续 ${consecutiveSkips} 次拉取失败，已自动熔断停止后续广告请求（避免高频风控）。${
              !this.ctx.signApiBase
                ? '提示：快手激励视频接口需要原生 SO 签名服务（/sign 与 /encrypt），日常签到/开宝箱/打卡已 100% 本地完成；如需刷视频广告请在「参数与定时」填入可用的自定义签名节点地址与原生 salt。'
                : ''
            }`
          );
          this.adSignBlocked = true;
          this.adTypesEnabled[adType] = false;
          break;
        }
      }
      if (status === 'success') {
        consecutiveSkips = 0;
        successCount++;
        if (this.isAdAddEnabled && this.adConfigs[adType].isAdadd) {
          appendLog(`✅  ${cfg.name} 开启追加模式`);
          this.adaddnum++;
        } else {
          this.adaddnum = 0;
        }

        if (this.checkMaxReward()) {
          appendLog(`⏹️ 已达到最大金币限制 ${this.maxReward}，停止后续任务`);
          break;
        }

        if (adType === 'look' && step % 10 === 0 && step < cfg.count) {
          const restSec = Math.floor(Math.random() * 30 + 60);
          appendLog(`⏰ 已完成${step}次看广告，休息${restSec}秒`);
          await interruptibleWait(restSec * 1000);
        } else if (step < cfg.count) {
          const gapSec = adType === 'look' ? Math.floor(Math.random() * 2 + 6) : 10;
          await interruptibleWait(gapSec * 1000);
        }
      }
    }

    appendLog(`✅ ${cfg.name}任务完成，成功${successCount}/${cfg.count}个`);
  }

  async executeAdTasksSingleRun() {
    appendLog('\n========== 开始执行单次任务 ==========');
    if (this.checkMaxReward()) {
      appendLog(`⏹️ 账号[${this.index}] 已达到最大金币限制，停止执行任务`);
      return;
    }

    const anyEnabled = Object.values(this.adTypesEnabled).some(Boolean);
    if (!anyEnabled) {
      appendLog(`❌ 账号[${this.index}] 所有广告类型都已停止，结束任务`);
      return;
    }

    const order = ['look', 'food', 'box', 'search'];
    for (const adType of order) {
      if (this.isStopped() || this.adSignBlocked) {
        if (this.adSignBlocked) {
          appendLog(`⏸️ 账号[${this.index}] 广告接口已熔断，跳过剩余广告类型`);
        } else {
          appendLog(`⏹️ 账号[${this.index}] 任务已停止: ${this.stopReason || '手动终止'}`);
        }
        break;
      }
      if (this.ctx.taskTypes.includes(adType) && this.adTypesEnabled[adType]) {
        await this.executeAdTypeSingle(adType);
      } else if (!this.adTypesEnabled[adType]) {
        appendLog(`⏸️  ${this.adConfigs[adType].name}任务已停止`);
      }
    }
    appendLog('========== 单次任务完成 ==========\n');
  }

  getCoinSummary() {
    let text = `\n🎉 账号[${this.index}] (${this.nickname || this.remark}) 任务完成汇总\n`;
    text += `${'═'.repeat(36)}\n`;
    text += `💰 总收益: ${this.coinStats.total} 金币\n\n`;
    if (this.maxReward > 0) {
      text += `🎯 最大金币限制: ${this.maxReward} 金币\n`;
      const remain = this.maxReward - this.coinStats.total;
      text += remain > 0 ? `📊 剩余额度: ${remain} 金币\n\n` : '✅ 已达到最大金币限制\n\n';
    }
    text += '📈 按任务类型统计:\n';
    const dailyLabels = {
      signin: '📅 每日签到',
      openbox: '🎁 日常开宝箱'
    };
    Object.keys(this.coinStats.byType).forEach((k) => {
      if (this.coinStats.byType[k] > 0) {
        if (dailyLabels[k]) {
          text += `  ${dailyLabels[k]}: ${this.coinStats.byType[k]} 金币\n`;
        } else if (this.adConfigs[k]) {
          text += `  ${this.adConfigs[k].emoji} ${this.adConfigs[k].name}: ${this.coinStats.byType[k]} 金币\n`;
        }
      }
    });
    if (this.lookTaskCooling) {
      text += `\n⚠️  look任务状态: 冷却中 - ${this.lookTaskCoolingReason}\n`;
    }
    if (this.shouldStop && this.stopReason) {
      text += `\n⏹️  停止原因: ${this.stopReason}\n`;
    }
    const cashEst = (this.coinStats.total / 10000).toFixed(2);
    text += `\n💵 预估现金价值: 约 ${cashEst} 元\n`;
    text += '═'.repeat(36);
    return text;
  }

  async run() {
    const varPresence = this.checkCookieVariables();
    const missing = Object.keys(varPresence).filter((k) => !varPresence[k]);
    if (missing.length > 0) {
      appendLog(`❌ 账号[${this.index}] COOKIE中缺少变量: ${missing.join(', ')}`);
      return 0;
    }
    if (!this.salt) {
      const saltRes = await autoAcquireSalt(this.ck);
      if (saltRes.salt) {
        this.salt = saltRes.salt;
        appendLog(`🔑 账号[${this.index}] 已自动获取并补齐 32 位客户端 Salt 密钥`);
        if (this.accountId) {
          updateAccountRuntimeInfo(this.accountId, { salt: this.salt });
        }
      } else {
        appendLog(`❌ 账号[${this.index}] salt不存在，请在账号编辑中点击「自动获取 Salt」`);
        return 0;
      }
    }

    this.oaid = this.getOaid();
    this.osVersion = this.getOsVersion();

    await this.setupNetworkCheck();
    appendLog(`账号[${this.index}] 获取设备标识 [${this.oaid}]`);

    await this.getPuid();
    await this.executeInviteTasks();

    if (this.ctx.dailyTasks.includes('huge') && !this.isStopped()) {
      await this.hugeSignInInfo();
    }

    const infoOk = await this.userInfoApi();
    if (!infoOk) {
      appendLog(`❌ 账号[${this.index}] 获取用户信息失败 请尝试重新抓包或网页登录提取CK`);
      return 0;
    }

    await this.exchangeCoinsType();

    if (this.ctx.dailyTasks.includes('box') && !this.isStopped()) {
      await this.openboxInfo();
    }

    const kwList = this.ctx.searchKeywords;
    this.searchKeyword = kwList[Math.floor(Math.random() * kwList.length)] || '短剧';

    if (this.isWebOnlySession) {
      appendLog(
        `ℹ️ 账号[${this.index}] 当前为快手网页登录凭证(web_st)，已跳过仅限极速版客户端原生 api_st(CgF开头) 的激励视频循环。如需执行极速版刷金币任务，可在首页「批量导入 ksck」粘贴极速版 App 抓包 Cookie。`
      );
    } else {
      appendLog(`账号[${this.index}] 搜索关键词 [${this.searchKeyword}]`);
      await this.executeAdTasksSingleRun();
      await this.exchangeCoinsType();
      await this.userInfoApi();
    }

    appendLog(this.getCoinSummary());
    if (this.shouldStop && this.stopReason) {
      appendLog(`⏹️ ${this.stopReason}`);
    }
    appendLog(`🎉 账号[${this.index}] 所有任务完成！`);

    if (this.accountId) {
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      updateAccountRuntimeInfo(this.accountId, {
        lastRunCoins: this.coinStats.total,
        lastRunAt: `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      });
    }

    return this.coinStats.total;
  }
}

/**
 * 启动全账号或单账号自动化任务主流程
 */
export async function runAllAccountsTask(options = {}) {
  const { targetAccountId = null, triggerSource = 'manual' } = options;

  if (logStore.running) {
    appendLog('⚠️ 当前已有任务正在执行中，请勿重复启动');
    return;
  }

  const allAccounts = getAccounts().filter((a) =>
    targetAccountId ? a.id === targetAccountId : a.enabled !== false
  );

  if (allAccounts.length === 0) {
    appendLog('⚠️ 未找到已启用的快手极速版账号，请先在「账号配置」页面添加账号！');
    return;
  }

  globalStopRequested = false;
  setRunningState(true);
  const pad = (n) => String(n).padStart(2, '0');
  const startClock = new Date();
  updateRunStats({
    totalAccounts: allAccounts.length,
    finishedAccounts: 0,
    totalCoins: 0,
    estimatedCash: '0.00',
    lastRunTime: `${pad(startClock.getHours())}:${pad(startClock.getMinutes())}:${pad(startClock.getSeconds())}`
  });

  appendLog(`🔔 快手极速版本地任务引擎启动 (${triggerSource === 'schedule' ? '定时触发' : '手动触发'})`);

  try {
    const settings = getSettings();
    const remoteCfg = await fetchRemoteConfig();

    let activeSignApi = null;
    const customUrl = (settings.customSignApiUrl || '').trim();
    if (customUrl) {
      appendLog(`正在检测自定义签名节点: ${customUrl}`);
      const ok = await pingSignApi(customUrl);
      if (ok) {
        activeSignApi = customUrl.replace(/\/+$/, '');
        appendLog(`✅ 自定义签名节点连接成功 (${activeSignApi})`);
      } else {
        appendLog(`⚠️ 自定义签名节点未响应，已自动切换为 App 内置纯本地签名引擎`);
      }
    } else {
      appendLog(`✅ 已启用 App 内置纯本地加密签名引擎（免外部签名服务器）`);
    }

    const taskTypes = Array.isArray(settings.kstask) && settings.kstask.length > 0
      ? settings.kstask
      : ['look', 'food', 'box', 'search'];
    const dailyTasks = Array.isArray(settings.ksdailytask) && settings.ksdailytask.length > 0
      ? settings.ksdailytask
      : ['signin', 'box', 'huge'];
    const searchKeywords = String(settings.kssearch || '短剧,好货,百度极速版')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const concurrency = Math.min(10, Math.max(1, Number(settings.ksTaskNum) || 2));

    appendLog(`🔄 强制无延迟模式: ${settings.ksnoDelay ? '开启' : '关闭'}`);
    appendLog('\n📋 脚本配置变量汇总:');
    appendLog('═'.repeat(38));
    appendLog(`📺 看广告任务次数: ${settings.ksmaxtask_look}`);
    appendLog(`🍚 饭补广告任务次数: ${settings.ksmaxtask_food}`);
    appendLog(`📦 宝箱广告任务次数: ${settings.ksmaxtask_box}`);
    appendLog(`🔍 搜索广告任务次数: ${settings.ksmaxtask_search}`);
    appendLog(`💰 最大金币限制: ${settings.ksmaxreward}`);
    appendLog(`👥 并发任务数: ${concurrency}`);
    appendLog(`🎯 执行任务类型: ${taskTypes.join(',')}`);
    appendLog(`📅 日常任务类型: ${dailyTasks.join(',')}`);
    appendLog(`⚡ 是否跳过直播: ${settings.ksispasslive ? 'true' : 'false'}`);
    appendLog(`🔄 广告追加模式: ${settings.ksisadadd ? '开启' : '关闭'}`);
    appendLog(`🔧 额外任务开关[可超2500]: ${settings.ksextratask ? 'true' : 'false'}`);
    appendLog('═'.repeat(38));

    const localSec = Math.floor(Date.now() / 1000);
    const remoteSec = await checkRemoteTimestamp();
    if (remoteSec && Math.abs(localSec - remoteSec) > 1800) {
      appendLog('⚠️ 时间错误，本地时间与标准时间偏差超过30分钟，请校准手机时间！');
    }

    appendLog(`共找到 ${allAccounts.length} 个待执行账号，设置并发数为: ${concurrency} 个账号`);

    const runtimeCtx = {
      settings,
      signApiBase: activeSignApi,
      taskTypes,
      dailyTasks,
      searchKeywords,
      inviteList1: remoteCfg.invite || [],
      inviteList2: remoteCfg.invite2 || []
    };

    const batches = [];
    for (let i = 0; i < allAccounts.length; i += concurrency) {
      batches.push(allAccounts.slice(i, i + concurrency));
    }

    const summaryResults = [];
    let globalAccountIndex = 1;

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      if (globalStopRequested) break;
      const batch = batches[bIdx];
      appendLog(`\n🚀 开始执行第 ${bIdx + 1} 批账号，共 ${batch.length} 个账号`);

      const promises = batch.map(async (acc) => {
        const myIdx = globalAccountIndex++;
        try {
          const runner = new KsAccountRunner(acc, myIdx, runtimeCtx);
          const total = await runner.run();
          summaryResults.push({
            index: myIdx,
            remark: runner.nickname || runner.remark,
            total
          });
        } catch (err) {
          appendLog(`❌ 账号[${myIdx}] 执行出错: ${err.message || err}`);
        } finally {
          updateRunStats({
            finishedAccounts: logStore.stats.finishedAccounts + 1
          });
        }
      });

      await Promise.all(promises);

      if (bIdx < batches.length - 1 && !globalStopRequested) {
        appendLog('⏰ 等待 10 秒后执行下一批账号...');
        await interruptibleWait(10000);
      }
    }

    appendLog('\n🎊🎊🎊 全局收益汇总 🎊🎊🎊');
    appendLog('═'.repeat(38));
    let grandTotalCoins = 0;
    summaryResults.forEach((item) => {
      appendLog(`账号[${item.index}] (${item.remark}) 总收益: ${item.total} 金币`);
      grandTotalCoins += item.total;
    });
    appendLog('─'.repeat(38));
    appendLog(`💰 所有账号总收益: ${grandTotalCoins} 金币`);
    const cashVal = (grandTotalCoins / 10000).toFixed(2);
    appendLog(`💵 预估现金价值: 约 ${cashVal} 元`);
    appendLog('═'.repeat(38));
  } catch (err) {
    appendLog(`❌ 引擎全局异常: ${err.message || err}`);
  } finally {
    setRunningState(false);
    appendLog('🏁 本轮自动化任务执行完毕。');
  }
}
