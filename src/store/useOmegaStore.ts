import { create } from 'zustand';
import { bindOmega } from '../engine/v6/projectV6';
import { packVox, unpackVox, VoxelModel, voxelPreset } from '../engine/voxelStudio';
import { LowModel, lowCharacter } from '../engine/lowPoly';
import { b64 } from '../engine/meshExport';
import { mkImg } from '../engine/img';
import type { SandPack } from '../engine/fallingSand';
import type { Blueprint, GameVar } from '../engine/gameBlueprints';
import type { GameLevel, GameSprite } from '../engine/gameRuntime';
import { Dialogue, starterDialogue } from '../engine/dialogue';
import type { BackdropKind } from '../engine/gameFx';
import type { VoiceSpec } from '../engine/dialogueTts';
import { Look, LOOK0 } from '../engine/filmLook';
import { starterUi, UiDoc } from '../engine/uiDesigner';
import { CutDoc, emptyCut } from '../engine/videoEdit';
import { defaultWeather, WeatherDoc } from '../engine/weatherSystem';

/** Documents des modules OMEGA. Tout ce qui est ici s'enregistre dans le .k2d ; `used` évite d'alourdir un projet qui ne s'en sert pas. */
export interface SandDoc { pack: SandPack | null; wind: number; speed: number; frames: number; every: number; fps: number }
export interface GameSettings { backdrop?: BackdropKind | ''; name: string; levels: GameLevel[]; active: string; start: string; vars: GameVar[]; blueprints: Blueprint[]; sprites: Record<string, GameSprite>; cast: Record<string, string>; portraits: Record<string, string>; voices: Record<string, VoiceSpec>; rules: boolean; destructible: boolean; cell: number; cape: string; titleScreen: boolean; music: boolean; shader: boolean; hud: boolean; follow: boolean; machine: boolean }
export interface OmegaDocs { voxel: VoxelModel; low: LowModel; sand: SandDoc; game: GameSettings; dialogues: Dialogue[]; ui: UiDoc; weather: WeatherDoc; look: Look; cut: CutDoc; colors: string[] }
interface OmegaState extends OmegaDocs { rev: Record<string, number>; used: Record<string, boolean>; set: (p: Partial<OmegaDocs>) => void; touch: (k: keyof OmegaDocs) => void }
const fresh = (): OmegaDocs => ({ voxel: voxelPreset('hero', 1), low: lowCharacter(), sand: { pack: null, wind: 0, speed: 2, frames: 48, every: 2, fps: 24 }, game: { backdrop: '', name: '', levels: [], active: 'n1', start: '', vars: [], blueprints: [], sprites: {}, cast: {}, portraits: {}, voices: {}, rules: true, destructible: false, cell: 4, cape: '', titleScreen: false, music: false, shader: false, hud: true, follow: true, machine: true }, dialogues: [starterDialogue()], ui: starterUi(), weather: defaultWeather(), look: LOOK0, cut: emptyCut(), colors: [] });
export const useOmegaStore = create<OmegaState>((set) => ({
  ...fresh(), rev: {}, used: {},
  set: (p) => set((s) => ({ ...p, rev: { ...s.rev, ...Object.fromEntries(Object.keys(p).map((k) => [k, (s.rev[k] || 0) + 1])) }, used: { ...s.used, ...Object.fromEntries(Object.keys(p).map((k) => [k, true])) } })),
  touch: (k) => set((s) => ({ rev: { ...s.rev, [k]: (s.rev[k] || 0) + 1 }, used: { ...s.used, [k]: true } })),
}));
const packImg = (t: { width: number; height: number; data: Uint8ClampedArray }) => ({ w: t.width, h: t.height, rgba: b64(new Uint8Array(t.data.buffer, t.data.byteOffset, t.data.byteLength)) });
const unpackImg = (p: { w: number; h: number; rgba: string }) => mkImg(p.w, p.h, Uint8ClampedArray.from(atob(p.rgba), (c) => c.charCodeAt(0)));
/** Documents qui ne sont pas du JSON tel quel. */
const CODEC: Partial<Record<keyof OmegaDocs, { pack: (v: any) => unknown; unpack: (v: any) => unknown }>> = { voxel: { pack: packVox, unpack: unpackVox }, low: { pack: (m: LowModel) => ({ ...m, tex: packImg(m.tex) }), unpack: (m) => ({ ...m, tex: unpackImg(m.tex) }) } };
bindOmega(() => { const s = useOmegaStore.getState(), o: Record<string, unknown> = {}; for (const k of Object.keys(s.used) as (keyof OmegaDocs)[]) o[k] = CODEC[k] ? CODEC[k]!.pack(s[k]) : s[k]; return Object.keys(o).length ? o : undefined; },
  (p) => { const d = fresh() as unknown as Record<string, unknown>; for (const k of Object.keys(d) as (keyof OmegaDocs)[]) if (p[k] !== undefined) d[k] = CODEC[k] ? CODEC[k]!.unpack(p[k]) : p[k]; const s = useOmegaStore.getState(); useOmegaStore.setState({ ...(d as unknown as OmegaDocs), used: Object.fromEntries(Object.keys(p).map((k) => [k, true])), rev: Object.fromEntries(Object.keys(d).map((k) => [k, (s.rev[k] || 0) + 1])) }); });
