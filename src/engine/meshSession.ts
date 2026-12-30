/** Le maillage du projet : création, liaison au squelette, rendu à un instant donné. Partagé par l'atelier, le VTuber et MCP. */
import { useStudioStore } from '../store/useStudioStore';
import { MeshDoc, meshAt, useApexStore } from '../store/useApexStore';
import { autoWeights, BonePose, deform, generateMesh, ParamValues, rasterMesh } from './meshDeform';
import { evaluateRigAtTime } from './rigEngine';
import { MeshGL } from './gpu/apexGL';
import { loadImageToImageData } from './pixelOps';

let tex: { url: string; image: ImageData } | null = null;
export const urlOf = (im: ImageData) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d')!.putImageData(im, 0, 0); return c.toDataURL('image/png'); };
export async function meshTexture(d: MeshDoc) { if (tex?.url !== d.image) tex = { url: d.image, image: await loadImageToImageData(d.image) }; return tex.image; }
export function createMesh(im: ImageData, spacing?: number, alpha = 8): MeshDoc { const mesh = generateMesh(im, spacing, alpha); if (!mesh.tris.length) throw new Error('Image vide : dessinez ou importez d’abord un personnage'); const image = urlOf(im); tex = { url: image, image: im }; return { rig: { mesh, bones: [], weights: [], params: [], blends: [], smart: [], warps: [] }, image, duration: 2, keys: {}, warpKeys: {} }; }
/** Os du projet à l'instant t dans le repère de l'image (origine du squelette : centre de la toile). */
export function projectPose(d: MeshDoc, t: number | null): BonePose[] { const s = useStudioStore.getState(), rig = t === null ? { ...s.rig, keyframes: [] } : s.rig, w = d.rig.mesh.width / 2, h = d.rig.mesh.height / 2, e = evaluateRigAtTime(rig, t ?? 0), all = e.map((b) => ({ id: b.id, x: b.worldStartX + w, y: b.worldStartY + h, angle: (b.worldAngle * Math.PI) / 180, length: b.length })); return t === null ? all : d.rig.bones.map((r) => all.find((b) => b.id === r.id) || r); }
export function bindBones(d: MeshDoc, smooth = 3): MeshDoc { const bones = projectPose(d, null); return { ...d, rig: { ...d.rig, bones, weights: autoWeights(d.rig.mesh, bones, smooth) } }; }
export const meshPositions = (d: MeshDoc, t: number, live: ParamValues = {}) => { const m = meshAt(d, t, live), s = useStudioStore.getState(); return deform(m.rig, m.values, projectPose(d, s.rig.duration ? t % (s.rig.duration + 1e-6) : t)); };
/** Images du maillage animé, rendues par la carte graphique (ou par le processeur si WebGL2 manque). */
export async function bakeMesh(d: MeshDoc, frames: number, prog: (p: number) => void = () => {}): Promise<ImageData[]> { const im = await meshTexture(d), out: ImageData[] = [], c = document.createElement('canvas'); c.width = im.width; c.height = im.height; let gl: MeshGL | null = null; try { gl = new MeshGL(c); gl.setTexture(im, im.width > 200); } catch { gl = null; } const crisp = im.width <= 200; for (let i = 0; i < frames; i++) { const p = meshPositions(d, (i / frames) * d.duration, useApexStore.getState().meshValues); if (gl && !crisp) { gl.draw(d.rig.mesh, p, { k: 1, x: 0, y: 0 }); out.push(gl.read()); } else out.push(rasterMesh(im, d.rig.mesh, p)); prog((i + 1) / frames); if (i % 4 === 3) await new Promise((r) => setTimeout(r)); } gl?.dispose(); return out; }
