/** Côté interface de la file de rendu : description des tâches et envoi au processus principal. */
import { useStudioStore } from '../store/useStudioStore';
import { useOmegaStore } from '../store/useOmegaStore';
import { projectJson } from './projectIO';
export type RenderKind = 'anim' | 'scene' | 'sheet' | 'look';
export type RenderFmt = 'mp4' | 'webm' | 'mov' | 'gif' | 'webp' | 'png-seq' | 'png';
export interface RenderJob { id: string; name: string; kind: RenderKind; params: Record<string, any>; fmt: RenderFmt; fps: number; w: number; h: number; total: number; done: number; status: 'wait' | 'run' | 'encode' | 'pause' | 'ok' | 'error'; attempts: number; error: string; output: string; ms: number; bytes?: number; eta: number | null; at: number }
export interface QueueState { jobs: RenderJob[]; workers: number; active: number }
export const KIND_LABEL: Record<RenderKind, string> = { anim: 'Animation', scene: 'Scène cinéma', sheet: 'Planche et atlas JSON', look: 'Animation avec filtre pellicule' };
/** Image affichée à l'instant t selon les durées réelles de chaque image. */
export function frameAt(ms: number[], t: number): number { const total = ms.reduce((a, b) => a + b, 0); let x = ((t * 1000) % total + total) % total; for (let i = 0; i < ms.length; i++) { if (x < ms[i] - 1e-6) return i; x -= ms[i]; } return ms.length - 1; }
export const framesFor = (ms: number[], fps: number) => Math.max(1, Math.round((ms.reduce((a, b) => a + b, 0) / 1000) * fps));
export interface Request { kind: RenderKind; fmt: RenderFmt; height: number; fps?: number; output: string; name?: string; params?: Record<string, any>; paused?: boolean; seconds?: number }
export function planJob(q: Request) {
  const s = useStudioStore.getState(), sc = s.sceneProject, src = q.kind === 'scene' ? { w: sc.width, h: sc.height } : { w: s.width, h: s.height }, ms = s.frames.map((f) => f.durationMs || 1000 / s.fps), even = (v: number) => Math.max(2, Math.round(v / 2) * 2), k = q.kind === 'sheet' ? 1 : (q.height || src.h) / src.h, fps = q.fps || (q.kind === 'scene' ? sc.fps : s.fps), total = q.kind === 'sheet' ? 1 : q.kind === 'scene' ? Math.max(1, Math.round((q.seconds || sc.duration) * fps)) : q.seconds ? Math.max(1, Math.round(q.seconds * fps)) : framesFor(ms, fps);
  return { name: q.name || `${s.projectName}, ${KIND_LABEL[q.kind].toLowerCase()}`, kind: q.kind, fmt: q.kind === 'sheet' ? ('png' as const) : q.fmt, fps, w: even(src.w * k), h: even(src.h * k), total, output: q.output, params: { ...(q.kind === 'look' ? { look: useOmegaStore.getState().look } : {}), ...q.params }, paused: q.paused,
    audio: q.kind === 'scene' ? (sc.audioTracks || []).filter((a) => !a.muted).map((a) => ({ filePath: a.filePath, base64: a.dataUrl?.includes(',') ? a.dataUrl.split(',')[1] : undefined, ext: /\.mp3$/i.test(a.name) ? '.mp3' : /\.ogg$/i.test(a.name) ? '.ogg' : '.wav', startSec: a.startSec, trimStartSec: a.trimStartSec, trimEndSec: a.trimEndSec, volume: a.volume, fadeInSec: a.fadeInSec, fadeOutSec: a.fadeOutSec })) : [] };
}
/** Le projet est photographié au moment de l'ajout : continuer à dessiner ne change pas le rendu. */
export async function enqueue(q: Request): Promise<string> { if (!window.kromaAPI) throw new Error('La file de rendu demande l’application de bureau'); const r = await window.kromaAPI.rqAdd({ ...planJob(q), project: projectJson() }); if (!r.ok) throw new Error(r.error); return r.id!; }
