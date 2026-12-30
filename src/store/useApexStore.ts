import { create } from 'zustand';
import { defaults, MeshRig, ParamValues } from '../engine/meshDeform';
import type { StateMachine } from '../engine/stateMachine';
import { DEFAULT_CAM, Stage25D } from '../engine/grease25d';
import { ForgeGraph, forgePreset } from '../engine/proceduralForge';
import { defaultGuides, GuideSettings, StabSettings } from '../engine/perspectiveTools';
import { CelLight, DEFAULT_CEL } from '../engine/autoColor';
import type { AudioAnalysis, AudioLink } from '../engine/audioReactive';
import { defaultKinetic, KineticText } from '../engine/kinetic';
import { bindApex } from '../engine/v6/projectV6';
import { lerp } from '../engine/img';
import type { WorkspaceMode } from '../types/studio';

export interface RefItem { id: string; src: string; x: number; y: number; w: number; h: number; rot: number; gray: boolean; flip: boolean; opacity: number }
export interface MeshKey { t: number; v: number }
export interface MeshDoc { rig: MeshRig; image: string; duration: number; keys: Record<string, MeshKey[]>; warpKeys: Record<string, { t: number; offsets: number[] }[]> }
export interface ApexPayload { mesh?: MeshDoc | null; machine?: StateMachine | null; stage?: Stage25D; forge?: ForgeGraph; forgeSeed?: number; guides?: GuideSettings; stab?: StabSettings; cel?: CelLight; links?: AudioLink[]; refs?: RefItem[]; kinetic?: KineticText }
interface ApexState extends Required<Omit<ApexPayload, never>> {
  meshValues: ParamValues; meshTime: number; machineInPlaytest: boolean; analysis: AudioAnalysis | null; analysisName: string; audioBuffer: AudioBuffer | null;
  set: (p: Partial<ApexState>) => void;
}
export const emptyStage = (): Stage25D => ({ planes: [], cam: structuredClone(DEFAULT_CAM), keys: [], duration: 4, fps: 24, bg: ['#31333b', '#8c7f78'] });
export const useApexStore = create<ApexState>((set) => ({
  mesh: null, machine: null, stage: emptyStage(), forge: forgePreset('sword', 64), forgeSeed: 1, guides: defaultGuides(), stab: { mode: 'off', amount: 40, catchUp: true }, cel: { ...DEFAULT_CEL }, links: [], refs: [], kinetic: defaultKinetic(),
  meshValues: {}, meshTime: 0, machineInPlaytest: false, analysis: null, analysisName: '', audioBuffer: null,
  set: (p) => set(p),
}));
const smooth = (t: number) => t * t * (3 - 2 * t);
export function keyAt(k: MeshKey[] | undefined, t: number): number | undefined { if (!k?.length) return undefined; if (t <= k[0].t) return k[0].v; for (let i = 1; i < k.length; i++) if (t <= k[i].t) return lerp(k[i - 1].v, k[i].v, smooth((t - k[i - 1].t) / Math.max(1e-6, k[i].t - k[i - 1].t))); return k[k.length - 1].v; }
/** Valeurs des paramètres et cages de déformation à l'instant t. */
export function meshAt(d: MeshDoc, t: number, live: ParamValues = {}): { rig: MeshRig; values: ParamValues } {
  const values = { ...defaults(d.rig), ...live }; for (const p of d.rig.params) { const v = keyAt(d.keys[p.id], t); if (v !== undefined) values[p.id] = v; }
  const warps = d.rig.warps.map((w) => { const k = d.warpKeys[w.id]; if (!k?.length) return w; const i = k.findIndex((q) => q.t >= t); if (i === 0 || (i < 0 && k.length === 1)) return { ...w, offsets: k[0].offsets }; if (i < 0) return { ...w, offsets: k[k.length - 1].offsets }; const a = k[i - 1], b = k[i], u = smooth((t - a.t) / Math.max(1e-6, b.t - a.t)); return { ...w, offsets: a.offsets.map((v, j) => lerp(v, b.offsets[j], u)) }; }); return { rig: { ...d.rig, warps }, values };
}
export const withKey = <T extends { t: number }>(l: T[] | undefined, k: T): T[] => [...(l || []).filter((q) => Math.abs(q.t - k.t) > 0.01), k].sort((a, b) => a.t - b.t);
const KEYS = ['mesh', 'machine', 'stage', 'forge', 'forgeSeed', 'guides', 'stab', 'cel', 'links', 'refs', 'kinetic'] as const;
bindApex(() => { const s = useApexStore.getState(); return Object.fromEntries(KEYS.map((k) => [k, s[k]])) as ApexPayload; }, (p) => { const o: Record<string, unknown> = { mesh: null, machine: null, stage: emptyStage(), links: [], refs: [], meshValues: {}, meshTime: 0, machineInPlaytest: false }; for (const k of KEYS) if (p[k] !== undefined) o[k] = p[k]; useApexStore.setState(o); });

// ── Dispositions des espaces de travail : propres à l'ordinateur, pas au projet ──
export type GroupId = 'pixel' | 'rig' | 'cinema' | 'vfx' | 'three' | 'world' | 'audio' | 'story' | 'studio';
export interface Pane { main: WorkspaceMode; side: WorkspaceMode | null; ratio: number }
export interface SavedLayout { name: string; group: GroupId; pane: Pane }
interface LayoutState { group: GroupId; panes: Partial<Record<GroupId, Pane>>; saved: SavedLayout[]; detached: WorkspaceMode[]; setLayout: (p: Partial<Pick<LayoutState, 'group' | 'panes' | 'saved' | 'detached'>>) => void }
const stored = (): Partial<LayoutState> => { try { return JSON.parse(localStorage.getItem('kroma-espaces') || '{}'); } catch { return {}; } };
export const useLayoutStore = create<LayoutState>((set, get) => ({ group: 'pixel', panes: {}, saved: [], ...(typeof localStorage === 'undefined' ? {} : stored()), detached: [], setLayout: (p) => { set(p); const { group, panes, saved } = get(); localStorage.setItem('kroma-espaces', JSON.stringify({ group, panes, saved })); } }));
