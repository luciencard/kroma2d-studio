/** Voix dans l'application : prononciation par eSpeak NG, onde par le moteur IA local. */
import { aiRun } from './v6/ai';
import { Emotion } from './dialogue';
import { Speech, synthesize, TtsHost, VoiceSpec, wav16 } from './dialogueTts';
import { b64 } from './meshExport';
import { useStudioStore } from '../store/useStudioStore';
import { useApexStore } from '../store/useApexStore';
import { extractPeaksFromSamples } from './audioEngine';
export const ttsHost: TtsHost = { async phonemes(voice, texts) { const api = window.kromaAPI; if (!api) throw new Error('Les voix neuronales demandent l’application de bureau'); const r = await api.ttsPhonemes({ voice, texts }); if (!r.ok) throw new Error(r.error); return r.out!; }, speak: (a) => aiRun('speak', a) };
export const say = (text: string, v: VoiceSpec, mood: Emotion): Promise<Speech> => synthesize(text, v, mood, ttsHost);
export const speechUrl = (s: Speech) => `data:audio/wav;base64,${b64(wav16(s.audio, s.sampleRate))}`;
/** Pose la réplique sur la piste Voix du montage, à la suite des autres. */
export function toVoiceTrack(name: string, s: Speech, start?: number): number { const st = useStudioStore.getState(), T = (st.sceneProject.audioTracks || []).filter((t) => t.category === 'voice'), at = start ?? T.reduce((a, t) => Math.max(a, t.startSec + t.durationSec), 0); st.addAudioTrack({ name, category: 'voice', dataUrl: speechUrl(s), durationSec: s.duration, startSec: at, trimStartSec: 0, trimEndSec: 0, volume: 1, fadeInSec: 0, fadeOutSec: 0, muted: false, waveformPeaks: extractPeaksFromSamples(s.audio, 200) }); return at; }
/** Écrit les bouches sur le paramètre « mouth » du maillage 2.5D, en gardant les clés hors de la réplique. */
export function lipSyncMesh(s: Speech, at = 0): string { const a = useApexStore.getState(), m = a.mesh; if (!m) throw new Error('Aucun personnage dans Maillage 2.5D'); const p = m.rig.params.find((q) => q.id === 'mouth') || m.rig.params.find((q) => /bouche|mouth/i.test(q.name)); if (!p) throw new Error('Ce personnage n’a pas de paramètre de bouche'); const old = (m.keys[p.id] || []).filter((k) => k.t < at - 0.02 || k.t > at + s.duration + 0.02), keys = [...old, ...s.cues.map((c) => ({ t: at + c.t, v: p.min + (p.max - p.min) * c.open }))].sort((x, y) => x.t - y.t); useApexStore.setState({ mesh: { ...m, duration: Math.max(m.duration, at + s.duration), keys: { ...m.keys, [p.id]: keys as (typeof m.keys)[string] } } }); return p.name; }
