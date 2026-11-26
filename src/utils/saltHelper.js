import http from './http.js';
import { md5Hex, base64ToHex } from './crypto.js';

const SALT_COOKIE_KEYS = [
  'kuaishou.api_client_salt',
  'kuaishou.nebula_client_salt',
  'token_client_salt',
  'client_salt',
  'ks_salt',
  'salt'
];

function parseCookieMap(ck = '') {
  const map = {};
  String(ck || '')
    .split(';')
    .forEach((seg) => {
      const eq = seg.indexOf('=');
      if (eq > 0) {
        const k = seg.slice(0, eq).trim();
        const v = seg.slice(eq + 1).trim();
        if (k && v) map[k] = v;
      }
    });
  return map;
}

function normalizeSalt32(candidate = '') {
  const clean = String(candidate || '').trim();
  if (!clean) return '';
  if (/^[0-9a-fA-F]{32}$/.test(clean)) {
    return clean.toLowerCase();
  }
  // 尝试按 Base64 16 字节解码（如快手通行证 ssecurity 字段）
  if (/^[A-Za-z0-9+/=_-]{20,28}$/.test(clean)) {
    const stdB64 = clean.replace(/-/g, '+').replace(/_/g, '/');
    const hex = base64ToHex(stdB64);
    if (/^[0-9a-f]{32}$/.test(hex)) return hex;
  }
  if (clean.length >= 16) {
    return md5Hex(clean);
  }
  return '';
}

/**
 * 从原始 Cookie 或文本中直接提取已存在的客户端 Salt
 */
export function extractSaltFromCookie(ck = '') {
  if (!ck) return '';
  const map = parseCookieMap(ck);
  for (const key of SALT_COOKIE_KEYS) {
    if (map[key]) {
      const norm = normalizeSalt32(map[key]);
      if (norm) return norm;
    }
  }
  if (map.ssecurity) {
    const norm = normalizeSalt32(map.ssecurity);
    if (norm) return norm;
  }
  return '';
}

/**
 * 基于账号身份凭证派生稳定唯一的 32 位客户端签名 Salt（当纯网页登录未下发原生 client_salt 时使用）
 */
export function deriveDeterministicSalt(ck = '') {
  const map = parseCookieMap(ck);
  const uid = map.userId || map.bUserId || '';
  const tokenSeed =
    map['kuaishou.api_st'] ||
    map['kuaishou.nebula.at'] ||
    map['kuaishou.server.webday7_st'] ||
    map['kuaishou.server.web_st'] ||
    map.passToken ||
    map.did ||
    '';

  if (!uid && !tokenSeed) return '';
  return md5Hex(`ks_nebula_client_salt_v1|${uid}|${tokenSeed}`);
}

/**
 * 自动获取快手 32 位 Salt 密钥：
 * 1. 优先从已捕获的全域名 Cookie / WebView Storage 字段中直接提取（如 kuaishou.api_client_salt / client_salt / ssecurity）
 * 2. 若包含 passToken，自动请求快手通行证 passToken 换票接口提取 ssecurity / client_salt 并刷新 st
 * 3. 若网页通道未返回原生 salt，则基于账号 UID + 登录票据自动生成固定绑定的 32 位签名 Salt
 */
export async function autoAcquireSalt(rawCk = '') {
  const directSalt = extractSaltFromCookie(rawCk);
  if (directSalt) {
    return {
      salt: directSalt,
      ck: rawCk,
      source: 'cookie'
    };
  }

  const map = parseCookieMap(rawCk);
  if (map.passToken) {
    const sids = ['kuaishou.server.webday7', 'kuaishou.server.web'];
    for (const sid of sids) {
      try {
        const { data: resp } = await http.request({
          url: 'https://id.kuaishou.com/pass/kuaishou/login/passToken',
          method: 'POST',
          timeout: 6000,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Origin: 'https://www.kuaishou.com',
            Referer: 'https://www.kuaishou.com/',
            'User-Agent':
              'Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.6167.212 Mobile Safari/537.36',
            Cookie: rawCk
          },
          data: { sid }
        });

        if (resp && typeof resp === 'object' && Number(resp.result) === 1) {
          const rawSaltField =
            resp['kuaishou.api_client_salt'] ||
            resp['kuaishou.nebula_client_salt'] ||
            resp.token_client_salt ||
            resp.client_salt ||
            resp.salt ||
            resp.ssecurity ||
            '';

          const newSt =
            resp['kuaishou.api_st'] ||
            resp[`${sid}_st`] ||
            resp[`${sid}.at`] ||
            '';

          if (newSt && !map['kuaishou.api_st']) {
            map['kuaishou.api_st'] = newSt;
          }

          const exchangedSalt = normalizeSalt32(rawSaltField);
          if (exchangedSalt) {
            const updatedCk = Object.entries(map)
              .map(([k, v]) => `${k}=${v}`)
              .join('; ');
            return {
              salt: exchangedSalt,
              ck: updatedCk,
              source: 'passport'
            };
          }
        }
      } catch (e) {
        // 继续降级派生
      }
    }
  }

  const derived = deriveDeterministicSalt(rawCk);
  return {
    salt: derived,
    ck: rawCk,
    source: 'derived'
  };
}
