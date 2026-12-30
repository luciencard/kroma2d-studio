/** Colorisation multi-images par suivi de régions, puis ombrage directionnel des aplats. */
import { clamp, hex2rgb, Img, mkImg } from './img';
import { lucasKanade, pyramid } from './motionTracker';
export interface Region { id: number; area: number; cx: number; cy: number; box: [number, number, number, number]; border: boolean; neighbours: Set<number> }
export interface Segmentation { labels: Int32Array; regions: Region[]; line: Uint8Array }
export interface ColorOptions { lineThreshold: number; gapClose: number } // luminance maximale du trait ; trous refermés, en pixels

const isLine = (im: Img, i: number, thr: number) => im.data[i * 4 + 3] > 96 && (im.data[i * 4] * 0.2126 + im.data[i * 4 + 1] * 0.7152 + im.data[i * 4 + 2] * 0.0722) < thr;
const spread = (m: Uint8Array, w: number, h: number, r: number, on: 0 | 1) => { let a = m; for (let k = 0; k < r; k++) { const o = a.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (a[i] === on) { if (x) o[i - 1] = on; if (x < w - 1) o[i + 1] = on; if (y) o[i - w] = on; if (y < h - 1) o[i + w] = on; } } a = o; } return a; };
/** Découpe un dessin au trait en régions ; les petites ouvertures du trait sont refermées. */
export function segment(im: Img, o: ColorOptions): Segmentation {
  const w = im.width, h = im.height, n = w * h, line = new Uint8Array(n); for (let i = 0; i < n; i++) if (isLine(im, i, o.lineThreshold)) line[i] = 1;
  const wall = o.gapClose > 0 ? spread(line, w, h, Math.ceil(o.gapClose / 2), 1) : line, labels = new Int32Array(n).fill(-1), regions: Region[] = [], q = new Int32Array(n);
  const flood = (s: number, id: number, free: (i: number) => boolean) => { let a = 0, b = 0; q[b++] = s; labels[s] = id; while (a < b) { const i = q[a++], x = i % w; if (x && labels[i - 1] < 0 && free(i - 1)) { labels[i - 1] = id; q[b++] = i - 1; } if (x < w - 1 && labels[i + 1] < 0 && free(i + 1)) { labels[i + 1] = id; q[b++] = i + 1; } if (i >= w && labels[i - w] < 0 && free(i - w)) { labels[i - w] = id; q[b++] = i - w; } if (i < n - w && labels[i + w] < 0 && free(i + w)) { labels[i + w] = id; q[b++] = i + w; } } };
  let id = 0; for (let i = 0; i < n; i++) if (!wall[i] && labels[i] < 0) flood(i, id++, (k) => !wall[k]);
  if (wall !== line) { // rend aux régions la bande prise par la fermeture, sans franchir le trait
    let front: number[] = []; for (let i = 0; i < n; i++) if (labels[i] >= 0) front.push(i);
    while (front.length) { const next: number[] = []; for (const i of front) { const x = i % w; for (const k of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (k >= 0 && k < n && labels[k] < 0 && !line[k]) { labels[k] = labels[i]; next.push(k); } } front = next; }
    for (let i = 0; i < n; i++) if (!line[i] && labels[i] < 0) flood(i, id++, (k) => !line[k]);
  }
  for (let r = 0; r < id; r++) regions.push({ id: r, area: 0, cx: 0, cy: 0, box: [w, h, 0, 0], border: false, neighbours: new Set() });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const l = labels[y * w + x]; if (l < 0) continue; const r = regions[l]; r.area++; r.cx += x; r.cy += y; r.box = [Math.min(r.box[0], x), Math.min(r.box[1], y), Math.max(r.box[2], x), Math.max(r.box[3], y)]; if (!x || !y || x === w - 1 || y === h - 1) r.border = true; }
  regions.forEach((r) => { r.cx /= r.area || 1; r.cy /= r.area || 1; });
  const D = Math.max(3, o.gapClose + 2); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = labels[y * w + x]; if (a < 0) continue; for (let k = 1; k <= D; k++) { const b = x + k < w ? labels[y * w + x + k] : -1, c = y + k < h ? labels[(y + k) * w + x] : -1; for (const t of [b, c]) if (t >= 0 && t !== a) { regions[a].neighbours.add(t); regions[t].neighbours.add(a); } } }
  return { labels, regions, line };
}
/** Couleur dominante posée dans chaque région de l'image modèle (null = laissée vide). */
export function regionColors(s: Segmentation, colored: Img): (string | null)[] {
  const count = s.regions.map(() => new Map<number, number>()), D = colored.data;
  for (let i = 0; i < s.labels.length; i++) { const l = s.labels[i]; if (l < 0) continue; const k = D[i * 4 + 3] < 128 ? -1 : (D[i * 4] << 16) | (D[i * 4 + 1] << 8) | D[i * 4 + 2]; count[l].set(k, (count[l].get(k) || 0) + 1); }
  return count.map((m) => { let b = -1, n = 0; m.forEach((v, k) => { if (v > n) { n = v; b = k; } }); return b < 0 ? null : `#${b.toString(16).padStart(6, '0')}`; });
}
/** Déplacement global estimé entre deux traits (corrélation grossière puis fine). */
export function globalShift(a: Uint8Array, b: Uint8Array, w: number, h: number): [number, number] {
  const pts: number[] = []; for (let i = 0; i < a.length; i++) if (a[i]) pts.push(i); if (!pts.length) return [0, 0]; const step = Math.max(1, Math.floor(pts.length / 1500)), near = spread(b, w, h, 1, 1);
  const score = (dx: number, dy: number, m: Uint8Array) => { let s = 0; for (let k = 0; k < pts.length; k += step) { const x = (pts[k] % w) + dx, y = Math.floor(pts[k] / w) + dy; if (x >= 0 && y >= 0 && x < w && y < h) s += m[y * w + x]; } return s - (Math.abs(dx) + Math.abs(dy)) * 1e-3; };
  const R = Math.ceil(Math.max(w, h) * 0.2), S = Math.max(1, Math.round(R / 12)); let best: [number, number] = [0, 0], m = score(0, 0, near); for (let y = -R; y <= R; y += S) for (let x = -R; x <= R; x += S) { const s = score(x, y, near); if (s > m) { m = s; best = [x, y]; } }
  const c = best; m = score(c[0], c[1], b); for (let y = c[1] - S; y <= c[1] + S; y++) for (let x = c[0] - S; x <= c[0] + S; x++) { const s = score(x, y, b); if (s > m) { m = s; best = [x, y]; } } return best;
}
/** Flux optique par région : médiane du déplacement (Lucas-Kanade) de points pris sur son contour ; null si rien de fiable. */
export function regionFlow(a: Img, b: Img, s: Segmentation, shift: [number, number]): ([number, number] | null)[] {
  const w = a.width, h = a.height, flat = (im: Img) => { const o = mkImg(w, h); for (let i = 0; i < w * h; i++) { const k = i * 4, q = im.data[k + 3] / 255; for (let c = 0; c < 3; c++) o.data[k + c] = im.data[k + c] * q + 255 * (1 - q); o.data[k + 3] = 255; } return o; };
  const A = pyramid(flat(a)), B = pyramid(flat(b)), edge: number[][] = s.regions.map(() => []), win = clamp(Math.round(Math.min(w, h) / 24), 4, 9);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (!s.line[i]) continue; const n = [s.labels[i - 1], s.labels[i + 1], s.labels[i - w], s.labels[i + w]]; n.forEach((l, k) => { if (l >= 0 && n.indexOf(l) === k) edge[l].push(i); }); }
  return edge.map((e, r) => { if (s.regions[r].border || e.length < 4) return null; const X: number[] = [], Y: number[] = [], step = Math.max(1, Math.floor(e.length / 14)); for (let k = 0; k < e.length; k += step) { const x = e[k] % w, y = Math.floor(e[k] / w), p = lucasKanade(A, B, x, y, win), q = lucasKanade(A, B, x, y, win, shift), t = q.score > p.score + 0.02 ? q : p; if (t.ok && t.score > 0.8) { X.push(t.x - x); Y.push(t.y - y); } } if (X.length < 3) return null; const med = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1]; return [med(X), med(Y)]; });
}
/** Apparie les régions : recouvrement après recalage, taille, position, forme et voisinage. */
export function matchRegions(a: Segmentation, b: Segmentation, w: number, h: number, shift = globalShift(a.line, b.line, w, h), flow: ([number, number] | null)[] = []): { map: number[]; confidence: number[] } {
  const mv = a.regions.map((_, i) => flow[i] || shift), A = a.regions, B = b.regions, over = new Map<number, number>(), diag = Math.hypot(w, h);
  for (let i = 0; i < a.labels.length; i++) { const l = a.labels[i]; if (l < 0) continue; const x = (i % w) + Math.round(mv[l][0]), y = Math.floor(i / w) + Math.round(mv[l][1]); if (x < 0 || y < 0 || x >= w || y >= h) continue; const m = b.labels[y * w + x]; if (m >= 0) over.set(l * B.length + m, (over.get(l * B.length + m) || 0) + 1); }
  const base = (p: Region, q: Region) => { const iou = (over.get(p.id * B.length + q.id) || 0) / Math.min(p.area, q.area), size = Math.min(p.area, q.area) / Math.max(p.area, q.area), d = Math.hypot(p.cx + mv[p.id][0] - q.cx, p.cy + mv[p.id][1] - q.cy) / diag, ra = (p.box[2] - p.box[0] + 1) / (p.box[3] - p.box[1] + 1), rb = (q.box[2] - q.box[0] + 1) / (q.box[3] - q.box[1] + 1); return iou * 0.45 + size * 0.2 + Math.max(0, 1 - d * 6) * 0.25 + (Math.min(ra, rb) / Math.max(ra, rb)) * 0.1 - (p.border !== q.border ? 0.25 : 0); };
  let S = B.map((q) => A.map((p) => base(p, q)));
  for (let it = 0; it < 2; it++) { const pick = S.map((r) => r.indexOf(Math.max(...r))); S = B.map((q, j) => A.map((p, i) => { const nb = [...q.neighbours]; if (!nb.length) return S[j][i]; let k = 0; for (const t of nb) if (p.neighbours.has(pick[t])) k++; return S[j][i] * 0.8 + (k / nb.length) * 0.2; })); }
  const map = S.map((r) => (r.length ? r.indexOf(Math.max(...r)) : -1)); return { map, confidence: S.map((r, j) => (map[j] < 0 ? 0 : clamp(r[map[j]], 0, 1))) };
}
export function paintRegions(line: Img, s: Segmentation, colors: (string | null)[]): ImageData {
  const out = mkImg(line.width, line.height), w = line.width, rgb = colors.map((c) => (c ? hex2rgb(c) : null));
  for (let i = 0; i < s.labels.length; i++) {
    const l = s.labels[i], c = l >= 0 ? rgb[l] : null, o = i * 4; if (c) { out.data[o] = c[0]; out.data[o + 1] = c[1]; out.data[o + 2] = c[2]; out.data[o + 3] = 255; }
    const a = line.data[o + 3] / 255; if (a > 0 && (s.line[i] || !c)) { const k = s.line[i] ? 1 : a; for (let q = 0; q < 3; q++) out.data[o + q] = line.data[o + q] * k + out.data[o + q] * (1 - k); out.data[o + 3] = Math.max(out.data[o + 3], line.data[o + 3]); }
  }
  void w; return out;
}
/** Colorie toutes les images à partir d'une seule. `reference` est l'image coloriée, `lines` les dessins au trait. */
export function propagateColors(lines: Img[], refIndex: number, reference: Img, o: ColorOptions): { frames: ImageData[]; confidence: number[]; unsure: number } {
  const seg = lines.map((l) => segment(l, o)), cols: (string | null)[][] = [], conf: number[] = []; let unsure = 0; cols[refIndex] = regionColors(seg[refIndex], reference); conf[refIndex] = 1;
  const go = (from: number, to: number) => { const w = lines[to].width, h = lines[to].height, sh = globalShift(seg[from].line, seg[to].line, w, h), { map, confidence } = matchRegions(seg[from], seg[to], w, h, sh, regionFlow(lines[from], lines[to], seg[from], sh)); cols[to] = map.map((k) => (k >= 0 ? cols[from][k] : null)); let s = 0, a = 0; seg[to].regions.forEach((r, i) => { s += confidence[i] * r.area; a += r.area; if (confidence[i] < 0.45) unsure++; }); conf[to] = a ? s / a : 1; };
  for (let i = refIndex + 1; i < lines.length; i++) go(i - 1, i); for (let i = refIndex - 1; i >= 0; i--) go(i + 1, i);
  return { frames: lines.map((l, i) => paintRegions(l, seg[i], cols[i])), confidence: conf, unsure };
}

export interface CelLight { x: number; y: number; z: number; shadow: string; shadowAmount: number; rim: string; rimAmount: number; rimWidth: number; contact: number; threshold: number; steps: number }
export const DEFAULT_CEL: CelLight = { x: -0.6, y: -0.7, z: 0.6, shadow: '#2b2350', shadowAmount: 0.42, rim: '#ffe6b8', rimAmount: 0.6, rimWidth: 0.02, contact: 0.35, threshold: 0.35, steps: 1 };
/** Volume gonflé de la silhouette (équation de Poisson), base des normales d'une animation plate. */
export function inflate(im: Img, iterations = 90): Float32Array {
  const w = im.width, h = im.height, z = new Float32Array(w * h), m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = im.data[i * 4 + 3] > 96 ? 1 : 0; const f = 4 / Math.max(w, h), om = 1.85;
  for (let k = 0; k < iterations; k++) for (let p = 0; p < 2; p++) for (let y = 0; y < h; y++) for (let x = (y + p) & 1; x < w; x += 2) { const i = y * w + x; if (!m[i]) continue; const s = (x ? z[i - 1] : 0) + (x < w - 1 ? z[i + 1] : 0) + (y ? z[i - w] : 0) + (y < h - 1 ? z[i + w] : 0); z[i] += om * ((s + f) / 4 - z[i]); }
  for (let i = 0; i < z.length; i++) z[i] = Math.sqrt(Math.max(0, z[i])); return z;
}
/** Ombre franche, contre-jour et ombre de contact calculés depuis la direction de la lumière. */
export function celShade(im: Img, l: CelLight): ImageData {
  const w = im.width, h = im.height, z = inflate(im), out = mkImg(w, h, im.data), L = Math.hypot(l.x, l.y, l.z) || 1, lx = l.x / L, ly = l.y / L, lz = l.z / L, sh = hex2rgb(l.shadow), ri = hex2rgb(l.rim), S = Math.max(w, h), rw = Math.max(1, Math.round(l.rimWidth * S)), k = S / 5;
  let bottom = 0; for (let i = 0; i < w * h; i++) if (im.data[i * 4 + 3] > 96) bottom = Math.floor(i / w);
  const al = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : im.data[(y * w + x) * 4 + 3]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = i * 4; if (im.data[o + 3] < 8) continue; const nx = -((x < w - 1 ? z[i + 1] : 0) - (x ? z[i - 1] : 0)) * k, ny = -((y < h - 1 ? z[i + w] : 0) - (y ? z[i - w] : 0)) * k, nl = Math.hypot(nx, ny, 1), d = (nx * lx + ny * ly + lz) / nl, dark = im.data[o] + im.data[o + 1] + im.data[o + 2] < 90;
    let s = 0; for (let q = 0; q < l.steps; q++) if (d < l.threshold - q * 0.3) s += 1 / l.steps; const a = s * l.shadowAmount; if (a && !dark) for (let q = 0; q < 3; q++) out.data[o + q] = im.data[o + q] * (1 - a) + (im.data[o + q] * sh[q] * a) / 255 + sh[q] * a * 0.25;
    const g = l.contact * clamp(1 - (bottom - y) / (S * 0.12), 0, 1); if (g > 0 && !dark) { const t = g > 0.5 * l.contact ? l.contact : 0; for (let q = 0; q < 3; q++) out.data[o + q] *= 1 - t * 0.5; }
    let rim = false; for (let q = 1; q <= rw && !rim; q++) if (al(Math.round(x - Math.sign(lx) * q * Math.abs(lx) * 1.4), Math.round(y - Math.sign(ly) * q * Math.abs(ly) * 1.4)) < 40) rim = true; // bord opposé à la lumière principale
    if (rim && !dark && l.rimAmount) for (let q = 0; q < 3; q++) out.data[o + q] += (ri[q] - out.data[o + q]) * l.rimAmount;
  }
  return out;
}
