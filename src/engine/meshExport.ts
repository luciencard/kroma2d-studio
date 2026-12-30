/** Écriture .glb, .gltf et .obj depuis une description simple de scène (voxels ou low-poly). */
import { encodePng } from './importers/anim';
import { hex2rgb, Img, mkImg } from './img';
import { greedyMesh, VoxelModel, VoxMat } from './voxelStudio';

export interface OutMat { name: string; color?: [number, number, number, number]; metallic: number; roughness: number; emissive?: number; textured: boolean }
export interface OutPrim { pos: Float32Array; nrm: Float32Array; uv: Float32Array; idx: Uint32Array; mat: number }
export interface OutNode { name: string; parent: number; t: number[]; r: number[]; s: number[]; prims: OutPrim[] }
export interface OutAnim { name: string; channels: { node: number; path: 'translation' | 'rotation' | 'scale'; times: number[]; values: number[] }[] }
export interface OutScene { name: string; nodes: OutNode[]; mats: OutMat[]; texture: Img | null; anims: OutAnim[] }

const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
function build(s: OutScene): { json: Record<string, any>; bin: Uint8Array } {
  const parts: Uint8Array[] = [], views: object[] = [], acc: object[] = []; let off = 0;
  const view = (b: Uint8Array, target?: number) => { const pad = (4 - (b.length % 4)) % 4; views.push({ buffer: 0, byteOffset: off, byteLength: b.length, ...(target ? { target } : {}) }); parts.push(b, new Uint8Array(pad)); off += b.length + pad; return views.length - 1; };
  const floats = (a: Float32Array, type: string, n: number, target?: number, mm = false) => { const v = view(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), target), o: Record<string, unknown> = { bufferView: v, componentType: 5126, count: a.length / n, type }; if (mm) { const lo = Array(n).fill(Infinity), hi = Array(n).fill(-Infinity); a.forEach((q, i) => { lo[i % n] = Math.min(lo[i % n], q); hi[i % n] = Math.max(hi[i % n], q); }); o.min = lo; o.max = hi; } acc.push(o); return acc.length - 1; };
  const ints = (a: Uint32Array) => { acc.push({ bufferView: view(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), 34963), componentType: 5125, count: a.length, type: 'SCALAR' }); return acc.length - 1; };
  const meshes: object[] = [], nodes = s.nodes.map((n) => { const o: Record<string, any> = { name: n.name, translation: n.t, rotation: n.r, scale: n.s }, P = n.prims.filter((p) => p.idx.length); if (P.length) { meshes.push({ name: n.name, primitives: P.map((p) => ({ attributes: { POSITION: floats(p.pos, 'VEC3', 3, 34962, true), NORMAL: floats(p.nrm, 'VEC3', 3, 34962), TEXCOORD_0: floats(p.uv, 'VEC2', 2, 34962) }, indices: ints(p.idx), material: p.mat })) }); o.mesh = meshes.length - 1; } return o; });
  s.nodes.forEach((n, i) => { if (n.parent >= 0) (nodes[n.parent].children ??= []).push(i); });
  const tex = s.texture ? { images: [{ bufferView: view(encodePng(s.texture)), mimeType: 'image/png' }], samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33071 }], textures: [{ source: 0, sampler: 0 }] } : {};
  const animations = s.anims.filter((a) => a.channels.length).map((a) => { const samplers: object[] = [], channels = a.channels.map((c) => { samplers.push({ input: floats(new Float32Array(c.times), 'SCALAR', 1, undefined, true), output: floats(new Float32Array(c.values), c.path === 'rotation' ? 'VEC4' : 'VEC3', c.path === 'rotation' ? 4 : 3), interpolation: 'LINEAR' }); return { sampler: samplers.length - 1, target: { node: c.node, path: c.path } }; }); return { name: a.name, samplers, channels }; });
  const materials = s.mats.map((m) => ({ name: m.name, pbrMetallicRoughness: { ...(m.textured && s.texture ? { baseColorTexture: { index: 0 } } : {}), baseColorFactor: m.color || [1, 1, 1, 1], metallicFactor: m.metallic, roughnessFactor: m.roughness }, ...(m.color && m.color[3] < 1 ? { alphaMode: 'BLEND' } : { alphaMode: 'MASK' }), ...(m.emissive ? { emissiveFactor: [1, 1, 1], ...(s.texture ? { emissiveTexture: { index: 0 } } : {}), extensions: { KHR_materials_emissive_strength: { emissiveStrength: m.emissive } } } : {}) }));
  const json = { asset: { version: '2.0', generator: 'Kroma2D Studio' }, ...(s.mats.some((m) => m.emissive) ? { extensionsUsed: ['KHR_materials_emissive_strength'] } : {}), scene: 0, scenes: [{ name: s.name, nodes: s.nodes.flatMap((n, i) => (n.parent < 0 ? [i] : [])) }], nodes, meshes, materials, ...tex, ...(animations.length ? { animations } : {}), accessors: acc, bufferViews: views, buffers: [{ byteLength: off }] };
  const bin = new Uint8Array(off); let p = 0; for (const b of parts) { bin.set(b, p); p += b.length; } return { json, bin };
}
export function toGlb(s: OutScene): Uint8Array {
  const { json, bin } = build(s), t = new TextEncoder().encode(JSON.stringify(json)), jl = (t.length + 3) & ~3, out = new Uint8Array(28 + jl + bin.length), v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, out.length, true); v.setUint32(12, jl, true); v.setUint32(16, 0x4e4f534a, true); out.fill(32, 20, 20 + jl); out.set(t, 20); v.setUint32(20 + jl, bin.length, true); v.setUint32(24 + jl, 0x004e4942, true); out.set(bin, 28 + jl); return out;
}
export const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
export function toGltf(s: OutScene): string { const { json, bin } = build(s); json.buffers[0].uri = `data:application/octet-stream;base64,${b64(bin)}`; return JSON.stringify(json); }

type M4 = number[];
export const trs = (t: number[], q: number[], s: number[]): M4 => { const [x, y, z, w] = q; return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0, 2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1]; };
export const mul4 = (a: M4, b: M4): M4 => { const o = Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
export const apply4 = (m: M4, x: number, y: number, z: number): [number, number, number] => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
/** OBJ avec son .mtl et sa texture, poses appliquées. */
export function toObj(s: OutScene, base: string): { name: string; data: Uint8Array | string }[] {
  const f = (v: number) => Number(v.toFixed(5)), o = [`# Kroma2D Studio`, `mtllib ${base}.mtl`], W: M4[] = []; let vb = 1;
  s.nodes.forEach((n, i) => { const l = trs(n.t, n.r, n.s); W[i] = n.parent >= 0 ? mul4(W[n.parent], l) : l; const m = W[i], O = apply4(m, 0, 0, 0); if (!n.prims.some((p) => p.idx.length)) return; o.push(`o ${n.name.replace(/\s+/g, '_')}`);
    for (const p of n.prims) { if (!p.idx.length) continue; const c = p.pos.length / 3; for (let k = 0; k < c; k++) { const q = apply4(m, p.pos[k * 3], p.pos[k * 3 + 1], p.pos[k * 3 + 2]); o.push(`v ${f(q[0])} ${f(q[1])} ${f(q[2])}`); } for (let k = 0; k < c; k++) o.push(`vt ${f(p.uv[k * 2])} ${f(1 - p.uv[k * 2 + 1])}`); for (let k = 0; k < c; k++) { const q = apply4(m, p.nrm[k * 3], p.nrm[k * 3 + 1], p.nrm[k * 3 + 2]).map((v, j) => v - O[j]), l2 = Math.hypot(...q) || 1; o.push(`vn ${f(q[0] / l2)} ${f(q[1] / l2)} ${f(q[2] / l2)}`); } o.push(`usemtl ${s.mats[p.mat].name}`); for (let k = 0; k < p.idx.length; k += 3) o.push(`f ${[0, 1, 2].map((j) => { const q = p.idx[k + j] + vb; return `${q}/${q}/${q}`; }).join(' ')}`); vb += c; } });
  const mtl = s.mats.map((m) => { const c = m.color || [1, 1, 1, 1]; return `newmtl ${m.name}\nKd ${c[0]} ${c[1]} ${c[2]}\nd ${c[3]}\nKs ${m.metallic} ${m.metallic} ${m.metallic}\nNs ${Math.round((1 - m.roughness) * 200)}${m.emissive ? '\nKe 1 1 1' : ''}${m.textured && s.texture ? `\nmap_Kd ${base}.png` : ''}${m.emissive && s.texture ? `\nmap_Ke ${base}.png` : ''}`; }).join('\n\n');
  return [{ name: `${base}.obj`, data: o.join('\n') }, { name: `${base}.mtl`, data: mtl }, ...(s.texture ? [{ name: `${base}.png`, data: encodePng(s.texture) }] : [])];
}

const VM: Record<VoxMat, Omit<OutMat, 'name' | 'textured'>> = { matte: { metallic: 0, roughness: 1 }, metal: { metallic: 1, roughness: 0.25 }, glass: { metallic: 0, roughness: 0.05, color: [1, 1, 1, 0.45] }, emit: { metallic: 0, roughness: 1, emissive: 1.5 } };
/** Un texel par couleur de palette : texture de 256 × 1. */
export function voxelScene(m: VoxelModel, name = 'voxels', unit = 1 / 16): OutScene {
  const g = greedyMesh(m), tex = mkImg(256, 1), kinds = Object.keys(VM) as VoxMat[]; m.palette.forEach((p, i) => { const c = hex2rgb(p.hex); tex.data.set([...c, 255], i * 4); });
  const prims = kinds.map((k, mat) => { const q = g[k]; return { pos: Float32Array.from(q.pos, (v, i) => (v - (i % 3 === 0 ? m.sx / 2 : i % 3 === 2 ? m.sz / 2 : 0)) * unit), nrm: q.nrm, uv: Float32Array.from({ length: q.col.length * 2 }, (_, i) => (i & 1 ? 0.5 : (q.col[i >> 1] - 0.5) / 256)), idx: q.idx, mat }; });
  return { name, nodes: [{ name, parent: -1, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], prims }], mats: kinds.map((k) => ({ name: k, textured: true, ...VM[k] })), texture: tex, anims: [] };
}
export const linearHex = (h: string) => hex2rgb(h).map(lin) as [number, number, number];
