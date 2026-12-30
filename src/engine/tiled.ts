/** Grandes toiles : tuiles 256×256, mipmaps, cache LRU et historique par différences binaires compressées. */
import { deflateRaw, inflateRaw } from 'pako';
import { Img, mkImg } from './img';
export const TILE = 256;
const empty = (d: Uint8ClampedArray) => { const v = new Uint32Array(d.buffer, d.byteOffset, d.byteLength >> 2); for (let i = 0; i < v.length; i++) if (v[i]) return false; return true; };
/** Cache mémoire borné ; les tuiles évincées sont compressées puis confiées au stockage (disque ou mémoire). */
export interface TileBacking { put(key: string, data: Uint8Array): void; get(key: string): Uint8Array | undefined; delete(key: string): void; bytes(): number }
export class MemoryBacking implements TileBacking { private m = new Map<string, Uint8Array>(); private n = 0; put(k: string, d: Uint8Array) { this.delete(k); this.m.set(k, d); this.n += d.length; } get(k: string) { return this.m.get(k); } delete(k: string) { const d = this.m.get(k); if (d) { this.n -= d.length; this.m.delete(k); } } bytes() { return this.n; } }
export class TiledCanvas {
  readonly cols: number; readonly rows: number; private hot = new Map<string, Uint8ClampedArray>(); private dirty = new Set<string>(); evictions = 0;
  constructor(public width: number, public height: number, public budget = 128, private back: TileBacking = new MemoryBacking()) { if (width > 8192 || height > 8192) throw new Error('Taille maximale : 8192 × 8192'); this.cols = Math.ceil(width / TILE); this.rows = Math.ceil(height / TILE); }
  get hotTiles() { return this.hot.size; } get hotBytes() { return this.hot.size * TILE * TILE * 4; } get coldBytes() { return this.back.bytes(); }
  tile(cx: number, cy: number, create = false): Uint8ClampedArray | null { const k = `${cx},${cy}`; let t = this.hot.get(k); if (t) { this.hot.delete(k); this.hot.set(k, t); return t; } const c = this.back.get(k); if (c) t = new Uint8ClampedArray(inflateRaw(c).buffer); else if (create) t = new Uint8ClampedArray(TILE * TILE * 4); else return null; this.hot.set(k, t); this.trim(); return t; }
  private trim() { while (this.hot.size > this.budget) { const [k, t] = this.hot.entries().next().value!; this.hot.delete(k); this.evictions++; if (this.dirty.has(k)) { this.dirty.delete(k); if (empty(t)) this.back.delete(k); else this.back.put(k, deflateRaw(new Uint8Array(t.buffer), { level: 1 })); } } }
  /** Écrit toutes les tuiles sur le disque et libère la mémoire (image non affichée). */
  release() { const b = this.budget; this.budget = 0; this.trim(); this.budget = b; }
  /** Tuiles non vides, compressées. */
  entries(): { key: string; data: Uint8Array }[] { this.release(); const o: { key: string; data: Uint8Array }[] = []; for (let y = 0; y < this.rows; y++) for (let x = 0; x < this.cols; x++) { const d = this.back.get(`${x},${y}`); if (d) o.push({ key: `${x},${y}`, data: d }); } return o; }
  load(key: string, data: Uint8Array) { this.hot.delete(key); this.dirty.delete(key); this.back.put(key, data); }
  touch(cx: number, cy: number) { this.dirty.add(`${cx},${cy}`); }
  write(im: Img, x: number, y: number) { this.each(x, y, im.width, im.height, true, (t, cx, cy, x0, y0, x1, y1) => { for (let q = y0; q < y1; q++) { const s = ((q - y) * im.width + x0 - x) * 4; t!.set(im.data.subarray(s, s + (x1 - x0) * 4), ((q - cy * TILE) * TILE + x0 - cx * TILE) * 4); } this.touch(cx, cy); }); }
  read(x: number, y: number, w: number, h: number): ImageData { const o = mkImg(w, h); this.each(x, y, w, h, false, (t, cx, cy, x0, y0, x1, y1) => { if (t) for (let q = y0; q < y1; q++) { const s = ((q - cy * TILE) * TILE + x0 - cx * TILE) * 4; o.data.set(t.subarray(s, s + (x1 - x0) * 4), ((q - y) * w + x0 - x) * 4); } }); return o; }
  private each(x: number, y: number, w: number, h: number, create: boolean, f: (t: Uint8ClampedArray | null, cx: number, cy: number, x0: number, y0: number, x1: number, y1: number) => void) { const X = Math.min(this.width, x + w), Y = Math.min(this.height, y + h); for (let cy = Math.max(0, Math.floor(y / TILE)); cy * TILE < Y; cy++) for (let cx = Math.max(0, Math.floor(x / TILE)); cx * TILE < X; cx++) f(this.tile(cx, cy, create), cx, cy, Math.max(0, x, cx * TILE), Math.max(0, y, cy * TILE), Math.min(X, (cx + 1) * TILE), Math.min(Y, (cy + 1) * TILE)); }
}
/** Réduction ×½ en alpha prémultiplié : un étage de mipmap. */
export function halve(im: Img): ImageData {
  const W = im.width, H = im.height, w = Math.max(1, W >> 1), h = Math.max(1, H >> 1), o = mkImg(w, h), D = im.data, O = o.data, sx = W > 1 ? 4 : 0, sy = H > 1 ? W * 4 : 0;
  for (let y = 0, k = 0; y < h; y++) for (let x = 0, p = y * 2 * W * 4; x < w; x++, k += 4, p += 8) { // boucle déroulée : elle tourne à chaque point d'un trait sur la toile géante
    const q = p + sx, r = p + sy, t = r + sx, a = D[p + 3], b = D[q + 3], c = D[r + 3], d = D[t + 3], n = a + b + c + d; if (!n) continue;
    O[k] = (D[p] * a + D[q] * b + D[r] * c + D[t] * d) / n; O[k + 1] = (D[p + 1] * a + D[q + 1] * b + D[r + 1] * c + D[t + 1] * d) / n; O[k + 2] = (D[p + 2] * a + D[q + 2] * b + D[r + 2] * c + D[t + 2] * d) / n; O[k + 3] = n / 4;
  }
  return o;
}

export interface ImageDelta { width: number; height: number; tiles: { x: number; y: number; z: Uint8Array }[] }
const DT = 64;
/** Différence XOR par blocs de 64 px, compressée. La même donnée sert à annuler et à rétablir. */
export function diffImages(a: Img, b: Img): ImageDelta {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Tailles différentes'); const { width: w, height: h } = a, A = new Uint32Array(a.data.buffer, a.data.byteOffset, w * h), B = new Uint32Array(b.data.buffer, b.data.byteOffset, w * h), tiles: ImageDelta['tiles'] = [];
  for (let y = 0; y < h; y += DT) for (let x = 0; x < w; x += DT) { const W = Math.min(DT, w - x), H = Math.min(DT, h - y), d = new Uint32Array(W * H); let any = 0; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = (y + j) * w + x + i, v = A[k] ^ B[k]; d[j * W + i] = v; any |= v; } if (any) tiles.push({ x, y, z: deflateRaw(new Uint8Array(d.buffer), { level: 3 }) }); } return { width: w, height: h, tiles };
}
export function applyDelta(im: Img, d: ImageDelta): ImageData { const o = mkImg(im.width, im.height, im.data), O = new Uint32Array(o.data.buffer, o.data.byteOffset, im.width * im.height); for (const t of d.tiles) { const W = Math.min(DT, d.width - t.x), H = Math.min(DT, d.height - t.y), v = new Uint32Array(inflateRaw(t.z).buffer); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) O[(t.y + j) * d.width + t.x + i] ^= v[j * W + i]; } return o; }
export const deltaBytes = (d: ImageDelta) => d.tiles.reduce((a, t) => a + t.z.length, 0);
export function sameImage(a: Img, b: Img): boolean { if (a === b || a.data === b.data) return true; if (a.width !== b.width || a.height !== b.height) return false; const n = a.width * a.height, A = new Uint32Array(a.data.buffer, a.data.byteOffset, n), B = new Uint32Array(b.data.buffer, b.data.byteOffset, n); for (let i = 0; i < n; i++) if (A[i] !== B[i]) return false; return true; }
