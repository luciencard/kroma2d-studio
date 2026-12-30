/** Enregistrement complet et import universel, partagés par les menus, les raccourcis, le glisser-déposer et MCP. */
import { useStudioStore } from '../store/useStudioStore';
import { useV5Store } from '../store/useV5Store';
import { useApexStore } from '../store/useApexStore';
import { deserializeProject, serializeProject } from './exportEngine';
import { loadImageToImageData } from './pixelOps';
import type { ImportedDoc } from './importers/doc';
import type { WorkspaceMode } from '../types/studio';

export function projectJson() { const s = useStudioStore.getState(); return serializeProject({ projectName: s.projectName, width: s.width, height: s.height, fps: s.fps, layers: s.layers, frames: s.frames, cels: s.cels, masks: s.masks, tags: s.tags, frameCollisions: s.frameCollisions, vectorShapes: s.vectorShapes, rig: s.rig, snapshots: s.snapshots, symbols: s.symbols, liveSync: s.liveSync }); }
export const IMPORT_EXT = ['ase', 'aseprite', 'psd', 'svg', 'json', 'tmj', 'gif', 'apng', 'png', 'webp', 'jpg', 'jpeg', 'bmp', 'k2d', 'p2d'];
const open = (d: ImportedDoc, ws: WorkspaceMode = 'draw') => { const s = useStudioStore.getState(); s.createNewTab(d.projectName, d.width, d.height); s.loadProjectData({ ...d }); s.setWorkspace(ws); };
const textDoc = (b: Uint8Array) => new TextDecoder().decode(b);
/** Images successives d'un GIF, APNG ou WebP animé, avec leurs vraies durées. */
export async function decodeAnimation(data: Uint8Array, type: string, max = 1000): Promise<{ frames: ImageData[]; ms: number[] } | null> {
  const D = (window as any).ImageDecoder; if (!D || !(await D.isTypeSupported(type))) return null; const dec = new D({ data, type }); await dec.tracks.ready; const n = Math.min(max, dec.tracks.selectedTrack.frameCount); if (n < 2) { dec.close(); return null; } const frames: ImageData[] = [], ms: number[] = [], c = document.createElement('canvas');
  for (let i = 0; i < n; i++) { const { image } = await dec.decode({ frameIndex: i }); c.width = image.displayWidth; c.height = image.displayHeight; const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(image, 0, 0); frames.push(x.getImageData(0, 0, c.width, c.height)); ms.push(Math.max(10, Math.round((image.duration || 100000) / 1000))); image.close(); } dec.close(); return { frames, ms };
}
/** Ouvre un fichier selon son contenu ; renvoie une phrase de compte rendu. */
export async function importAny(name: string, data: Uint8Array): Promise<string> {
  const s = useStudioStore.getState(), ext = name.split('.').pop()!.toLowerCase(), base = name.replace(/\.[^.]+$/, ''), warn = (w: string[]) => (w.length ? ` À noter : ${w.join(' ; ')}.` : ''), done = (what: string, w: string[] = []) => { const m = `« ${base} » importé (${what}).${warn(w)}`; s.addToast(m, w.length ? 'warning' : 'success'); return m; };
  if (ext === 'ase' || ext === 'aseprite') { const d = (await import('./importers/aseprite')).readAseprite(data, base); open(d, d.frames.length > 1 ? 'animate' : 'draw'); return done(`${d.layers.length} calques, ${d.frames.length} images`, d.warnings); }
  if (ext === 'psd' || ext === 'psb') { const d = (await import('./importers/psd')).readPsdDoc(data, base); open(d); return done(`${d.layers.length} calques, ${d.width} × ${d.height}`, d.warnings); }
  if (ext === 'svg') { const { importSvg } = await import('./importers/svg'), v = importSvg(textDoc(data)), { rasterizeVectorShapesToImageData } = await import('./vectorEngine'), k = 'svg-f0:svg-l0'; open({ projectName: base, width: v.width, height: v.height, fps: 8, layers: [{ id: 'svg-l0', name: 'Vecteur', visible: true, locked: false, opacity: 1, blendMode: 'normal', alphaLock: false, parentId: null, isVector: true }], frames: [{ id: 'svg-f0', durationMs: 125 }], cels: { [k]: rasterizeVectorShapesToImageData(v.shapes, v.width, v.height) }, tags: [], vectorShapes: { [k]: v.shapes }, warnings: v.warnings }); useStudioStore.getState().setDrawSubMode('vector'); return done(`${v.shapes.length} tracés modifiables`, v.warnings); }
  if (ext === 'k2d' || ext === 'p2d') { const d = await deserializeProject(textDoc(data)); s.createNewTab(d.projectName, d.width, d.height); s.loadProjectData(d); return done('projet Kroma2D'); }
  if (ext === 'json' || ext === 'tmj') {
    const t = textDoc(data), j = JSON.parse(t);
    if (j.skeleton && j.bones) { const r = (await import('./importers/spine')).readSpine(t); s.updateRig(r.rig); s.setWorkspace('rig'); return done(`squelette Spine : ${r.rig.bones.length} os, ${r.rig.keyframes.length} clés`, r.animations.length > 1 ? [...r.warnings, `première animation seulement (« ${r.animations[0]} »)`] : r.warnings); }
    if (j.layers && j.tilewidth) { const r = (await import('./importers/tiled')).importTiled(t, useV5Store.getState().level); useV5Store.setState({ level: r.level }); s.setWorkspace('playtest'); return done(`carte Tiled ${r.level.cols} × ${r.level.rows}`, r.warnings); }
    if (j.layers && j.fr && j.w) { const r = await (await import('./importers/lottie')).importLottie(t); s.openFramesInNewTab(base, r.frames, r.fps, 'animate'); return done(`Lottie, ${r.frames.length} images`, r.warnings); }
    if (j.layers && j.frames) { const d = await deserializeProject(t); s.createNewTab(d.projectName, d.width, d.height); s.loadProjectData(d); return done('projet Kroma2D'); }
    throw new Error('Ce JSON n’est ni un squelette Spine, ni une carte Tiled, ni une animation Lottie, ni un projet Kroma2D');
  }
  const type = ({ gif: 'image/gif', apng: 'image/png', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', bmp: 'image/bmp' } as Record<string, string>)[ext]; if (!type) throw new Error(`Format .${ext} non pris en charge`);
  const an = await decodeAnimation(data, type).catch(() => null); if (an) { s.openFramesInNewTab(base, an.frames, Math.max(1, Math.round(1000 / an.ms[0])), 'animate'); const st = useStudioStore.getState(); st.frames.forEach((_, i) => st.setFrameDuration(i, an.ms[i])); return done(`${an.frames.length} images`); }
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type })); try { const im = await loadImageToImageData(url); if (im.width > 128 || im.height > 128) { s.setSlicerSourceImage(im); s.setBgRemoverSourceImage(im); } s.openFramesInNewTab(base, [im], 8, 'draw'); return done(`image ${im.width} × ${im.height}`); } finally { URL.revokeObjectURL(url); }
}
export async function pickAndImport() { const s = useStudioStore.getState(); if (window.kromaAPI) { const r = await window.kromaAPI.openAny({ title: 'Importer', name: 'Dessin, animation, squelette ou carte', extensions: IMPORT_EXT }); for (const f of r.files) await importAny(f.name, f.data).catch((e) => s.addToast(`Import de ${f.name} : ${e.message}`, 'error')); return; } const i = document.createElement('input'); i.type = 'file'; i.accept = IMPORT_EXT.map((e) => `.${e}`).join(); i.onchange = async () => { const f = i.files?.[0]; if (f) await importAny(f.name, new Uint8Array(await f.arrayBuffer())).catch((e) => s.addToast(`Import : ${e.message}`, 'error')); }; i.click(); }
void useApexStore;
