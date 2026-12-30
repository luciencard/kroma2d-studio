/** Scène 2D dans un espace 3D : caméra perspective, plans inclinés, profondeur de champ, Morphing vectoriel. */
import { clamp, lerp } from './img';
export type V3 = [number, number, number];
export interface StagePlane { id: string; name: string; source: string; pos: V3; rot: V3; scale: number; opacity: number; visible: boolean } // rot en degrés
export interface StageCam { pos: V3; target: V3; roll: number; focal: number; focus: number; aperture: number } // focale en mm (capteur 36 mm)
export interface StageKey { t: number; cam: StageCam; ease: 'linear' | 'smooth' }
export interface Stage25D { planes: StagePlane[]; cam: StageCam; keys: StageKey[]; duration: number; fps: number; bg: [string, string] }
export const DEFAULT_CAM: StageCam = { pos: [0, 0, 10], target: [0, 0, 0], roll: 0, focal: 50, focus: 10, aperture: 0 };
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const rad = Math.PI / 180;
export function camBasis(c: StageCam): { r: V3; u: V3; f: V3 } {
  const f = unit(sub(c.target, c.pos)); let r = unit(cross(f, Math.abs(f[1]) > 0.999 ? [0, 0, -1] : [0, 1, 0])), u = cross(r, f); const s = Math.sin(c.roll * rad), k = Math.cos(c.roll * rad);
  return { r: [r[0] * k + u[0] * s, r[1] * k + u[1] * s, r[2] * k + u[2] * s], u: [u[0] * k - r[0] * s, u[1] * k - r[1] * s, u[2] * k - r[2] * s], f };
}
/** Projection en coordonnées normalisées (y vers le haut, demi-largeur = 1) ; z = distance devant l'objectif. */
export function project(c: StageCam, p: V3, aspect: number): { x: number; y: number; z: number } { const { r, u, f } = camBasis(c), d = sub(p, c.pos), z = dot(d, f), k = c.focal / 18; return { x: (dot(d, r) * k) / z, y: (dot(d, u) * k * aspect) / z, z }; }
export function rotate(p: V3, r: V3): V3 { let [x, y, z] = p; const [a, b, c] = r.map((v) => v * rad); [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]; [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)]; [x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)]; return [x, y, z]; }
/** Quatre coins du plan dans le monde (haut-gauche, haut-droit, bas-droit, bas-gauche). */
export const planeCorners = (p: StagePlane, aspect: number): V3[] => ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([x, y]) => { const q = rotate([(x * p.scale * aspect) / 2, (y * p.scale) / 2, 0], p.rot); return [q[0] + p.pos[0], q[1] + p.pos[1], q[2] + p.pos[2]]; });
/** Diamètre du cercle de confusion en fraction de la largeur d'image (lentille mince). */
export function circleOfConfusion(c: StageCam, z: number): number { if (!c.aperture || z <= 0) return 0; const f = c.focal / 1000, N = 32 / (1 + c.aperture * 30), D = f / N; return Math.min(0.2, (Math.abs(z - c.focus) / z) * ((D * f) / Math.max(1e-4, c.focus - f)) / 0.036 * 8); }
const smooth = (t: number) => t * t * (3 - 2 * t), mix3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export function camAt(s: Stage25D, t: number): StageCam {
  const k = [...s.keys].sort((a, b) => a.t - b.t); if (!k.length) return s.cam; if (t <= k[0].t) return k[0].cam; if (t >= k[k.length - 1].t) return k[k.length - 1].cam;
  let i = 0; while (k[i + 1].t < t) i++; const a = k[i].cam, b = k[i + 1].cam, u = (t - k[i].t) / (k[i + 1].t - k[i].t), e = k[i].ease === 'smooth' ? smooth(u) : u;
  return { pos: mix3(a.pos, b.pos, e), target: mix3(a.target, b.target, e), roll: lerp(a.roll, b.roll, e), focal: lerp(a.focal, b.focal, e), focus: lerp(a.focus, b.focus, e), aperture: lerp(a.aperture, b.aperture, e) };
}
/** Travelling compensé : la cible garde la même taille à l'écran pendant que le décor se déforme. */
export function dollyZoom(c: StageCam, factor: number, steps = 12, duration = 3): StageKey[] { const d0 = Math.hypot(...sub(c.pos, c.target)), dir = unit(sub(c.pos, c.target)); return Array.from({ length: steps + 1 }, (_, i) => { const u = i / steps, d = d0 * lerp(1, factor, smooth(u)); return { t: u * duration, ease: 'linear' as const, cam: { ...c, pos: [c.target[0] + dir[0] * d, c.target[1] + dir[1] * d, c.target[2] + dir[2] * d] as V3, focal: (c.focal * d) / d0, focus: d } }; }); }
export function orbit(c: StageCam, yaw: number, pitch: number): StageCam { const d = sub(c.pos, c.target), l = Math.hypot(...d), y = Math.atan2(d[0], d[2]) + yaw, p = clamp(Math.asin(clamp(d[1] / l, -1, 1)) + pitch, -1.5, 1.5); return { ...c, pos: [c.target[0] + Math.sin(y) * Math.cos(p) * l, c.target[1] + Math.sin(p) * l, c.target[2] + Math.cos(y) * Math.cos(p) * l] }; }

// ── Intervalles vectoriels ─────────────────────────────────────────
type P2 = { x: number; y: number }; type Anchor = { x: number; y: number; cx1: number; cy1: number; cx2: number; cy2: number };
type Shape = { points: Anchor[]; closed: boolean; strokeColor: string; fillColor: string; strokeWidth: number };
const bez = (a: number, b: number, c: number, d: number, t: number) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
/** Rééchantillonne une forme en n points à longueur d'arc constante. */
export function resample(s: Shape, n: number): P2[] {
  const raw: P2[] = [], m = s.points.length; if (m < 2) return Array.from({ length: n }, () => ({ x: s.points[0]?.x ?? 0, y: s.points[0]?.y ?? 0 }));
  for (let i = 0; i < (s.closed ? m : m - 1); i++) { const a = s.points[i], b = s.points[(i + 1) % m]; for (let k = 0; k < 24; k++) raw.push({ x: bez(a.x, a.cx2, b.cx1, b.x, k / 24), y: bez(a.y, a.cy2, b.cy1, b.y, k / 24) }); }
  raw.push(s.closed ? { ...raw[0] } : { x: s.points[m - 1].x, y: s.points[m - 1].y });
  const L = [0]; for (let i = 1; i < raw.length; i++) L[i] = L[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y);
  const tot = L[L.length - 1] || 1, div = s.closed ? n : n - 1; let j = 0;
  return Array.from({ length: n }, (_, i) => { const d = (i / div) * tot; while (j < raw.length - 2 && L[j + 1] < d) j++; const f = clamp((d - L[j]) / (L[j + 1] - L[j] || 1), 0, 1); return { x: lerp(raw[j].x, raw[j + 1].x, f), y: lerp(raw[j].y, raw[j + 1].y, f) }; });
}
const area = (p: P2[]) => p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q.x * r.y - r.x * q.y; }, 0) / 2;
const center = (p: P2[]) => ({ x: p.reduce((a, q) => a + q.x, 0) / p.length, y: p.reduce((a, q) => a + q.y, 0) / p.length });
/** Fait correspondre deux contours : sens de parcours et point de départ de moindre déplacement. */
export function matchCurves(a: P2[], b: P2[], closed: boolean): P2[] {
  const ca = center(a), cb = center(b), cost = (q: P2[], o: number) => a.reduce((s, p, i) => { const r = q[(i + o) % q.length]; return s + (p.x - ca.x - r.x + cb.x) ** 2 + (p.y - ca.y - r.y + cb.y) ** 2; }, 0); let best = b, min = Infinity;
  const cands = closed ? [Math.sign(area(a)) === Math.sign(area(b)) ? b : [...b].reverse()] : [b, [...b].reverse()];
  for (const q of cands) for (let o = 0; o < (closed ? q.length : 1); o++) { const c = cost(q, o); if (c < min) { min = c; best = q.map((_, i) => q[(i + o) % q.length]); } }
  return best;
}
const toAnchors = (p: P2[], closed: boolean): Anchor[] => p.map((q, i) => { const n = p.length, a = closed ? p[(i - 1 + n) % n] : p[Math.max(0, i - 1)], b = closed ? p[(i + 1) % n] : p[Math.min(n - 1, i + 1)], tx = (b.x - a.x) / 6, ty = (b.y - a.y) / 6; return { x: q.x, y: q.y, cx1: q.x - tx, cy1: q.y - ty, cx2: q.x + tx, cy2: q.y + ty }; });
const mixHex = (a: string, b: string, t: number) => { const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); if (!/^#[0-9a-f]{6}/i.test(a) || !/^#[0-9a-f]{6}/i.test(b)) return t < 0.5 ? a : b; const A = p(a), B = p(b); return `#${A.map((v, i) => Math.round(lerp(v, B[i], t)).toString(16).padStart(2, '0')).join('')}`; };
/** Dessins intermédiaires entre deux clés ; les formes sont appariées par position et taille. */
export function inbetween<S extends Shape>(from: S[], to: S[], t: number, detail = 48): S[] {
  const key = (s: Shape) => { const p = resample(s, 24), c = center(p); return { c, a: Math.sqrt(Math.abs(area(p))) }; }, B = to.map(key), used = new Set<number>(), out: S[] = [];
  for (const s of from) {
    const A = key(s); let j = -1, m = Infinity; B.forEach((b, i) => { if (used.has(i) || to[i].closed !== s.closed) return; const d = Math.hypot(A.c.x - b.c.x, A.c.y - b.c.y) + Math.abs(A.a - b.a); if (d < m) { m = d; j = i; } });
    if (j < 0) { const c = A.c; out.push({ ...s, points: s.points.map((p) => ({ x: lerp(p.x, c.x, t), y: lerp(p.y, c.y, t), cx1: lerp(p.cx1, c.x, t), cy1: lerp(p.cy1, c.y, t), cx2: lerp(p.cx2, c.x, t), cy2: lerp(p.cy2, c.y, t) })) }); continue; } // disparaît en se refermant
    used.add(j); const e = to[j], a = resample(s, detail), b = matchCurves(a, resample(e, detail), s.closed);
    out.push({ ...s, points: toAnchors(a.map((p, i) => ({ x: lerp(p.x, b[i].x, t), y: lerp(p.y, b[i].y, t) })), s.closed), strokeWidth: lerp(s.strokeWidth, e.strokeWidth, t), strokeColor: mixHex(s.strokeColor, e.strokeColor, t), fillColor: mixHex(s.fillColor, e.fillColor, t) });
  }
  to.forEach((e, i) => { if (!used.has(i)) { const c = B[i].c, u = 1 - t; out.push({ ...e, points: e.points.map((p) => ({ x: lerp(p.x, c.x, u), y: lerp(p.y, c.y, u), cx1: lerp(p.cx1, c.x, u), cy1: lerp(p.cy1, c.y, u), cx2: lerp(p.cx2, c.x, u), cy2: lerp(p.cy2, c.y, u) })) }); } });
  return out;
}
