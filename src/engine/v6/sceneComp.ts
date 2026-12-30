import { getMitAssetById } from '../../assets/mitAssetsData';
import { celKey, useStudioStore } from '../../store/useStudioStore';
import { useV6Store } from '../../store/useV6Store';
import { RenderSceneAssets, renderSceneToCanvas } from '../sceneRenderer';
import type { SceneProject } from '../../types/studio';
import { CompGraph, CompositorEngine } from './compositor';
import { parseCube } from './lut';
import { vaultText } from './vault';

const images = new Map<string, HTMLImageElement>();
const image = (url: string) => { let im = images.get(url); if (!im) { im = new Image(); im.src = url; images.set(url, im); if (images.size > 80) images.delete(images.keys().next().value!); } return im; };

/** Ressources nécessaires au rendu d'une scène, lues dans le projet ouvert. */
export function sceneAssets(): RenderSceneAssets {
  const st = useStudioStore.getState(), f = st.frames[st.activeFrameIndex];
  return {
    projectFrames: st.getAllCompositeFrames(), projectFps: st.fps, projectTags: st.tags,
    getMitAssetFrames: (id) => { const a = getMitAssetById(id); return a ? { frames: a.frames, fps: a.fps } : null; },
    getSymbolFrames: (id) => { const s = st.symbols.find((x) => x.id === id); return s ? { frames: s.frames, fps: s.fps } : null; },
    rig: st.rig, getRigLayerImage: (lid) => (f ? st.cels[celKey(f.id, lid)] || null : null), getCachedImage: image,
  };
}
/** Attend que les images (fonds, pistes image) soient décodées avant un rendu final. */
export async function preloadSceneImages(scene: SceneProject): Promise<void> {
  const urls = [scene.bgImageDataUrl, ...scene.tracks.map((t) => t.imageDataUrl)].filter(Boolean) as string[];
  await Promise.all(urls.map((u) => image(u).decode().catch(() => {})));
}
const importedLuts = new Map<string, string>();
export const addImportedLut = (name: string, text: string) => { parseCube(text); importedLuts.set(`import:${name}`, text); return `import:${name}`; };

/** Un compositeur prêt à l'emploi : charge LUT, fond et profondeur avant le premier rendu. */
export class SceneCompositor {
  engine = new CompositorEngine();
  private plate: HTMLImageElement | null = null; private depth: HTMLImageElement | null = null;
  async prepare(graph: CompGraph, plateUrl: string | null, depthUrl: string | null): Promise<void> {
    for (const n of graph.nodes) if (n.kind === 'lut' && n.params.lut && !this.engine.hasLut(String(n.params.lut))) { const id = String(n.params.lut); this.engine.setLut(id, parseCube(importedLuts.get(id) ?? await vaultText(id))); }
    const get = async (u: string | null) => { if (!u) return null; const im = image(u); await im.decode(); return im; };
    [this.plate, this.depth] = await Promise.all([get(plateUrl), get(depthUrl)]);
  }
  render(graph: CompGraph, main: HTMLCanvasElement, time: number): HTMLCanvasElement { this.engine.render(graph, { main, plate: this.plate, depth: this.depth }, time); return this.engine.canvas; }
  dispose() { this.engine.dispose(); }
}
/** Rendu final d'une image de scène, compositeur compris s'il est activé. */
export async function finalSceneRenderer(scene: SceneProject, k = 1): Promise<{ render: (time: number) => HTMLCanvasElement; dispose: () => void }> {
  const v = useV6Store.getState(), off = document.createElement('canvas'), assets = sceneAssets(); off.width = Math.round(scene.width * k); off.height = Math.round(scene.height * k);
  const ctx = off.getContext('2d')!; ctx.setTransform(off.width / scene.width, 0, 0, off.height / scene.height, 0, 0); await preloadSceneImages(scene);
  if (!v.compEnabled) return { render: (t) => { renderSceneToCanvas(ctx, scene, t, assets, null); return off; }, dispose: () => {} };
  const comp = new SceneCompositor(), g = v.compGraph; await comp.prepare(g, v.compPlate, v.compDepth);
  const out = document.createElement('canvas'); out.width = off.width; out.height = off.height; const ox = out.getContext('2d')!;
  // La copie 2D garantit que l'image WebGL reste lisible après le rendu (preserveDrawingBuffer désactivé).
  return { render: (t) => { renderSceneToCanvas(ctx, scene, t, assets, null); const c = comp.render(g, off, t); ox.clearRect(0, 0, out.width, out.height); ox.drawImage(c, 0, 0); return out; }, dispose: () => comp.dispose() };
}
