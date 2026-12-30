/** Pont 3D → planche de sprites : couleur, normales, profondeur et émission posées sur des calques. */
import type * as THREE from 'three';
import { celKey, useStudioStore } from '../store/useStudioStore';
import { PALETTES } from '../assets/palettes';
import { computeTurntableAngles, DEFAULT_STUDIO3D_SETTINGS, Studio3DEngine } from './renderer3d';
import { sceneObject, voxelObject } from './view3d';
import type { VoxelModel } from './voxelStudio';
import type { LowModel } from './lowPoly';
import { lowScene } from './lowPoly';
import type { WorkspaceMode } from '../types/studio';
import { hex2rgb, rgb2hex } from './img';

export type BakeView = 'front' | 'side' | 'quarter' | 'iso' | 'top';
export const BAKE_VIEWS: Record<BakeView, { label: string; yaw: number; pitch: number }> = { front: { label: 'De face', yaw: 0, pitch: 0 }, side: { label: 'De côté', yaw: 90, pitch: 0 }, quarter: { label: 'Trois quarts', yaw: 35, pitch: 22 }, iso: { label: 'Isométrique 2:1', yaw: 45, pitch: 30 }, top: { label: 'Vue de dessus', yaw: 0, pitch: 75 } };
export interface Bake3D { dirs: 1 | 4 | 8 | 16; view: BakeView; res: number; frames: number; quantize: 'model' | 'project' | 'none'; outline: boolean; bands: number }
export const DEFAULT_BAKE: Bake3D = { dirs: 8, view: 'iso', res: 64, frames: 1, quantize: 'model', outline: true, bands: 4 };
export interface Baked { albedo: ImageData[]; normal: ImageData[]; depth: ImageData[]; emission: ImageData[] }
export const projectPalette = () => { const s = useStudioStore.getState(); return PALETTES.find((p) => p.id === s.activePaletteId)?.colors || PALETTES[0].colors; };
export function bakeObject(obj: THREE.Object3D, clips: THREE.AnimationClip[], b: Bake3D, palette = projectPalette()): Baked {
  const e = new Studio3DEngine(b.res, b.res), v = BAKE_VIEWS[b.view], n = clips.length ? Math.max(1, b.frames) : 1, len = clips[0]?.duration || 1, cfg = { ...DEFAULT_STUDIO3D_SETTINGS, cameraMode: 'ortho' as const, targetResolution: b.res, quantizePalette: b.quantize !== 'none', dithering: false, celBands: b.bands, outlineEnabled: b.outline, yawDeg: v.yaw, pitchDeg: v.pitch, animateMesh: clips.length > 0, zoom: 0.92 }, o: Baked = { albedo: [], normal: [], depth: [], emission: [] };
  try { e.loadObject(obj, clips); for (const yaw of computeTurntableAngles(b.dirs, v.yaw)) for (let f = 0; f < n; f++) { const t = (f / n) * len; o.albedo.push(e.renderStylizedPreview(cfg, t, palette, 'albedo', yaw)); o.normal.push(e.renderStylizedPreview(cfg, t, undefined, 'normal', yaw)); o.depth.push(e.renderStylizedPreview(cfg, t, undefined, 'depth', yaw)); o.emission.push(e.renderEmission(cfg, t, yaw)); } } finally { e.dispose(); } return o;
}
/** Couleurs du modèle, chacune avec une ombre et une lumière, pour rester fidèle tout en limitant le nombre de teintes. */
export function modelPalette(hex: string[]): string[] { const n = new Map<string, number>(); hex.forEach((h) => n.set(h, (n.get(h) || 0) + 1)); const top = [...n].sort((a, b) => b[1] - a[1]).slice(0, 40).map((q) => q[0]); return [...new Set(top.flatMap((h) => { const c = hex2rgb(h); return [0.45, 0.7, 1, 1.18].map((k) => rgb2hex(...(c.map((v) => Math.min(255, Math.round(v * k))) as [number, number, number]))); }))]; }
export const bakeVoxel = (m: VoxelModel, b: Bake3D) => { const used = new Set(m.data); return bakeObject(voxelObject(m), [], b, b.quantize === 'model' ? modelPalette(m.palette.filter((_, i) => used.has(i + 1)).map((p) => p.hex)) : undefined); };
export const bakeLow = (m: LowModel, b: Bake3D) => { const s = sceneObject(lowScene(m)), h: string[] = []; if (b.quantize === 'model') for (const p of m.parts) for (const r of p.rects) for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { const k = ((r.y + y) * m.tex.width + r.x + x) * 4; h.push(rgb2hex(m.tex.data[k], m.tex.data[k + 1], m.tex.data[k + 2])); } return bakeObject(s.root, s.clips, b, h.length ? modelPalette(h) : undefined); };
/** Ouvre le résultat dans l'éditeur 2D : un calque par passe, une étiquette par direction. */
export function openBaked(name: string, r: Baked, b: Bake3D, ws: WorkspaceMode = 'animate') {
  const per = r.albedo.length / b.dirs; useStudioStore.getState().openFramesInNewTab(name, r.albedo, per > 1 ? 12 : 8, ws); const base = useStudioStore.getState().activeLayerId; useStudioStore.getState().updateLayer(base, { name: 'Albedo' });
  for (const [n, l] of [['Normales', r.normal], ['Profondeur', r.depth], ['Émission', r.emission]] as const) { if (n === 'Émission' && !l.some((q) => q.data.some((v, i) => i % 4 === 3 && v))) continue; useStudioStore.getState().addLayer(n); const s = useStudioStore.getState(), cels = { ...s.cels }; s.frames.forEach((f, i) => { cels[celKey(f.id, s.activeLayerId)] = l[i]; }); useStudioStore.setState({ cels, canvasVersion: s.canvasVersion + 1 }); s.updateLayer(s.activeLayerId, { visible: false }); }
  const s = useStudioStore.getState(); s.setActiveLayerId(base); if (b.dirs > 1 && per > 1) useStudioStore.setState({ tags: Array.from({ length: b.dirs }, (_, i) => ({ id: `dir${i}`, name: `Direction ${Math.round((360 / b.dirs) * i)}°`, color: '#a1a1aa', from: i * per, to: (i + 1) * per - 1, direction: 'forward' as const })) });
}
