/** Photoshop : calques, groupes, opacités, modes de fusion, masques et écrêtage. */
import { readPsd, writePsd, type BlendMode as PB, type Layer } from 'ag-psd';
import { mkImg, type Img } from '../img';
import type { BlendMode, LayerMeta } from '../../types/studio';
import { ImportedDoc, key, layer, treeOrder } from './doc';
const IN: Record<string, BlendMode> = { normal: 'normal', 'pass through': 'normal', multiply: 'multiply', screen: 'screen', overlay: 'overlay', 'linear dodge': 'add', darken: 'darken', lighten: 'lighten' };
const OUT: Record<BlendMode, PB> = { normal: 'normal', multiply: 'multiply', screen: 'screen', overlay: 'overlay', add: 'linear dodge', darken: 'darken', lighten: 'lighten' };
const place = (src: Img, left: number, top: number, W: number, H: number, fill = 0) => { const o = mkImg(W, H); if (fill) o.data.fill(fill); const n = Math.min(src.width, W - left); for (let y = Math.max(0, -top); y < src.height && top + y < H; y++) { const x = Math.max(0, -left); if (n > x) o.data.set(src.data.subarray((y * src.width + x) * 4, (y * src.width + n) * 4) as Uint8ClampedArray, ((top + y) * W + left + x) * 4); } return o; };
export function readPsdDoc(bytes: Uint8Array, name = 'Photoshop'): ImportedDoc {
  const psd = readPsd(bytes, { useImageData: true, skipThumbnail: true, skipCompositeImageData: false }), W = psd.width, H = psd.height, warnings = new Set<string>(), d: ImportedDoc = { projectName: name, width: W, height: H, fps: 8, layers: [], frames: [{ id: 'psd-f0', durationMs: 125 }], cels: {}, masks: {}, tags: [], warnings: [] };
  if (W > 8192 || H > 8192) throw new Error(`Document de ${W} × ${H} : la limite est 8192 × 8192`);
  const go = (list: Layer[], parentId: string | null) => list.forEach((l) => {
    const id = `psd-l${d.layers.length}`, bm = l.blendMode || 'normal'; if (!(bm in IN)) warnings.add(`Mode de fusion « ${bm} » remplacé par Normal`); if (l.adjustment) { warnings.add(`Calque de réglage « ${l.name} » ignoré`); return; } if (l.effects && Object.keys(l.effects).some((k) => k !== 'disabled' && k !== 'scale')) warnings.add(`Effets de style de « ${l.name} » ignorés`);
    const m: LayerMeta = layer(id, l.name || 'Calque', { visible: !l.hidden, opacity: l.opacity ?? 1, blendMode: IN[bm] || 'normal', parentId, clip: l.clipping || undefined, isGroup: l.children ? true : undefined, collapsed: l.children ? l.opened === false : undefined }); d.layers.push(m); if (l.children) { go(l.children, id); return; }
    d.cels[key('psd-f0', id)] = l.imageData ? place(l.imageData as unknown as Img, l.left || 0, l.top || 0, W, H) : mkImg(W, H);
    if (l.mask?.imageData && !l.mask.disabled) { const q = l.mask.imageData as unknown as Img, a = mkImg(q.width, q.height); for (let i = 0; i < a.data.length; i += 4) { a.data[i] = a.data[i + 1] = a.data[i + 2] = q.data[i]; a.data[i + 3] = 255; } const f = mkImg(W, H); for (let i = 0; i < f.data.length; i += 4) { f.data[i] = f.data[i + 1] = f.data[i + 2] = l.mask.defaultColor ?? 0; f.data[i + 3] = 255; } const pm = place(a, l.mask.left || 0, l.mask.top || 0, W, H); for (let i = 3; i < f.data.length; i += 4) if (pm.data[i]) { f.data[i - 3] = pm.data[i - 3]; f.data[i - 2] = pm.data[i - 2]; f.data[i - 1] = pm.data[i - 1]; } d.masks![id] = f; m.hasMask = true; m.maskEnabled = true; }
  });
  if (psd.children?.length) go(psd.children, null); else { d.layers.push(layer('psd-l0', 'Arrière-plan')); d.cels[key('psd-f0', 'psd-l0')] = psd.imageData ? place(psd.imageData as unknown as Img, 0, 0, W, H) : mkImg(W, H); }
  d.warnings = [...warnings]; return d;
}
export function writePsdDoc(d: { width: number; height: number; layers: LayerMeta[]; cels: Record<string, ImageData>; masks?: Record<string, ImageData> }, frameId: string, composite: ImageData): Uint8Array {
  const root: Layer[] = [], groups = new Map<string, Layer[]>();
  for (const { l } of treeOrder(d.layers)) { if (l.adjustment) continue; const o: Layer = { name: l.name, hidden: !l.visible, opacity: l.opacity, blendMode: l.isGroup && l.blendMode === 'normal' ? 'pass through' : OUT[l.blendMode], clipping: l.clip }; if (l.isGroup) { o.children = []; o.opened = !l.collapsed; groups.set(l.id, o.children); } else { const im = d.cels[key(frameId, l.id)] || mkImg(d.width, d.height), mk = d.masks?.[l.id]; o.left = 0; o.top = 0; o.imageData = im as any; if (mk && l.hasMask) o.mask = { left: 0, top: 0, right: mk.width, bottom: mk.height, defaultColor: 255, disabled: l.maskEnabled === false, imageData: mk as any }; } (groups.get(l.parentId || '') || root).push(o); }
  return new Uint8Array(writePsd({ width: d.width, height: d.height, children: root, imageData: composite as any }, { trimImageData: true, noBackground: true }));
}
