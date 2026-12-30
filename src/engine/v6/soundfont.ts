/**
 * Lecteur SoundFont 2 (.sf2) natif, à lecture partielle : seuls l'index (pdta) puis les échantillons
 * réellement joués sont lus, jamais les 200+ Mo du fichier.
 */
export interface RangeReader {
  size: number;
  read: (offset: number, length: number) => Promise<Uint8Array>;
}

export interface SfSample { name: string; start: number; end: number; loopStart: number; loopEnd: number; rate: number; key: number; correction: number; type: number }
type Gens = Record<number, number>;
interface Zone { keyLo: number; keyHi: number; velLo: number; velHi: number; gens: Gens; ref: number }
export interface SfPreset { name: string; bank: number; program: number; zones: Zone[] }

export interface VoiceRegion {
  sample: SfSample; rootKey: number; tuneCents: number; scaleTuning: number; attenuationDb: number; pan: number;
  loop: boolean; start: number; end: number; loopStart: number; loopEnd: number;
  delay: number; attack: number; hold: number; decay: number; sustainDb: number; release: number;
  filterHz: number; filterQDb: number;
}

const G = { startOfs: 0, endOfs: 1, loopStartOfs: 2, loopEndOfs: 3, startCoarse: 4, filterFc: 8, filterQ: 9, endCoarse: 12, pan: 17, delay: 33, attack: 34, hold: 35, decay: 36, sustain: 37, release: 38, instrument: 41, keyRange: 43, velRange: 44, loopStartCoarse: 45, attenuation: 48, loopEndCoarse: 50, coarseTune: 51, fineTune: 52, sampleId: 53, sampleModes: 54, scaleTuning: 56, rootKey: 58 };
const DEFAULTS: Gens = { [G.filterFc]: 13500, [G.delay]: -12000, [G.attack]: -12000, [G.hold]: -12000, [G.decay]: -12000, [G.release]: -12000, [G.scaleTuning]: 100, [G.rootKey]: -1 };
// Ces générateurs n'existent qu'au niveau instrument (spec SF2 §8.1.3)
const INSTRUMENT_ONLY = new Set([G.startOfs, G.endOfs, G.loopStartOfs, G.loopEndOfs, G.startCoarse, G.endCoarse, G.loopStartCoarse, G.loopEndCoarse, G.sampleModes, G.rootKey, G.keyRange, G.velRange, G.sampleId, G.instrument]);

const str = (d: DataView, o: number, n: number) => {
  let s = '';
  for (let i = 0; i < n; i++) { const c = d.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); }
  return s.trim();
};
const tc = (v: number) => (v <= -12000 ? 0 : Math.pow(2, v / 1200));

export class SoundFont {
  private cache = new Map<number, Float32Array>();
  constructor(private reader: RangeReader, private smplOffset: number, public presets: SfPreset[], private instruments: { name: string; zones: Zone[] }[], public samples: SfSample[]) {}

  findPreset(bank: number, program: number): SfPreset {
    const p = this.presets.find((x) => x.bank === bank && x.program === program)
      || this.presets.find((x) => x.bank === (bank === 128 ? 128 : 0) && x.program === (bank === 128 ? 0 : program))
      || this.presets[0];
    if (!p) throw new Error('SoundFont sans preset');
    return p;
  }

  regions(preset: SfPreset, key: number, vel: number): VoiceRegion[] {
    const out: VoiceRegion[] = [];
    const hit = (z: Zone) => key >= z.keyLo && key <= z.keyHi && vel >= z.velLo && vel <= z.velHi;
    for (const pz of preset.zones) {
      if (!hit(pz)) continue;
      for (const iz of this.instruments[pz.ref]?.zones || []) {
        if (!hit(iz)) continue;
        const s = this.samples[iz.ref];
        if (!s || s.type & 0x8000) continue;
        const g = (id: number) => (iz.gens[id] ?? DEFAULTS[id] ?? 0) + (INSTRUMENT_ONLY.has(id) ? 0 : pz.gens[id] ?? 0);
        const mode = g(G.sampleModes) & 3;
        const start = s.start + g(G.startOfs) + g(G.startCoarse) * 32768;
        out.push({
          sample: s,
          rootKey: g(G.rootKey) >= 0 ? g(G.rootKey) : s.key > 127 ? 60 : s.key,
          tuneCents: g(G.coarseTune) * 100 + g(G.fineTune) + s.correction,
          scaleTuning: g(G.scaleTuning),
          attenuationDb: Math.max(0, g(G.attenuation) * 0.04), // convention EMU suivie par FluidSynth
          pan: Math.max(-500, Math.min(500, g(G.pan))) / 500,
          loop: mode === 1 || mode === 3,
          start, end: s.end + g(G.endOfs) + g(G.endCoarse) * 32768,
          loopStart: s.loopStart + g(G.loopStartOfs) + g(G.loopStartCoarse) * 32768,
          loopEnd: s.loopEnd + g(G.loopEndOfs) + g(G.loopEndCoarse) * 32768,
          delay: tc(g(G.delay)), attack: tc(g(G.attack)), hold: tc(g(G.hold)), decay: tc(g(G.decay)),
          sustainDb: Math.max(0, Math.min(1440, g(G.sustain))) / 10, release: Math.max(0.01, tc(g(G.release))),
          filterHz: 8.176 * Math.pow(2, g(G.filterFc) / 1200), filterQDb: Math.max(0, g(G.filterQ) / 10),
        });
      }
    }
    return out;
  }

  /** Échantillon mono complet [start,end) en Float32, lu à la demande et mis en cache. */
  async sampleData(r: VoiceRegion): Promise<Float32Array> {
    const s = r.sample;
    const hit = this.cache.get(s.start);
    if (hit) return hit;
    const n = Math.max(0, s.end - s.start);
    const raw = await this.reader.read(this.smplOffset + s.start * 2, n * 2);
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = dv.getInt16(i * 2, true) / 32768;
    this.cache.set(s.start, f);
    return f;
  }
}

export async function openSoundFont(reader: RangeReader): Promise<SoundFont> {
  const view = async (o: number, n: number) => { const b = await reader.read(o, n); return new DataView(b.buffer, b.byteOffset, b.byteLength); };
  const head = await view(0, 12);
  if (str(head, 0, 4) !== 'RIFF' || str(head, 8, 4) !== 'sfbk') throw new Error('Fichier SoundFont 2 invalide');
  let smplOffset = 0;
  let pdta: DataView | null = null;
  for (let o = 12; o + 12 <= reader.size;) {
    const h = await view(o, 12);
    const size = h.getUint32(4, true);
    const type = str(h, 8, 4);
    if (type === 'sdta') {
      for (let q = o + 12; q + 8 <= o + 8 + size;) {
        const c = await view(q, 8);
        if (str(c, 0, 4) === 'smpl') { smplOffset = q + 8; break; }
        q += 8 + c.getUint32(4, true) + (c.getUint32(4, true) & 1);
      }
    } else if (type === 'pdta') pdta = await view(o + 12, size - 4);
    o += 8 + size + (size & 1);
  }
  if (!pdta || !smplOffset) throw new Error('SoundFont incomplète (smpl/pdta manquant)');

  const ch: Record<string, DataView> = {};
  for (let o = 0; o + 8 <= pdta.byteLength;) {
    const n = pdta.getUint32(o + 4, true);
    ch[str(pdta, o, 4)] = new DataView(pdta.buffer, pdta.byteOffset + o + 8, n);
    o += 8 + n + (n & 1);
  }

  const zones = (bag: DataView, gen: DataView, from: number, to: number, refGen: number): Zone[] => {
    let global: Gens = {};
    const list: Zone[] = [];
    for (let b = from; b < to; b++) {
      const g0 = bag.getUint16(b * 4, true), g1 = bag.getUint16((b + 1) * 4, true);
      const gens: Gens = { ...global };
      let ref = -1;
      for (let g = g0; g < g1; g++) {
        const id = gen.getUint16(g * 4, true);
        if (id === refGen) ref = gen.getUint16(g * 4 + 2, true);
        else gens[id] = id === G.keyRange || id === G.velRange ? gen.getUint16(g * 4 + 2, true) : gen.getInt16(g * 4 + 2, true);
      }
      if (ref < 0) { if (b === from) global = gens; continue; }
      const kr = gens[G.keyRange] ?? 0x7f00, vr = gens[G.velRange] ?? 0x7f00;
      list.push({ keyLo: kr & 255, keyHi: kr >> 8, velLo: vr & 255, velHi: vr >> 8, gens, ref });
    }
    return list;
  };

  const presets: SfPreset[] = [];
  for (let i = 0; i < ch.phdr.byteLength / 38 - 1; i++) {
    const o = i * 38;
    presets.push({ name: str(ch.phdr, o, 20), program: ch.phdr.getUint16(o + 20, true), bank: ch.phdr.getUint16(o + 22, true), zones: zones(ch.pbag, ch.pgen, ch.phdr.getUint16(o + 24, true), ch.phdr.getUint16(o + 62, true), G.instrument) });
  }
  presets.sort((a, b) => a.bank - b.bank || a.program - b.program);
  const instruments = [];
  for (let i = 0; i < ch.inst.byteLength / 22 - 1; i++) {
    const o = i * 22;
    instruments.push({ name: str(ch.inst, o, 20), zones: zones(ch.ibag, ch.igen, ch.inst.getUint16(o + 20, true), ch.inst.getUint16(o + 42, true), G.sampleId) });
  }
  const samples: SfSample[] = [];
  for (let i = 0; i < ch.shdr.byteLength / 46 - 1; i++) {
    const o = i * 46, u = (k: number) => ch.shdr.getUint32(o + k, true);
    samples.push({ name: str(ch.shdr, o, 20), start: u(20), end: u(24), loopStart: u(28), loopEnd: u(32), rate: u(36), key: ch.shdr.getUint8(o + 40), correction: ch.shdr.getInt8(o + 41), type: ch.shdr.getUint16(o + 44, true) });
  }
  return new SoundFont(reader, smplOffset, presets, instruments, samples);
}

/** Mixe une note dans un bus stéréo. */
export function renderVoice(L: Float32Array, R: Float32Array, data: Float32Array, r: VoiceRegion, key: number, vel: number, startSec: number, durSec: number, sampleRate: number): void {
  const cents = (key - r.rootKey) * r.scaleTuning + r.tuneCents;
  const step = (Math.pow(2, cents / 1200) * r.sample.rate) / sampleRate;
  const base = r.sample.start;
  const end = Math.min(data.length, r.end - base);
  const ls = r.loopStart - base, le = Math.min(r.loopEnd - base, data.length);
  const loop = r.loop && le - ls > 8 && ls >= 0;
  const gain = Math.pow(10, -r.attenuationDb / 20) * Math.pow(vel / 127, 2);
  const a = ((r.pan + 1) * Math.PI) / 4;
  const gl = gain * Math.cos(a) * Math.SQRT2, gr = gain * Math.sin(a) * Math.SQRT2;
  const sustain = Math.pow(10, -r.sustainDb / 20);
  // Passe-bas résonant 2 pôles
  const fc = Math.min(r.filterHz, sampleRate * 0.45);
  const useF = r.filterHz < 19000;
  const w = (2 * Math.PI * fc) / sampleRate, q = Math.pow(10, r.filterQDb / 20) * 0.7071, al = Math.sin(w) / (2 * q), cw = Math.cos(w), a0 = 1 + al;
  const b0 = (1 - cw) / 2 / a0, b1 = (1 - cw) / a0, a1 = (-2 * cw) / a0, a2 = (1 - al) / a0;
  let z1 = 0, z2 = 0;
  let pos = r.start - base;
  const first = Math.round((startSec + r.delay) * sampleRate);
  const tA = Math.max(r.attack, 0.001), tH = tA + r.hold;
  const envAt = (t: number) => (t < tA ? t / tA : t < tH ? 1 : r.decay > 0 ? Math.max(sustain, Math.pow(10, (-5 * (t - tH)) / r.decay)) : sustain);
  const relEnv = envAt(durSec);
  const relT = Math.min(r.release, 6);
  const total = Math.ceil((durSec + relT) * sampleRate);
  for (let i = 0; i < total; i++) {
    if (loop) { while (pos >= le) pos -= le - ls; } else if (pos >= end - 1) break;
    const n = first + i;
    if (n >= L.length) break;
    const t = i / sampleRate;
    const env = t < durSec ? envAt(t) : relEnv * Math.pow(10, (-4 * (t - durSec)) / relT);
    const k = pos | 0, f = pos - k;
    const nxt = loop && k + 1 >= le ? ls : k + 1;
    let v = data[k] + ((data[nxt] || 0) - data[k]) * f;
    if (useF) { const y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b0 * v - a2 * y; v = y; }
    if (n >= 0) { L[n] += v * env * gl; R[n] += v * env * gr; }
    pos += step;
  }
}
