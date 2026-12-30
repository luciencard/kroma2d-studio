import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve('build');
fs.mkdirSync(OUT_DIR, { recursive: true });

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ crcTable[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0;
    rgba.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Minimalist monochrome Kroma2D "K" + layered 2D frame pixel emblem
const PAL = {
  '.': [0, 0, 0, 0],
  'G': [72, 72, 80, 255],
  'M': [140, 140, 150, 255],
  'S': [200, 200, 208, 255],
  'W': [236, 236, 240, 255],
};

const ART = [
  '................',
  '................',
  '..WW......WW..GG',
  '..WW.....WW...GG',
  '..WW....WW....GG',
  '..WW...WW.....GG',
  '..WW..WW......GG',
  '..WWWWW...SS..GG',
  '..WWWWWW..SS..GG',
  '..WW...WW.MM..GG',
  '..WW....WWMM..GG',
  '..WW.....WW...GG',
  '..WW......WW..GG',
  '..GGGGGGGGGGGGGG',
  '................',
  '................',
];

function renderIconSize(size) {
  const buf = Buffer.alloc(size * size * 4);
  const pad = Math.round(size * 0.06);
  const r = Math.max(2, Math.round(size * 0.17));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(pad + r - x, 0, x - (size - pad - r - 1));
      const dy = Math.max(pad + r - y, 0, y - (size - pad - r - 1));
      const dist = Math.hypot(dx, dy);
      if (dist <= r + 0.5) {
        const idx = (y * size + x) * 4;
        const isBorder = dist > r - Math.max(1, size * 0.035);
        const shade = Math.round(30 - (y / size) * 8);
        const col = isBorder ? [88, 88, 96, 255] : [shade, shade, shade + 2, 255];
        buf[idx] = col[0]; buf[idx + 1] = col[1]; buf[idx + 2] = col[2]; buf[idx + 3] = 255;
      }
    }
  }

  const m = Math.round(size * 0.18);
  const span = size - m * 2;
  for (let y = 0; y < span; y++) {
    for (let x = 0; x < span; x++) {
      const ax = Math.floor((x / span) * 16);
      const ay = Math.floor((y / span) * 16);
      const col = PAL[ART[ay]?.[ax] ?? '.'];
      if (!col || col[3] === 0) continue;
      const idx = ((m + y) * size + (m + x)) * 4;
      buf[idx] = col[0]; buf[idx + 1] = col[1]; buf[idx + 2] = col[2]; buf[idx + 3] = col[3];
    }
  }
  return encodePng(size, size, buf);
}

const png256 = renderIconSize(256);
fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), png256);

const sizes = [16, 32, 48, 256];
const pngs = sizes.map((s) => (s === 256 ? png256 : renderIconSize(s)));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
const entries = [];
let offset = 6 + sizes.length * 16;
for (let i = 0; i < sizes.length; i++) {
  const s = sizes[i];
  const e = Buffer.alloc(16);
  e[0] = s >= 256 ? 0 : s;
  e[1] = s >= 256 ? 0 : s;
  e.writeUInt16LE(1, 4);
  e.writeUInt16LE(32, 6);
  e.writeUInt32LE(pngs[i].length, 8);
  e.writeUInt32LE(offset, 12);
  entries.push(e);
  offset += pngs[i].length;
}
const ico = Buffer.concat([header, ...entries, ...pngs]);
fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), ico);
console.log(`Generated Kroma2D build/icon.png (${png256.length}B) & build/icon.ico (${ico.length}B)`);
