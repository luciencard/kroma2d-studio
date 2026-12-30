/** Passerelle entre le projet et la machine à états : animations disponibles, entrées du jeu, exports. */
import { useStudioStore } from '../store/useStudioStore';
import { useApexStore } from '../store/useApexStore';
import type { PlayerControllerState } from './levelPlaytest';
import { createStateMachine, SmClip, SmRuntime, StateMachine } from './stateMachine';
export function projectClips(): Record<string, SmClip> {
  const s = useStudioStore.getState(), o: Record<string, SmClip> = {}, add = (n: string, a: number, b: number) => { const f = Array.from({ length: b - a + 1 }, (_, i) => a + i); o[n] = { duration: f.length / s.fps, fps: s.fps, frames: f }; };
  s.tags.forEach((t) => add(t.name, Math.max(0, t.from), Math.min(s.frames.length - 1, t.to))); if (!s.tags.length) add('Tout', 0, s.frames.length - 1); const m = useApexStore.getState().mesh; if (m && Object.keys(m.keys).length) o['Maillage'] = { duration: m.duration, channels: Object.fromEntries(Object.entries(m.keys).map(([k, v]) => [`param:${k}`, v.map((q) => ({ ...q }))])) }; return o;
}
/** Valeurs envoyées par le personnage du niveau, si la machine possède ces entrées. */
export function feedMachine(rt: SmRuntime, m: StateMachine, p: PlayerControllerState, attacked: boolean) { const has = (n: string) => m.inputs.find((i) => i.name === n); if (has('vitesse')) rt.set('vitesse', Math.abs(p.vx)); if (has('vitesseY')) rt.set('vitesseY', p.vy); if (has('ausol')) rt.set('ausol', p.grounded); if (attacked && has('attaque')?.type === 'trigger') rt.fire('attaque'); }
let cached: { m: StateMachine; rt: SmRuntime } | null = null;
export function sharedRuntime(): { m: StateMachine; rt: SmRuntime } | null { const m = useApexStore.getState().machine; if (!m) { cached = null; return null; } if (cached?.m !== m) { try { cached = { m, rt: createStateMachine(m) }; } catch { cached = null; } } return cached; }
