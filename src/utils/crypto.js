import CryptoJS from 'crypto-js';

/**
 * 纯 JS UTF-8 字符串转 Base64（替代 Node.js Buffer.from(str, 'utf8').toString('base64')）
 */
export function utf8ToBase64(str = '') {
  const wordArray = CryptoJS.enc.Utf8.parse(String(str));
  return CryptoJS.enc.Base64.stringify(wordArray);
}

/**
 * 纯 JS Base64 转 UTF-8 字符串（替代 Node.js Buffer.from(b64, 'base64').toString('utf8')）
 */
export function base64ToUtf8(b64 = '') {
  const clean = String(b64).replace(/\s+/g, '');
  const wordArray = CryptoJS.enc.Base64.parse(clean);
  return CryptoJS.enc.Utf8.stringify(wordArray);
}

/**
 * 纯 JS Base64 转小写 Hex 字符串（用于解码快手 passport ssecurity 16字节密钥为 32 位 hex salt）
 */
export function base64ToHex(b64 = '') {
  try {
    const clean = String(b64).replace(/\s+/g, '');
    if (!clean) return '';
    const wordArray = CryptoJS.enc.Base64.parse(clean);
    return wordArray.toString(CryptoJS.enc.Hex).toLowerCase();
  } catch (e) {
    return '';
  }
}

/**
 * 标准 MD5 小写十六进制摘要（替代 Node.js crypto.createHash('md5')）
 */
export function md5Hex(input = '') {
  return CryptoJS.MD5(String(input)).toString(CryptoJS.enc.Hex).toLowerCase();
}

/**
 * 标准 SHA-256 小写十六进制摘要（用于计算快手客户端 __NStokensig = sha256(sig + salt)）
 */
export function sha256Hex(input = '') {
  return CryptoJS.SHA256(CryptoJS.enc.Utf8.parse(String(input)))
    .toString(CryptoJS.enc.Hex)
    .toLowerCase();
}

/**
 * AES-256-CBC 加密（100% 等价原脚本 Node.js crypto.createCipheriv('aes-256-cbc', sha256(key), Buffer.alloc(16, 0))）
 * @param {string} plainText 明文字符串
 * @param {string} keySeed 密钥种子，默认 "2025smallfawn"
 * @returns {string} 小写 Hex 密文
 */
export function aes256CbcEncryptHex(plainText, keySeed = '2025smallfawn') {
  const keyWords = CryptoJS.SHA256(CryptoJS.enc.Utf8.parse(String(keySeed)));
  const zeroIv = CryptoJS.lib.WordArray.create([0, 0, 0, 0], 16);
  const encrypted = CryptoJS.AES.encrypt(
    CryptoJS.enc.Utf8.parse(String(plainText)),
    keyWords,
    {
      iv: zeroIv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7
    }
  );
  return encrypted.ciphertext.toString(CryptoJS.enc.Hex).toLowerCase();
}
