/** Modeleur low-poly : pièces articulées, pivots, dépliage UV automatique, peinture sur texture, clés d'animation. */
import { hex2rgb, Img, lerp, mkImg } from './img';
import { apply4, mul4, OutNode, OutScene, trs } from './meshExport';

export type PartKind = 'cube' | 'cylinder' | 'prism' | 'cone' | 'group' | 'mesh';
export type V3 = [number, number, number];
export interface PartKey { t: number; v: V3 }
export type Channel = 'pos' | 'rot' | 'scale';
export interface LowPart { id: string; name: string; kind: PartKind; parent: string | null; size: V3; sides: number; pos: V3; rot: V3; scale: V3; pivot: V3; visible: boolean; tris?: number[]; keys: Partial<Record<Channel, PartKey[]>>; rects: { x: number; y: number; w: number; h: number }[] }
export interface LowModel { parts: LowPart[]; tex: Img; density: number; duration: number }
export interface Face { pts: V3[]; n: V3; uv: [number, number][]; island: number } // uv en texels relatifs à l'îlot
export const PART_LABEL: Record<PartKind, string> = { cube: 'Cube', cylinder: 'Cylindre', prism: 'Prisme', cone: 'Cône', group: 'Groupe', mesh: 'Maillage' };
let seq = 0;
export const partId = () => `p${Date.now().toString(36)}${(seq++).toString(36)}`;
export const createLow = (texSize = 128): LowModel => ({ parts: [], tex: mkImg(texSize, texSize), density: 8, duration: 1 });
export const makePart = (kind: PartKind, o: Partial<LowPart> = {}): LowPart => ({ id: partId(), name: PART_LABEL[kind], kind, parent: null, size: [1, 1, 1], sides: 8, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], pivot: [0, 0, 0], visible: true, keys: {}, rects: [], ...o });
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Une géométrie modifiée est un nouveau tableau : la clé suit le tableau, pas sa longueur. */
const trisIds = new WeakMap<number[], number>(); let trisSeq = 0; const trisKey = (t: number[]) => { let k = trisIds.get(t); if (!k) trisIds.set(t, (k = ++trisSeq)); return k; };
const memo = new Map<string, Face[]>();
/** Faces planes d'une pièce, chacune projetée dans son propre plan. Les faces sont orientées vers l'extérieur. */
export function partFaces(p: LowPart, density: number): Face[] {
  if (p.kind === 'group') return []; const key = `${p.kind}|${p.size}|${p.sides}|${density}|${p.tris ? trisKey(p.tris) : ''}`, hit = memo.get(key); if (hit) return hit;
  const [w, h, d] = p.size.map((v) => v / 2), poly: V3[][] = [];
  if (p.kind === 'cube') poly.push([[-w, -h, d], [w, -h, d], [w, h, d], [-w, h, d]], [[w, -h, -d], [-w, -h, -d], [-w, h, -d], [w, h, -d]], [[w, -h, d], [w, -h, -d], [w, h, -d], [w, h, d]], [[-w, -h, -d], [-w, -h, d], [-w, h, d], [-w, h, -d]], [[-w, h, d], [w, h, d], [w, h, -d], [-w, h, -d]], [[-w, -h, -d], [w, -h, -d], [w, -h, d], [-w, -h, d]]);
  else if (p.kind === 'mesh') return remember(key, meshFaces(p.tris!, density));
  else { const n = p.kind === 'prism' ? 3 : Math.max(3, Math.min(32, Math.round(p.sides))), ring = (y: number, k = 1): V3[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2 + (p.kind === 'prism' ? Math.PI / 2 : Math.PI / n); return [Math.cos(a) * w * k, y, -Math.sin(a) * d * k]; }), lo = ring(-h); poly.push([...lo].reverse()); if (p.kind === 'cone') lo.forEach((a, i) => poly.push([a, lo[(i + 1) % n], [0, h, 0]])); else { const hi = ring(h); poly.push(hi); lo.forEach((a, i) => poly.push([a, lo[(i + 1) % n], hi[(i + 1) % n], hi[i]])); } }
  return remember(key, poly.map((pts, island) => { const n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))); return { pts, n, island, uv: project(pts, n, density) }; }));
}
const remember = (k: string, f: Face[]) => { if (memo.size > 400) memo.clear(); memo.set(k, f); return f; };
function project(pts: V3[], n: V3, density: number, org?: { lo: [number, number] }): [number, number][] { const up: V3 = Math.abs(n[1]) > 0.9 ? [0, 0, -1] : [0, 1, 0], U = unit(cross(up, n)), V = cross(n, U), q = pts.map((p) => [dot(p, U) * density, -dot(p, V) * density] as [number, number]); const lo: [number, number] = org ? org.lo : [Math.min(...q.map((a) => a[0])), Math.min(...q.map((a) => a[1]))]; return q.map(([a, b]) => [a - lo[0], b - lo[1]]); }
/** Maillage importé : les triangles voisins et coplanaires partagent un îlot. */
function meshFaces(t: number[], density: number): Face[] {
  const n = t.length / 9, nr: V3[] = [], pt = (i: number, k: number): V3 => [t[i * 9 + k * 3], t[i * 9 + k * 3 + 1], t[i * 9 + k * 3 + 2]], edge = new Map<string, number[]>(), id = (p: V3) => p.map((v) => Math.round(v * 1e4)).join();
  for (let i = 0; i < n; i++) { const a = pt(i, 0), b = pt(i, 1), c = pt(i, 2); nr.push(unit(cross(sub(b, a), sub(c, a)))); const I = [a, b, c].map(id); for (let k = 0; k < 3; k++) { const e = [I[k], I[(k + 1) % 3]].sort().join('|'); (edge.get(e) || edge.set(e, []).get(e)!).push(i); } }
  const isl = new Int32Array(n).fill(-1), next: number[][] = Array.from({ length: n }, () => []); for (const l of edge.values()) for (const a of l) for (const b of l) if (a !== b && dot(nr[a], nr[b]) > 0.999) next[a].push(b); let count = 0; for (let i = 0; i < n; i++) if (isl[i] < 0) { const q = [i]; isl[i] = count; while (q.length) for (const b of next[q.pop()!]) if (isl[b] < 0) { isl[b] = count; q.push(b); } count++; }
  const first = Array.from({ length: count }, () => -1), low: [number, number][] = Array.from({ length: count }, () => [Infinity, Infinity]); for (let i = 0; i < n; i++) { const g = isl[i]; if (first[g] < 0) first[g] = i; for (const q of project([pt(i, 0), pt(i, 1), pt(i, 2)], nr[first[g]], density, { lo: [0, 0] })) { low[g][0] = Math.min(low[g][0], q[0]); low[g][1] = Math.min(low[g][1], q[1]); } }
  return Array.from({ length: n }, (_, i) => { const pts = [pt(i, 0), pt(i, 1), pt(i, 2)], g = isl[i]; return { pts, n: nr[i], island: g, uv: project(pts, nr[first[g]], density, { lo: low[g] }) }; });
}
const islandSizes = (f: Face[]) => { const o: { w: number; h: number }[] = []; for (const q of f) { const s = (o[q.island] ??= { w: 1, h: 1 }); for (const [u, v] of q.uv) { s.w = Math.max(s.w, Math.ceil(u - 1e-6)); s.h = Math.max(s.h, Math.ceil(v - 1e-6)); } } return o; };
/** Dépliage : range tous les îlots par étagères ; la peinture déjà posée suit son îlot. Baisse la densité si la texture est trop petite. */
export function unwrap(m: LowModel): LowModel {
  let density = m.density; for (;;) {
    const S = m.tex.width, items = m.parts.flatMap((p) => islandSizes(partFaces(p, density)).map((s, i) => ({ p: p.id, i, ...s }))).sort((a, b) => b.h - a.h || b.w - a.w); let x = 0, y = 0, row = 0, fits = true; const place = new Map<string, { x: number; y: number; w: number; h: number }[]>();
    for (const q of items) { if (q.w + 1 > S) { fits = false; break; } if (x + q.w + 1 > S) { x = 0; y += row + 1; row = 0; } if (y + q.h + 1 > S) { fits = false; break; } (place.get(q.p) || place.set(q.p, []).get(q.p)!)[q.i] = { x, y, w: q.w, h: q.h }; x += q.w + 1; row = Math.max(row, q.h); }
    if (!fits) { if (density <= 0.25) throw new Error('Trop de faces pour cette texture : agrandissez-la'); density /= 2; continue; }
    const tex = mkImg(S, S), src = m.tex; const parts = m.parts.map((p) => { const rects = place.get(p.id) || []; rects.forEach((r, i) => { const o = p.rects[i]; for (let b = 0; b < r.h; b++) for (let a = 0; a < r.w; a++) { const k = ((r.y + b) * S + r.x + a) * 4; if (o) { const u = o.x + Math.min(o.w - 1, Math.floor((a / r.w) * o.w)), v = o.y + Math.min(o.h - 1, Math.floor((b / r.h) * o.h)); for (let c = 0; c < 4; c++) tex.data[k + c] = src.data[(v * src.width + u) * 4 + c]; } else tex.data.set([200, 200, 207, 255], k); } }); return { ...p, rects }; }); return { ...m, parts, tex, density };
  }
}
export function fillPart(m: LowModel, id: string, hex: string, islandOnly?: number): void { const c = hex2rgb(hex), p = m.parts.find((q) => q.id === id); p?.rects.forEach((r, i) => { if (islandOnly !== undefined && i !== islandOnly) return; for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) m.tex.data.set([...c, 255], ((r.y + y) * m.tex.width + r.x + x) * 4); }); }
/** Pinceau carré, borné à l'îlot touché pour ne jamais déborder sur une autre face. */
export function paintTexel(m: LowModel, id: string, island: number, u: number, v: number, size: number, hex: string, alpha = 255): void { const r = m.parts.find((q) => q.id === id)?.rects[island]; if (!r) return; const c = hex2rgb(hex), x0 = Math.floor(u - (size - 1) / 2), y0 = Math.floor(v - (size - 1) / 2); for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) if (x >= 0 && y >= 0 && x < r.w && y < r.h) m.tex.data.set([...c, alpha], ((r.y + y) * m.tex.width + r.x + x) * 4); }

export const eulerQuat = (r: V3): [number, number, number, number] => { const [a, b, c] = r.map((v) => (v * Math.PI) / 360), [cx, cy, cz, sx, sy, sz] = [Math.cos(a), Math.cos(b), Math.cos(c), Math.sin(a), Math.sin(b), Math.sin(c)]; return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz]; };
export function channelAt(p: LowPart, ch: Channel, t: number): V3 { const k = p.keys[ch]; if (!k?.length) return p[ch]; if (t <= k[0].t) return k[0].v; for (let i = 1; i < k.length; i++) if (t <= k[i].t) { const u = (t - k[i - 1].t) / Math.max(1e-6, k[i].t - k[i - 1].t); return k[i].v.map((v, j) => lerp(k[i - 1].v[j], v, u)) as V3; } return k[k.length - 1].v; }
export const setKey = (p: LowPart, ch: Channel, t: number, v: V3): LowPart => ({ ...p, keys: { ...p.keys, [ch]: [...(p.keys[ch] || []).filter((k) => Math.abs(k.t - t) > 0.01), { t, v }].sort((a, b) => a.t - b.t) } });
export const childrenOf = (m: LowModel, id: string | null) => m.parts.filter((p) => p.parent === id);
/** Ordre parents d'abord ; une boucle de parenté est refusée. */
export function ordered(m: LowModel): LowPart[] { const o: LowPart[] = [], go = (id: string | null) => childrenOf(m, id).forEach((p) => { o.push(p); go(p.id); }); go(null); return o; }
export function reparent(m: LowModel, id: string, parent: string | null): LowModel { for (let q = parent; q; q = m.parts.find((p) => p.id === q)?.parent ?? null) if (q === id) throw new Error('Une pièce ne peut pas dépendre d’elle-même'); return { ...m, parts: m.parts.map((p) => (p.id === id ? { ...p, parent } : p)) }; }
export function removePart(m: LowModel, id: string): LowModel { const kill = new Set([id]); for (let n = -1; n !== kill.size;) { n = kill.size; m.parts.forEach((p) => { if (p.parent && kill.has(p.parent)) kill.add(p.id); }); } return { ...m, parts: m.parts.filter((p) => !kill.has(p.id)) }; }
/** La pièce tourne autour de son pivot : le nœud est posé sur le pivot, la forme décalée d'autant. */
export function lowScene(m: LowModel, name = 'low-poly'): OutScene {
  const list = ordered(m), at = new Map(list.map((p, i) => [p.id, i])), S = m.tex.width, piv = (p: LowPart): V3 => (p.parent ? list[at.get(p.parent)!].pivot : [0, 0, 0]);
  const T = (p: LowPart, v: V3): V3 => { const q = piv(p); return [v[0] + p.pivot[0] - q[0], v[1] + p.pivot[1] - q[1], v[2] + p.pivot[2] - q[2]]; };
  const nodes: OutNode[] = list.map((p) => { const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = []; if (p.visible) for (const f of partFaces(p, m.density)) { const b = pos.length / 3, r = p.rects[f.island]; f.pts.forEach((q, i) => { pos.push(q[0] - p.pivot[0], q[1] - p.pivot[1], q[2] - p.pivot[2]); nrm.push(...f.n); uv.push(r ? (r.x + f.uv[i][0]) / S : 0, r ? (r.y + f.uv[i][1]) / S : 0); }); for (let i = 2; i < f.pts.length; i++) idx.push(b, b + i - 1, b + i); } return { name: p.name, parent: p.parent ? at.get(p.parent)! : -1, t: T(p, p.pos), r: eulerQuat(p.rot), s: [...p.scale], prims: [{ pos: new Float32Array(pos), nrm: new Float32Array(nrm), uv: new Float32Array(uv), idx: new Uint32Array(idx), mat: 0 }] }; });
  const channels = list.flatMap((p, node) => (['pos', 'rot', 'scale'] as Channel[]).flatMap((c) => { const k = p.keys[c]; if (!k?.length) return []; const times = c === 'rot' && k.length > 1 ? Array.from({ length: Math.ceil((k[k.length - 1].t - k[0].t) * 24) + 1 }, (_, i) => Math.min(k[k.length - 1].t, k[0].t + i / 24)) : k.map((q) => q.t); return [{ node, path: (c === 'pos' ? 'translation' : c === 'rot' ? 'rotation' : 'scale') as 'translation', times, values: times.flatMap((t) => { const v = channelAt(p, c, t); return c === 'pos' ? T(p, v) : c === 'rot' ? eulerQuat(v) : v; }) }]; }));
  return { name, nodes, mats: [{ name: 'texture', metallic: 0, roughness: 1, textured: true }], texture: m.tex, anims: channels.length ? [{ name: 'animation', channels }] : [] };
}
/** Position monde de chaque pièce à l'instant t, pour l'affichage et la sélection. */
export function worldAt(m: LowModel, t: number): Map<string, number[]> { const o = new Map<string, number[]>(); for (const p of ordered(m)) { const par = p.parent ? m.parts.find((q) => q.id === p.parent)! : null, pv = par?.pivot || [0, 0, 0], pos = channelAt(p, 'pos', t), l = trs([pos[0] + p.pivot[0] - pv[0], pos[1] + p.pivot[1] - pv[1], pos[2] + p.pivot[2] - pv[2]], eulerQuat(channelAt(p, 'rot', t)), channelAt(p, 'scale', t)); o.set(p.id, par ? mul4(o.get(par.id)!, l) : l); } return o; }
export interface LowHit { part: string; island: number; u: number; v: number; dist: number; point: V3; normal: V3 }
export function raycastLow(m: LowModel, o: V3, d: V3, t = 0): LowHit | null {
  const W = worldAt(m, t); let best: LowHit | null = null;
  for (const p of m.parts) { if (!p.visible) continue; const w = W.get(p.id)!; for (const f of partFaces(p, m.density)) { const q = f.pts.map((v) => apply4(w, v[0] - p.pivot[0], v[1] - p.pivot[1], v[2] - p.pivot[2])); for (let i = 2; i < q.length; i++) { const e1 = sub(q[i - 1], q[0]), e2 = sub(q[i], q[0]), h = cross(d, e2), a = dot(e1, h); if (a < 1e-9) continue; const s = sub(o, q[0]), u = dot(s, h) / a; if (u < 0 || u > 1) continue; const c = cross(s, e1), v = dot(d, c) / a; if (v < 0 || u + v > 1) continue; const k = dot(e2, c) / a; if (k > 1e-6 && (!best || k < best.dist)) { const U = f.uv, uv = [0, 1].map((j) => U[0][j] * (1 - u - v) + U[i - 1][j] * u + U[i][j] * v); best = { part: p.id, island: f.island, u: uv[0], v: uv[1], dist: k, point: [o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k], normal: unit(cross(e1, e2)) }; } } } }
  return best;
}
/** Personnage articulé de départ : hiérarchie, pivots aux articulations, marche en boucle. */
export function lowCharacter(): LowModel {
  const m = createLow(), g = makePart('group', { name: 'Corps', pivot: [0, 1, 0] }), at = (name: string, size: V3, c: V3, pivot: V3, swing = 0): LowPart => { const p = makePart('cube', { name, size, pos: [0, 0, 0], pivot: [0, 0, 0], parent: g.id }); const q = { ...p, pos: c, pivot: sub(pivot, c) as V3 }; return swing ? [0, 0.25, 0.5, 0.75, 1].reduce((a, t, i) => setKey(a, 'rot', t, [swing * [0, 1, 0, -1, 0][i], 0, 0]), q) : q; };
  const parts = [g, at('Torse', [0.8, 1, 0.45], [0, 1.4, 0], [0, 1, 0]), at('Tête', [0.75, 0.75, 0.75], [0, 2.3, 0], [0, 1.9, 0]), at('Bras gauche', [0.28, 0.95, 0.3], [-0.56, 1.42, 0], [-0.5, 1.85, 0], 32), at('Bras droit', [0.28, 0.95, 0.3], [0.56, 1.42, 0], [0.5, 1.85, 0], -32), at('Jambe gauche', [0.34, 0.9, 0.36], [-0.22, 0.45, 0], [-0.22, 0.9, 0], -30), at('Jambe droite', [0.34, 0.9, 0.36], [0.22, 0.45, 0], [0.22, 0.9, 0], 30)];
  g.pivot = [0, 0, 0]; const u = unwrap({ ...m, parts }), col: Record<string, string> = { Torse: '#3f7fc4', Tête: '#e8c39e', 'Bras gauche': '#e8c39e', 'Bras droit': '#e8c39e', 'Jambe gauche': '#2f4b8f', 'Jambe droite': '#2f4b8f' }; u.parts.forEach((p) => col[p.name] && fillPart(u, p.id, col[p.name])); const head = u.parts.find((p) => p.name === 'Tête')!; fillPart(u, head.id, '#54352a', 1); fillPart(u, head.id, '#54352a', 4); for (const x of [1, 4]) paintTexel(u, head.id, 0, x + 0.5, 2.5, 1, '#2b2b31'); return u;
}
export const lowBounds = (m: LowModel): { lo: V3; hi: V3 } => { const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9], W = worldAt(m, 0); for (const p of m.parts) for (const f of partFaces(p, m.density)) for (const v of f.pts) apply4(W.get(p.id)!, v[0] - p.pivot[0], v[1] - p.pivot[1], v[2] - p.pivot[2]).forEach((q, i) => { lo[i] = Math.min(lo[i], q); hi[i] = Math.max(hi[i], q); }); return m.parts.some((p) => p.kind !== 'group') ? { lo, hi } : { lo: [-1, 0, -1], hi: [1, 2, 1] }; };
export const packLow = (m: LowModel, png: string) => ({ parts: m.parts, density: m.density, duration: m.duration, size: m.tex.width, png });
