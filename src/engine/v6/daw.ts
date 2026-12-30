import { SoundFont, renderVoice } from './soundfont';

export type ChipWave = 'pulse12' | 'pulse25' | 'pulse50' | 'triangle' | 'saw' | 'noise';
export interface DawNote { id: string; start: number; dur: number; key: number; vel: number }
export interface TrackFx { eq: [number, number, number, number, number]; compThreshold: number; compRatio: number; drive: number; bits: number; delayBeats: number; delayMix: number; reverbMix: number }
export interface DawTrack { id: string; name: string; engine: 'sf2' | 'chip'; bank: number; program: number; wave: ChipWave; volume: number; pan: number; muted: boolean; solo: boolean; notes: DawNote[]; fx: TrackFx }
export interface DawSong { name: string; bpm: number; beatsPerBar: number; bars: number; reverbIr: string; tracks: DawTrack[] }
export interface Stereo { L: Float32Array; R: Float32Array }

export const EQ_BANDS = [80, 250, 1000, 4000, 12000] as const;
export const DEFAULT_FX: TrackFx = { eq: [0, 0, 0, 0, 0], compThreshold: 0, compRatio: 4, drive: 0, bits: 16, delayBeats: 0.75, delayMix: 0, reverbMix: 0.15 };

let uid = 0;
export const noteId = () => `n${Date.now().toString(36)}${(uid++).toString(36)}`;
export const makeTrack = (p: Partial<DawTrack> = {}): DawTrack => ({ id: `t${noteId()}`, name: 'Piste', engine: 'sf2', bank: 0, program: 0, wave: 'pulse50', volume: 0.8, pan: 0, muted: false, solo: false, notes: [], ...p, fx: { ...DEFAULT_FX, ...(p.fx || {}) } });
export const songSeconds = (s: DawSong) => (s.bars * s.beatsPerBar * 60) / s.bpm;

// ---------- Synthé chiptune (formes d'onde à bande limitée PolyBLEP) ----------
function chipVoice(out: Stereo, wave: ChipWave, key: number, vel: number, t0: number, dur: number, sr: number) {
  const f = 440 * Math.pow(2, (key - 69) / 12), dt = f / sr;
  const n0 = Math.round(t0 * sr), rel = 0.04, n = Math.ceil((dur + rel) * sr);
  const amp = 0.22 * Math.pow(vel / 127, 1.4);
  const blep = (p: number) => (p < dt ? ((p /= dt), p + p - p * p - 1) : p > 1 - dt ? ((p = (p - 1) / dt), p * p + p + p + 1) : 0);
  const duty = wave === 'pulse12' ? 0.125 : wave === 'pulse25' ? 0.25 : 0.5;
  let ph = 0, lfsr = 0x7fff, noise = 1;
  for (let i = 0; i < n; i++) {
    let v: number;
    if (wave === 'triangle') v = (Math.floor(Math.abs(ph * 2 - 1) * 15.999) / 7.5 - 1) * 1.3;
    else if (wave === 'saw') v = 2 * ph - 1 - blep(ph);
    else if (wave === 'noise') v = noise;
    else v = (ph < duty ? 1 : -1) + blep(ph) - blep((ph + 1 - duty) % 1);
    const t = i / sr;
    const env = Math.min(1, t / 0.003) * (wave === 'noise' ? Math.exp(-t * 14) : 0.65 + 0.35 * Math.exp(-t * 9)) * (t > dur ? Math.max(0, 1 - (t - dur) / rel) : 1);
    const k = n0 + i;
    if (k >= out.L.length) break;
    out.L[k] += v * env * amp; out.R[k] += v * env * amp;
    ph += wave === 'noise' ? dt * 16 : dt;
    if (ph >= 1) { ph %= 1; const b = (lfsr ^ (lfsr >> 1)) & 1; lfsr = (lfsr >> 1) | (b << 14); noise = lfsr & 1 ? 1 : -1; }
  }
}

// ---------- Effets ----------
function peaking(x: Float32Array, f0: number, gainDb: number, sr: number) {
  if (Math.abs(gainDb) < 0.05) return;
  const A = Math.pow(10, gainDb / 40), w = (2 * Math.PI * Math.min(f0, sr * 0.45)) / sr, al = Math.sin(w) / 2, c = Math.cos(w), a0 = 1 + al / A;
  const b0 = (1 + al * A) / a0, b1 = (-2 * c) / a0, b2 = (1 - al * A) / a0, a1 = b1, a2 = (1 - al / A) / a0;
  let z1 = 0, z2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; }
}
function compress(b: Stereo, thDb: number, ratio: number, sr: number) {
  if (thDb >= 0 || ratio <= 1) return;
  const at = Math.exp(-1 / (0.006 * sr)), re = Math.exp(-1 / (0.14 * sr)), mk = Math.pow(10, (-thDb * (1 - 1 / ratio) * 0.4) / 20);
  let e = 0;
  for (let i = 0; i < b.L.length; i++) {
    const p = Math.max(Math.abs(b.L[i]), Math.abs(b.R[i]));
    e = p > e ? at * e + (1 - at) * p : re * e + (1 - re) * p;
    const db = 20 * Math.log10(e + 1e-9), g = (db > thDb ? Math.pow(10, ((thDb - db) * (1 - 1 / ratio)) / 20) : 1) * mk;
    b.L[i] *= g; b.R[i] *= g;
  }
}
/** FFT radix-2 en place */
export function fft(re: Float32Array, im: Float32Array, inv = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, ang = ((inv ? 2 : -2) * Math.PI) / len;
    const cs = new Float32Array(h), sn = new Float32Array(h);
    for (let k = 0; k < h; k++) { cs[k] = Math.cos(ang * k); sn[k] = Math.sin(ang * k); }
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
      const a = i + k, b = a + h, xr = re[b] * cs[k] - im[b] * sn[k], xi = re[b] * sn[k] + im[b] * cs[k];
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
/** Convolution overlap-add d'un signal par une réponse impulsionnelle */
export function convolve(x: Float32Array, ir: Float32Array): Float32Array {
  let N = 1024; while (N < ir.length * 2) N <<= 1;
  const B = N - ir.length + 1, hr = new Float32Array(N), hi = new Float32Array(N), out = new Float32Array(x.length);
  hr.set(ir); fft(hr, hi);
  for (let o = 0; o < x.length; o += B) {
    const r = new Float32Array(N), im = new Float32Array(N);
    r.set(x.subarray(o, Math.min(x.length, o + B))); fft(r, im);
    for (let k = 0; k < N; k++) { const a = r[k] * hr[k] - im[k] * hi[k]; im[k] = r[k] * hi[k] + im[k] * hr[k]; r[k] = a; }
    fft(r, im, true);
    for (let k = 0; k < N && o + k < out.length; k++) out[o + k] += r[k];
  }
  return out;
}

/** Réponse impulsionnelle simulée : premières réflexions (sources-images d'une salle) + queue diffuse filtrée. */
export function simulateRoomIR(room: { w: number; d: number; h: number; rt60: number; damping: number }, sr = 48000, seed = 1): Stereo {
  const n = Math.ceil(room.rt60 * 1.1 * sr), out = { L: new Float32Array(n), R: new Float32Array(n) };
  const src = [room.w * 0.3, room.d * 0.35, room.h * 0.4], c = 343, refl = Math.pow(10, (-3 * (Math.min(room.w, room.d, room.h) / c)) / room.rt60);
  let s = seed >>> 0; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  (['L', 'R'] as const).forEach((chn, ci) => {
    const mic = [room.w * 0.62 + (ci ? 0.09 : -0.09), room.d * 0.7, room.h * 0.45], buf = out[chn];
    for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) for (let z = -2; z <= 2; z++) {
      const dx = (x & 1 ? room.w - src[0] : src[0]) + x * room.w - mic[0], dy = (y & 1 ? room.d - src[1] : src[1]) + y * room.d - mic[1], dz = (z & 1 ? room.h - src[2] : src[2]) + z * room.h - mic[2];
      const d = Math.hypot(dx, dy, dz), i = Math.round((d / c) * sr);
      if (i < n) buf[i] += Math.pow(refl, Math.abs(x) + Math.abs(y) + Math.abs(z)) / Math.max(1, d);
    }
    const mix = Math.min(0.09, (room.w + room.d + room.h) / c), t0 = Math.round(mix * sr);
    let lp = 0;
    for (let i = t0; i < n; i++) { const t = i / sr, a = 1 - Math.min(0.97, room.damping * (0.35 + t / room.rt60)); lp += a * (rnd() * 2 - 1 - lp); buf[i] += lp * 0.12 * Math.pow(10, (-3 * t) / room.rt60) * Math.min(1, (i - t0) / (0.01 * sr)); }
  });
  let e = 0; for (const v of out.L) e += v * v; for (const v of out.R) e += v * v;
  const g = 1 / Math.sqrt(e / 2 || 1); for (let i = 0; i < n; i++) { out.L[i] *= g; out.R[i] *= g; }
  return out;
}

export async function renderTrack(song: DawSong, t: DawTrack, sf: SoundFont | null, ir: Stereo | null, sr = 48000, tailSec = 2): Promise<Stereo> {
  const n = Math.ceil((songSeconds(song) + tailSec) * sr), b: Stereo = { L: new Float32Array(n), R: new Float32Array(n) }, spb = 60 / song.bpm;
  const useSf = t.engine === 'sf2';
  if (useSf && !sf) throw new Error('SoundFont non chargée');
  for (const nt of t.notes) {
    if (useSf) {
      const p = sf!.findPreset(t.bank, t.program);
      for (const r of sf!.regions(p, nt.key, nt.vel)) renderVoice(b.L, b.R, await sf!.sampleData(r), r, nt.key, nt.vel, nt.start * spb, nt.dur * spb, sr);
    } else chipVoice(b, t.wave, nt.key, nt.vel, nt.start * spb, nt.dur * spb, sr);
  }
  const fx = t.fx;
  EQ_BANDS.forEach((f, i) => { peaking(b.L, f, fx.eq[i], sr); peaking(b.R, f, fx.eq[i], sr); });
  if (fx.drive > 0) { const k = 1 + fx.drive * 20, nrm = Math.tanh(k); for (const c of [b.L, b.R]) for (let i = 0; i < n; i++) c[i] = Math.tanh(c[i] * k) / nrm; }
  if (fx.bits < 16) { const q = Math.pow(2, fx.bits - 1); for (const c of [b.L, b.R]) for (let i = 0; i < n; i++) c[i] = Math.round(c[i] * q) / q; }
  compress(b, fx.compThreshold, fx.compRatio, sr);
  if (fx.delayMix > 0) {
    const d = Math.max(1, Math.round(fx.delayBeats * spb * sr)), wl = new Float32Array(n), wr = new Float32Array(n);
    for (let i = d; i < n; i++) { wl[i] = b.R[i - d] + wr[i - d] * 0.45; wr[i] = b.L[i - d] + wl[i - d] * 0.45; }
    for (let i = 0; i < n; i++) { b.L[i] += wl[i] * fx.delayMix; b.R[i] += wr[i] * fx.delayMix; }
  }
  if (fx.reverbMix > 0 && ir) {
    const wl = convolve(b.L, ir.L), wr = convolve(b.R, ir.R);
    for (let i = 0; i < n; i++) { b.L[i] += wl[i] * fx.reverbMix; b.R[i] += wr[i] * fx.reverbMix; }
  }
  const gl = t.volume * Math.cos(((t.pan + 1) * Math.PI) / 4) * Math.SQRT2, gr = t.volume * Math.sin(((t.pan + 1) * Math.PI) / 4) * Math.SQRT2;
  for (let i = 0; i < n; i++) { b.L[i] *= gl; b.R[i] *= gr; }
  return b;
}

export async function renderSong(song: DawSong, sf: SoundFont | null, ir: Stereo | null, opts: { sampleRate?: number; onProgress?: (done: number, total: number) => void } = {}): Promise<{ mix: Stereo; stems: { name: string; audio: Stereo }[]; peakDb: number }> {
  const sr = opts.sampleRate ?? 48000, solo = song.tracks.some((t) => t.solo), act = song.tracks.filter((t) => !t.muted && (!solo || t.solo));
  const n = Math.ceil((songSeconds(song) + 2) * sr), mix: Stereo = { L: new Float32Array(n), R: new Float32Array(n) }, stems = [];
  for (let i = 0; i < act.length; i++) {
    const audio = await renderTrack(song, act[i], sf, ir, sr);
    for (let k = 0; k < n; k++) { mix.L[k] += audio.L[k]; mix.R[k] += audio.R[k]; }
    stems.push({ name: act[i].name, audio });
    opts.onProgress?.(i + 1, act.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  let pk = 0; for (const c of [mix.L, mix.R]) for (const v of c) { const a = Math.abs(v); if (a > pk) pk = a; }
  if (pk > 0.97) { const g = 0.97 / pk; for (const c of [mix.L, mix.R, ...stems.flatMap((s) => [s.audio.L, s.audio.R])]) for (let i = 0; i < c.length; i++) c[i] *= g; pk = 0.97; }
  return { mix, stems, peakDb: 20 * Math.log10(pk + 1e-9) };
}

export function encodeWav24(a: Stereo, sr = 48000): Uint8Array {
  const n = a.L.length, buf = new ArrayBuffer(44 + n * 6), d = new DataView(buf), w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); d.setUint32(4, 36 + n * 6, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 2, true);
  d.setUint32(24, sr, true); d.setUint32(28, sr * 6, true); d.setUint16(32, 6, true); d.setUint16(34, 24, true); w(36, 'data'); d.setUint32(40, n * 6, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (const c of [a.L, a.R]) { const v = Math.round(Math.max(-1, Math.min(1, c[i])) * 8388607); d.setUint8(o, v & 255); d.setUint8(o + 1, (v >> 8) & 255); d.setInt8(o + 2, v >> 16); o += 3; }
  return new Uint8Array(buf);
}

/** Lecteur WAV PCM 16/24/32 bits et float 32, mono ou stéréo */
export function decodeWav(bytes: Uint8Array): { audio: Stereo; sampleRate: number } {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let ch = 2, bits = 16, sr = 48000, fmt = 1;
  for (let o = 12; o + 8 <= d.byteLength;) {
    const id = d.getUint32(o, false), size = d.getUint32(o + 4, true);
    if (id === 0x666d7420) { fmt = d.getUint16(o + 8, true); ch = d.getUint16(o + 10, true); sr = d.getUint32(o + 12, true); bits = d.getUint16(o + 22, true); if (fmt === 0xfffe) fmt = d.getUint16(o + 32, true); }
    else if (id === 0x64617461) {
      const bps = bits / 8, n = Math.floor(Math.min(size, d.byteLength - o - 8) / (bps * ch)), L = new Float32Array(n), R = new Float32Array(n);
      const at = (p: number) => (fmt === 3 ? d.getFloat32(p, true) : bits === 16 ? d.getInt16(p, true) / 32768 : bits === 24 ? ((d.getInt8(p + 2) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p)) / 8388608 : d.getInt32(p, true) / 2147483648);
      for (let i = 0; i < n; i++) { const p = o + 8 + i * bps * ch; L[i] = at(p); R[i] = ch > 1 ? at(p + bps) : L[i]; }
      return { audio: { L, R }, sampleRate: sr };
    }
    o += 8 + size + (size & 1);
  }
  throw new Error('WAV sans données');
}

/** Export MIDI format 1 */
export function encodeMidi(song: DawSong): Uint8Array {
  const PPQ = 480, vlq = (v: number) => { const b = [v & 127]; while ((v >>= 7)) b.unshift((v & 127) | 128); return b; };
  const chunk = (id: string, b: number[]) => [...id].map((c) => c.charCodeAt(0)).concat([b.length >>> 24, (b.length >> 16) & 255, (b.length >> 8) & 255, b.length & 255], b);
  const us = Math.round(60000000 / song.bpm);
  const out = chunk('MThd', [0, 1, 0, song.tracks.length + 1, PPQ >> 8, PPQ & 255]).concat(chunk('MTrk', [0, 0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255, 0, 0xff, 0x2f, 0]));
  let melodic = 0;
  song.tracks.forEach((t) => {
    const c = t.bank === 128 ? 9 : (melodic === 9 ? ++melodic : melodic, melodic++ % 16);
    const ev = t.notes.flatMap((n) => [{ t: Math.round(n.start * PPQ), b: [0x90 | c, n.key, n.vel], o: 1 }, { t: Math.round((n.start + n.dur) * PPQ), b: [0x80 | c, n.key, 0], o: 0 }]).sort((a, b) => a.t - b.t || a.o - b.o);
    const b = [0, 0xc0 | c, t.program & 127]; let last = 0;
    for (const e of ev) { b.push(...vlq(e.t - last), ...e.b); last = e.t; }
    out.push(...chunk('MTrk', b.concat([0, 0xff, 0x2f, 0])));
  });
  return new Uint8Array(out);
}

// ---------- Composition assistée (déterministe) ----------
export type SongStyle = 'orchestral' | 'chiptune' | 'electro' | 'ambient';
const PROG: Record<SongStyle, number[][]> = { orchestral: [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]], chiptune: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]], electro: [[0, 3, 7], [0, 3, 7], [8, 12, 15], [10, 14, 17]], ambient: [[0, 4, 7, 11], [5, 9, 12, 16], [9, 12, 16, 19], [7, 11, 14, 17]] };
export function composeSong(style: SongStyle, opts: { bars?: number; bpm?: number; root?: number; seed?: number } = {}): DawSong {
  const bars = Math.max(2, Math.min(64, Math.round(opts.bars ?? 8))), root = opts.root ?? (style === 'chiptune' ? 60 : 57);
  let s = (opts.seed ?? 7) >>> 0; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const minor = style === 'orchestral' || style === 'electro', scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const N = (start: number, dur: number, key: number, vel: number): DawNote => ({ id: noteId(), start, dur, key: Math.max(0, Math.min(127, key)), vel });
  const pad: DawNote[] = [], bass: DawNote[] = [], lead: DawNote[] = [], drum: DawNote[] = [];
  let deg = 7;
  for (let b = 0; b < bars; b++) {
    const c = PROG[style][b % 4], t = b * 4;
    c.forEach((k) => pad.push(N(t, 3.9, root + k, 74)));
    if (style === 'ambient') bass.push(N(t, 3.9, root + c[0] - 24, 80));
    else for (let i = 0; i < 8; i++) bass.push(N(t + i / 2, 0.42, root + c[0] - 24 + (style !== 'orchestral' && i % 2 ? 12 : 0), i % 4 ? 82 : 100));
    for (let i = 0; i < (style === 'ambient' ? 2 : 8);) {
      const len = style === 'ambient' ? 1 : rnd() < 0.3 ? 2 : 1, unit = style === 'ambient' ? 2 : 0.5;
      if (rnd() > 0.18) {
        const strong = i % 4 === 0;
        deg = Math.max(4, Math.min(16, deg + Math.round((rnd() - 0.5) * 4)));
        let k = root + 12 * Math.floor(deg / 7) + scale[deg % 7];
        if (strong) { const pcs = c.map((x) => (root + x) % 12); for (let q = 0; q < 7 && !pcs.includes(k % 12); q++) k++; }
        lead.push(N(t + i * unit, len * unit * 0.92, k + (style === 'orchestral' ? 0 : 12), strong ? 104 : 88));
      }
      i += len;
    }
    if (style !== 'ambient') for (let i = 0; i < 8; i++) { if (i % 4 === 0 || (style === 'electro' && i % 2 === 0)) drum.push(N(t + i / 2, 0.2, 36, 112)); if (i % 4 === 2) drum.push(N(t + i / 2, 0.2, 38, 104)); drum.push(N(t + i / 2, 0.1, 42, i % 2 ? 60 : 78)); }
  }
  const chip = style === 'chiptune', P: Record<SongStyle, [string, number][]> = { orchestral: [['Cordes', 48], ['Contrebasses', 43], ['Cor / mélodie', 60]], chiptune: [['Arpège', 80], ['Basse', 38], ['Lead', 81]], electro: [['Pad', 89], ['Basse synthé', 38], ['Lead saw', 81]], ambient: [['Pad chaud', 89], ['Basse douce', 32], ['Piano', 0]] };
  const [p, ba, l] = P[style], fx = (o: Partial<TrackFx>) => ({ ...DEFAULT_FX, ...o });
  const tracks = [
    makeTrack({ name: p[0], program: p[1], notes: pad, volume: 0.55, engine: chip ? 'chip' : 'sf2', wave: 'pulse25', fx: fx({ reverbMix: chip ? 0 : 0.3 }) }),
    makeTrack({ name: ba[0], program: ba[1], notes: bass, volume: 0.75, engine: chip ? 'chip' : 'sf2', wave: 'triangle', fx: fx({ reverbMix: 0, compThreshold: -18 }) }),
    makeTrack({ name: l[0], program: l[1], notes: lead, volume: 0.7, engine: chip ? 'chip' : 'sf2', wave: 'pulse50', fx: fx({ reverbMix: chip ? 0.05 : 0.22, delayMix: 0.18 }) }),
  ];
  if (drum.length) tracks.push(chip ? makeTrack({ name: 'Bruit', engine: 'chip', wave: 'noise', notes: drum.map((n) => ({ ...n, key: n.key === 36 ? 45 : n.key === 38 ? 66 : 90 })), volume: 0.6, fx: fx({ reverbMix: 0 }) }) : makeTrack({ name: 'Batterie', bank: 128, program: style === 'orchestral' ? 48 : 0, notes: drum, volume: 0.8, fx: fx({ reverbMix: 0.08 }) }));
  return { name: `Composition ${style}`, bpm: opts.bpm ?? ({ orchestral: 96, chiptune: 140, electro: 124, ambient: 72 } as const)[style], beatsPerBar: 4, bars, reverbIr: 'hall', tracks };
}
