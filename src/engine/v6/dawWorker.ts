import { DawSong, renderSong, Stereo } from './daw';
import { openSoundFont, SoundFont } from './soundfont';

const w = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent) => void) | null };
let seq = 0;
const reads = new Map<number, (b: Uint8Array) => void>(), fonts = new Map<string, Promise<SoundFont>>();
const font = (id: string, size: number) => {
  let p = fonts.get(id);
  if (!p) { p = openSoundFont({ size, read: (a: number, b: number) => new Promise<Uint8Array>((r) => { const k = ++seq; reads.set(k, r); w.postMessage({ read: k, font: id, a, b }); }) }); fonts.set(id, p); p.catch(() => fonts.delete(id)); }
  return p;
};
w.onmessage = async ({ data: m }) => {
  if (m.bytes) { reads.get(m.read)?.(m.bytes); reads.delete(m.read); return; }
  try {
    const sf = m.font ? await font(m.font, m.size) : null;
    if (m.kind === 'presets') { w.postMessage({ id: m.id, result: sf!.presets.map((p) => ({ name: p.name, bank: p.bank, program: p.program })) }); return; }
    const r = await renderSong(m.song as DawSong, sf, m.ir as Stereo | null, { onProgress: (a, b) => w.postMessage({ id: m.id, progress: a / b }) });
    const t = [r.mix, ...r.stems.map((s) => s.audio)].flatMap((s) => [s.L.buffer, s.R.buffer]);
    w.postMessage({ id: m.id, result: r }, t as Transferable[]);
  } catch (e) { w.postMessage({ id: m.id, error: String((e as Error).message || e) }); }
};
