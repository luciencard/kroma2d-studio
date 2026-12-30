/** Fluidité, marionnette et calques de réglage non destructifs. */
import { clamp, Img, mkImg, sampleBilinear } from './img';
export type LiquifyMode = 'push' | 'bloat' | 'pinch' | 'twirl' | 'restore';
/** Champ de déplacement inverse : chaque pixel de sortie sait où lire la source. */
export class LiquifyField {
  readonly gw: number; readonly gh: number; readonly d: Float32Array;
  constructor(public w: number, public h: number, public cell = Math.max(1, Math.ceil(Math.max(w, h) / 512))) { this.gw = Math.ceil(w / cell) + 1; this.gh = Math.ceil(h / cell) + 1; this.d = new Float32Array(this.gw * this.gh * 2); }
  at(x: number, y: number): [number, number] { const u = clamp(x / this.cell, 0, this.gw - 1.001), v = clamp(y / this.cell, 0, this.gh - 1.001), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, k = (j * this.gw + i) * 2, d = this.d, r = this.gw * 2, m = (o: number) => (d[k + o] * (1 - f) + d[k + 2 + o] * f) * (1 - g) + (d[k + r + o] * (1 - f) + d[k + r + 2 + o] * f) * g; return [m(0), m(1)]; }
  brush(mode: LiquifyMode, x: number, y: number, dx: number, dy: number, radius: number, strength: number) {
    const c = this.cell, i0 = Math.max(0, Math.floor((x - radius) / c)), i1 = Math.min(this.gw - 1, Math.ceil((x + radius) / c)), j0 = Math.max(0, Math.floor((y - radius) / c)), j1 = Math.min(this.gh - 1, Math.ceil((y + radius) / c)), up: [number, number, number][] = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const px = i * c, py = j * c, ax = px - x, ay = py - y, q = (ax * ax + ay * ay) / (radius * radius), k = (j * this.gw + i) * 2; if (q >= 1) continue; const f = (1 - q) ** 2 * strength;
      if (mode === 'restore') { up.push([k, this.d[k] * (1 - f), this.d[k + 1] * (1 - f)]); continue; }
      let mx = 0, my = 0; if (mode === 'push') { mx = -dx * f; my = -dy * f; } else if (mode === 'bloat') { mx = -ax * f * 0.2; my = -ay * f * 0.2; } else if (mode === 'pinch') { mx = ax * f * 0.2; my = ay * f * 0.2; } else { const a = f * 0.25, s = Math.sin(a), co = Math.cos(a); mx = ax * co + ay * s - ax; my = -ax * s + ay * co - ay; }
      const [ox, oy] = this.at(px + mx, py + my); up.push([k, mx + ox, my + oy]); } // composition des déformations
    for (const [k, a, b] of up) { this.d[k] = a; this.d[k + 1] = b; }
  }
  render(src: Img, smooth = true): ImageData { const o = mkImg(this.w, this.h), p = [0, 0, 0, 0]; for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const [a, b] = this.at(x, y), i = (y * this.w + x) * 4; if (smooth) { sampleBilinear(src, x + a, y + b, p); o.data[i] = p[0]; o.data[i + 1] = p[1]; o.data[i + 2] = p[2]; o.data[i + 3] = p[3]; } else { const X = Math.round(x + a), Y = Math.round(y + b); if (X >= 0 && Y >= 0 && X < this.w && Y < this.h) { const s = (Y * this.w + X) * 4; o.data.set(src.data.subarray(s, s + 4), i); } } } return o; }
}
export interface Pin { x: number; y: number; tx: number; ty: number }
/** Moindres carrés mobiles rigides (Schaefer 2006) : les punaises tirent, la matière reste solide. */
export function puppet(pts: ArrayLike<number>, pins: Pin[]): Float32Array {
  const o = Float32Array.from(pts); if (!pins.length) return o; if (pins.length === 1) { for (let i = 0; i < o.length; i += 2) { o[i] += pins[0].tx - pins[0].x; o[i + 1] += pins[0].ty - pins[0].y; } return o; }
  for (let i = 0; i < o.length; i += 2) {
    const x = pts[i], y = pts[i + 1]; let W = 0, px = 0, py = 0, qx = 0, qy = 0, hit = -1; const w = pins.map((p, k) => { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < 1e-6) hit = k; return 1 / Math.max(1e-6, d); }); if (hit >= 0) { o[i] = pins[hit].tx; o[i + 1] = pins[hit].ty; continue; }
    pins.forEach((p, k) => { W += w[k]; px += w[k] * p.x; py += w[k] * p.y; qx += w[k] * p.tx; qy += w[k] * p.ty; }); px /= W; py /= W; qx /= W; qy /= W; let a = 0, b = 0;
    pins.forEach((p, k) => { const ux = p.x - px, uy = p.y - py, vx = p.tx - qx, vy = p.ty - qy; a += w[k] * (ux * vx + uy * vy); b += w[k] * (ux * vy - uy * vx); }); const l = Math.hypot(a, b) || 1, c = a / l, s = b / l, dx = x - px, dy = y - py; o[i] = c * dx - s * dy + qx; o[i + 1] = s * dx + c * dy + qy;
  } return o;
}
export type CurvePts = [number, number][];
export type Adjustment = { id: string; enabled: boolean; opacity: number; clip: boolean } & ({ kind: 'curves'; rgb: CurvePts; r: CurvePts; g: CurvePts; b: CurvePts } | { kind: 'levels'; black: number; white: number; gamma: number; outBlack: number; outWhite: number } | { kind: 'balance'; shadows: [number, number, number]; mids: [number, number, number]; highs: [number, number, number] } | { kind: 'bw'; r: number; g: number; b: number } | { kind: 'lut'; cube: string; name: string });
export const ADJ_LABELS: Record<Adjustment['kind'], string> = { curves: 'Courbes RVB', levels: 'Niveaux', balance: 'Balance des couleurs', bw: 'Noir et blanc', lut: 'LUT .cube' };
export function makeAdjustment(kind: Adjustment['kind']): Adjustment { const b = { id: `a${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, enabled: true, opacity: 1, clip: false }, L = (): CurvePts => [[0, 0], [1, 1]]; switch (kind) { case 'curves': return { ...b, kind, rgb: L(), r: L(), g: L(), b: L() }; case 'levels': return { ...b, kind, black: 0, white: 1, gamma: 1, outBlack: 0, outWhite: 1 }; case 'balance': return { ...b, kind, shadows: [0, 0, 0], mids: [0, 0, 0], highs: [0, 0, 0] }; case 'bw': return { ...b, kind, r: 0.3, g: 0.59, b: 0.11 }; default: return { ...b, kind: 'lut', cube: '', name: '' }; } }
/** Courbe monotone (Fritsch-Carlson) : jamais de dépassement entre deux points. */
export function curveTable(p: CurvePts): Float32Array { const q = [...p].sort((a, b) => a[0] - b[0]), n = q.length, o = new Float32Array(256); if (n < 2) { o.forEach((_, i) => { o[i] = i / 255; }); return o; } const d: number[] = [], m: number[] = []; for (let i = 0; i < n - 1; i++) d[i] = (q[i + 1][1] - q[i][1]) / Math.max(1e-6, q[i + 1][0] - q[i][0]); m[0] = d[0]; m[n - 1] = d[n - 2]; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2; for (let i = 0; i < n - 1; i++) { if (!d[i]) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; } } let j = 0; for (let i = 0; i < 256; i++) { const x = i / 255; if (x <= q[0][0]) { o[i] = q[0][1]; continue; } if (x >= q[n - 1][0]) { o[i] = q[n - 1][1]; continue; } while (x > q[j + 1][0]) j++; const h = q[j + 1][0] - q[j][0], t = (x - q[j][0]) / h, t2 = t * t, t3 = t2 * t; o[i] = clamp((2 * t3 - 3 * t2 + 1) * q[j][1] + (t3 - 2 * t2 + t) * h * m[j] + (-2 * t3 + 3 * t2) * q[j + 1][1] + (t3 - t2) * h * m[j + 1], 0, 1); } return o; }
/** Applique la pile sans toucher à la source. `lut` évalue un .cube, `clipMask` limite les réglages écrêtés. */
export function applyAdjustments(src: Img, stack: Adjustment[], lut?: (cube: string) => (r: number, g: number, b: number) => number[], clipMask?: Img | null): ImageData {
  const o = mkImg(src.width, src.height, src.data), D = o.data;
  for (const a of stack) {
    if (!a.enabled || a.opacity <= 0) continue; let f: (r: number, g: number, b: number) => number[];
    if (a.kind === 'curves') { const M = curveTable(a.rgb), [R, G, B] = [a.r, a.g, a.b].map(curveTable); f = (r, g, b) => [M[Math.round(R[Math.round(r * 255)] * 255)], M[Math.round(G[Math.round(g * 255)] * 255)], M[Math.round(B[Math.round(b * 255)] * 255)]]; }
    else if (a.kind === 'levels') { const k = (v: number) => a.outBlack + (a.outWhite - a.outBlack) * clamp((v - a.black) / Math.max(1e-3, a.white - a.black), 0, 1) ** (1 / a.gamma); f = (r, g, b) => [k(r), k(g), k(b)]; }
    else if (a.kind === 'balance') f = (r, g, b) => { const l = 0.2126 * r + 0.7152 * g + 0.0722 * b, s = clamp(1 - l * 2, 0, 1), h = clamp(l * 2 - 1, 0, 1), m = 1 - s - h, q = [r, g, b].map((v, i) => clamp(v + (a.shadows[i] * s + a.mids[i] * m + a.highs[i] * h) * 0.3, 0, 1)), L = 0.2126 * q[0] + 0.7152 * q[1] + 0.0722 * q[2]; return q.map((v) => clamp(v + l - L, 0, 1)); };
    else if (a.kind === 'bw') f = (r, g, b) => { const v = clamp(r * a.r + g * a.g + b * a.b, 0, 1); return [v, v, v]; }; else { if (!a.cube || !lut) continue; f = lut(a.cube); }
    const memo = new Map<number, number[]>();
    for (let i = 0; i < D.length; i += 4) { if (!D[i + 3]) continue; const k = a.opacity * (a.clip && clipMask ? clipMask.data[i + 3] / 255 : 1); if (!k) continue; const key = (D[i] << 16) | (D[i + 1] << 8) | D[i + 2]; let q = memo.get(key); if (!q) { q = f(D[i] / 255, D[i + 1] / 255, D[i + 2] / 255); if (memo.size < 65536) memo.set(key, q); } for (let c = 0; c < 3; c++) D[i + c] = D[i + c] * (1 - k) + q[c] * 255 * k; }
  } return o;
}
