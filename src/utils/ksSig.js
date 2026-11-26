/**
 * 纯 JS 快手 H5 / ZT 签名算法本地重构模块（100% 脱离 Node.js `smallfawn` npm 包与原生 `crypto` 模块）
 * 完整支持 getSig56 / getSig56_2 / getSig68（双轮自定义 IV SHA-256 + 字节校验混淆）
 */
import { md5Hex, sha256Hex, base64ToUtf8 } from './crypto.js';

const SIG_CAT_VER = 1;
const IGNORE_PREFIX = '__NS';
const SIGN_KEY_SIG3 = '__NS_sig3';

const COOKIE_WHITELIST = [
  'kpn', 'kpf', 'userId', 'did', 'c', 'appver', 'language', 'mod', 'did_tag',
  'egid', 'oDid', 'androidApiLevel', 'newOc', 'browseType', 'socName', 'ftt',
  'abi', 'userRecoBit', 'device_abi', 'grant_browse_type', 'iuid', 'rdid'
];

const SHA256_K = [
  1116352408, 1899447441, 3049323471, 3921009573, 961987163, 1508970993,
  2453635748, 2870763221, 3624381080, 310598401, 607225278, 1426881987,
  1925078388, 2162078206, 2614888103, 3248222580, 3835390401, 4022224774,
  264347078, 604807628, 770255983, 1249150122, 1555081692, 1996064986,
  2554220882, 2821834349, 2952996808, 3210313671, 3336571891, 3584528711,
  113926993, 338241895, 666307205, 773529912, 1294757372, 1396182291,
  1695183700, 1986661051, 2177026350, 2456956037, 2730485921, 2820302411,
  3259730800, 3345764771, 3516065817, 3600352804, 4094571909, 275423344,
  430227734, 506948616, 659060556, 883997877, 958139571, 1322822218,
  1537002063, 1747873779, 1955562222, 2024104815, 2227730452, 2361852424,
  2428436474, 2756734187, 3204031479, 3329325298
];

const SIG56_H0 = [
  1610494788, -356240484, 2143029366, -1961580106,
  -893431052, -184998517, -1224588105, -2031688128
];
const SIG56_H1 = [
  -706439151, -1604729893, 1803888588, -1091071920,
  1328217803, -1542660403, -1571390976, 1738649122
];

const SIG56_2_H0 = [
  -1471848841, 312373873, 263019807, -667321182,
  1557302399, -1970835500, -468358984, -1132730821
];
const SIG56_2_H1 = [
  -1105906009, -1165254988, -1694519041, -497548195,
  -261275595, 123639236, -352777427, -1813026838
];

const SIG68_H0 = [
  -530129108, -1450668543, -1316035523, 1343945253,
  1403343077, -1531124975, 1894077685, 1788888814
];
const SIG68_H1 = [
  1013336122, 9831310, -701502409, 879590205,
  -562056423, -177381931, -434837193, 1842733880
];

function rotr(x, n) {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

function sha256Compress(stateIn, block16) {
  const w = new Array(64);
  for (let i = 0; i < 16; i++) w[i] = block16[i] >>> 0;
  for (let i = 16; i < 64; i++) {
    const s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
    const s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
  }

  let [a, b, c, d, e, f, g, h] = stateIn.map((v) => v >>> 0);
  for (let i = 0; i < 64; i++) {
    const s1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
    const ch = ((e & f) ^ (~e & g)) >>> 0;
    const t1 = (h + s1 + ch + (SHA256_K[i] >>> 0) + (w[i] >>> 0)) >>> 0;
    const s0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
    const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
    const t2 = (s0 + maj) >>> 0;

    h = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }

  return [
    (stateIn[0] + a) >>> 0,
    (stateIn[1] + b) >>> 0,
    (stateIn[2] + c) >>> 0,
    (stateIn[3] + d) >>> 0,
    (stateIn[4] + e) >>> 0,
    (stateIn[5] + f) >>> 0,
    (stateIn[6] + g) >>> 0,
    (stateIn[7] + h) >>> 0
  ];
}

function utf8ToBinaryString(input) {
  const s = typeof input === 'string' ? input : JSON.stringify(input);
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 128) {
      bytes.push(c);
    } else if (c < 2048) {
      bytes.push((192 | (c >> 6)) & 255, (128 | (c & 63)) & 255);
    } else if (c < 55296 || c >= 57344) {
      bytes.push(
        (224 | (c >> 12)) & 255,
        (128 | ((c >> 6) & 63)) & 255,
        (128 | (c & 63)) & 255
      );
    } else {
      i += 1;
      c = 65536 + (((c & 1023) << 10) | (s.charCodeAt(i) & 1023));
      bytes.push(
        (240 | (c >> 18)) & 255,
        (128 | ((c >> 12) & 63)) & 255,
        (128 | ((c >> 6) & 63)) & 255,
        (128 | (c & 63)) & 255
      );
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function buildBlocks(text) {
  const s = String(text) + String.fromCharCode(128);
  const a = s.length / 4 + 2;
  const n = Math.ceil(a / 16);
  const blocks = [];
  for (let e = 0; e < n; e++) {
    blocks[e] = [];
    for (let o = 0; o < 16; o++) {
      const base = e * 64 + o * 4;
      blocks[e][o] =
        ((s.charCodeAt(base) || 0) << 24) |
        ((s.charCodeAt(base + 1) || 0) << 16) |
        ((s.charCodeAt(base + 2) || 0) << 8) |
        (s.charCodeAt(base + 3) || 0);
    }
  }
  const bitLen = (s.length + 64 - 1) * 8;
  blocks[n - 1][14] = Math.floor(bitLen / Math.pow(2, 32));
  blocks[n - 1][15] = bitLen & 0xffffffff;
  return blocks;
}

function hashBlocks(blocks, initState) {
  let st = initState.slice();
  for (let i = 0; i < blocks.length; i++) {
    st = sha256Compress(st, blocks[i]);
  }
  return st;
}

function intToBytesLE(v, len = 4) {
  const out = [];
  if (len > 4 && v > 0xffffffff) {
    const bin = Number(v).toString(2);
    const head = parseInt(bin.slice(0, bin.length - 16), 2);
    for (let i = 0; i < len; i++) {
      out[i] =
        i === 0 || i === 1
          ? parseInt(bin.slice(bin.length - 8 * (i + 1), bin.length - 8 * i), 2)
          : (head >>> (8 * (i - 2))) & 0xff;
    }
  } else {
    for (let i = 0; i < len; i++) out[i] = (v >>> (8 * i)) & 255;
  }
  return out;
}

function intToBytesBE(v, len = 4) {
  const out = [];
  for (let i = len - 1; i >= 0; i--) out.push((v >>> (8 * i)) & 255);
  return out;
}

function bytesToHex(arr) {
  let out = '';
  for (let i = 0; i < arr.length; i++) {
    out += (arr[i] & 255).toString(16).padStart(2, '0');
  }
  return out;
}

function intToHex(v, bigEndian, len) {
  return bytesToHex(bigEndian ? intToBytesBE(v, len) : intToBytesLE(v, len));
}

function wordsToBinaryString(words) {
  let out = '';
  for (let i = 0; i < words.length; i++) {
    const bytes = intToBytesBE(words[i], 4);
    for (let j = 0; j < bytes.length; j++) out += String.fromCharCode(bytes[j]);
  }
  return out;
}

function computeDoubleShaWord0(input, h0, h1) {
  const x = utf8ToBinaryString(input);
  let t = buildBlocks(x);
  let o = hashBlocks(t, h0);
  t = buildBlocks(wordsToBinaryString(o));
  o = hashBlocks(t, h1);
  return intToHex(o[0], true, 4);
}

function parseSignedHexByte(hex2) {
  let v = parseInt(hex2, 16);
  if (v > 127) v -= 256;
  return v;
}

function hexToSignedBytes(hex) {
  const out = [];
  for (let i = 0; i < hex.length; i += 2) {
    out.push(parseSignedHexByte(hex.slice(i, i + 2)));
  }
  return out;
}

function checksumHex(hexText) {
  const bytes = hexToSignedBytes(hexText);
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) sum += bytes[i] & 255;
  if (sum > 255) sum = ~sum + 1;
  sum &= 255;
  return sum.toString(16).padStart(2, '0');
}

function transformHex(hexText) {
  const bytes = hexToSignedBytes(hexText);
  const out = [];
  const tail = bytes[bytes.length - 1];
  for (let i = 0; i < bytes.length - 1; i++) {
    out[i] = (bytes[i] ^ tail ^ i) & 255;
  }
  out[bytes.length - 1] = tail;
  return bytesToHex(out);
}

function buildSimpleSigHex({ startupHex, countHex, hashHex, nowHex, randomHex = '', envHex = '02' }) {
  let v = '54450130';
  v += startupHex;
  v += countHex;
  v += hashHex;
  v += nowHex;
  v += randomHex;
  v += '01000100';
  v += `${envHex}0000`;
  v += checksumHex(v);
  return transformHex(v);
}

function buildSig56_2Hex({ startupHex, countHex, hashHex, nowHex }) {
  let v = '54450230';
  v += startupHex;
  v += countHex;
  v += hashHex;
  v += nowHex;
  v += '01000100';
  v += '000000';
  v += checksumHex(v);
  return transformHex(v);
}

function isSafeMethod(method) {
  return ['get', 'options', 'head'].includes(String(method || '').toLowerCase());
}

function parseCookieWhitelist(cookie) {
  return String(cookie || '')
    .split(';')
    .map((t) => {
      const n = t.split('=');
      return [n[0].trim(), n.slice(1).join('=').trim()];
    })
    .filter((t) => COOKIE_WHITELIST.includes(t[0]) && !!t[1])
    .reduce((acc, item) => {
      acc[item[0]] = item[1];
      return acc;
    }, {});
}

function parseCookieByKeys(cookie, keys = []) {
  const set = new Set(keys);
  return String(cookie || '')
    .split(';')
    .map((t) => {
      const n = t.split('=');
      return [n[0].trim(), n.slice(1).join('=').trim()];
    })
    .filter((t) => set.has(t[0]) && !!t[1])
    .reduce((acc, item) => {
      acc[item[0]] = item[1];
      return acc;
    }, {});
}

function buildSortedParamString(obj, { ignorePrefix = IGNORE_PREFIX, objectMode = 'empty' } = {}) {
  return Object.keys(obj || {})
    .reduce((arr, key) => {
      if (ignorePrefix && key.startsWith(ignorePrefix)) return arr;
      const raw = obj[key];
      let value = raw;
      if (objectMode === 'empty' && typeof raw === 'object') value = '';
      if (objectMode === 'json') value = typeof raw === 'string' ? raw : JSON.stringify(raw);
      arr.push(`${key}=${value}`);
      return arr;
    }, [])
    .sort((a, b) => (a === b ? 0 : a < b ? -1 : 1))
    .join('');
}

export function buildSignInput(queryObj = {}, bodyObj = null, method = 'get', dataType = 'json', cookie = '') {
  const parsedCk = parseCookieWhitelist(cookie);
  let merged = { sigCatVer: SIG_CAT_VER, ...parsedCk, ...(queryObj || {}) };
  if (dataType === 'json') {
    if (isSafeMethod(method)) {
      merged = { ...merged, ...(bodyObj || {}) };
      return buildSortedParamString(merged, { objectMode: 'empty' });
    }
    const bodyStr = bodyObj ? (typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj)) : '';
    return `${buildSortedParamString(merged, { objectMode: 'empty' })}${bodyStr}`;
  }
  if (dataType === 'form') {
    merged = { ...merged, ...(bodyObj || {}) };
  }
  return buildSortedParamString(merged, { objectMode: 'empty' });
}

const sig56State = {
  startupRandom: Math.floor(Date.now() / 1000),
  count: 100
};

const sig56_2State = {
  startupRandom: Math.floor(Date.now() / 1000),
  count: 100
};

const sig68State = {
  startupRandom: Date.now(),
  count: 100
};

/**
 * 原脚本 getSig56：接收 Base64 编码的 JSON 字符串或普通对象，返回 56 位 __NS_sig3
 */
export async function getSig56(b64OrObj) {
  let target = b64OrObj;
  if (typeof b64OrObj === 'string') {
    try {
      target = JSON.parse(base64ToUtf8(b64OrObj));
    } catch (e) {
      target = b64OrObj;
    }
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const hashHex = computeDoubleShaWord0(
    typeof target === 'string' ? target : String(target),
    SIG56_H0,
    SIG56_H1
  );
  const c = sig56State.startupRandom || 100;
  const u = sig56State.count || 100;
  sig56State.count += 1;

  return buildSimpleSigHex({
    startupHex: intToHex(c, false, 4),
    countHex: intToHex(u, false, 4),
    hashHex,
    nowHex: intToHex(nowSec, false, 4),
    envHex: '00'
  });
}

/**
 * 原脚本 getSig56_2：合并 did/userId 与业务参数做 MD5 后生成 56 位 __NS_sig3
 */
export async function getSig56_2(variables = {}, cookie = '', customParam = null) {
  const merged = {
    ...parseCookieByKeys(cookie, ['did', 'userId']),
    ...(variables || {}),
    ...(customParam || {})
  };
  const reqStr = buildSortedParamString(merged, {
    ignorePrefix: IGNORE_PREFIX,
    objectMode: 'json'
  });
  const md5 = md5Hex(reqStr);
  const nowSec = Math.floor(Date.now() / 1000);
  const hashHex = computeDoubleShaWord0(md5, SIG56_2_H0, SIG56_2_H1);
  const c = sig56_2State.startupRandom || 100;
  const u = sig56_2State.count || 100;
  sig56_2State.count += 1;

  return buildSig56_2Hex({
    startupHex: intToHex(c, false, 4),
    countHex: intToHex(u, false, 4),
    hashHex,
    nowHex: intToHex(nowSec, false, 4)
  });
}

/**
 * 原脚本 getSig68：接收 Base64 查询参数、Base64 请求体、HTTP 方法、数据类型与 Cookie
 * 返回完整查询后缀 `__NS_sig3=xxxx&sigCatVer=1`
 */
export async function getSig68(b64Query, b64Body, method = 'GET', dataType = 'json', cookie = '') {
  const queryObj =
    typeof b64Query === 'string' ? JSON.parse(base64ToUtf8(b64Query)) : b64Query || {};
  const bodyObj =
    typeof b64Body === 'string' ? JSON.parse(base64ToUtf8(b64Body)) : b64Body || {};
  const lowerMethod = String(method || 'get').toLowerCase();

  const signInput = buildSignInput(queryObj, bodyObj, lowerMethod, dataType, cookie);
  // 模拟移动端 kuaishou.com 原生 WebView 环境标志位 ("04" 对应非 Node、非无头、kuaishou 域名、移动端 UA)
  const envHex = '04';
  const hashHex = computeDoubleShaWord0(signInput, SIG68_H0, SIG68_H1);

  const c = sig68State.startupRandom || 100;
  const u = sig68State.count || 100;
  sig68State.count += 1;

  const sigHex = buildSimpleSigHex({
    startupHex: intToHex(c, false, 6),
    countHex: intToHex(u, false, 4),
    hashHex,
    nowHex: intToHex(Date.now(), false, 6),
    randomHex: intToHex(Math.floor(Math.random() * 65535), false, 2),
    envHex
  });

  return `${SIGN_KEY_SIG3}=${sigHex}&sigCatVer=${SIG_CAT_VER}`;
}

/**
 * 本地纯算法构建客户端接口签名参数（当远程签名节点不可达时作为纯本地兜底计算）
 * 计算 sig = md5(sortedParams + "382700b563f4")、__NStokensig = sha256(sig + salt) 与 __NS_sig3
 */
export async function buildLocalAppSign(apiPath, bodyParams = {}, deviceQuery = {}, salt = '') {
  const merged = { ...(deviceQuery || {}), ...(bodyParams || {}) };
  const sortedStr = Object.keys(merged)
    .filter((k) => merged[k] !== undefined && merged[k] !== null && !k.startsWith('__NS') && k !== 'sig')
    .sort((a, b) => (a === b ? 0 : a < b ? -1 : 1))
    .map((k) => `${k}=${merged[k]}`)
    .join('');

  const sig = md5Hex(`${sortedStr}382700b563f4`);
  const useSalt = salt || md5Hex(`ks_fallback_salt_${deviceQuery?.ud || deviceQuery?.did || ''}`);
  const nstokensig = sha256Hex(`${sig}${useSalt}`);
  const sig3 = await getSig56(`${apiPath}|${sortedStr}`);

  return {
    sig,
    nssig4: '',
    nstokensig,
    sig3,
    kaw: '',
    kas: ''
  };
}
