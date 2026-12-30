/** Sculpteur voxel : grille jusqu'à 128³, outils, maillage glouton par blocs, lancer de rayon, format .vox, voxelisation. Axe Y vers le haut. */
import { clamp, hex2rgb, rgb2hex, rng } from './img';

export type VoxMat = 'matte' | 'metal' | 'glass' | 'emit';
export interface VoxColor { hex: string; mat: VoxMat; power: number }
export interface VoxelModel { sx: number; sy: number; sz: number; data: Uint8Array; palette: VoxColor[] } // 0 = vide, i = palette[i - 1]
export type Axis3 = [number, number, number];
export const MAX_VOX = 128, CHUNK = 32;
const BASE = ['#f4f4f5', '#c3c3cb', '#8b8b94', '#52525b', '#2b2b31', '#e8c39e', '#c68e62', '#8a5a3c', '#54352a', '#d94f45', '#e8853f', '#f2c14e', '#9bc45b', '#4c9a52', '#2f6b4f', '#6fc3c9', '#3f7fc4', '#2f4b8f', '#6b4fa3', '#c46a9f', '#7c8a5c', '#b0a288', '#6d7f8f', '#3a2f3d'];
export const defaultVoxPalette = (): VoxColor[] => [...BASE.map((hex) => ({ hex, mat: 'matte' as VoxMat, power: 1 })), { hex: '#cfd4dc', mat: 'metal', power: 1 }, { hex: '#d9a441', mat: 'metal', power: 1 }, { hex: '#a9d7e8', mat: 'glass', power: 1 }, { hex: '#ffb347', mat: 'emit', power: 2 }, { hex: '#7df0d0', mat: 'emit', power: 2 }];
export const createVoxels = (sx = 32, sy = sx, sz = sx, palette = defaultVoxPalette()): VoxelModel => { for (const v of [sx, sy, sz]) if (!Number.isInteger(v) || v < 1 || v > MAX_VOX) throw new Error(`Taille de grille entre 1 et ${MAX_VOX}`); return { sx, sy, sz, data: new Uint8Array(sx * sy * sz), palette }; };
export const vi = (m: VoxelModel, x: number, y: number, z: number) => x + m.sx * (z + m.sz * y);
export const inside = (m: VoxelModel, x: number, y: number, z: number) => x >= 0 && y >= 0 && z >= 0 && x < m.sx && y < m.sy && z < m.sz;
export const getVox = (m: VoxelModel, x: number, y: number, z: number) => (inside(m, x, y, z) ? m.data[vi(m, x, y, z)] : 0);
export const countVox = (m: VoxelModel) => { let n = 0; for (const v of m.data) if (v) n++; return n; };

/** Modification annulable : seules les cases touchées sont mémorisées. */
export interface VoxEdit { idx: Uint32Array; before: Uint8Array; after: Uint8Array }
export class VoxStroke {
  private old = new Map<number, number>();
  constructor(readonly m: VoxelModel, readonly sym = { x: false, y: false, z: false }) {}
  put(x: number, y: number, z: number, c: number, only: 'any' | 'solid' | 'empty' = 'any') {
    const { m, sym: s } = this;
    for (const X of s.x ? [x, m.sx - 1 - x] : [x]) for (const Y of s.y ? [y, m.sy - 1 - y] : [y]) for (const Z of s.z ? [z, m.sz - 1 - z] : [z]) {
      if (!inside(m, X, Y, Z)) continue; const i = vi(m, X, Y, Z), v = m.data[i];
      if (v === c || (only === 'solid' && !v) || (only === 'empty' && v)) continue;
      if (!this.old.has(i)) this.old.set(i, v); m.data[i] = c;
    }
  }
  end(): VoxEdit | null { const e = [...this.old].filter(([i, b]) => this.m.data[i] !== b); return e.length ? { idx: Uint32Array.from(e, (q) => q[0]), before: Uint8Array.from(e, (q) => q[1]), after: Uint8Array.from(e, (q) => this.m.data[q[0]]) } : null; }
}
export const applyEdit = (m: VoxelModel, e: VoxEdit, back = false) => { const v = back ? e.before : e.after; for (let i = 0; i < e.idx.length; i++) m.data[e.idx[i]] = v[i]; };
/** Blocs de maillage à refaire après une modification (voisins compris). */
export function dirtyChunks(m: VoxelModel, e: VoxEdit): Set<string> {
  const o = new Set<string>(); for (const i of e.idx) { const x = i % m.sx, r = Math.floor(i / m.sx), z = r % m.sz, y = Math.floor(r / m.sz); for (const [a, b, c] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) if (inside(m, x + a, y + b, z + c)) o.add(`${(x + a) >> 5},${(y + b) >> 5},${(z + c) >> 5}`); } return o;
}

export function drawBox(s: VoxStroke, a: Axis3, b: Axis3, c: number, hollow = false) { const lo = a.map((v, i) => Math.min(v, b[i])), hi = a.map((v, i) => Math.max(v, b[i])); for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) for (let x = lo[0]; x <= hi[0]; x++) if (!hollow || x === lo[0] || x === hi[0] || y === lo[1] || y === hi[1] || z === lo[2] || z === hi[2]) s.put(x, y, z, c); }
/** Ellipsoïde inscrit dans la boîte a..b ; une boîte cubique donne une sphère. */
export function drawSphere(s: VoxStroke, a: Axis3, b: Axis3, c: number) { const lo = a.map((v, i) => Math.min(v, b[i])), hi = a.map((v, i) => Math.max(v, b[i])), ce = lo.map((v, i) => (v + hi[i]) / 2), r = lo.map((v, i) => (hi[i] - v + 1) / 2); for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) for (let x = lo[0]; x <= hi[0]; x++) if (((x - ce[0]) / r[0]) ** 2 + ((y - ce[1]) / r[1]) ** 2 + ((z - ce[2]) / r[2]) ** 2 <= 1) s.put(x, y, z, c); }
export function drawCylinder(s: VoxStroke, base: Axis3, radius: number, height: number, c: number, top = radius) { const R = Math.ceil(Math.max(radius, top)); for (let h = 0; h < height; h++) { const r = radius + (top - radius) * (height > 1 ? h / (height - 1) : 0); for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) if (x * x + z * z <= (r + 0.3) ** 2) s.put(base[0] + x, base[1] + h, base[2] + z, c); } }
const DIRS: Axis3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
/** Pot de peinture 3D : la zone connexe de même couleur. */
export function fill3D(s: VoxStroke, p: Axis3, c: number): number { const m = s.m, from = getVox(m, ...p); if (!from || from === c) return 0; const q = [p], seen = new Set([vi(m, ...p)]); let n = 0; while (q.length) { const [x, y, z] = q.pop()!; s.put(x, y, z, c); n++; for (const d of DIRS) { const X = x + d[0], Y = y + d[1], Z = z + d[2]; if (!inside(m, X, Y, Z)) continue; const i = vi(m, X, Y, Z); if (!seen.has(i) && m.data[i] === from) { seen.add(i); q.push([X, Y, Z]); } } } return n; }
/** Face plane connexe visée : toutes les cases visibles dans la direction n. */
export function faceRegion(m: VoxelModel, p: Axis3, n: Axis3, sameColor = true): Axis3[] {
  const c = getVox(m, ...p); if (!c) return []; const flat = DIRS.filter((d) => d[0] * n[0] + d[1] * n[1] + d[2] * n[2] === 0), out: Axis3[] = [], seen = new Set([vi(m, ...p)]), q = [p];
  while (q.length) { const [x, y, z] = q.pop()!, v = getVox(m, x, y, z); if (!v || (sameColor && v !== c) || getVox(m, x + n[0], y + n[1], z + n[2])) continue; out.push([x, y, z]); for (const d of flat) { const t: Axis3 = [x + d[0], y + d[1], z + d[2]]; if (inside(m, ...t) && !seen.has(vi(m, ...t))) { seen.add(vi(m, ...t)); q.push(t); } } } return out;
}
/** Extrusion : depth > 0 fait sortir la face, depth < 0 la creuse. */
export function extrude(s: VoxStroke, region: Axis3[], n: Axis3, depth: number) { const col = region.map((p) => getVox(s.m, ...p)); for (let k = 1; k <= Math.abs(depth); k++) region.forEach(([x, y, z], i) => (depth > 0 ? s.put(x + n[0] * k, y + n[1] * k, z + n[2] * k, col[i], 'empty') : s.put(x - n[0] * (k - 1), y - n[1] * (k - 1), z - n[2] * (k - 1), 0))); }

/** Rayon exact à travers la grille (Amanatides et Woo) ; ground : touche aussi le sol y = 0. */
export function raycastVox(m: VoxelModel, o: Axis3, d: Axis3, ground = true): { cell: Axis3; normal: Axis3; hit: boolean } | null {
  const S = [m.sx, m.sy, m.sz]; let t0 = 0, t1 = Infinity, ax = -1;
  for (let i = 0; i < 3; i++) { if (Math.abs(d[i]) < 1e-9) { if (o[i] < 0 || o[i] >= S[i]) { t0 = 1; t1 = 0; } continue; } const a = -o[i] / d[i], b = (S[i] - o[i]) / d[i], n = Math.min(a, b), f = Math.max(a, b); if (n > t0) { t0 = n; ax = i; } t1 = Math.min(t1, f); }
  if (t0 < t1) {
    const p = o.map((v, i) => v + d[i] * (t0 + 1e-7)), c = p.map((v, i) => clamp(Math.floor(v), 0, S[i] - 1)) as Axis3, st = d.map(Math.sign), next = c.map((v, i) => (d[i] ? (v + (st[i] > 0 ? 1 : 0) - o[i]) / d[i] : Infinity)), dt = d.map((v) => Math.abs(1 / v)), nrm: Axis3 = [0, 0, 0]; if (ax >= 0) nrm[ax] = -st[ax];
    for (;;) { if (m.data[vi(m, ...c)]) return { cell: [...c], normal: [...nrm], hit: true }; const k = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2; c[k] += st[k]; nrm[0] = nrm[1] = nrm[2] = 0; nrm[k] = -st[k]; next[k] += dt[k]; if (c[k] < 0 || c[k] >= S[k]) break; }
  }
  if (ground && d[1] < 0 && o[1] > 0) { const t = -o[1] / d[1], x = Math.floor(o[0] + d[0] * t), z = Math.floor(o[2] + d[2] * t); if (inside(m, x, 0, z)) return { cell: [x, -1, z], normal: [0, 1, 0], hit: false }; }
  return null;
}

export interface VoxGeo { pos: Float32Array; nrm: Float32Array; col: Uint8Array; idx: Uint32Array }
/** Maillage glouton : les faces voisines de même couleur deviennent un seul rectangle. Une géométrie par famille de matériau. */
export function greedyMesh(m: VoxelModel, region?: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }): Record<VoxMat, VoxGeo> & { quads: number } {
  const R = region || { x0: 0, y0: 0, z0: 0, x1: m.sx, y1: m.sy, z1: m.sz }, lo = [R.x0, R.y0, R.z0], hi = [Math.min(R.x1, m.sx), Math.min(R.y1, m.sy), Math.min(R.z1, m.sz)], S = [m.sx, m.sy, m.sz], step = [1, m.sx * m.sz, m.sx];
  const kind = new Uint8Array(256); m.palette.forEach((p, i) => { kind[i + 1] = p.mat === 'glass' ? 2 : 1; });
  const out: Record<string, { pos: number[]; nrm: number[]; col: number[]; idx: number[] }> = { matte: { pos: [], nrm: [], col: [], idx: [] }, metal: { pos: [], nrm: [], col: [], idx: [] }, glass: { pos: [], nrm: [], col: [], idx: [] }, emit: { pos: [], nrm: [], col: [], idx: [] } }; let quads = 0;
  for (let a = 0; a < 3; a++) { const u = (a + 1) % 3, v = (a + 2) % 3, W = hi[u] - lo[u], H = hi[v] - lo[v], mask = new Uint8Array(W * H);
    for (const dir of [1, -1]) for (let k = lo[a]; k < hi[a]; k++) {
      let any = false; const edge = dir > 0 ? k + 1 >= S[a] : k === 0;
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const p = k * step[a] + (i + lo[u]) * step[u] + (j + lo[v]) * step[v], c = m.data[p]; let f = 0; if (c) { const q = edge ? 0 : m.data[p + dir * step[a]]; if (!q || (kind[q] === 2 && kind[c] !== 2)) { f = c; any = true; } } mask[j * W + i] = f; }
      if (!any) continue;
      for (let j = 0; j < H; j++) for (let i = 0; i < W;) { const c = mask[j * W + i]; if (!c) { i++; continue; }
        let w = 1; while (i + w < W && mask[j * W + i + w] === c) w++; let h = 1; grow: for (; j + h < H; h++) for (let n = 0; n < w; n++) if (mask[(j + h) * W + i + n] !== c) break grow;
        for (let y = 0; y < h; y++) mask.fill(0, (j + y) * W + i, (j + y) * W + i + w);
        const g = out[m.palette[c - 1]?.mat || 'matte'], b = g.pos.length / 3, P = [0, 0, 0], n = [0, 0, 0]; n[a] = dir;
        for (const [du, dv] of [[0, 0], [w, 0], [w, h], [0, h]]) { P[a] = k + (dir > 0 ? 1 : 0); P[u] = i + lo[u] + du; P[v] = j + lo[v] + dv; g.pos.push(P[0], P[1], P[2]); g.nrm.push(n[0], n[1], n[2]); g.col.push(c); }
        g.idx.push(...(dir > 0 ? [b, b + 1, b + 2, b, b + 2, b + 3] : [b, b + 2, b + 1, b, b + 3, b + 2])); quads++; i += w; }
    } }
  const pack = (g: (typeof out)['matte']): VoxGeo => ({ pos: new Float32Array(g.pos), nrm: new Float32Array(g.nrm), col: new Uint8Array(g.col), idx: new Uint32Array(g.idx) });
  return { matte: pack(out.matte), metal: pack(out.metal), glass: pack(out.glass), emit: pack(out.emit), quads };
}
/** Lumières tirées des voxels émissifs : regroupés par cube de 8, les plus forts d'abord. */
export function emitters(m: VoxelModel, max = 8): { pos: Axis3; hex: string; power: number }[] {
  const g = new Map<string, { p: Axis3; n: number; c: [number, number, number] }>(); m.data.forEach((c, i) => { const p = c ? m.palette[c - 1] : null; if (p?.mat !== 'emit') return; const x = i % m.sx, r = Math.floor(i / m.sx), z = r % m.sz, y = Math.floor(r / m.sz), k = `${x >> 3},${y >> 3},${z >> 3}`, o = g.get(k) || { p: [0, 0, 0], n: 0, c: [0, 0, 0] }, h = hex2rgb(p.hex), w = p.power; o.p[0] += (x + 0.5) * w; o.p[1] += (y + 0.5) * w; o.p[2] += (z + 0.5) * w; for (let j = 0; j < 3; j++) o.c[j] += h[j] * w; o.n += w; g.set(k, o); });
  return [...g.values()].sort((a, b) => b.n - a.n).slice(0, max).map((o) => ({ pos: o.p.map((v) => v / o.n) as Axis3, hex: rgb2hex(o.c[0] / o.n, o.c[1] / o.n, o.c[2] / o.n), power: Math.sqrt(o.n) }));
}
export function resizeVox(m: VoxelModel, sx: number, sy: number, sz: number): VoxelModel { const o = createVoxels(sx, sy, sz, m.palette), dx = Math.floor((sx - m.sx) / 2), dz = Math.floor((sz - m.sz) / 2); for (let y = 0; y < Math.min(sy, m.sy); y++) for (let z = 0; z < m.sz; z++) for (let x = 0; x < m.sx; x++) { const c = m.data[vi(m, x, y, z)]; if (c && inside(o, x + dx, y, z + dz)) o.data[vi(o, x + dx, y, z + dz)] = c; } return o; }

// ── Format .vox (MagicaVoxel, axe Z vers le haut) ──
const tag = (b: Uint8Array, p: number) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
export function readVox(b: Uint8Array): VoxelModel {
  if (b.length < 20 || tag(b, 0) !== 'VOX ') throw new Error('Ce fichier n’est pas un .vox MagicaVoxel'); const v = new DataView(b.buffer, b.byteOffset, b.byteLength), sizes: Axis3[] = [], vox: Uint8Array[] = [], mats: Record<number, Record<string, string>> = {}; let pal: Uint8Array | null = null;
  type Node = { t: 'T' | 'G' | 'S'; child: number[]; tr?: number[]; rot?: number }; const nodes = new Map<number, Node>();
  const end = b.length; let p = 8; const dict = (q: { p: number }) => { const n = v.getInt32(q.p, true); q.p += 4; const o: Record<string, string> = {}, s = () => { const l = v.getInt32(q.p, true); q.p += 4; const t = new TextDecoder().decode(b.subarray(q.p, q.p + l)); q.p += l; return t; }; for (let i = 0; i < n; i++) { const k = s(); o[k] = s(); } return o; };
  while (p + 12 <= end) {
    const id = tag(b, p), n = v.getInt32(p + 4, true), c = p + 12; if (id === 'MAIN') { p = c; continue; } if (n < 0 || c + n > end) throw new Error('Fichier .vox tronqué'); const q = { p: c };
    if (id === 'SIZE') sizes.push([v.getInt32(c, true), v.getInt32(c + 4, true), v.getInt32(c + 8, true)]);
    else if (id === 'XYZI') vox.push(b.subarray(c + 4, c + 4 + v.getInt32(c, true) * 4)); else if (id === 'RGBA') pal = b.subarray(c, c + 1024);
    else if (id === 'MATL') { const i = v.getInt32(c, true); q.p += 4; mats[i] = dict(q); }
    else if (id === 'nTRN') { const i = v.getInt32(c, true); q.p += 4; dict(q); const ch = v.getInt32(q.p, true); q.p += 16; const f = dict(q); nodes.set(i, { t: 'T', child: [ch], tr: (f._t || '0 0 0').split(' ').map(Number), rot: f._r ? Number(f._r) : 4 }); }
    else if (id === 'nGRP') { const i = v.getInt32(c, true); q.p += 4; dict(q); const k = v.getInt32(q.p, true); nodes.set(i, { t: 'G', child: Array.from({ length: k }, (_, j) => v.getInt32(q.p + 4 + j * 4, true)) }); }
    else if (id === 'nSHP') { const i = v.getInt32(c, true); q.p += 4; dict(q); nodes.set(i, { t: 'S', child: [v.getInt32(q.p + 4, true)] }); }
    p = c + n + v.getInt32(p + 8, true);
  }
  if (!sizes.length) throw new Error('Aucun modèle dans ce fichier .vox');
  const pts: number[] = [], M = (r: number) => { const a = r & 3, d = (r >> 2) & 3, e = 3 - a - d, o = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; o[0][a] = r & 16 ? -1 : 1; o[1][d] = r & 32 ? -1 : 1; o[2][e] = r & 64 ? -1 : 1; return o; };
  const add = (i: number, R: number[][], T: number[]) => { const s = sizes[i], d = vox[i]; if (!s || !d) return; const h = s.map((q) => Math.floor(q / 2)); for (let k = 0; k < d.length; k += 4) { const l = [d[k] - h[0] + 0.5, d[k + 1] - h[1] + 0.5, d[k + 2] - h[2] + 0.5]; for (let j = 0; j < 3; j++) pts.push(Math.floor(R[j][0] * l[0] + R[j][1] * l[1] + R[j][2] * l[2] + T[j])); pts.push(d[k + 3]); } };
  const mul = (A: number[][], B: number[][]) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const walk = (i: number, R: number[][], T: number[], deep = 0) => { const n = nodes.get(i); if (!n || deep > 64) return; if (n.t === 'S') add(n.child[0], R, T); else if (n.t === 'G') n.child.forEach((c) => walk(c, R, T, deep + 1)); else { const t = n.tr!; walk(n.child[0], mul(R, M(n.rot!)), T.map((q, j) => q + R[j][0] * t[0] + R[j][1] * t[1] + R[j][2] * t[2]), deep + 1); } };
  const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; if (nodes.has(0)) walk(0, I, [0, 0, 0]); if (!pts.length) add(0, I, [0, 0, 0]);
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let k = 0; k < pts.length; k += 4) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], pts[k + j]); hi[j] = Math.max(hi[j], pts[k + j]); } const single = sizes.length === 1, size = pts.length ? hi.map((h, j) => (single && !nodes.has(0) ? sizes[0][j] : h - lo[j] + 1)) : sizes[0]; if (single && !nodes.has(0)) lo.forEach((_, j) => { lo[j] = -Math.floor(sizes[0][j] / 2); });
  if (size.some((s) => s > MAX_VOX)) throw new Error(`Scène de ${size.join(' × ')} voxels : ${MAX_VOX} au plus par côté`);
  const palette: VoxColor[] = Array.from({ length: 255 }, (_, i) => { const m = mats[i + 1] || {}, t = m._type; return { hex: pal ? rgb2hex(pal[i * 4], pal[i * 4 + 1], pal[i * 4 + 2]) : defaultVoxPalette()[i % 29].hex, mat: t === '_metal' ? 'metal' : t === '_glass' || t === '_blend' ? 'glass' : t === '_emit' ? 'emit' : 'matte', power: t === '_emit' ? 1 + Number(m._flux || 1) : 1 }; });
  const o = createVoxels(Math.max(1, size[0]), Math.max(1, size[2]), Math.max(1, size[1]), palette); for (let k = 0; k < pts.length; k += 4) { const x = pts[k] - lo[0], z = o.sz - 1 - (pts[k + 1] - lo[1]), y = pts[k + 2] - lo[2]; if (inside(o, x, y, z)) o.data[vi(o, x, y, z)] = pts[k + 3]; } return o;
}
export function writeVox(m: VoxelModel): Uint8Array {
  const out: number[] = [], i32 = (a: number[], ...v: number[]) => v.forEach((q) => a.push(q & 255, (q >> 8) & 255, (q >> 16) & 255, (q >> 24) & 255)), s = (a: number[], t: string) => { const b = new TextEncoder().encode(t); i32(a, b.length); a.push(...b); }, chunk = (a: number[], id: string, d: number[]) => { for (const c of id) a.push(c.charCodeAt(0)); i32(a, d.length, 0); for (const v of d) a.push(v); };
  const body: number[] = [], size: number[] = []; i32(size, m.sx, m.sz, m.sy); chunk(body, 'SIZE', size); const x: number[] = [], n = countVox(m); i32(x, n); for (let y = 0; y < m.sy; y++) for (let z = 0; z < m.sz; z++) for (let q = 0; q < m.sx; q++) { const c = m.data[vi(m, q, y, z)]; if (c) x.push(q, m.sz - 1 - z, y, c); } chunk(body, 'XYZI', x);
  const pal: number[] = []; for (let i = 0; i < 256; i++) { const c = m.palette[i] ? hex2rgb(m.palette[i].hex) : [0, 0, 0]; pal.push(...c, 255); } chunk(body, 'RGBA', pal);
  m.palette.slice(0, 255).forEach((c, i) => { if (c.mat === 'matte') return; const d: number[] = []; const kv: [string, string][] = [['_type', c.mat === 'metal' ? '_metal' : c.mat === 'glass' ? '_glass' : '_emit'], ...(c.mat === 'emit' ? [['_emit', '1'], ['_flux', String(Math.max(0, c.power - 1))]] : c.mat === 'metal' ? [['_metal', '1'], ['_rough', '0.2']] : [['_trans', '0.6'], ['_ior', '0.3']]) as [string, string][]]; i32(d, i + 1, kv.length); kv.forEach(([k, v]) => { s(d, k); s(d, v); }); chunk(body, 'MATL', d); });
  for (const c of 'VOX ') out.push(c.charCodeAt(0)); i32(out, 150); for (const c of 'MAIN') out.push(c.charCodeAt(0)); i32(out, 0, body.length); const r = new Uint8Array(out.length + body.length); r.set(out); r.set(body, out.length); return r;
}

/** Triangles → voxels : test exact triangle-cube, couleur lue au point le plus proche, intérieur rempli si demandé. */
export function voxelize(tris: Float32Array, color: (tri: number, u: number, v: number) => [number, number, number], res = 48, solid = true): VoxelModel {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < tris.length; i++) { lo[i % 3] = Math.min(lo[i % 3], tris[i]); hi[i % 3] = Math.max(hi[i % 3], tris[i]); } const span = Math.max(...hi.map((h, i) => h - lo[i])); if (!(span > 0)) throw new Error('Modèle vide'); res = clamp(Math.round(res), 4, MAX_VOX); const k = (res - 0.02) / span, d = hi.map((h, i) => clamp(Math.ceil((h - lo[i]) * k + 0.01), 1, MAX_VOX));
  const m = createVoxels(d[0], d[1], d[2], []), rgb = new Map<number, [number, number, number]>();
  for (let t = 0; t < tris.length / 9; t++) {
    const P = [0, 1, 2].map((q) => [0, 1, 2].map((j) => (tris[t * 9 + q * 3 + j] - lo[j]) * k + 0.01)), e = [0, 1, 2].map((q) => P[(q + 1) % 3].map((v, j) => v - P[q][j])), N = [e[0][1] * e[1][2] - e[0][2] * e[1][1], e[0][2] * e[1][0] - e[0][0] * e[1][2], e[0][0] * e[1][1] - e[0][1] * e[1][0]], nn = N[0] ** 2 + N[1] ** 2 + N[2] ** 2; if (nn < 1e-14) continue;
    const a = [0, 1, 2].map((j) => clamp(Math.floor(Math.min(P[0][j], P[1][j], P[2][j])), 0, d[j] - 1)), b = [0, 1, 2].map((j) => clamp(Math.floor(Math.max(P[0][j], P[1][j], P[2][j])), 0, d[j] - 1));
    for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) for (let x = a[0]; x <= b[0]; x++) {
      const c = [x + 0.5, y + 0.5, z + 0.5], q = P.map((r) => r.map((v, j) => v - c[j])), dist = N[0] * q[0][0] + N[1] * q[0][1] + N[2] * q[0][2]; if (Math.abs(dist) > 0.5 * (Math.abs(N[0]) + Math.abs(N[1]) + Math.abs(N[2])) + 1e-6) continue; let sep = false;
      for (let i = 0; i < 3 && !sep; i++) for (let j = 0; j < 3 && !sep; j++) { const A = [0, 0, 0], u = (j + 1) % 3, w = (j + 2) % 3; A[u] = -e[i][w]; A[w] = e[i][u]; const s = q.map((r) => r[0] * A[0] + r[1] * A[1] + r[2] * A[2]), R = 0.5 * (Math.abs(A[0]) + Math.abs(A[1]) + Math.abs(A[2])) + 1e-7; if (Math.min(...s) > R || Math.max(...s) < -R) sep = true; } if (sep) continue;
      const pt = c.map((v, j) => v + (N[j] * dist) / nn), w0 = [0, 1, 2].map((i) => { const s = [0, 1, 2].map((j) => pt[j] - P[i][j]), E = e[i]; return ((E[1] * s[2] - E[2] * s[1]) * N[0] + (E[2] * s[0] - E[0] * s[2]) * N[1] + (E[0] * s[1] - E[1] * s[0]) * N[2]) / nn; }), B = [w0[1], w0[2], w0[0]].map((v) => Math.max(0, v)), sum = B[0] + B[1] + B[2] || 1;
      const id = vi(m, x, y, z); if (!rgb.has(id)) { rgb.set(id, color(t, B[1] / sum, B[2] / sum)); m.data[id] = 1; }
    }
  }
  if (solid) { const out = new Uint8Array(m.data.length), q: number[] = [], push = (x: number, y: number, z: number) => { if (!inside(m, x, y, z)) return; const i = vi(m, x, y, z); if (!m.data[i] && !out[i]) { out[i] = 1; q.push(x, y, z); } }; for (let y = 0; y < d[1]; y++) for (let z = 0; z < d[2]; z++) for (let x = 0; x < d[0]; x++) if (!x || !y || !z || x === d[0] - 1 || y === d[1] - 1 || z === d[2] - 1) push(x, y, z); while (q.length) { const z = q.pop()!, y = q.pop()!, x = q.pop()!; for (const D of DIRS) push(x + D[0], y + D[1], z + D[2]); }
    for (let y = 0; y < d[1]; y++) for (let z = 0; z < d[2]; z++) { let last: [number, number, number] | undefined; for (let x = 0; x < d[0]; x++) { const i = vi(m, x, y, z); if (rgb.has(i)) last = rgb.get(i); else if (!out[i] && last) { rgb.set(i, last); m.data[i] = 1; } } } }
  const bins = new Map<number, { n: number; c: number[] }>(); for (const c of rgb.values()) { const key = ((c[0] >> 3) << 10) | ((c[1] >> 3) << 5) | (c[2] >> 3), o = bins.get(key) || { n: 0, c: [0, 0, 0] }; o.n++; c.forEach((v, j) => { o.c[j] += v; }); bins.set(key, o); }
  const top = [...bins.values()].sort((x, y) => y.n - x.n).slice(0, 255).map((o) => o.c.map((v) => v / o.n)); m.palette = top.map((c) => ({ hex: rgb2hex(c[0], c[1], c[2]), mat: 'matte', power: 1 })); const memo = new Map<string, number>();
  for (const [i, c] of rgb) { const key = c.join(); let best = memo.get(key); if (best === undefined) { let bd = Infinity; best = 0; top.forEach((p, j) => { const D = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (D < bd) { bd = D; best = j; } }); memo.set(key, best); } m.data[i] = best + 1; } return m;
}

export const VOX_PRESETS = { tree: 'Arbre', rock: 'Rocher', house: 'Maison', sword: 'Épée', chest: 'Coffre', crystal: 'Cristal lumineux', hero: 'Personnage' } as const;
export type VoxPreset = keyof typeof VOX_PRESETS;
/** Modèles procéduraux de départ : même graine, même résultat. */
export function voxelPreset(kind: VoxPreset, seed = 1, size = 32): VoxelModel {
  const m = createVoxels(size), s = new VoxStroke(m), r = rng(seed), c = size / 2 | 0, k = size / 32, n = (v: number) => Math.max(1, Math.round(v * k)), C = (hex: string) => m.palette.findIndex((p) => p.hex === hex) + 1;
  if (kind === 'tree') { drawCylinder(s, [c, 0, c], n(2.4), n(14), C('#8a5a3c'), n(1.6)); for (let i = 0; i < 7; i++) { const a = r() * 6.28, d = r() * 5 * k, R = n(5 + r() * 3), p: Axis3 = [Math.round(c + Math.cos(a) * d), n(17 + r() * 6), Math.round(c + Math.sin(a) * d)]; drawSphere(s, p.map((v) => v - R) as Axis3, p.map((v) => v + R) as Axis3, r() < 0.4 ? C('#9bc45b') : C('#4c9a52')); } }
  else if (kind === 'rock') { for (let i = 0; i < 6; i++) { const R = n(4 + r() * 6), p: Axis3 = [Math.round(c + (r() - 0.5) * 12 * k), n(r() * 6), Math.round(c + (r() - 0.5) * 12 * k)]; drawSphere(s, p.map((v) => v - R) as Axis3, p.map((v, j) => v + (j === 1 ? Math.round(R * 0.7) : R)) as Axis3, r() < 0.5 ? C('#8b8b94') : C('#52525b')); } }
  else if (kind === 'house') { const w = n(9 + r() * 2), d = n(8), h = n(10), wall = r() < 0.5 ? C('#e8c39e') : C('#b0a288'); drawBox(s, [c - w, 0, c - d], [c + w, h, c + d], wall, true); drawBox(s, [c - w, 0, c - d], [c + w, 0, c + d], C('#8a5a3c')); for (let i = 0; i <= d + n(2); i++) { drawBox(s, [c - w - 1, h + 1 + i, c - d - n(2) + i], [c + w + 1, h + 1 + i, c + d + n(2) - i], C('#d94f45')); } drawBox(s, [c - n(2), 1, c + d], [c + n(1), n(6), c + d], C('#54352a')); for (const x of [-n(6), n(4)]) drawBox(s, [c + x, n(4), c + d], [c + x + n(2), n(6), c + d], C('#ffb347')); drawBox(s, [c + n(4), h + n(4), c - n(3)], [c + n(6), h + n(13), c - n(1)], C('#8b8b94')); }
  else if (kind === 'sword') { const L = n(20 + r() * 4), b = n(1.6); drawBox(s, [c - b, n(8), c], [c + b, n(8) + L, c], C('#cfd4dc')); drawBox(s, [c, n(8), c - 1], [c, n(8) + L - 2, c + 1], C('#cfd4dc')); drawBox(s, [c - b + 1, n(8) + L + 1, c], [c + b - 1, n(8) + L + 1, c], C('#cfd4dc')); drawBox(s, [c - n(5), n(6), c - 1], [c + n(5), n(7), c + 1], C('#d9a441')); drawCylinder(s, [c, n(1), c], 1, n(5), C('#54352a')); drawSphere(s, [c - n(1), 0, c - n(1)], [c + n(1), n(2), c + n(1)], C('#d94f45')); }
  else if (kind === 'chest') { const w = n(10), d = n(6); drawBox(s, [c - w, 0, c - d], [c + w, n(8), c + d], C('#8a5a3c')); for (let i = 0; i <= n(5); i++) { const q = Math.round(d * Math.sqrt(Math.max(0, 1 - (i / n(6)) ** 2))); drawBox(s, [c - w, n(9) + i, c - q], [c + w, n(9) + i, c + q], C('#c68e62')); } for (const x of [-w, -1, w - 1]) { drawBox(s, [c + x, 0, c - d - 1], [c + x + 1, n(8), c + d + 1], C('#d9a441')); } drawBox(s, [c - n(1), n(6), c + d + 1], [c + n(1), n(10), c + d + 1], C('#d9a441')); }
  else if (kind === 'crystal') { drawSphere(s, [c - n(9), -n(3), c - n(9)], [c + n(9), n(3), c + n(9)], C('#52525b')); for (let i = 0; i < 6; i++) { const a = r() * 6.28, d = i ? 3 + r() * 4 : 0, H = n(i ? 8 + r() * 8 : 24), x = Math.round(c + Math.cos(a) * d * k), z = Math.round(c + Math.sin(a) * d * k); drawCylinder(s, [x, n(2), z], i ? n(1.6) : n(3), H, C(i % 2 ? '#a9d7e8' : '#7df0d0'), 0); } }
  else { const skin = C('#e8c39e'), top = [C('#3f7fc4'), C('#d94f45'), C('#4c9a52')][Math.floor(r() * 3)], hair = [C('#54352a'), C('#f2c14e'), C('#2b2b31')][Math.floor(r() * 3)]; for (const q of [-1, 1]) { drawBox(s, [c + (q < 0 ? -n(4) : 1), 0, c - n(2)], [c + (q < 0 ? -1 : n(4)), n(8), c + n(1)], C('#2f4b8f')); drawBox(s, [c + (q < 0 ? -n(4) : 1), 0, c - n(2)], [c + (q < 0 ? -1 : n(4)), n(2), c + n(2)], C('#54352a')); drawBox(s, [c + (q < 0 ? -n(7) : n(5)), n(9), c - n(1)], [c + (q < 0 ? -n(5) : n(7)), n(17), c + n(1)], top); drawBox(s, [c + (q < 0 ? -n(7) : n(5)), n(8), c - n(1)], [c + (q < 0 ? -n(5) : n(7)), n(9), c + n(1)], skin); } drawBox(s, [c - n(4), n(9), c - n(2)], [c + n(4), n(18), c + n(2)], top); drawBox(s, [c - n(5), n(19), c - n(4)], [c + n(5), n(28), c + n(4)], skin); drawBox(s, [c - n(5), n(26), c - n(5)], [c + n(5), n(29), c + n(4)], hair); drawBox(s, [c - n(5), n(20), c - n(5)], [c + n(5), n(26), c - n(4)], hair); for (const x of [-n(3), n(2)]) drawBox(s, [c + x, n(22), c + n(4)], [c + x + n(1), n(24), c + n(4)], C('#2b2b31')); }
  return m;
}
export const packVox = (m: VoxelModel) => { const r: number[] = []; for (let i = 0; i < m.data.length;) { const c = m.data[i]; let n = 1; while (i + n < m.data.length && m.data[i + n] === c) n++; r.push(n, c); i += n; } return { sx: m.sx, sy: m.sy, sz: m.sz, palette: m.palette, rle: r }; };
export const unpackVox = (p: ReturnType<typeof packVox>): VoxelModel => { const m = createVoxels(p.sx, p.sy, p.sz, p.palette); let i = 0; for (let k = 0; k < p.rle.length; k += 2) { m.data.fill(p.rle[k + 1], i, i + p.rle[k]); i += p.rle[k]; } return m; };
