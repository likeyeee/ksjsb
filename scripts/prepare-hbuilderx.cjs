const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Pure Node.js PNG generator (zero external dependencies) for crisp rounded-gradient KSJSB app icons
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const rCorner = size * 0.22;
  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (size * 4 + 1);
    raw[rowOffset] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const px = rowOffset + 1 + x * 4;
      // Rounded rect distance check
      const dx = Math.max(Math.abs(x - cx) - (size / 2 - rCorner), 0);
      const dy = Math.max(Math.abs(y - cy) - (size / 2 - rCorner), 0);
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > rCorner) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      // Vibrant orange-red diagonal gradient (#ff7a00 -> #ee0979)
      const t = (x + y) / (2 * size);
      let r = Math.round(255 * (1 - t * 0.07));
      let g = Math.round(122 * (1 - t) + 18 * t);
      let b = Math.round(0 * (1 - t) + 121 * t);

      // Draw a clean white play/lightning emblem in center
      const nx = (x - cx) / (size * 0.28);
      const ny = (y - cy) / (size * 0.28);
      // Play triangle: nx from -0.45 to 0.65, |ny| <= (0.65 - nx) * 0.62
      const inPlay = nx >= -0.45 && nx <= 0.65 && Math.abs(ny) <= (0.65 - nx) * 0.62;
      // Outer ring accent
      const ringDist = Math.sqrt(nx * nx + ny * ny);
      const inRing = ringDist >= 0.92 && ringDist <= 1.08;

      if (inPlay || inRing) {
        r = 255;
        g = 255;
        b = 255;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = dist > rCorner - 1 ? Math.round((rCorner - dist) * 255) : 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const sPath = path.join(src, entry.name);
    const dPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(sPath, dPath);
    else fs.copyFileSync(sPath, dPath);
  }
}

const rootDir = 'f:/ksjsb';
const hbDir = path.join(rootDir, 'hbuilderx-pack');

// 1. Copy src/* directly to hbuilderx-pack/ root (HBuilderX standard layout)
copyDirSync(path.join(rootDir, 'src'), hbDir);

// 2. Generate all required Android & App Store PNG icons
const iconDir = path.join(hbDir, 'unpackage', 'res', 'icons');
fs.mkdirSync(iconDir, { recursive: true });
for (const sz of [72, 96, 144, 192, 1024]) {
  fs.writeFileSync(path.join(iconDir, `${sz}x${sz}.png`), createIconPng(sz));
}

// Also copy icons into CLI src/unpackage/res/icons for consistency
const cliIconDir = path.join(rootDir, 'src', 'unpackage', 'res', 'icons');
fs.mkdirSync(cliIconDir, { recursive: true });
for (const sz of [72, 96, 144, 192, 1024]) {
  fs.copyFileSync(path.join(iconDir, `${sz}x${sz}.png`), path.join(cliIconDir, `${sz}x${sz}.png`));
}

// 3. Update manifest.json in both hbuilderx-pack and src with Android icon paths & Vue 3 setting
const manifestPath = path.join(hbDir, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.vueVersion = '3';
manifest['app-plus'].distribute.icons = {
  android: {
    hdpi: 'unpackage/res/icons/72x72.png',
    xhdpi: 'unpackage/res/icons/96x96.png',
    xxhdpi: 'unpackage/res/icons/144x144.png',
    xxxhdpi: 'unpackage/res/icons/192x192.png'
  },
  ios: {
    appstore: 'unpackage/res/icons/1024x1024.png'
  }
};
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(rootDir, 'src', 'manifest.json'), JSON.stringify(manifest, null, 2));

// 4. Write clean HBuilderX package.json (only runtime crypto-js dependency, no CLI compiler conflict)
const hbPkg = {
  name: 'ksjsb-app',
  version: '1.0.0',
  description: '快手极速版助手 HBuilderX 云打包标准工程',
  private: true,
  dependencies: {
    'crypto-js': '^4.2.0'
  }
};
fs.writeFileSync(path.join(hbDir, 'package.json'), JSON.stringify(hbPkg, null, 2));

// Copy crypto-js into hbuilderx-pack/node_modules/crypto-js so zero npm install is needed inside HBuilderX!
copyDirSync(
  path.join(rootDir, 'node_modules', 'crypto-js'),
  path.join(hbDir, 'node_modules', 'crypto-js')
);

console.log('✅ HBuilderX 云打包专用工程生成完毕:', hbDir);
