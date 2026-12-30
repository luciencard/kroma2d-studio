import type { SceneProject } from '../../types/studio';
import type { LevelProject, PhysicsWorldConfig, SfxPatch, ShaderGraphState, Studio3DSettings } from '../../types/v5';
import type { CompGraph } from './compositor';
import type { DawSong } from './daw';
import type { FluidSettings } from './fluid';
import type { Storyboard } from './storyboard';

/** Tout ce que le .k2d v6 enregistre en plus des sprites : scène, niveau, shader, 3D, musique, storyboard… */
export interface V6Payload {
  scene?: SceneProject; level?: LevelProject; shaderGraph?: ShaderGraphState; physics?: PhysicsWorldConfig; studio3d?: Studio3DSettings; sfxPatches?: SfxPatch[];
  model3d?: { name: string; vault?: string } | null;
  compGraph?: CompGraph; compEnabled?: boolean; compPlate?: string | null; compDepth?: string | null;
  fluid?: FluidSettings; song?: DawSong; soundFont?: string; storyboard?: Storyboard;
  paint?: { w: number; h: number; layers: { name: string; visible: boolean; opacity: number; blend: string; png: string }[] };
  openWorkspace?: string;
  apex?: import('../../store/useApexStore').ApexPayload;
  omega?: Record<string, unknown>;
  git?: import('../visualGit').GitRepo;
}
// Branché par useV6Store au démarrage : évite un import circulaire entre stores et sérialisation.
let collect: () => V6Payload | undefined = () => undefined, apply: (p: V6Payload) => void = () => {};
export const bindV6 = (c: typeof collect, a: typeof apply) => { collect = c; apply = a; };
type Apex = NonNullable<V6Payload['apex']>;
let collectApex: () => Apex | undefined = () => undefined, applyApex: (p: Apex) => void = () => {};
export const bindApex = (c: typeof collectApex, a: typeof applyApex) => { collectApex = c; applyApex = a; };
let collectOmega: () => Record<string, unknown> | undefined = () => undefined, applyOmega: (p: Record<string, unknown>) => void = () => {};
export const bindOmega = (c: typeof collectOmega, a: typeof applyOmega) => { collectOmega = c; applyOmega = a; };
let collectGit: () => V6Payload['git'] = () => undefined, applyGit: (p: V6Payload['git']) => void = () => {};
export const bindGit = (c: typeof collectGit, a: typeof applyGit) => { collectGit = c; applyGit = a; };
export const collectV6 = (): V6Payload | undefined => { const v = collect(), apex = collectApex(), omega = collectOmega(), git = collectGit(); return v || apex || omega || git ? { ...v, apex, omega, git } : undefined; };
export const applyV6 = (p: V6Payload) => { apply(p); applyApex(p.apex || {}); applyOmega(p.omega || {}); applyGit(p.git); };
