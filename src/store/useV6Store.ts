import { create } from 'zustand';
import { COMP_PRESETS, CompGraph } from '../engine/v6/compositor';
import { composeSong, DawSong } from '../engine/v6/daw';
import { FLUID_PRESETS, FluidSettings } from '../engine/v6/fluid';
import { PaintDocument } from '../engine/v6/paint';
import { bindV6, V6Payload } from '../engine/v6/projectV6';
import { makePanel, Storyboard } from '../engine/v6/storyboard';
import { SOUNDFONTS } from '../engine/v6/dawClient';
import { useStudioStore } from './useStudioStore';
import { useV5Store } from './useV5Store';
import type { WorkspaceMode } from '../types/studio';

interface V6State {
  compGraph: CompGraph; compEnabled: boolean; compPlate: string | null; compDepth: string | null;
  fluid: FluidSettings;
  song: DawSong; songUndo: DawSong[]; songRedo: DawSong[]; soundFont: string;
  storyboard: Storyboard;
  paintVersion: number;
  model3d: { name: string; vault?: string } | null;
  setComp: (p: Partial<Pick<V6State, 'compGraph' | 'compEnabled' | 'compPlate' | 'compDepth'>>) => void;
  setFluid: (p: Partial<FluidSettings>) => void;
  setSong: (s: DawSong, undoable?: boolean) => void;
  undoSong: () => void; redoSong: () => void;
  setSoundFont: (id: string) => void;
  setStoryboard: (p: Partial<Storyboard>) => void;
  bumpPaint: () => void;
  setModel3d: (m: V6State['model3d']) => void;
}
const { name: _n, ...fire } = FLUID_PRESETS.fire;
export const emptyStoryboard = (): Storyboard => ({ title: 'Nouveau storyboard', author: '', fps: 24, panels: [makePanel(1), makePanel(2), makePanel(3)] });

export const useV6Store = create<V6State>((set) => ({
  compGraph: COMP_PRESETS.cinema.build(), compEnabled: false, compPlate: null, compDepth: null,
  fluid: structuredClone(fire),
  song: composeSong('chiptune', { bars: 4 }), songUndo: [], songRedo: [], soundFont: SOUNDFONTS[0].id,
  storyboard: emptyStoryboard(), paintVersion: 0, model3d: null,
  setComp: (p) => set(p),
  setFluid: (p) => set((s) => ({ fluid: { ...s.fluid, ...p } })),
  setSong: (song, undoable = true) => set((s) => (undoable ? { song, songUndo: [...s.songUndo.slice(-49), s.song], songRedo: [] } : { song })),
  undoSong: () => set((s) => (s.songUndo.length ? { song: s.songUndo[s.songUndo.length - 1], songUndo: s.songUndo.slice(0, -1), songRedo: [...s.songRedo, s.song] } : s)),
  redoSong: () => set((s) => (s.songRedo.length ? { song: s.songRedo[s.songRedo.length - 1], songRedo: s.songRedo.slice(0, -1), songUndo: [...s.songUndo, s.song] } : s)),
  setSoundFont: (soundFont) => set({ soundFont }),
  setStoryboard: (p) => set((s) => ({ storyboard: { ...s.storyboard, ...p } })),
  bumpPaint: () => set((s) => ({ paintVersion: s.paintVersion + 1 })),
  setModel3d: (model3d) => set({ model3d }),
}));

// Le document de peinture vit hors de React : des canvas de plusieurs mégapixels.
let paint: PaintDocument | null = null, paintUsed = false;
export const getPaint = () => (paint ??= new PaintDocument(1600, 1200));
export const newPaint = (w: number, h: number) => { paint = new PaintDocument(w, h); useV6Store.getState().bumpPaint(); return paint; };
export const touchPaint = () => { paintUsed = true; useV6Store.getState().bumpPaint(); };

async function restorePaint(p: NonNullable<V6Payload['paint']>) {
  const d = new PaintDocument(p.w, p.h); d.layers = [];
  for (const l of p.layers) {
    d.addLayer(l.name); const im = new Image(); im.src = l.png; await im.decode();
    const t = d.layers[d.layers.length - 1]; t.visible = l.visible; t.opacity = l.opacity; t.blend = l.blend as GlobalCompositeOperation; d.ctx().drawImage(im, 0, 0);
  }
  paint = d; paintUsed = true; useV6Store.getState().bumpPaint();
}
bindV6(
  () => {
    const s = useV6Store.getState(), v = useV5Store.getState();
    return {
      scene: useStudioStore.getState().sceneProject, level: v.level, shaderGraph: v.shaderGraph, physics: v.physics, studio3d: v.studio3d, sfxPatches: v.sfxPatches, model3d: s.model3d,
      compGraph: s.compGraph, compEnabled: s.compEnabled, compPlate: s.compPlate, compDepth: s.compDepth, fluid: s.fluid, song: s.song, soundFont: s.soundFont, storyboard: s.storyboard,
      paint: paint && paintUsed && (paint.settle(), true) ? { w: paint.w, h: paint.h, layers: paint.layers.map((l) => ({ name: l.name, visible: l.visible, opacity: l.opacity, blend: l.blend, png: l.canvas.toDataURL('image/png') })) } : undefined,
    };
  },
  (p) => {
    const v5: Record<string, unknown> = {}, v6: Record<string, unknown> = {};
    for (const k of ['level', 'shaderGraph', 'physics', 'studio3d', 'sfxPatches'] as const) if (p[k]) v5[k] = p[k];
    for (const k of ['compGraph', 'compEnabled', 'compPlate', 'compDepth', 'fluid', 'song', 'soundFont', 'storyboard', 'model3d'] as const) if (p[k] !== undefined) v6[k] = p[k];
    if (p.sfxPatches?.length) v5.activeSfxId = p.sfxPatches[0].id;
    useV5Store.setState(v5); useV6Store.setState({ ...v6, songUndo: [], songRedo: [] });
    if (p.scene) useStudioStore.setState({ sceneProject: p.scene, sceneTime: 0, scenePlaying: false, selectedTrackId: null });
    if (p.paint) void restorePaint(p.paint);
    if (p.openWorkspace) useStudioStore.setState({ workspace: p.openWorkspace as WorkspaceMode });
  },
);
