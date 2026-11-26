import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
import {
  utf8ToBase64,
  base64ToUtf8,
  md5Hex,
  aes256CbcEncryptHex
} from '../src/utils/crypto.js';
import { getSig56, getSig56_2, getSig68, buildLocalAppSign } from '../src/utils/ksSig.js';
import { extractSaltFromCookie, deriveDeterministicSalt, autoAcquireSalt } from '../src/utils/saltHelper.js';
import { parseRawAccountInput } from '../src/utils/storage.js';
import { KsAccountRunner } from '../src/engine/ksEngine.js';

function nodeEncryptData(plainText, keySeed = '2025smallfawn') {
  const key = nodeCrypto.createHash('sha256').update(keySeed).digest();
  const iv = Buffer.alloc(16, 0);
  const cipher = nodeCrypto.createCipheriv('aes-256-cbc', key, iv);
  let out = cipher.update(plainText, 'utf8', 'hex');
  out += cipher.final('hex');
  return out;
}

function nodeMd5(str) {
  return nodeCrypto.createHash('md5').update(str, 'utf8').digest('hex');
}

async function main() {
  console.log('1. 校验 UTF-8 Base64 编解码与中文兼容性...');
  const sample = JSON.stringify({ keyword: '短剧,好货,百度极速版', uid: '5102259467' });
  const b64 = utf8ToBase64(sample);
  assert.equal(b64, Buffer.from(sample, 'utf8').toString('base64'));
  assert.equal(base64ToUtf8(b64), sample);

  console.log('2. 校验 MD5 与 AES-256-CBC (pm 请求头加密) 与 Node 原生 crypto 100% 一致...');
  const plainPm = '5102259467|1761380491706|';
  const keyPrefix = '176138';
  assert.equal(md5Hex(`5102259467${keyPrefix}`), nodeMd5(`5102259467${keyPrefix}`));
  assert.equal(aes256CbcEncryptHex(plainPm, keyPrefix), nodeEncryptData(plainPm, keyPrefix));

  console.log('3. 校验本地纯 JS getSig56 / getSig56_2 / getSig68 签名长度与结构...');
  const sig56 = await getSig56(utf8ToBase64(JSON.stringify({ reportCount: 1, subBizId: '1', taskId: 29951 })));
  assert.equal(sig56.length, 56, `Expected sig56 hex length 56, got ${sig56.length}`);

  const sig56_2 = await getSig56_2({ foo: 'bar' }, 'did=ANDROID_123; userId=999;');
  assert.equal(sig56_2.length, 56, `Expected sig56_2 hex length 56, got ${sig56_2.length}`);

  const testCk =
    'kpn=NEBULA; userId=123456; did=ANDROID_abcdef1234567890; appver=13.9.30.10756; mod=oppo%28PMA110%29; c=reflux_test%2C1; egid=DFP123; oDid=1234; rdid=5678; kuaishou.api_st=CgFT_st_token_xyz==; SMPM=smpm_token_01';
  const sig68Query = await getSig68(
    utf8ToBase64('{}'),
    utf8ToBase64(JSON.stringify({ actionType: 1 })),
    'POST',
    'json',
    testCk
  );
  assert.match(sig68Query, /^__NS_sig3=[0-9a-f]{68}&sigCatVer=1$/);

  console.log('4. 校验 KsAccountRunner Cookie 校验、SMPM 防黑提取与默认指纹填充...');
  const runner = new KsAccountRunner(
    { id: 'acc_1', remark: '测试号', ck: testCk, salt: 'abcd1234salt' },
    1,
    {
      settings: { ksextratask: true, ksisadadd: true, ksmaxreward: 30000 },
      signApiBase: 'http://127.0.0.1:9999',
      taskTypes: ['look', 'food', 'box', 'search'],
      dailyTasks: ['signin', 'box', 'huge'],
      searchKeywords: ['短剧'],
      inviteList1: [],
      inviteList2: []
    }
  );
  const presence = runner.checkCookieVariables();
  const missing = Object.keys(presence).filter((k) => !presence[k]);
  assert.equal(missing.length, 0, `Missing cookie vars: ${missing.join(',')}`);
  assert.equal(runner.SMPM, 'smpm_token_01');
  assert.equal(runner.api_st, 'CgFT_st_token_xyz==');
  assert.ok(runner.ck.includes('kuaishou.api_st=CgFT_st_token_xyz=='), 'Base64 padding = must not be URL-encoded');
  assert.ok(runner.ck.includes('mod=oppo%28PMA110%29'), 'Already percent-encoded mod must not be double-encoded');

  const parsedBatch = parseRawAccountInput(`${testCk}#my_salt_1#socks5://1.2.3.4:1080\nuserId=2; kuaishou.api_st=abc;#my_salt_2`);
  assert.equal(parsedBatch.length, 2);
  assert.equal(parsedBatch[0].salt, 'my_salt_1');
  assert.equal(parsedBatch[1].salt, 'my_salt_2');

  console.log('5. 校验自动提取/派生 32 位 Salt 密钥与离线本地签名构建...');
  const ssecB64 = Buffer.from('0123456789abcdef0123456789abcdef', 'hex').toString('base64');
  assert.equal(
    extractSaltFromCookie(`userId=549783028; ssecurity=${ssecB64}`),
    '0123456789abcdef0123456789abcdef'
  );
  const derivedSalt = deriveDeterministicSalt('userId=549783028; kuaishou.api_st=web_st_demo');
  assert.match(derivedSalt, /^[0-9a-f]{32}$/);
  const autoRes = await autoAcquireSalt('userId=549783028; kuaishou.api_st=web_st_demo');
  assert.equal(autoRes.salt, derivedSalt);

  const localSign = await buildLocalAppSign('/rest/nebula/user/take/puid', { os: 'android' }, { ud: '549783028' }, derivedSalt);
  assert.match(localSign.sig, /^[0-9a-f]{32}$/);
  assert.match(localSign.nstokensig, /^[0-9a-f]{64}$/);
  assert.equal(localSign.sig3.length, 56);

  console.log('✅ 所有加密签名与核心任务引擎单元测试全部通过！');
}

main().catch((err) => {
  console.error('❌ 校验失败:', err);
  process.exit(1);
});
