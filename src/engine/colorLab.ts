/** Couleurs pour le pixel art : rampes OKLCH, remplacement, réduction, palettes. Calculs perceptuels (OKLab). */
import { clamp, hex2rgb, Img, mkImg, rgb2hex, rng } from './img';
type T3 = [number, number, number];
const lin = Float64Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
export function toLab(r: number, g: number, b: number): T3 { const R = lin[r], G = lin[g], B = lin[b], l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; }
const raw = ([L, a, b]: T3): T3 => { const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]; };
const enc = (v: number) => clamp(Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055) * 255), 0, 255);
/** Retour en sRGB ; une couleur hors gamut perd du chroma plutôt que de changer de teinte. */
export function fromLab(c: T3): T3 { let k = 1; for (let i = 0; i < 20; i++) { const r = raw([c[0], c[1] * k, c[2] * k]); if (r.every((v) => v > -0.0005 && v < 1.0005)) return r.map(enc) as T3; k *= 0.92; } return raw([c[0], 0, 0]).map(enc) as T3; }
export const labHex = (h: string) => toLab(...hex2rgb(h));
const d2 = (a: ArrayLike<number>, b: ArrayLike<number>) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

export interface RampOpts { steps: number; range: number; hueShift: number; satShift: number }
/** Rampe d'ombre à lumière : les ombres tirent vers le bleu, les lumières vers le jaune, selon hueShift (degrés aux extrémités). */
export function ramp(hex: string, o: RampOpts): string[] {
  const [L, a, b] = labHex(hex), C = Math.hypot(a, b), H = Math.atan2(b, a), n = Math.max(2, Math.min(16, Math.round(o.steps))), lo = Math.max(0.12, L - o.range / 2), hi = Math.min(0.98, L + o.range / 2), at = (L - lo) / Math.max(1e-6, hi - lo), out: string[] = [], turn = (to: number) => { const d = Math.atan2(Math.sin(to - H), Math.cos(to - H)); return Math.abs(d) < 1e-6 ? 1 : Math.sign(d); };
  const cold = turn((265 * Math.PI) / 180), warm = turn((100 * Math.PI) / 180), near = Math.round(at * (n - 1));
  for (let i = 0; i < n; i++) { if (i === near) { out.push(hex.toLowerCase()); continue; } const u = i < near ? -(near - i) / Math.max(1, near) : (i - near) / Math.max(1, n - 1 - near), l = u < 0 ? L + (L - lo) * u : L + (hi - L) * u, h = H + ((o.hueShift * Math.PI) / 180) * Math.abs(u) * (u < 0 ? cold : warm), c = C * (1 + o.satShift * (u < 0 ? 1 : -1) * Math.abs(u)) * (1 - 0.25 * u * u); out.push(rgb2hex(...fromLab([l, Math.cos(h) * c, Math.sin(h) * c]))); }
  return out;
}
export interface SwapOpts { tolerance: number; keepShade: boolean }
/** Remplace une couleur et ses voisines. keepShade décale toute la famille au lieu de l'aplatir : les ombres restent des ombres. */
export function replaceColor(im: Img, from: string, to: string, o: SwapOpts): { image: ImageData; count: number } {
  const F = labHex(from), T = labHex(to), exact = hex2rgb(from), out = mkImg(im.width, im.height, new Uint8ClampedArray(im.data)), d = out.data, hf = Math.atan2(F[2], F[1]), cf = Math.hypot(F[1], F[2]), ht = Math.atan2(T[2], T[1]), ct = Math.hypot(T[1], T[2]), t2 = o.tolerance ** 2, memo = new Map<number, T3 | null>(); let count = 0;
  for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; let r = memo.get(k);
    if (r === undefined) { const c = toLab(d[i], d[i + 1], d[i + 2]), ch = Math.hypot(c[1], c[2]), same = d[i] === exact[0] && d[i + 1] === exact[1] && d[i + 2] === exact[2]; if (!o.keepShade) r = same || d2(c, F) <= t2 ? hex2rgb(to) : null; else { const dh = Math.abs(Math.atan2(Math.sin(Math.atan2(c[2], c[1]) - hf), Math.cos(Math.atan2(c[2], c[1]) - hf))), near = cf < 0.02 ? ch < 0.02 + o.tolerance * 0.1 && Math.abs(c[0] - F[0]) <= o.tolerance * 2 : ch > 0.012 && dh * Math.min(ch, cf) <= o.tolerance * 0.5 && Math.abs(c[0] - F[0]) <= o.tolerance * 4; if (same) r = hex2rgb(to); else if (near) { const C = ct * (cf < 0.02 ? 1 : ch / cf), h = ht + (cf < 0.02 ? 0 : Math.atan2(Math.sin(Math.atan2(c[2], c[1]) - hf), Math.cos(Math.atan2(c[2], c[1]) - hf))); r = fromLab([clamp(c[0] + T[0] - F[0], 0.02, 1), Math.cos(h) * C, Math.sin(h) * C]); } else r = null; } memo.set(k, r); }
    if (r) { d[i] = r[0]; d[i + 1] = r[1]; d[i + 2] = r[2]; count++; } }
  return { image: out, count };
}
/** Couleurs les plus utiles d'une animation entière : k-moyennes pondérées, départ déterministe. */
export function choosePalette(imgs: Img[], n: number, seed = 1): string[] {
  const hist = new Map<number, number>(); for (const im of imgs) for (let i = 0; i < im.data.length; i += 4) if (im.data[i + 3] > 127) { const k = (im.data[i] << 16) | (im.data[i + 1] << 8) | im.data[i + 2]; hist.set(k, (hist.get(k) || 0) + 1); }
  let src = [...hist].map(([k, w]) => ({ k, w: Math.sqrt(w), c: toLab(k >> 16, (k >> 8) & 255, k & 255) })); if (!src.length) return []; const hexK = (k: number) => rgb2hex(k >> 16, (k >> 8) & 255, k & 255); if (src.length <= n) return sortPalette(src.map((s) => hexK(s.k)));
  if (src.length > 6000) { const g = new Map<string, { k: number; w: number; c: T3 }>(); for (const s of src) { const q = s.c.map((v) => Math.round(v * 48)).join(), o = g.get(q); if (!o) g.set(q, { ...s, c: [...s.c] as T3 }); else { const W = o.w + s.w; o.c = o.c.map((v, i) => (v * o.w + s.c[i] * s.w) / W) as T3; if (s.w > o.w) o.k = s.k; o.w = W; } } src = [...g.values()]; }
  const R = rng(seed), C: T3[] = [src.reduce((a, b) => (b.w > a.w ? b : a)).c], dist = src.map((s) => d2(s.c, C[0])); while (C.length < n) { const tot = src.reduce((a, s, i) => a + s.w * dist[i], 0); if (tot < 1e-12) break; let x = R() * tot, j = 0; for (; j < src.length - 1; j++) if ((x -= src[j].w * dist[j]) <= 0) break; C.push(src[j].c); src.forEach((s, i) => { dist[i] = Math.min(dist[i], d2(s.c, src[j].c)); }); }
  for (let it = 0; it < 24; it++) { const S = C.map(() => [0, 0, 0, 0]); for (const s of src) { let b = 0, m = Infinity; for (let j = 0; j < C.length; j++) { const e = d2(s.c, C[j]); if (e < m) { m = e; b = j; } } const q = S[b]; q[0] += s.c[0] * s.w; q[1] += s.c[1] * s.w; q[2] += s.c[2] * s.w; q[3] += s.w; } let mv = 0; S.forEach((q, j) => { if (!q[3]) return; const c = [q[0] / q[3], q[1] / q[3], q[2] / q[3]] as T3; mv += d2(c, C[j]); C[j] = c; }); if (mv < 1e-8) break; }
  // Chaque centre devient une vraie couleur du dessin.
  return sortPalette([...new Set(C.map((c) => hexK(src.reduce((a, s) => (d2(s.c, c) < d2(a.c, c) ? s : a)).k)))]);
}
export type Dither = 'none' | 'bayer4' | 'bayer8' | 'floyd';
const bayer = (n: number): number[] => { let m = [0]; for (let s = 1; s < n; s *= 2) { const o = new Array(s * s * 4); for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const v = m[y * s + x] * 4, w = s * 2; o[y * w + x] = v; o[y * w + x + s] = v + 2; o[(y + s) * w + x] = v + 3; o[(y + s) * w + x + s] = v + 1; } m = o; } return m.map((v) => (v + 0.5) / (n * n) - 0.5); };
/** Ramène l'image à la palette. L'alpha est conservé tel quel. */
export function reduceTo(im: Img, palette: string[], dither: Dither = 'none', strength = 1): ImageData {
  if (!palette.length) throw new Error('La palette est vide'); const P = palette.map((h) => ({ l: labHex(h), c: hex2rgb(h) })), W = im.width, out = mkImg(W, im.height, new Uint8ClampedArray(im.data)), d = out.data, near = (c: ArrayLike<number>) => { let b = 0, m = Infinity; for (let j = 0; j < P.length; j++) { const e = d2(c, P[j].l); if (e < m) { m = e; b = j; } } return b; }, memo = new Map<number, number>(), N = dither === 'bayer4' ? 4 : dither === 'bayer8' ? 8 : 0, M = N ? bayer(N) : [], gap = P.length > 1 ? P.reduce((a, p, i) => a + Math.sqrt(Math.min(...P.filter((_, j) => j !== i).map((q) => d2(p.l, q.l)))), 0) / P.length : 0;
  let e0 = new Float32Array((W + 2) * 3), e1 = new Float32Array((W + 2) * 3);
  for (let y = 0; y < im.height; y++) { for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (!d[i + 3]) continue; const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; let j: number; if (dither === 'none') { j = memo.get(k) ?? -1; if (j < 0) memo.set(k, (j = near(toLab(d[i], d[i + 1], d[i + 2])))); } else { const c = toLab(d[i], d[i + 1], d[i + 2]); if (N) c[0] += M[(y % N) * N + (x % N)] * gap * strength; else for (let q = 0; q < 3; q++) c[q] += e0[(x + 1) * 3 + q] * strength; j = near(c); if (!N) for (let q = 0; q < 3; q++) { const e = clamp(c[q] - P[j].l[q], -0.25, 0.25); e0[(x + 2) * 3 + q] += (e * 7) / 16; e1[x * 3 + q] += (e * 3) / 16; e1[(x + 1) * 3 + q] += (e * 5) / 16; e1[(x + 2) * 3 + q] += e / 16; } } d.set(P[j].c, i); } e0 = e1; e1 = new Float32Array((W + 2) * 3); }
  return out;
}
/** Classe par famille de teinte puis du sombre au clair ; les gris d'abord. */
export const sortPalette = (p: string[]) => [...p].map((h) => { const [L, a, b] = labHex(h), c = Math.hypot(a, b); return { h, L, g: c < 0.03 ? -1 : Math.floor(((((Math.atan2(b, a) * 180) / Math.PI + 360) % 360) + 15) / 30) % 12 }; }).sort((a, b) => a.g - b.g || a.L - b.L).map((q) => q.h);
/** Paires trop proches pour être distinguées : candidates à la fusion. */
export const nearDuplicates = (p: string[], min = 0.02): [string, string][] => { const L = p.map(labHex), o: [string, string][] = []; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (d2(L[i], L[j]) < min * min) o.push([p[i], p[j]]); return o; };

export function readPalette(name: string, data: Uint8Array): string[] {
  const ext = name.split('.').pop()!.toLowerCase(), t = new TextDecoder().decode(data), row = (l: string) => { const m = l.trim().match(/^(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/); return m && m.slice(1, 4).every((v) => Number(v) < 256) ? rgb2hex(Number(m[1]), Number(m[2]), Number(m[3])) : null; }; let o: (string | null)[] = [];
  if (ext === 'aco') { const v = new DataView(data.buffer, data.byteOffset, data.byteLength); if (data.length < 4 || v.getUint16(0) !== 1) throw new Error('Nuancier Photoshop illisible'); const n = v.getUint16(2); for (let i = 0; i < n && 4 + i * 10 + 10 <= data.length; i++) { const p = 4 + i * 10; if (v.getUint16(p) === 0) o.push(rgb2hex(v.getUint16(p + 2) >> 8, v.getUint16(p + 4) >> 8, v.getUint16(p + 6) >> 8)); } }
  else if (ext === 'gpl') { if (!/^GIMP Palette/.test(t)) throw new Error('Ce fichier n’est pas une palette GIMP'); o = t.split(/\r?\n/).slice(1).map(row); } else if (ext === 'pal' && data.length === 768) for (let i = 0; i < 768; i += 3) o.push(rgb2hex(data[i], data[i + 1], data[i + 2])); else if (ext === 'pal') o = t.split(/\r?\n/).slice(/^JASC/.test(t) ? 3 : 0).map(row); else o = t.split(/\r?\n/).map((l) => { const m = l.trim().match(/^#?([0-9a-f]{6})\b/i); return m ? `#${m[1].toLowerCase()}` : null; });
  const r = [...new Set(o.filter((v): v is string => !!v))].slice(0, 256); if (!r.length) throw new Error('Aucune couleur trouvée dans ce fichier'); return r;
}
export const writePalette = (p: string[], fmt: 'gpl' | 'hex' | 'pal', name = 'Kroma2D') => (fmt === 'hex' ? p.map((h) => h.slice(1)).join('\n') : fmt === 'pal' ? `JASC-PAL\r\n0100\r\n${p.length}\r\n${p.map((h) => hex2rgb(h).join(' ')).join('\r\n')}` : `GIMP Palette\nName: ${name}\nColumns: 8\n#\n${p.map((h) => `${hex2rgb(h).map((v) => String(v).padStart(3)).join(' ')}\t${h}`).join('\n')}`) + (fmt === 'pal' ? '\r\n' : '\n');
