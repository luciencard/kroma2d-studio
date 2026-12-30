/** Maillage 2D : triangulation de Delaunay, poids d'os, cages de Bézier, paramètres 2.5D et os correctifs. */
import { clamp, Img, mkImg, rng, sampleBilinear } from './img';

export interface Mesh2D { width: number; height: number; rest: number[]; tris: number[] }
export interface BonePose { id: string; x: number; y: number; angle: number; length: number } // angle en radians, repère image
export interface MeshParam { id: string; name: string; min: number; max: number; def: number }
/** Formes enregistrées sur une grille de valeurs (1 ou 2 paramètres). deltas[j*keysX.length+i] = [dx,dy,…]. */
export interface BlendGroup { id: string; name: string; paramX: string; paramY?: string; keysX: number[]; keysY: number[]; deltas: (number[] | null)[] }
export interface SmartBone { id: string; boneId: string; keys: number[]; deltas: (number[] | null)[] } // keys : angle local en degrés
export interface WarpCage { id: string; name: string; cols: number; rows: number; box: [number, number, number, number]; offsets: number[] }
export interface MeshRig { mesh: Mesh2D; bones: BonePose[]; weights: number[]; params: MeshParam[]; blends: BlendGroup[]; smart: SmartBone[]; warps: WarpCage[] }

/** Delaunay incrémental (Bowyer-Watson). Renvoie les indices de triangles, orientation homogène. */
export function delaunay(pts: number[]): number[] {
  const n = pts.length / 2; if (n < 3) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, pts[i * 2]); x1 = Math.max(x1, pts[i * 2]); y0 = Math.min(y0, pts[i * 2 + 1]); y1 = Math.max(y1, pts[i * 2 + 1]); }
  const d = Math.max(x1 - x0, y1 - y0, 1) * 4000, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  // Décalage infime et déterministe : évite les cas cocycliques des grilles régulières.
  const r = rng(7), P = new Float64Array((n + 3) * 2); for (let i = 0; i < n * 2; i++) P[i] = pts[i] + (r() - 0.5) * 1e-4;
  P.set([cx - d, cy - d, cx + d, cy - d, cx, cy + d], n * 2);
  type T = [number, number, number, number, number, number];
  const make = (a: number, b: number, c: number): T => {
    const ax = P[a * 2], ay = P[a * 2 + 1], bx = P[b * 2] - ax, by = P[b * 2 + 1] - ay, ex = P[c * 2] - ax, ey = P[c * 2 + 1] - ay, D = 2 * (bx * ey - by * ex) || 1e-12;
    const u = (ey * (bx * bx + by * by) - by * (ex * ex + ey * ey)) / D, v = (bx * (ex * ex + ey * ey) - ex * (bx * bx + by * by)) / D;
    return D > 0 ? [a, b, c, ax + u, ay + v, u * u + v * v] : [a, c, b, ax + u, ay + v, u * u + v * v];
  };
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => P[a * 2] - P[b * 2]);
  let open: T[] = [make(n, n + 1, n + 2)]; const done: T[] = [];
  for (const i of order) {
    const x = P[i * 2], y = P[i * 2 + 1], keep: T[] = [], edges = new Map<string, [number, number]>();
    for (const t of open) {
      const dx = x - t[3];
      if (dx > 0 && dx * dx > t[5]) { done.push(t); continue; } // balayage en x : ce cercle ne servira plus
      if (dx * dx + (y - t[4]) ** 2 <= t[5]) for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]] as const) { const rev = `${b},${a}`; if (edges.has(rev)) edges.delete(rev); else edges.set(`${a},${b}`, [a, b]); }
      else keep.push(t);
    }
    for (const [a, b] of edges.values()) keep.push(make(a, b, i));
    open = keep;
  }
  return [...done, ...open].filter((t) => t[0] < n && t[1] < n && t[2] < n).flatMap((t) => [t[0], t[1], t[2]]);
}

/** Maille automatiquement un calque : points serrés sur le contour, réseau triangulaire à l'intérieur. */
export function generateMesh(im: Img, spacing = Math.max(3, Math.max(im.width, im.height) / 14), alphaMin = 8): Mesh2D {
  const w = im.width, h = im.height, pad = Math.ceil(spacing * 0.4 + 1), W = w + pad * 2, H = h + pad * 2, solid = new Uint8Array(W * H), grown = new Uint8Array(W * H); let any = false;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (im.data[(y * w + x) * 4 + 3] >= alphaMin) { solid[(y + pad) * W + x + pad] = 1; any = true; }
  if (!any) throw new Error('Le calque est vide : rien à mailler');
  const m = pad - 1, off: number[] = []; for (let y = -m; y <= m; y++) for (let x = -m; x <= m; x++) if (x * x + y * y <= m * m + 0.5) off.push(y * W + x);
  for (let i = 0; i < solid.length; i++) if (solid[i]) for (const o of off) grown[i + o] = 1;
  const pts: number[] = [], cell = spacing, G = new Map<number, number[]>(), key = (x: number, y: number) => Math.floor(x / cell) * 4096 + Math.floor(y / cell);
  const free = (x: number, y: number, d: number) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of G.get(key(x + i * cell, y + j * cell)) || []) if ((pts[k * 2] - x) ** 2 + (pts[k * 2 + 1] - y) ** 2 < d * d) return false; return true; };
  const add = (x: number, y: number) => { const k = key(x, y); if (!G.has(k)) G.set(k, []); G.get(k)!.push(pts.length / 2); pts.push(x, y); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grown[y * W + x]) {
    const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1 || !grown[y * W + x - 1] || !grown[y * W + x + 1] || !grown[(y - 1) * W + x] || !grown[(y + 1) * W + x];
    if (edge && free(x + 0.5, y + 0.5, spacing * 0.62)) add(x + 0.5, y + 0.5);
  }
  for (let j = 0, y = spacing / 2; y < H; y += spacing * 0.866, j++) for (let x = j & 1 ? spacing : spacing / 2; x < W; x += spacing) if (grown[Math.floor(y) * W + Math.floor(x)] && free(x, y, spacing * 0.62)) add(x, y);
  const T = delaunay(pts), tris: number[] = [];
  for (let i = 0; i < T.length; i += 3) {
    const [a, b, c] = [T[i], T[i + 1], T[i + 2]], ax = pts[a * 2], ay = pts[a * 2 + 1], bx = pts[b * 2], by = pts[b * 2 + 1], cx = pts[c * 2], cy = pts[c * 2 + 1], den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(den) < 1e-6) continue;
    let hit = false; // gardé dès qu'il recouvre un pixel opaque
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); !hit && y <= Math.min(H - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(W - 1, Math.max(ax, bx, cx)); x++) {
      if (!solid[y * W + x]) continue; const px = x + 0.5, py = y + 0.5, u = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den, v = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) { hit = true; break; }
    }
    if (hit) tris.push(a, b, c);
  }
  return compact({ width: w, height: h, rest: pts.map((v) => v - pad), tris });
}
function compact(m: Mesh2D): Mesh2D {
  const map = new Map<number, number>(), rest: number[] = [], tris = m.tris.map((i) => { let k = map.get(i); if (k === undefined) { k = rest.length / 2; map.set(i, k); rest.push(m.rest[i * 2], m.rest[i * 2 + 1]); } return k; });
  return { ...m, rest, tris };
}
export function meshEdges(m: Mesh2D): [number, number][] {
  const s = new Set<number>(), n = m.rest.length / 2, o: [number, number][] = [];
  for (let i = 0; i < m.tris.length; i += 3) for (let k = 0; k < 3; k++) { const a = m.tris[i + k], b = m.tris[i + ((k + 1) % 3)], e = Math.min(a, b) * n + Math.max(a, b); if (!s.has(e)) { s.add(e); o.push([Math.min(a, b), Math.max(a, b)]); } }
  return o;
}
const locate = (m: Mesh2D, x: number, y: number) => { for (let i = 0; i < m.tris.length; i += 3) { const [a, b, c] = [m.tris[i], m.tris[i + 1], m.tris[i + 2]], s = (p: number, q: number) => (m.rest[q * 2] - m.rest[p * 2]) * (y - m.rest[p * 2 + 1]) - (m.rest[q * 2 + 1] - m.rest[p * 2 + 1]) * (x - m.rest[p * 2]), A = s(a, b), B = s(b, c), C = s(c, a); if ((A >= 0 && B >= 0 && C >= 0) || (A <= 0 && B <= 0 && C <= 0)) return i; } return -1; };
/** Ajoute un sommet dans le triangle visé et retriangule localement. */
export function addVertex(m: Mesh2D, x: number, y: number): Mesh2D {
  const t = locate(m, x, y); if (t < 0) return m; const v = m.rest.length / 2, [a, b, c] = m.tris.slice(t, t + 3);
  return { ...m, rest: [...m.rest, x, y], tris: [...m.tris.slice(0, t), ...m.tris.slice(t + 3), a, b, v, b, c, v, c, a, v] };
}
/** Retire un sommet ; le trou est rebouché par une triangulation de ses voisins. */
export function removeVertex(m: Mesh2D, v: number): Mesh2D {
  if (m.rest.length <= 6) return m;
  const ring = new Set<number>(), keep: number[] = [];
  for (let i = 0; i < m.tris.length; i += 3) { const t = m.tris.slice(i, i + 3); if (t.includes(v)) t.forEach((k) => k !== v && ring.add(k)); else keep.push(...t); }
  const r = [...ring], used = new Set(meshEdges({ ...m, tris: keep }).map(([a, b]) => `${a},${b}`)), edgeCount = new Map<string, number>(), e = (a: number, b: number) => `${Math.min(a, b)},${Math.max(a, b)}`;
  for (let i = 0; i < keep.length; i += 3) for (let k = 0; k < 3; k++) { const q = e(keep[i + k], keep[i + ((k + 1) % 3)]); edgeCount.set(q, (edgeCount.get(q) || 0) + 1); }
  const fill = delaunay(r.flatMap((i) => [m.rest[i * 2], m.rest[i * 2 + 1]]));
  for (let i = 0; i < fill.length; i += 3) { const t = [r[fill[i]], r[fill[i + 1]], r[fill[i + 2]]], es = [e(t[0], t[1]), e(t[1], t[2]), e(t[2], t[0])]; if (es.some((q) => used.has(q) && (edgeCount.get(q) || 0) >= 2)) continue; es.forEach((q) => edgeCount.set(q, (edgeCount.get(q) || 0) + 1)); keep.push(...t); }
  return { ...m, rest: [...m.rest.slice(0, v * 2), ...m.rest.slice(v * 2 + 2)], tris: keep.map((i) => (i > v ? i - 1 : i)) };
}

/** Poids automatiques : inverse de la distance au segment d'os, 4 influences, lissage laplacien. */
export function autoWeights(m: Mesh2D, bones: BonePose[], smooth = 3): number[] {
  const n = m.rest.length / 2, B = bones.length, w = new Array<number>(n * B).fill(0); if (!B) return w;
  for (let i = 0; i < n; i++) for (let b = 0; b < B; b++) {
    const { x, y, angle, length } = bones[b], dx = m.rest[i * 2] - x, dy = m.rest[i * 2 + 1] - y, t = clamp(dx * Math.cos(angle) + dy * Math.sin(angle), 0, length), d2 = (dx - t * Math.cos(angle)) ** 2 + (dy - t * Math.sin(angle)) ** 2;
    w[i * B + b] = 1 / (d2 + 0.5) ** 2;
  }
  normalizeWeights(w, B); const nb: number[][] = Array.from({ length: n }, () => []); for (const [a, b] of meshEdges(m)) { nb[a].push(b); nb[b].push(a); }
  for (let k = 0; k < smooth; k++) { const s = w.slice(); for (let i = 0; i < n; i++) if (nb[i].length) for (let b = 0; b < B; b++) { let a = 0; for (const j of nb[i]) a += s[j * B + b]; w[i * B + b] = s[i * B + b] * 0.5 + (a / nb[i].length) * 0.5; } }
  normalizeWeights(w, B); return w;
}
export function normalizeWeights(w: number[], B: number, max = 4) {
  for (let i = 0; i < w.length; i += B) {
    if (B > max) { const cut = w.slice(i, i + B).sort((a, b) => b - a)[max - 1]; let n = 0; for (let b = 0; b < B; b++) if (w[i + b] < cut || n >= max) w[i + b] = 0; else n++; }
    let s = 0; for (let b = 0; b < B; b++) s += w[i + b]; if (s > 0) for (let b = 0; b < B; b++) w[i + b] /= s; else w[i] = 1;
  }
}
/** Pinceau de poids : ajoute (ou retire) de l'influence à un os puis renormalise. */
export function paintWeights(m: Mesh2D, w: number[], B: number, bone: number, x: number, y: number, radius: number, amount: number): number[] {
  const o = w.slice();
  for (let i = 0; i < m.rest.length / 2; i++) {
    const d = Math.hypot(m.rest[i * 2] - x, m.rest[i * 2 + 1] - y); if (d >= radius) continue;
    const t = clamp(o[i * B + bone] + amount * (1 - (d / radius) ** 2), 0, 1), rest = 1 - o[i * B + bone];
    for (let b = 0; b < B; b++) if (b !== bone) o[i * B + b] = rest > 1e-6 ? (o[i * B + b] / rest) * (1 - t) : (1 - t) / Math.max(1, B - 1);
    o[i * B + bone] = B === 1 ? 1 : t;
  }
  return o;
}
/** Dégradé bleu nuit → vert → orange → rouge des cartes de poids. */
export function heat(t: number): [number, number, number] { const s = [[34, 42, 92], [48, 132, 128], [120, 176, 72], [230, 168, 56], [214, 66, 50]], x = clamp(t, 0, 1) * 4, i = Math.min(3, Math.floor(x)), f = x - i; return [0, 1, 2].map((k) => Math.round(s[i][k] + (s[i + 1][k] - s[i][k]) * f)) as [number, number, number]; }

/** Déformation par mélange linéaire (LBS) des transformations d'os. */
export function skin(pos: Float32Array, rest: BonePose[], pose: BonePose[], w: number[]): Float32Array {
  const B = rest.length; if (!B) return pos; const out = new Float32Array(pos.length);
  const M = rest.map((r, i) => { const p = pose[i], a = p.angle - r.angle, k = r.length > 1e-6 ? p.length / r.length : 1, c = Math.cos(a), s = Math.sin(a), rc = Math.cos(r.angle), rs = Math.sin(r.angle); // étirement dans l'axe de l'os
    const sx = (k - 1) * rc * rc + 1, sxy = (k - 1) * rc * rs, sy = (k - 1) * rs * rs + 1, A = c * sx - s * sxy, C = c * sxy - s * sy, D = s * sx + c * sxy, E = s * sxy + c * sy; return [A, C, p.x - A * r.x - C * r.y, D, E, p.y - D * r.x - E * r.y]; });
  for (let i = 0; i < pos.length / 2; i++) { const x = pos[i * 2], y = pos[i * 2 + 1]; let X = 0, Y = 0; for (let b = 0; b < B; b++) { const k = w[i * B + b]; if (k) { const q = M[b]; X += k * (q[0] * x + q[1] * y + q[2]); Y += k * (q[3] * x + q[4] * y + q[5]); } } out[i * 2] = X; out[i * 2 + 1] = Y; }
  return out;
}

const bern = (n: number, t: number) => { const o = [1]; for (let i = 1; i <= n; i++) { o[i] = 0; for (let j = i; j > 0; j--) o[j] = o[j] * (1 - t) + o[j - 1] * t; o[0] *= 1 - t; } return o; };
export const makeWarp = (box: WarpCage['box'], cols = 3, rows = 3, name = 'Cage'): WarpCage => ({ id: `w${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, name, cols, rows, box, offsets: new Array(cols * rows * 2).fill(0) });
/** Cage libre : déplacement interpolé par les polynômes de Bernstein. */
export function applyWarp(pos: Float32Array, c: WarpCage) {
  const [bx, by, bw, bh] = c.box;
  for (let i = 0; i < pos.length; i += 2) { const u = (pos[i] - bx) / bw, v = (pos[i + 1] - by) / bh; if (u < -0.001 || v < -0.001 || u > 1.001 || v > 1.001) continue; const U = bern(c.cols - 1, clamp(u, 0, 1)), V = bern(c.rows - 1, clamp(v, 0, 1)); let dx = 0, dy = 0; for (let j = 0; j < c.rows; j++) for (let k = 0; k < c.cols; k++) { const q = U[k] * V[j], o = (j * c.cols + k) * 2; dx += q * c.offsets[o]; dy += q * c.offsets[o + 1]; } pos[i] += dx; pos[i + 1] += dy; }
}
const bracket = (keys: number[], v: number): [number, number, number] => { if (keys.length < 2 || v <= keys[0]) return [0, 0, 0]; const n = keys.length - 1; if (v >= keys[n]) return [n, n, 0]; let i = 0; while (v > keys[i + 1]) i++; return [i, i + 1, (v - keys[i]) / (keys[i + 1] - keys[i])]; };
export type ParamValues = Record<string, number>;
/** Interpolation bilinéaire entre les formes enregistrées autour des valeurs courantes. */
export function applyBlend(pos: Float32Array, g: BlendGroup, v: ParamValues) {
  const [x0, x1, fx] = bracket(g.keysX, v[g.paramX] ?? 0), [y0, y1, fy] = g.paramY ? bracket(g.keysY, v[g.paramY] ?? 0) : [0, 0, 0], W = g.keysX.length;
  for (const [i, j, k] of [[x0, y0, (1 - fx) * (1 - fy)], [x1, y0, fx * (1 - fy)], [x0, y1, (1 - fx) * fy], [x1, y1, fx * fy]]) { const d = g.deltas[j * W + i]; if (k > 0 && d) for (let q = 0; q < pos.length; q++) pos[q] += d[q] * k; }
}
/** Chaîne complète : formes 2.5D → os correctifs → cages → squelette. */
export function deform(r: MeshRig, v: ParamValues, pose: BonePose[] = r.bones): Float32Array {
  const p = Float32Array.from(r.mesh.rest); r.blends.forEach((g) => applyBlend(p, g, v));
  for (const s of r.smart) { const i = r.bones.findIndex((b) => b.id === s.boneId); if (i < 0 || !pose[i]) continue; const [a, b, f] = bracket(s.keys, ((pose[i].angle - r.bones[i].angle) * 180) / Math.PI); for (const [k, q] of [[a, 1 - f], [b, f]]) { const d = s.deltas[k]; if (d && q > 0) for (let n = 0; n < p.length; n++) p[n] += d[n] * q; } }
  r.warps.forEach((c) => applyWarp(p, c)); return skin(p, r.bones, pose, r.weights);
}
export const defaults = (r: MeshRig): ParamValues => Object.fromEntries(r.params.map((p) => [p.id, p.def]));
/** Enregistre la forme actuelle comme pose de référence à la valeur courante des paramètres. */
export function recordShape(g: BlendGroup, v: ParamValues, delta: number[]): BlendGroup {
  const ins = (keys: number[], x: number) => { const i = keys.findIndex((k) => Math.abs(k - x) < 1e-3); if (i >= 0) return { keys, i, add: false }; const k = [...keys, x].sort((a, b) => a - b); return { keys: k, i: k.indexOf(x), add: true }; };
  const X = ins(g.keysX, v[g.paramX] ?? 0), Y = g.paramY ? ins(g.keysY, v[g.paramY] ?? 0) : { keys: g.keysY, i: 0, add: false }, W = X.keys.length, out: BlendGroup = { ...g, keysX: X.keys, keysY: Y.keys, deltas: [] };
  const at = (x: number, y: number) => { const p = new Float32Array(delta.length); applyBlend(p, g, { [g.paramX]: x, ...(g.paramY ? { [g.paramY]: y } : {}) }); return Array.from(p); }; // une ligne insérée garde la forme déjà interpolée
  out.deltas = Array.from({ length: W * Math.max(1, Y.keys.length) }, (_, k) => { const i = k % W, j = Math.floor(k / W); return i === X.i && j === Y.i ? delta : at(X.keys[i], Y.keys[j] ?? 0); });
  return out;
}

export interface FaceRegions { head: [number, number, number, number]; eyes: [number, number, number, number][]; mouth?: [number, number, number, number] } // ellipses cx,cy,rx,ry
/** Crée les paramètres 2.5D classiques à partir d'un volume ellipsoïdal posé sur la tête. */
export function auto25D(mesh: Mesh2D, f: FaceRegions): Pick<MeshRig, 'params' | 'blends'> {
  const [cx, cy, rx, ry] = f.head, n = mesh.rest.length / 2, R = Math.max(rx, ry), h = mesh.height;
  const inside = (x: number, y: number, e: number[], soft = 1.6) => { const d = Math.hypot((x - e[0]) / e[2], (y - e[1]) / e[3]); return d <= 1 ? 1 : d >= soft ? 0 : (soft - d) / (soft - 1); };
  const mk = (fn: (x: number, y: number) => [number, number]) => { const o: number[] = []; for (let i = 0; i < n; i++) o.push(...fn(mesh.rest[i * 2], mesh.rest[i * 2 + 1])); return o; };
  const turn = (ax: number, ay: number) => mk((x, y) => { // rotation 3D d'une demi-sphère, projetée
    const u = (x - cx) / rx, v = (y - cy) / ry, q = Math.hypot(u, v), k = clamp(1.7 - q * 0.7, 0, 1); if (!k) return [0, 0]; const z = Math.sqrt(Math.max(0, 1 - Math.min(1, q) ** 2)) * R;
    const X = (x - cx) * Math.cos(ax) + z * Math.sin(ax), Z = z * Math.cos(ax) - (x - cx) * Math.sin(ax), Y = (y - cy) * Math.cos(ay) - Z * Math.sin(ay); return [(X - (x - cx)) * k, (Y - (y - cy)) * k]; });
  const r = Math.PI / 6, keys = [-30, 0, 30], blends: BlendGroup[] = [
    { id: 'g-angle', name: 'Orientation de la tête', paramX: 'angleX', paramY: 'angleY', keysX: keys, keysY: keys, deltas: [r, 0, -r].flatMap((ay) => [-r, 0, r].map((ax) => (ax || ay ? turn(ax, -ay) : null))) },
    { id: 'g-breath', name: 'Respiration', paramX: 'breath', keysX: [0, 1], keysY: [0], deltas: [null, mk((x, y) => { const k = clamp((h - y) / h, 0, 1); return [(x - cx) * 0.02 * Math.sin(k * Math.PI), -h * 0.018 * k]; })] },
  ];
  const params: MeshParam[] = [{ id: 'angleX', name: 'Angle X', min: -30, max: 30, def: 0 }, { id: 'angleY', name: 'Angle Y', min: -30, max: 30, def: 0 }, { id: 'breath', name: 'Respiration', min: 0, max: 1, def: 0 }];
  if (f.eyes.length) { params.push({ id: 'blink', name: 'Clignement', min: 0, max: 1, def: 0 }); blends.push({ id: 'g-blink', name: 'Clignement', paramX: 'blink', keysX: [0, 1], keysY: [0], deltas: [null, mk((x, y) => { let dy = 0; for (const e of f.eyes) dy += (e[1] + e[3] * 0.35 - y) * 0.92 * inside(x, y, e, 1.35); return [0, dy]; })] }); }
  if (f.mouth) { const m = f.mouth; params.push({ id: 'smile', name: 'Sourire', min: 0, max: 1, def: 0 }, { id: 'mouth', name: 'Bouche ouverte', min: 0, max: 1, def: 0 });
    blends.push({ id: 'g-smile', name: 'Sourire', paramX: 'smile', keysX: [0, 1], keysY: [0], deltas: [null, mk((x, y) => { const u = (x - m[0]) / m[2], k = inside(x, y, m); return [u * m[2] * 0.18 * k, (0.35 - u * u) * m[3] * 0.9 * k]; })] }, { id: 'g-mouth', name: 'Bouche', paramX: 'mouth', keysX: [0, 1], keysY: [0], deltas: [null, mk((x, y) => [0, (y - (m[1] - m[3] * 0.4)) * 0.8 * inside(x, y, m)])] }); }
  return { params, blends };
}

/** Rendu logiciel exact du maillage texturé (tests, MCP, exports pixel art). */
export function rasterMesh(tex: Img, m: Mesh2D, pos: ArrayLike<number>, w = tex.width, h = tex.height, smooth = false): ImageData {
  const out = mkImg(w, h), px = [0, 0, 0, 0];
  for (let i = 0; i < m.tris.length; i += 3) {
    const [a, b, c] = [m.tris[i], m.tris[i + 1], m.tris[i + 2]], ax = pos[a * 2], ay = pos[a * 2 + 1], bx = pos[b * 2], by = pos[b * 2 + 1], cx = pos[c * 2], cy = pos[c * 2 + 1], den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(den) < 1e-7) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const u = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / den, v = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / den, t = 1 - u - v; if (u < -1e-6 || v < -1e-6 || t < -1e-6) continue;
      const sx = u * m.rest[a * 2] + v * m.rest[b * 2] + t * m.rest[c * 2], sy = u * m.rest[a * 2 + 1] + v * m.rest[b * 2 + 1] + t * m.rest[c * 2 + 1], o = (y * w + x) * 4;
      if (smooth) { sampleBilinear(tex, sx - 0.5, sy - 0.5, px); if (px[3] > out.data[o + 3]) out.data.set(px, o); }
      else { const X = Math.floor(sx + 1e-6), Y = Math.floor(sy + 1e-6); if (X < 0 || Y < 0 || X >= tex.width || Y >= tex.height) continue; const s = (Y * tex.width + X) * 4; if (tex.data[s + 3] > out.data[o + 3]) { out.data[o] = tex.data[s]; out.data[o + 1] = tex.data[s + 1]; out.data[o + 2] = tex.data[s + 2]; out.data[o + 3] = tex.data[s + 3]; } }
    }
  }
  return out;
}

/** Remplace une arête intérieure par l'autre diagonale du quadrilatère ; inchangé si le quadrilatère n'est pas convexe. */
export function flipEdge(m: Mesh2D, a: number, b: number): Mesh2D | null {
  const hit: number[] = []; for (let t = 0; t < m.tris.length; t += 3) { const q = m.tris.slice(t, t + 3); if (q.includes(a) && q.includes(b)) hit.push(t); } if (hit.length !== 2) return null;
  const [c, d] = hit.map((t) => m.tris.slice(t, t + 3).find((v) => v !== a && v !== b)!), P = (i: number) => [m.rest[i * 2], m.rest[i * 2 + 1]], side = (p: number, q: number, r: number) => { const [A, B, C] = [P(p), P(q), P(r)]; return (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); };
  if (side(c, d, a) * side(c, d, b) >= -1e-6) return null; const tris = [...m.tris], put = (t: number, q: number[]) => { if (side(q[0], q[1], q[2]) < 0) q.reverse(); tris.splice(t, 3, ...q); }; put(hit[0], [c, d, a]); put(hit[1], [c, d, b]); return { ...m, tris };
}
/** Retire une arête : les triangles qui la touchent disparaissent et laissent un trou. */
export const removeEdge = (m: Mesh2D, a: number, b: number): Mesh2D => { const tris: number[] = []; for (let t = 0; t < m.tris.length; t += 3) { const q = m.tris.slice(t, t + 3); if (!(q.includes(a) && q.includes(b))) tris.push(...q); } return { ...m, tris }; };
/** Couture après ajout ou retrait de sommets : recale poids et déformations sur le nouveau maillage. */
export function retarget(r: MeshRig, mesh: Mesh2D): MeshRig {
  const o = r.mesh.rest, n = mesh.rest.length / 2, B = r.bones.length, near: [number, number][][] = []; for (let i = 0; i < n; i++) { const x = mesh.rest[i * 2], y = mesh.rest[i * 2 + 1], d: [number, number][] = []; for (let j = 0; j < o.length / 2; j++) d.push([j, Math.hypot(o[j * 2] - x, o[j * 2 + 1] - y)]); d.sort((a, b) => a[1] - b[1]); if (!d.length || d[0][1] < 1e-6) near.push(d.length ? [[d[0][0], 1]] : []); else { const k = d.slice(0, 3).map(([j, q]) => [j, 1 / q] as [number, number]), s = k.reduce((a, q) => a + q[1], 0); near.push(k.map(([j, q]) => [j, q / s])); } }
  const map = (v: number[], w: number) => { const out = new Array(n * w).fill(0); near.forEach((l, i) => l.forEach(([j, k]) => { for (let c = 0; c < w; c++) out[i * w + c] += (v[j * w + c] || 0) * k; })); return out; }, D = (l: (number[] | null)[]) => l.map((d) => (d ? map(d, 2) : null));
  return { ...r, mesh, weights: B ? map(r.weights, B) : [], blends: r.blends.map((g) => ({ ...g, deltas: D(g.deltas) })), smart: r.smart.map((g) => ({ ...g, deltas: D(g.deltas) })) };
}
