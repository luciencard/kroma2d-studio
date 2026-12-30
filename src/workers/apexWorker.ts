/** Calculs longs hors du fil d'interface : colorisation, ombrage, suivi, analyse audio. */
import { celShade, CelLight, ColorOptions, propagateColors } from '../engine/autoColor';
import { trackPlanar, trackPoint } from '../engine/motionTracker';
import { analyzeAudio } from '../engine/audioReactive';
import type { Img } from '../engine/img';
const api = {
  propagate: (a: { lines: Img[]; ref: number; reference: Img; o: ColorOptions }) => propagateColors(a.lines, a.ref, a.reference, a.o),
  cel: (a: { frames: Img[]; light: CelLight }, p: (v: number) => void) => a.frames.map((f, i) => { const r = celShade(f, a.light); p((i + 1) / a.frames.length); return r; }),
  point: (a: { frames: Img[]; start: number; x: number; y: number; win: number }, p: (v: number) => void) => trackPoint(a.frames, a.start, a.x, a.y, a.win, p),
  planar: (a: { frames: Img[]; start: number; quad: [number, number][] }, p: (v: number) => void) => trackPlanar(a.frames, a.start, a.quad, p),
  audio: (a: { mono: Float32Array; sr: number; fps: number }) => analyzeAudio(a.mono, a.sr, a.fps),
};
export type ApexJobs = { [K in keyof typeof api]: { args: Parameters<(typeof api)[K]>[0]; out: ReturnType<(typeof api)[K]> } };
self.onmessage = ({ data }: MessageEvent<{ id: number; fn: keyof typeof api; args: never }>) => { try { const out = api[data.fn](data.args, (v: number) => self.postMessage({ id: data.id, progress: v })); self.postMessage({ id: data.id, out }); } catch (e) { self.postMessage({ id: data.id, error: (e as Error).message }); } };
