/**
 * 跨平台 HTTP 请求适配层：完全替代 Node.js 的 axios
 * 优先调用 Android Studio 原生 OkHttp3 桥接器（支持自定义 Cookie/Origin/Referer/Host/kaw/kas、明文 HTTP 及单号 SOCKS5 代理），
 * 其次兼容 HBuilderX App-Plus uni.request 与 Node 测试环境
 */

let reqSeq = 1;
const pendingNativeRequests = new Map();

if (typeof window !== 'undefined') {
  window.__onKsHttpCallback = function (reqId, respJsonStr) {
    const entry = pendingNativeRequests.get(reqId);
    if (!entry) return;
    pendingNativeRequests.delete(reqId);
    clearTimeout(entry.timer);
    try {
      const res = typeof respJsonStr === 'string' ? JSON.parse(respJsonStr) : respJsonStr;
      if (res && res.ok) {
        let body = res.data;
        if (typeof body === 'string') {
          const trimmed = body.trim();
          if (
            (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
            (trimmed.startsWith('[') && trimmed.endsWith(']'))
          ) {
            try {
              body = JSON.parse(trimmed);
            } catch (e) {
              // keep raw string
            }
          }
        }
        entry.resolve({
          status: res.status || 200,
          headers: res.headers || {},
          data: body
        });
      } else {
        entry.reject(new Error(res?.error || 'Native OkHttp request failed'));
      }
    } catch (err) {
      entry.reject(err);
    }
  };
}

export function stringifyQuery(obj = {}) {
  if (!obj || typeof obj !== 'object') return '';
  return Object.keys(obj)
    .filter((k) => obj[k] !== undefined && obj[k] !== null)
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(obj[k]))}`)
    .join('&');
}

export function appendQueryToUrl(url, params) {
  if (!params || typeof params !== 'object') return url;
  const qs = stringifyQuery(params);
  if (!qs) return url;
  return url.includes('?') ? `${url}&${qs}` : `${url}?${qs}`;
}

export function httpRequest(config = {}) {
  const {
    url = '',
    method = 'GET',
    params = null,
    headers = {},
    data = undefined,
    timeout = 30000,
    proxy = ''
  } = config;

  const finalUrl = appendQueryToUrl(url, params);
  const upperMethod = String(method || 'GET').toUpperCase();

  const normalizedHeaders = { ...headers };
  const contentTypeKey = Object.keys(normalizedHeaders).find(
    (k) => k.toLowerCase() === 'content-type'
  );
  const contentTypeVal = contentTypeKey ? String(normalizedHeaders[contentTypeKey]) : '';

  let payload = data;
  if (
    payload &&
    typeof payload === 'object' &&
    contentTypeVal.toLowerCase().includes('application/x-www-form-urlencoded')
  ) {
    payload = stringifyQuery(payload);
  }

  // 1. Android Studio 原生 OkHttp3 桥接通道（无任何浏览器 CORS 与 Header 限制，原生支持 SOCKS5 代理）
  if (
    typeof window !== 'undefined' &&
    window.KsNativeBridge &&
    typeof window.KsNativeBridge.httpRequest === 'function'
  ) {
    return new Promise((resolve, reject) => {
      const reqId = `req_${Date.now()}_${reqSeq++}`;
      const bodyStr =
        payload === undefined || payload === null
          ? ''
          : typeof payload === 'string'
            ? payload
            : JSON.stringify(payload);

      const timer = setTimeout(() => {
        if (pendingNativeRequests.has(reqId)) {
          pendingNativeRequests.delete(reqId);
          reject(new Error(`请求超时 (${timeout}ms)`));
        }
      }, timeout + 5000);

      pendingNativeRequests.set(reqId, { resolve, reject, timer });
      try {
        window.KsNativeBridge.httpRequest(
          reqId,
          JSON.stringify({
            url: finalUrl,
            method: upperMethod,
            headers: normalizedHeaders,
            body: bodyStr,
            timeout,
            proxy: proxy || ''
          })
        );
      } catch (err) {
        clearTimeout(timer);
        pendingNativeRequests.delete(reqId);
        reject(err);
      }
    });
  }

  // 2. HBuilderX App-Plus / Uni-app 通道
  if (typeof uni !== 'undefined' && typeof uni.request === 'function') {
    return new Promise((resolve, reject) => {
      uni.request({
        url: finalUrl,
        method: upperMethod,
        header: normalizedHeaders,
        data: payload,
        timeout,
        sslVerify: false,
        dataType: 'json',
        success(res) {
          let body = res.data;
          if (typeof body === 'string') {
            const trimmed = body.trim();
            if (
              (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
              (trimmed.startsWith('[') && trimmed.endsWith(']'))
            ) {
              try {
                body = JSON.parse(trimmed);
              } catch (e) {
                // keep string
              }
            }
          }
          resolve({
            status: res.statusCode,
            headers: res.header || {},
            data: body
          });
        },
        fail(err) {
          reject(new Error(err?.errMsg || '网络请求失败'));
        }
      });
    });
  }

  // 3. Node.js 单元测试环境回退
  return (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const fetchInit = {
        method: upperMethod,
        headers: normalizedHeaders,
        signal: controller.signal
      };
      if (upperMethod !== 'GET' && upperMethod !== 'HEAD' && payload !== undefined) {
        fetchInit.body = typeof payload === 'string' ? payload : JSON.stringify(payload);
      }
      const resp = await fetch(finalUrl, fetchInit);
      const rawText = await resp.text();
      let parsed = rawText;
      try {
        parsed = JSON.parse(rawText);
      } catch (e) {
        // keep text
      }
      return { status: resp.status, headers: {}, data: parsed };
    } finally {
      clearTimeout(timer);
    }
  })();
}

export default {
  request: httpRequest,
  get(url, config = {}) {
    return httpRequest({ ...config, url, method: 'GET' });
  },
  post(url, data, config = {}) {
    return httpRequest({ ...config, url, data, method: 'POST' });
  }
};
