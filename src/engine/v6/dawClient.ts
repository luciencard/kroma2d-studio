import DawWorker from './dawWorker?worker&inline';
import { decodeWav, DawSong, DawTrack, makeTrack, Stereo } from './daw';
import { rangeReader, vaultBytes } from './vault';

export const SOUNDFONTS = [{ id: 'audio-vault/soundfonts/MuseScore_General.sf2', name: 'MuseScore General (HD, 215 Mo)' }, { id: 'audio-vault/soundfonts/GeneralUser-GS.sf2', name: 'GeneralUser GS (léger, 32 Mo)' }];
export interface SongRender { mix: Stereo; stems: { name: string; audio: Stereo }[]; peakDb: number }
let worker: Worker | null = null, seq = 0;
const jobs = new Map<number, { ok: (v: any) => void; no: (e: Error) => void; prog?: (p: number) => void }>(), readers = new Map<string, ReturnType<typeof rangeReader>>(), irs = new Map<string, Promise<Stereo>>();
const reader = (id: string) => { let r = readers.get(id); if (!r) { r = rangeReader(id).catch(async (e) => { const o = SOUNDFONTS.find((f) => f.id !== id); if (!o) throw e; return rangeReader(o.id); }); readers.set(id, r); r.catch(() => readers.delete(id)); } return r; };
function get() {
  if (worker) return worker;
  worker = new DawWorker();
  worker.onmessage = async ({ data: m }) => {
    if (m.read) { const b = await (await reader(m.font)).read(m.a, m.b); worker!.postMessage({ read: m.read, bytes: b }); return; }
    const j = jobs.get(m.id); if (!j) return;
    if (m.progress !== undefined) { j.prog?.(m.progress); return; }
    jobs.delete(m.id); if (m.error) j.no(new Error(m.error)); else j.ok(m.result);
  };
  worker.onerror = (e) => { for (const j of jobs.values()) j.no(new Error(e.message)); jobs.clear(); worker = null; };
  return worker;
}
const call = <T,>(m: object, prog?: (p: number) => void) => new Promise<T>((ok, no) => { const id = ++seq; jobs.set(id, { ok, no, prog }); get().postMessage({ id, ...m }); });
export const loadIr = (rel: string) => { let p = irs.get(rel); if (!p) { p = vaultBytes(rel).then((b) => decodeWav(b).audio); irs.set(rel, p); p.catch(() => irs.delete(rel)); } return p; };
export const IR_DIR = 'audio-vault/impulse-responses';

export async function listPresets(font: string): Promise<{ name: string; bank: number; program: number }[]> { return call({ kind: 'presets', font, size: (await reader(font)).size }); }
export async function renderSongAsync(song: DawSong, font: string, prog?: (p: number) => void): Promise<SongRender> {
  const sf = song.tracks.some((t) => t.engine === 'sf2'), wet = song.tracks.some((t) => t.fx.reverbMix > 0) && song.reverbIr;
  return call({ kind: 'song', song, font: sf ? font : null, size: sf ? (await reader(font)).size : 0, ir: wet ? await loadIr(`${IR_DIR}/${song.reverbIr}.wav`) : null }, prog);
}
let ctx: AudioContext | null = null;
export const audioCtx = () => { ctx ??= new AudioContext({ sampleRate: 48000 }); void ctx.resume(); return ctx; };
export function toBuffer(a: Stereo): AudioBuffer { const b = audioCtx().createBuffer(2, a.L.length, 48000); b.copyToChannel(a.L as Float32Array<ArrayBuffer>, 0); b.copyToChannel(a.R as Float32Array<ArrayBuffer>, 1); return b; }
/** Écoute d'une note avec le vrai moteur de la piste (sans réverbe, pour la réactivité). */
export async function previewNote(t: DawTrack, key: number, font: string) {
  const song: DawSong = { name: '', bpm: 120, beatsPerBar: 4, bars: 1, reverbIr: '', tracks: [makeTrack({ ...t, muted: false, solo: false, notes: [{ id: 'p', start: 0, dur: 0.7, key, vel: 100 }], fx: { ...t.fx, reverbMix: 0, delayMix: 0 } })] };
  const r = await renderSongAsync(song, font), s = audioCtx().createBufferSource(); s.buffer = toBuffer(r.mix); s.connect(audioCtx().destination); s.start();
}
