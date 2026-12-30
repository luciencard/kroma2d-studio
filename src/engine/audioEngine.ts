import { AudioTrack, LipSyncMouthState } from '../types/studio';

/** Extract normalized waveform amplitude peaks (0..1) from PCM samples */
export function extractPeaksFromSamples(samples: Float32Array, peakCount = 160): number[] {
  const n = Math.max(8, Math.round(peakCount));
  if (samples.length === 0) return new Array(n).fill(0);
  const blockSize = Math.max(1, Math.floor(samples.length / n));
  const raw: number[] = [];
  let maxVal = 0.001;

  for (let i = 0; i < n; i++) {
    const start = i * blockSize;
    const end = Math.min(samples.length, start + blockSize);
    let sumSq = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      const v = samples[j];
      sumSq += v * v;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    raw.push(rms);
    if (rms > maxVal) maxVal = rms;
  }

  return raw.map((v) => Number(Math.min(1, v / maxVal).toFixed(3)));
}

/** Pure-JS WAV PCM parser (8/16-bit mono/stereo) — works in both Browser and Node tests */
export function parseWavPcmSamples(
  bytes: Uint8Array
): { samples: Float32Array; sampleRate: number; durationSec: number } | null {
  if (bytes.length < 44) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') return null;

  let offset = 12;
  let channels = 1;
  let sampleRate = 44100;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataLen = 0;

  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    const size = dv.getUint32(offset + 4, true);
    if (id === 'fmt ' && size >= 16) {
      channels = dv.getUint16(offset + 10, true);
      sampleRate = dv.getUint32(offset + 12, true);
      bitsPerSample = dv.getUint16(offset + 22, true);
    } else if (id === 'data') {
      dataStart = offset + 8;
      dataLen = Math.min(size, bytes.length - dataStart);
      break;
    }
    offset += 8 + size + (size % 2);
  }

  if (dataStart < 0 || dataLen <= 0) return null;
  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const frameCount = Math.floor(dataLen / (channels * bytesPerSample));
  const samples = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i++) {
    let mono = 0;
    for (let ch = 0; ch < channels; ch++) {
      const p = dataStart + (i * channels + ch) * bytesPerSample;
      if (bitsPerSample === 16) mono += dv.getInt16(p, true) / 32768;
      else if (bitsPerSample === 8) mono += (bytes[p] - 128) / 128;
      else if (bitsPerSample === 32) mono += dv.getFloat32(p, true);
    }
    samples[i] = mono / channels;
  }

  return { samples, sampleRate, durationSec: frameCount / Math.max(1, sampleRate) };
}

/** Generate a valid synthetic mono 16-bit WAV buffer (used for Lip-Sync & FFmpeg tests) */
export function generateSyntheticWav(durationSec = 1.0, sampleRate = 22050, frequencyHz = 440): Uint8Array {
  const numSamples = Math.max(1, Math.round(durationSec * sampleRate));
  const dataSize = numSamples * 2;
  const buf = new Uint8Array(44 + dataSize);
  const dv = new DataView(buf.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true); // mono
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    // Envelope pulsing between quiet & loud syllables
    const env = Math.max(0, Math.sin(t * Math.PI * 3));
    const sample = Math.sin(2 * Math.PI * frequencyHz * t) * env * 0.7;
    dv.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  return buf;
}

/** Decode MP3/WAV/OGG via Web Audio API with pure-JS WAV fallback */
export async function decodeAudioBufferData(
  arrayBuffer: ArrayBuffer,
  peakCount = 160
): Promise<{ durationSec: number; peaks: number[] }> {
  if (typeof window !== 'undefined') {
    const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const decoded: AudioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
        const ch0 = decoded.getChannelData(0);
        return {
          durationSec: decoded.duration,
          peaks: extractPeaksFromSamples(ch0, peakCount),
        };
      } catch {
        // Fallback below
      } finally {
        ctx.close?.().catch?.(() => {});
      }
    }
  }
  const wav = parseWavPcmSamples(new Uint8Array(arrayBuffer));
  if (wav) {
    return {
      durationSec: wav.durationSec,
      peaks: extractPeaksFromSamples(wav.samples, peakCount),
    };
  }
  return { durationSec: 2.0, peaks: new Array(peakCount).fill(0.2) };
}

/** Auto Lip-Sync Analyzer: converts waveform peaks to mouth states frame by frame */
export function analyzeLipSync(
  peaks: number[],
  durationSec: number,
  fps: number,
  thresholds: { low: number; med: number; high: number } = { low: 0.1, med: 0.3, high: 0.62 }
): LipSyncMouthState[] {
  const totalFrames = Math.max(1, Math.round(Math.max(0.1, durationSec) * Math.max(1, fps)));
  if (peaks.length === 0) return new Array(totalFrames).fill('closed');

  const states: LipSyncMouthState[] = [];
  for (let i = 0; i < totalFrames; i++) {
    const u = i / Math.max(1, totalFrames - 1);
    const pIdx = Math.min(peaks.length - 1, Math.floor(u * peaks.length));
    const amp = peaks[pIdx] || 0;
    const prev = peaks[Math.max(0, pIdx - 1)] || 0;
    const delta = amp - prev;

    if (amp < thresholds.low) states.push('closed');
    else if (amp >= thresholds.high) states.push('open');
    else if (amp >= thresholds.med && delta < -0.05) states.push('o');
    else states.push('half');
  }
  return states;
}

/** Live Multi-Track Audio Preview Player synchronized with Scene timeline */
export class AudioTimelinePlayer {
  private ctx: AudioContext | null = null;
  private decodedCache = new Map<string, AudioBuffer>();
  private activeSources: AudioBufferSourceNode[] = [];

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    return this.ctx;
  }

  public stop(): void {
    for (const src of this.activeSources) {
      try { src.stop(); src.disconnect(); } catch { /* ignore */ }
    }
    this.activeSources = [];
  }

  public async playFrom(tracks: AudioTrack[], startTimeSec: number): Promise<void> {
    this.stop();
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try { await ctx.resume(); } catch { /* ignore */ }
    }

    const now = ctx.currentTime;
    for (const tr of tracks) {
      if (tr.muted || !tr.dataUrl) continue;
      let buf = this.decodedCache.get(tr.id);
      if (!buf) {
        try {
          const resp = await fetch(tr.dataUrl);
          const ab = await resp.arrayBuffer();
          buf = await ctx.decodeAudioData(ab);
          this.decodedCache.set(tr.id, buf);
        } catch {
          continue;
        }
      }
      const trimEnd = tr.trimEndSec > 0 ? Math.min(buf.duration, tr.trimEndSec) : buf.duration;
      const playableDur = Math.max(0, trimEnd - tr.trimStartSec);
      if (playableDur <= 0.02) continue;
      const trackEnd = tr.startSec + playableDur;
      if (startTimeSec >= trackEnd) continue;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      const targetVol = Math.max(0, Math.min(2, tr.volume));

      const delay = Math.max(0, tr.startSec - startTimeSec);
      const offsetIntoTrack = Math.max(0, startTimeSec - tr.startSec);
      const remaining = Math.max(0.01, playableDur - offsetIntoTrack);
      const playAt = now + delay;

      if (tr.fadeInSec > 0 && offsetIntoTrack < tr.fadeInSec) {
        gain.gain.setValueAtTime(0.001, playAt);
        gain.gain.linearRampToValueAtTime(targetVol, playAt + (tr.fadeInSec - offsetIntoTrack));
      } else {
        gain.gain.setValueAtTime(targetVol, playAt);
      }
      if (tr.fadeOutSec > 0 && remaining > tr.fadeOutSec) {
        gain.gain.setValueAtTime(targetVol, playAt + remaining - tr.fadeOutSec);
        gain.gain.linearRampToValueAtTime(0.001, playAt + remaining);
      }

      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(playAt, tr.trimStartSec + offsetIntoTrack, remaining);
      this.activeSources.push(src);
    }
  }
}
