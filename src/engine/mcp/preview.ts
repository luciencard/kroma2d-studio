/** Aperçu de ce qu'une action d'agent a touché : une image, ou quelques lignes de texte quand l'objet ne se dessine pas. */
import { useStudioStore } from '../../store/useStudioStore';
import { useOmegaStore } from '../../store/useOmegaStore';
import { captureRegisteredViewport, useV5Store } from '../../store/useV5Store';
import { getPaint } from '../../store/useV6Store';
import { unpackSand } from '../fallingSand';
import { drawUi } from '../uiDesigner';
import { WX, WX_LABEL } from '../weatherSystem';
import { NODES } from '../gameBlueprints';
import { plainText } from '../dialogue';

const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const of = (im: ImageData) => { const c = mk(im.width, im.height); c.getContext('2d')!.putImageData(im, 0, 0); return c; };
const small = (src: CanvasImageSource, w: number, h: number) => { const k = Math.min(256 / w, 176 / h), c = mk(w * k, h * k), g = c.getContext('2d')!; g.imageSmoothingEnabled = k < 1; g.drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/webp', 0.85); };
const DRAWN: Record<string, () => Promise<string> | string> = {
  generate_world: () => { const l = useV5Store.getState().level, k = Math.max(1, Math.min(8, Math.floor(256 / l.cols))), c = mk(l.cols * k, l.rows * k), g = c.getContext('2d')!; g.fillStyle = l.bgColor; g.fillRect(0, 0, c.width, c.height); l.tiles.forEach((v, i) => { const x = (i % l.cols) * k, y = Math.floor(i / l.cols) * k; if (l.decorTiles[i]) { g.fillStyle = l.decorTiles[i] === 4 ? '#5c8a54' : '#3a332d'; g.fillRect(x, y, k, k); } if (v) { g.fillStyle = v === 2 ? '#b8a06a' : l.tileColor; g.fillRect(x, y, k, k); } }); g.fillStyle = '#fafafa'; l.entities.forEach((e) => g.fillRect((e.x / l.tileSize) * k, (e.y / l.tileSize) * k, Math.max(2, k), Math.max(2, k))); return small(c, c.width, c.height); },
  manage_voxel: async () => { const { bakeVoxel, DEFAULT_BAKE } = await import('../bake3d'), im = bakeVoxel(useOmegaStore.getState().voxel, { ...DEFAULT_BAKE, dirs: 1, res: 128, outline: false }).albedo[0]; return small(of(im), im.width, im.height); },
  manage_lowpoly: async () => { const { bakeLow, DEFAULT_BAKE } = await import('../bake3d'), im = bakeLow(useOmegaStore.getState().low, { ...DEFAULT_BAKE, dirs: 1, res: 128, outline: false }).albedo[0]; return small(of(im), im.width, im.height); },
  manage_falling_sand: () => { const p = useOmegaStore.getState().sand.pack; if (!p) return 'Bac vide'; const w = unpackSand(p, 7), im = new ImageData(p.w, p.h); w.render(im.data); return small(of(im), p.w, p.h); },
  manage_hud: () => { const u = useOmegaStore.getState().ui, s = u.screens.find((q) => q.id === u.hud) || u.screens[0]; if (!s) return 'Aucun écran'; const c = mk(640, 360), v: Record<string, any> = { PV: 70, PVMax: 100, Score: 120, ...Object.fromEntries(useOmegaStore.getState().game.vars.map((q) => [q.name, q.value])) }; drawUi(c.getContext('2d')!, u, s, 640, 360, { scope: (n) => v[n], time: 0.5, image: () => null, inventory: [] }); return small(c, 640, 360); },
  paint_wet: () => paint(), manage_paint: () => paint(),
  manage_weather: () => { const d = useOmegaStore.getState().weather, L = WX.map((c) => `${WX_LABEL[c]} ${Math.round(d.base[c] * 100)} %${d.keys[c]?.length ? `, ${d.keys[c]!.length} clé(s)` : ''}`); return `${d.enabled ? 'Active' : 'Éteinte'}\n${L.join('\n')}`; },
  manage_dialogue: () => useOmegaStore.getState().dialogues.map((d) => `${d.name}\n${d.lines.map((l) => `  ${l.speaker}${l.voice ? ' (voix prête)' : ''} : ${plainText(l.text)}`).join('\n')}`).join('\n') || 'Aucun dialogue',
  manage_blueprint: () => { const g = useOmegaStore.getState().game; return [...g.vars.map((v) => `${v.name} = ${v.value}`), ...g.blueprints.map((b) => `${b.name} : ${b.nodes.map((n) => NODES[n.type]?.label || n.type).join(' → ')}`)].join('\n') || 'Aucune logique'; },
};
function paint() { const c = mk(1, 1); getPaint().composite(c); return small(c, c.width, c.height); }
export async function previewOf(tool: string): Promise<string | undefined> {
  try {
    if (DRAWN[tool]) return await DRAWN[tool](); const s = useStudioStore.getState(), url = captureRegisteredViewport(s.workspace); if (url) { const im = new Image(); im.src = url; await im.decode(); return small(im, im.width, im.height); }
    const f = s.getCompositeFrame(s.activeFrameIndex); return small(of(f), f.width, f.height);
  } catch { return undefined; }
}
