/** APNG et WebP animé : assemblage natif des images, sans perte de transparence. */
import { deflate } from 'pako';
import type { Img } from '../img';
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const join = (a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((s, b) => s + b.length, 0)); let p = 0; for (const b of a) { o.set(b, p); p += b.length; } return o; };
const chunk = (type: string, d: Uint8Array) => { const o = new Uint8Array(d.length + 12), v = new DataView(o.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i); o.set(d, 8); v.setUint32(8 + d.length, crc(o.subarray(4, 8 + d.length))); return o; };
const be = (...n: [number, 1 | 2 | 4][]) => { const o = new Uint8Array(n.reduce((a, [, s]) => a + s, 0)); let p = 0; for (const [v, s] of n) for (let i = s - 1; i >= 0; i--) o[p++] = (v >>> (8 * i)) & 255; return o; };
const idat = (im: Img) => { const s = im.width * 4, raw = new Uint8Array((s + 1) * im.height); for (let y = 0; y < im.height; y++) { const o = y * (s + 1); raw[o] = y ? 2 : 0; for (let x = 0; x < s; x++) raw[o + 1 + x] = im.data[y * s + x] - (y ? im.data[(y - 1) * s + x] : 0); } return deflate(raw, { level: 6 }); };
export function encodeApng(frames: Img[], delaysMs: number[], loops = 0): Uint8Array {
  if (!frames.length) throw new Error('Aucune image à exporter'); const { width: w, height: h } = frames[0]; let seq = 0; const o = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', be([w, 4], [h, 4], [8, 1], [6, 1], [0, 1], [0, 1], [0, 1])), chunk('acTL', be([frames.length, 4], [loops, 4]))];
  frames.forEach((f, i) => { if (f.width !== w || f.height !== h) throw new Error('Toutes les images doivent avoir la même taille'); o.push(chunk('fcTL', be([seq++, 4], [w, 4], [h, 4], [0, 4], [0, 4], [Math.round(delaysMs[i] ?? 100), 2], [1000, 2], [1, 1], [0, 1]))); const d = idat(f); o.push(i ? chunk('fdAT', join([be([seq++, 4]), d])) : chunk('IDAT', d)); }); o.push(chunk('IEND', new Uint8Array(0))); return join(o);
}
const le = (v: number, n: number) => { const o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = (v >>> (8 * i)) & 255; return o; }, riff = (t: string, d: Uint8Array) => join([new TextEncoder().encode(t), le(d.length, 4), d, new Uint8Array(d.length & 1)]);
/** Assemble des WebP fixes (sortis du navigateur) en une animation. */
export function muxWebp(stills: Uint8Array[], delaysMs: number[], w: number, h: number, loops = 0): Uint8Array {
  const parts = [riff('VP8X', join([le(0x12, 4), le(w - 1, 3), le(h - 1, 3)])), riff('ANIM', join([le(0, 4), le(loops, 2)]))];
  stills.forEach((s, i) => { const v = new DataView(s.buffer, s.byteOffset, s.length), keep: Uint8Array[] = []; if (String.fromCharCode(...s.subarray(0, 4)) !== 'RIFF') throw new Error(`Image ${i + 1} : WebP attendu`); for (let p = 12; p + 8 <= s.length;) { const t = String.fromCharCode(...s.subarray(p, p + 4)), n = v.getUint32(p + 4, true); if (t === 'ALPH' || t === 'VP8 ' || t === 'VP8L') keep.push(s.subarray(p, p + 8 + n + (n & 1))); p += 8 + n + (n & 1); } parts.push(riff('ANMF', join([le(0, 3), le(0, 3), le(w - 1, 3), le(h - 1, 3), le(Math.round(delaysMs[i] ?? 100), 3), le(3, 1), ...keep]))); });
  const body = join([new TextEncoder().encode('WEBP'), ...parts]); return join([new TextEncoder().encode('RIFF'), le(body.length, 4), body]);
}
export const encodePng = (im: Img): Uint8Array => join([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', be([im.width, 4], [im.height, 4], [8, 1], [6, 1], [0, 1], [0, 1], [0, 1])), chunk('IDAT', idat(im)), chunk('IEND', new Uint8Array())]);
