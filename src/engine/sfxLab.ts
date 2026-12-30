import { SfxPatch, SfxPresetId } from '../types/v5';

export const SFX_PRESETS: Record<SfxPresetId, Omit<SfxPatch, 'id'>> = {
  sword: {
    name: 'Coup d’épée (Slash)',
    preset: 'sword',
    waveform: 'sawtooth',
    noiseMix: 0.65,
    frequency: 620,
    freqEnd: 110,
    durationSec: 0.24,
    attackSec: 0.005,
    decaySec: 0.09,
    sustainLevel: 0.22,
    releaseSec: 0.12,
    filterType: 'highpass',
    filterCutoff: 1100,
    bitcrushBits: 12,
    reverbMix: 0.18,
    volume: 0.85,
  },
  laser: {
    name: 'Tir Laser',
    preset: 'laser',
    waveform: 'sawtooth',
    noiseMix: 0.08,
    frequency: 1380,
    freqEnd: 160,
    durationSec: 0.22,
    attackSec: 0.004,
    decaySec: 0.12,
    sustainLevel: 0.15,
    releaseSec: 0.08,
    filterType: 'lowpass',
    filterCutoff: 4200,
    bitcrushBits: 10,
    reverbMix: 0.15,
    volume: 0.8,
  },
  explosion: {
    name: 'Explosion',
    preset: 'explosion',
    waveform: 'square',
    noiseMix: 0.88,
    frequency: 140,
    freqEnd: 32,
    durationSec: 0.72,
    attackSec: 0.008,
    decaySec: 0.35,
    sustainLevel: 0.28,
    releaseSec: 0.32,
    filterType: 'lowpass',
    filterCutoff: 680,
    bitcrushBits: 6,
    reverbMix: 0.35,
    volume: 0.92,
  },
  jump: {
    name: 'Saut (Jump)',
    preset: 'jump',
    waveform: 'square',
    noiseMix: 0.05,
    frequency: 240,
    freqEnd: 690,
    durationSec: 0.19,
    attackSec: 0.006,
    decaySec: 0.1,
    sustainLevel: 0.35,
    releaseSec: 0.08,
    filterType: 'lowpass',
    filterCutoff: 3600,
    bitcrushBits: 8,
    reverbMix: 0.08,
    volume: 0.75,
  },
  footstep_stone: {
    name: 'Pas (Pierre)',
    preset: 'footstep_stone',
    waveform: 'triangle',
    noiseMix: 0.78,
    frequency: 190,
    freqEnd: 75,
    durationSec: 0.09,
    attackSec: 0.003,
    decaySec: 0.04,
    sustainLevel: 0.1,
    releaseSec: 0.04,
    filterType: 'lowpass',
    filterCutoff: 1450,
    bitcrushBits: 14,
    reverbMix: 0.22,
    volume: 0.7,
  },
  footstep_grass: {
    name: 'Pas (Herbe)',
    preset: 'footstep_grass',
    waveform: 'pink',
    noiseMix: 0.92,
    frequency: 340,
    freqEnd: 180,
    durationSec: 0.11,
    attackSec: 0.01,
    decaySec: 0.05,
    sustainLevel: 0.15,
    releaseSec: 0.04,
    filterType: 'highpass',
    filterCutoff: 900,
    bitcrushBits: 16,
    reverbMix: 0.05,
    volume: 0.65,
  },
  coin: {
    name: 'Ramassage Pièce',
    preset: 'coin',
    waveform: 'square',
    noiseMix: 0,
    frequency: 988,
    freqEnd: 1318,
    durationSec: 0.26,
    attackSec: 0.004,
    decaySec: 0.08,
    sustainLevel: 0.45,
    releaseSec: 0.14,
    filterType: 'none',
    filterCutoff: 8000,
    bitcrushBits: 12,
    reverbMix: 0.12,
    volume: 0.78,
  },
  hit: {
    name: 'Impact / Hit',
    preset: 'hit',
    waveform: 'sawtooth',
    noiseMix: 0.55,
    frequency: 260,
    freqEnd: 58,
    durationSec: 0.16,
    attackSec: 0.002,
    decaySec: 0.07,
    sustainLevel: 0.18,
    releaseSec: 0.07,
    filterType: 'lowpass',
    filterCutoff: 1800,
    bitcrushBits: 7,
    reverbMix: 0.1,
    volume: 0.88,
  },
  ui_click: {
    name: 'Interface UI',
    preset: 'ui_click',
    waveform: 'sine',
    noiseMix: 0.04,
    frequency: 880,
    freqEnd: 1240,
    durationSec: 0.07,
    attackSec: 0.002,
    decaySec: 0.03,
    sustainLevel: 0.1,
    releaseSec: 0.03,
    filterType: 'none',
    filterCutoff: 9000,
    bitcrushBits: 16,
    reverbMix: 0.04,
    volume: 0.65,
  },
  ambient_wind: {
    name: 'Vent / Pluie Ambiante',
    preset: 'ambient_wind',
    waveform: 'pink',
    noiseMix: 0.96,
    frequency: 220,
    freqEnd: 180,
    durationSec: 1.6,
    attackSec: 0.25,
    decaySec: 0.4,
    sustainLevel: 0.65,
    releaseSec: 0.45,
    filterType: 'lowpass',
    filterCutoff: 780,
    bitcrushBits: 16,
    reverbMix: 0.45,
    volume: 0.6,
  },
};

export function createSfxPatchFromPreset(preset: SfxPresetId, id?: string): SfxPatch {
  return {
    id: id || `sfx-${preset}-${Date.now().toString(36)}`,
    ...SFX_PRESETS[preset],
  };
}

/** Generate 5 subtle randomized variations of any SFX patch */
export function mutateSfxPatch(base: SfxPatch, count = 5): SfxPatch[] {
  const out: SfxPatch[] = [];
  for (let i = 0; i < count; i++) {
    const fScale = 0.82 + ((Math.sin(i * 17.3 + base.frequency) * 0.5 + 0.5) * 0.36);
    const dScale = 0.85 + ((Math.cos(i * 11.7 + base.durationSec * 10) * 0.5 + 0.5) * 0.3);
    const cScale = 0.78 + ((Math.sin(i * 23.1) * 0.5 + 0.5) * 0.45);
    out.push({
      ...base,
      id: `${base.id}-var${i + 1}-${Date.now().toString(36)}`,
      name: `${base.name} (Var ${i + 1})`,
      frequency: Math.round(Math.max(40, Math.min(2400, base.frequency * fScale))),
      freqEnd: Math.round(Math.max(24, Math.min(2400, base.freqEnd * fScale))),
      durationSec: Number(Math.max(0.05, Math.min(2.5, base.durationSec * dScale)).toFixed(2)),
      filterCutoff: Math.round(Math.max(120, Math.min(12000, base.filterCutoff * cScale))),
    });
  }
  return out;
}

/** Pure-JS Procedural PCM Synthesizer (works in Browser Web Audio AND Node/FFmpeg!) */
export function synthesizeSfxSamples(patch: SfxPatch, sampleRate = 22050): Float32Array {
  const totalSamples = Math.max(64, Math.round(Math.max(0.04, patch.durationSec) * sampleRate));
  const out = new Float32Array(totalSamples);
  let phase = 0;
  let pink0 = 0, pink1 = 0, pink2 = 0;
  let lpPrev = 0, hpPrev = 0, prevIn = 0;
  let rng = 1234567;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return (rng / 0xffffffff) * 2 - 1;
  };

  const dt = 1 / sampleRate;
  const rc = 1 / (2 * Math.PI * Math.max(40, patch.filterCutoff || 4000));
  const lpAlpha = dt / (rc + dt);
  const hpAlpha = rc / (rc + dt);
  const crushSteps = patch.bitcrushBits < 16 ? Math.pow(2, Math.max(2, patch.bitcrushBits) - 1) : 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const norm = i / totalSamples;

    // ADSR envelope
    let env = 0;
    const a = Math.max(0.001, patch.attackSec);
    const d = Math.max(0.001, patch.decaySec);
    const r = Math.max(0.001, patch.releaseSec);
    const relStart = Math.max(a + d, patch.durationSec - r);
    if (t < a) env = t / a;
    else if (t < a + d) env = 1 - ((t - a) / d) * (1 - patch.sustainLevel);
    else if (t < relStart) env = patch.sustainLevel;
    else env = patch.sustainLevel * Math.max(0, 1 - (t - relStart) / r);

    // Pitch sweep (coin uses crisp 2-step chime!)
    const freq =
      patch.preset === 'coin'
        ? (norm < 0.32 ? patch.frequency : patch.freqEnd)
        : patch.frequency + (patch.freqEnd - patch.frequency) * norm;

    phase += (2 * Math.PI * Math.max(20, freq)) / sampleRate;
    const pNorm = (phase / (2 * Math.PI)) % 1;

    let osc = 0;
    if (patch.waveform === 'sine') osc = Math.sin(phase);
    else if (patch.waveform === 'square') osc = pNorm < 0.5 ? 1 : -1;
    else if (patch.waveform === 'sawtooth') osc = 2 * pNorm - 1;
    else if (patch.waveform === 'triangle') osc = 1 - 4 * Math.abs(pNorm - 0.5);
    else if (patch.waveform === 'white') osc = rand();
    else {
      const w = rand();
      pink0 = 0.997 * pink0 + w * 0.029;
      pink1 = 0.985 * pink1 + w * 0.032;
      pink2 = 0.950 * pink2 + w * 0.048;
      osc = Math.max(-1, Math.min(1, (pink0 + pink1 + pink2 + w * 0.18) * 1.6));
    }

    const white = rand();
    const noiseVal = patch.waveform === 'pink' ? osc : white;
    let s = osc * (1 - patch.noiseMix) + noiseVal * patch.noiseMix;

    // Filter
    if (patch.filterType === 'lowpass') {
      lpPrev = lpPrev + lpAlpha * (s - lpPrev);
      s = lpPrev;
    } else if (patch.filterType === 'highpass') {
      hpPrev = hpAlpha * (hpPrev + s - prevIn);
      prevIn = s;
      s = hpPrev;
    }

    // Bitcrusher
    if (crushSteps > 0) {
      s = Math.round(s * crushSteps) / crushSteps;
    }

    out[i] = Math.max(-1, Math.min(1, s * env * patch.volume));
  }

  // Simple feedback delay reverb
  if (patch.reverbMix > 0.01) {
    const delay1 = Math.floor(sampleRate * 0.037);
    const delay2 = Math.floor(sampleRate * 0.071);
    for (let i = delay2; i < totalSamples; i++) {
      const wet = (out[i - delay1] * 0.55 + out[i - delay2] * 0.35) * patch.reverbMix;
      out[i] = Math.max(-1, Math.min(1, out[i] + wet));
    }
  }

  return out;
}

/** Encode Float32Array PCM samples to standard 16-bit mono WAV bytes */
export function encodeSamplesToWav(samples: Float32Array, sampleRate = 22050): Uint8Array {
  const dataSize = samples.length * 2;
  const buf = new Uint8Array(44 + dataSize);
  const dv = new DataView(buf.buffer);
  const wStr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i); };
  wStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataSize, true);
  wStr(8, 'WAVE');
  wStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  wStr(36, 'data');
  dv.setUint32(40, dataSize, true);
  for (let i = 0; i < samples.length; i++) {
    dv.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), true);
  }
  return buf;
}

export function synthesizeSfxToWav(patch: SfxPatch, sampleRate = 22050): Uint8Array {
  return encodeSamplesToWav(synthesizeSfxSamples(patch, sampleRate), sampleRate);
}

let sharedAudioCtx: AudioContext | null = null;
/** Play an SfxPatch immediately via Web Audio API */
export function playSfxPatchLive(patch: SfxPatch, volumeMul = 1): void {
  if (typeof window === 'undefined') return;
  const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AC) return;
  if (!sharedAudioCtx) sharedAudioCtx = new AC();
  const ctx = sharedAudioCtx;
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});

  const sr = 22050;
  const samples = synthesizeSfxSamples({ ...patch, volume: Math.min(1, patch.volume * volumeMul) }, sr);
  const ab = ctx.createBuffer(1, samples.length, sr);
  ab.copyToChannel(new Float32Array(samples), 0);
  const src = ctx.createBufferSource();
  src.buffer = ab;
  src.connect(ctx.destination);
  src.start();
}
