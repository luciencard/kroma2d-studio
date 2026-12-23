// scripts/.bv.mts
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import JSZip from "jszip";

// src/engine/v6/lut.ts
function writeCube(l) {
  const out = [`TITLE "${l.title}"`, `LUT_3D_SIZE ${l.size}`, "DOMAIN_MIN 0.0 0.0 0.0", "DOMAIN_MAX 1.0 1.0 1.0"];
  for (let i = 0; i < l.data.length; i += 3) out.push(`${l.data[i].toFixed(6)} ${l.data[i + 1].toFixed(6)} ${l.data[i + 2].toFixed(6)}`);
  return out.join("\n") + "\n";
}
function buildLut(title, g, size = 33) {
  const data = new Float32Array(size ** 3 * 3), cl = (x) => Math.max(0, Math.min(1, x));
  let o = 0;
  const h = (g.hueShift ?? 0) * Math.PI / 180, ch = Math.cos(h), sh = Math.sin(h);
  for (let b = 0; b < size; b++) for (let gg = 0; gg < size; gg++) for (let r = 0; r < size; r++) {
    let c = [r, gg, b].map((x) => x / (size - 1));
    const L0 = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    if (h) {
      const y = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114, i = c[0] * 0.596 - c[1] * 0.274 - c[2] * 0.322, q = c[0] * 0.211 - c[1] * 0.523 + c[2] * 0.312, i2 = i * ch - q * sh, q2 = i * sh + q * ch;
      c = [y + 0.956 * i2 + 0.621 * q2, y - 0.272 * i2 - 0.647 * q2, y - 1.106 * i2 + 1.703 * q2].map(cl);
    }
    if (g.mono) {
      const m = c[0] * g.mono[0] + c[1] * g.mono[1] + c[2] * g.mono[2];
      c = [m, m, m];
    }
    if (g.sat !== void 0) c = c.map((x) => L0 + (x - L0) * g.sat);
    c = c.map((x, i) => Math.pow(cl(x * (g.gain?.[i] ?? 1) + (g.lift?.[i] ?? 0) * (1 - x)), 1 / (g.gamma?.[i] ?? 1)));
    if (g.contrast) {
      const k = g.contrast;
      c = c.map((x) => {
        const s = x * x * (3 - 2 * x);
        return x + (s - x) * k;
      });
    }
    if (g.bleach) c = c.map((x) => x + ((L0 < 0.5 ? 2 * L0 * x : 1 - 2 * (1 - L0) * (1 - x)) - x) * g.bleach);
    const sw = Math.pow(1 - L0, 2), hw = Math.pow(L0, 1.5);
    c = c.map((x, i) => x + (g.shadowTint?.[i] ?? 0) * sw + (g.highTint?.[i] ?? 0) * hw);
    if (g.fade) c = c.map((x) => g.fade + x * (1 - g.fade * 1.4));
    for (const x of c) data[o++] = cl(x);
  }
  return { title, size, data };
}

// src/engine/v6/soundfont.ts
var G = { startOfs: 0, endOfs: 1, loopStartOfs: 2, loopEndOfs: 3, startCoarse: 4, filterFc: 8, filterQ: 9, endCoarse: 12, pan: 17, delay: 33, attack: 34, hold: 35, decay: 36, sustain: 37, release: 38, instrument: 41, keyRange: 43, velRange: 44, loopStartCoarse: 45, attenuation: 48, loopEndCoarse: 50, coarseTune: 51, fineTune: 52, sampleId: 53, sampleModes: 54, scaleTuning: 56, rootKey: 58 };
var DEFAULTS = { [G.filterFc]: 13500, [G.delay]: -12e3, [G.attack]: -12e3, [G.hold]: -12e3, [G.decay]: -12e3, [G.release]: -12e3, [G.scaleTuning]: 100, [G.rootKey]: -1 };
var INSTRUMENT_ONLY = /* @__PURE__ */ new Set([G.startOfs, G.endOfs, G.loopStartOfs, G.loopEndOfs, G.startCoarse, G.endCoarse, G.loopStartCoarse, G.loopEndCoarse, G.sampleModes, G.rootKey, G.keyRange, G.velRange, G.sampleId, G.instrument]);

// src/engine/v6/daw.ts
function simulateRoomIR(room, sr = 48e3, seed = 1) {
  const n = Math.ceil(room.rt60 * 1.1 * sr), out = { L: new Float32Array(n), R: new Float32Array(n) };
  const src = [room.w * 0.3, room.d * 0.35, room.h * 0.4], c = 343, refl = Math.pow(10, -3 * (Math.min(room.w, room.d, room.h) / c) / room.rt60);
  let s = seed >>> 0;
  const rnd = () => (s = Math.imul(s, 1664525) + 1013904223 >>> 0) / 4294967296;
  ["L", "R"].forEach((chn, ci) => {
    const mic = [room.w * 0.62 + (ci ? 0.09 : -0.09), room.d * 0.7, room.h * 0.45], buf = out[chn];
    for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) for (let z = -2; z <= 2; z++) {
      const dx = (x & 1 ? room.w - src[0] : src[0]) + x * room.w - mic[0], dy = (y & 1 ? room.d - src[1] : src[1]) + y * room.d - mic[1], dz = (z & 1 ? room.h - src[2] : src[2]) + z * room.h - mic[2];
      const d = Math.hypot(dx, dy, dz), i = Math.round(d / c * sr);
      if (i < n) buf[i] += Math.pow(refl, Math.abs(x) + Math.abs(y) + Math.abs(z)) / Math.max(1, d);
    }
    const mix = Math.min(0.09, (room.w + room.d + room.h) / c), t0 = Math.round(mix * sr);
    let lp = 0;
    for (let i = t0; i < n; i++) {
      const t = i / sr, a = 1 - Math.min(0.97, room.damping * (0.35 + t / room.rt60));
      lp += a * (rnd() * 2 - 1 - lp);
      buf[i] += lp * 0.12 * Math.pow(10, -3 * t / room.rt60) * Math.min(1, (i - t0) / (0.01 * sr));
    }
  });
  let e = 0;
  for (const v of out.L) e += v * v;
  for (const v of out.R) e += v * v;
  const g = 1 / Math.sqrt(e / 2 || 1);
  for (let i = 0; i < n; i++) {
    out.L[i] *= g;
    out.R[i] *= g;
  }
  return out;
}
function encodeWav24(a, sr = 48e3) {
  const n = a.L.length, buf = new ArrayBuffer(44 + n * 6), d = new DataView(buf), w = (o2, s) => {
    for (let i = 0; i < s.length; i++) d.setUint8(o2 + i, s.charCodeAt(i));
  };
  w(0, "RIFF");
  d.setUint32(4, 36 + n * 6, true);
  w(8, "WAVEfmt ");
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 2, true);
  d.setUint32(24, sr, true);
  d.setUint32(28, sr * 6, true);
  d.setUint16(32, 6, true);
  d.setUint16(34, 24, true);
  w(36, "data");
  d.setUint32(40, n * 6, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (const c of [a.L, a.R]) {
    const v = Math.round(Math.max(-1, Math.min(1, c[i])) * 8388607);
    d.setUint8(o, v & 255);
    d.setUint8(o + 1, v >> 8 & 255);
    d.setInt8(o + 2, v >> 16);
    o += 3;
  }
  return new Uint8Array(buf);
}

// scripts/.bv.mts
var ROOT = path.resolve(import.meta.dirname, "..");
var V = path.join(ROOT, "vendor");
var C = path.join(ROOT, ".cache");
var FF = process.env.FFMPEG || path.join(V, "bin/ffmpeg.exe");
var want = process.argv.slice(2);
var has = (g) => !want.length || want.includes(g);
var put = (rows, rel, data, m) => {
  const p = path.join(V, rel), b = Buffer.from(data);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, b);
  rows.push({ file: rel, bytes: b.length, sha256: crypto.createHash("sha256").update(b).digest("hex"), ...m });
};
var done = (g, rows) => {
  rows.sort((a, b) => a.file.localeCompare(b.file));
  fs.writeFileSync(path.join(V, `manifest-${g}.json`), JSON.stringify(rows, null, 1));
  console.log(`${g}: ${rows.length} fichiers, ${(rows.reduce((a, b) => a + b.bytes, 0) / 1e6).toFixed(1)} Mo`);
};
var OWN = { source: "G\xE9n\xE9r\xE9 par les moteurs de Kroma2D Studio (scripts/build-vault.mts)", license: "CC0-1.0", author: "Kroma2D Studio" };
var pool = async (l, n, f) => {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < l.length) await f(l[i++]);
  }));
};
var ff = (args, input) => new Promise((ok, no) => {
  const p = spawn(FF, ["-hide_banner", "-loglevel", "error", ...args], { windowsHide: true }), o = [];
  let e = "";
  p.stdout.on("data", (d) => o.push(d));
  p.stderr.on("data", (d) => {
    e += d;
  });
  p.on("close", (c) => c ? no(new Error(e.slice(-300))) : ok(Buffer.concat(o)));
  p.stdin.on("error", () => {
  });
  p.stdin.end(input);
});
function png(px, w, h, ch) {
  const raw = Buffer.alloc(h * (1 + w * ch));
  for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w * ch, w * ch).copy(raw, y * (1 + w * ch) + 1);
  const T = Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    return c >>> 0;
  });
  const chunk = (t, d) => {
    const b = Buffer.alloc(12 + d.length);
    b.writeUInt32BE(d.length);
    b.write(t, 4, "latin1");
    d.copy(b, 8);
    let c = 4294967295;
    for (let i = 4; i < 8 + d.length; i++) c = T[(c ^ b[i]) & 255] ^ c >>> 8;
    b.writeUInt32BE((c ^ 4294967295) >>> 0, 8 + d.length);
    return b;
  };
  const hd = Buffer.alloc(13);
  hd.writeUInt32BE(w);
  hd.writeUInt32BE(h, 4);
  hd[8] = 8;
  hd[9] = ch === 1 ? 0 : ch === 3 ? 2 : 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", hd), chunk("IDAT", zlib.deflateSync(raw, { level: 7 })), chunk("IEND", Buffer.alloc(0))]);
}
var rng = (s) => () => {
  s |= 0;
  s = s + 1831565813 | 0;
  let t = Math.imul(s ^ s >>> 15, 1 | s);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
var hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
if (has("luts")) {
  const G2 = {
    Cinema: { "Teal Orange Doux": { shadowTint: [-0.04, 0.02, 0.05], highTint: [0.05, 0.02, -0.04], contrast: 0.35 }, "Teal Orange Blockbuster": { shadowTint: [-0.08, 0.03, 0.1], highTint: [0.09, 0.03, -0.08], contrast: 0.7, sat: 1.1 }, "Thriller Nordique": { gain: [0.92, 0.98, 1.06], sat: 0.7, contrast: 0.5, shadowTint: [-0.02, 0, 0.04] }, "Drame Intime": { gain: [1.04, 1, 0.93], sat: 0.85, fade: 0.03 }, "Polar Neon": { shadowTint: [0.03, -0.03, 0.12], highTint: [0.05, -0.02, 0.06], contrast: 0.6, sat: 1.25 }, "Science Fiction Froide": { gain: [0.88, 1, 1.1], contrast: 0.45, sat: 0.9 }, "Western Poussiere": { gain: [1.12, 1.02, 0.82], sat: 0.8, contrast: 0.4, fade: 0.02 }, "Guerre Desaturee": { sat: 0.45, bleach: 0.4, gain: [1.02, 1, 0.94] }, "Epopee Doree": { gain: [1.1, 1.03, 0.85], highTint: [0.05, 0.03, -0.03], contrast: 0.45 }, "Horreur Verdatre": { gain: [0.92, 1.05, 0.9], sat: 0.6, contrast: 0.6, shadowTint: [-0.02, 0.02, 0] }, "Comedie Lumineuse": { gamma: [1.12, 1.1, 1.08], sat: 1.12 }, "Romance Rose": { highTint: [0.05, 0, 0.03], gamma: [1.1, 1.04, 1.06], fade: 0.03 } },
    Pellicule: { "Negatif 500T": { gain: [0.96, 1, 1.05], contrast: 0.3, fade: 0.025, sat: 0.95 }, "Negatif 250D": { gain: [1.04, 1.01, 0.95], contrast: 0.3, fade: 0.02 }, "Tirage Positif Chaud": { contrast: 0.75, gain: [1.05, 1, 0.92], shadowTint: [0, 0.01, 0.02] }, "Tirage Positif Neutre": { contrast: 0.7, sat: 1.05 }, "Inversible Vif": { contrast: 0.55, sat: 1.35 }, "Trichrome Annees 50": { sat: 1.45, contrast: 0.5, gain: [1.06, 0.98, 0.96] }, "Super 8 Vacances": { gain: [1.12, 1.02, 0.84], fade: 0.06, sat: 0.95 }, "Sans Blanchiment": { bleach: 0.8, sat: 0.55, contrast: 0.25 }, "Pellicule Perimee": { fade: 0.08, lift: [0.05, 0.02, 0.06], gain: [1.02, 0.96, 0.9], sat: 0.75 }, "Instantane": { fade: 0.07, gain: [1.05, 1.02, 0.93], lift: [0.01, 0.03, 0.05], contrast: 0.3 } },
    Ambiance: { "Heure Doree": { gain: [1.14, 1.03, 0.8], gamma: [1.06, 1.02, 0.97] }, "Heure Bleue": { gain: [0.78, 0.92, 1.18], gamma: [0.95, 0.98, 1.06], sat: 0.9 }, "Nuit Americaine": { gain: [0.42, 0.55, 0.85], sat: 0.6, contrast: 0.35 }, "Clair de Lune": { gain: [0.62, 0.76, 1], sat: 0.45, contrast: 0.3 }, "Aube Brumeuse": { fade: 0.1, gain: [1.02, 0.98, 1.03], sat: 0.7 }, "Midi Ecrasant": { contrast: 0.7, gain: [1.1, 1.06, 0.95], sat: 0.92 }, "Orage": { gain: [0.8, 0.88, 0.95], sat: 0.55, contrast: 0.55 }, "Foret Profonde": { gain: [0.88, 1.04, 0.86], shadowTint: [-0.02, 0.02, 0.01], sat: 0.95 }, "Fond Marin": { gain: [0.6, 0.95, 1.08], shadowTint: [-0.03, 0.02, 0.06], sat: 0.95 }, "Desert": { gain: [1.12, 1, 0.78], contrast: 0.4 }, "Neige": { gain: [0.96, 1, 1.08], gamma: [1.1, 1.1, 1.12], sat: 0.75 }, "Lave": { gain: [1.2, 0.86, 0.7], contrast: 0.65, sat: 1.15 }, "Bougie": { gain: [1.1, 0.86, 0.58], contrast: 0.35, sat: 0.9 } },
    Stylise: { "Croise E6 C41": { shadowTint: [-0.05, 0.02, 0.09], highTint: [0.06, 0.05, -0.09], contrast: 0.65, sat: 1.2 }, "Cyberpunk": { hueShift: 14, shadowTint: [0.04, -0.03, 0.14], highTint: [0.06, -0.02, 0.05], sat: 1.3, contrast: 0.55 }, "Synthwave": { shadowTint: [0.08, -0.02, 0.16], highTint: [0.08, -0.05, 0.03], sat: 1.2 }, "Pastel": { sat: 0.7, fade: 0.09, gamma: [1.2, 1.18, 1.2] }, "Bande Dessinee": { contrast: 0.9, sat: 1.5 }, "Anime Ete": { gamma: [1.12, 1.12, 1.18], sat: 1.25, highTint: [0, 0.01, 0.03] }, "Reve": { fade: 0.06, gamma: [1.2, 1.12, 1.22], highTint: [0.03, 0, 0.04], sat: 0.85 }, "Toxique": { hueShift: -18, gain: [0.9, 1.12, 0.75], sat: 1.15, contrast: 0.45 }, "Vision Nocturne": { mono: [0.3, 0.6, 0.1], gain: [0.25, 1.1, 0.35], contrast: 0.5 }, "Thermique Froid": { mono: [0.4, 0.4, 0.2], shadowTint: [0, 0, 0.3], highTint: [0.1, 0, -0.35] } },
    "Noir et Blanc": { "Argentique Classique": { mono: [0.3, 0.59, 0.11], contrast: 0.45 }, "Film Noir": { mono: [0.3, 0.59, 0.11], contrast: 1.1 }, "Filtre Rouge": { mono: [0.85, 0.1, 0.05], contrast: 0.5 }, "Filtre Vert": { mono: [0.1, 0.8, 0.1], contrast: 0.35 }, "Orthochromatique": { mono: [0.02, 0.58, 0.4], contrast: 0.55 }, "Sepia": { mono: [0.33, 0.55, 0.12], gain: [1.08, 0.96, 0.78], fade: 0.03 }, "Selenium": { mono: [0.3, 0.59, 0.11], contrast: 0.4, shadowTint: [0.02, -0.01, 0.03] }, "Cyanotype": { mono: [0.3, 0.59, 0.11], shadowTint: [-0.02, 0.08, 0.28], gain: [0.86, 0.97, 1.05] }, "Mat Doux": { mono: [0.33, 0.5, 0.17], fade: 0.12 } },
    Technique: { "Contraste Leger": { contrast: 0.25 }, "Contraste Fort": { contrast: 0.8 }, "Rechauffer": { gain: [1.06, 1, 0.92] }, "Refroidir": { gain: [0.93, 1, 1.07] }, "Saturation Plus": { sat: 1.3 }, "Saturation Moins": { sat: 0.65 }, "Ouvrir les Ombres": { gamma: [1.25, 1.25, 1.25] } }
  };
  const rows = [];
  for (const [c, l] of Object.entries(G2)) for (const [n, g] of Object.entries(l)) put(rows, `studio-vault/luts/${c}/${n.replace(/ /g, "_")}.cube`, writeCube(buildLut(n, g)), OWN);
  done("luts", rows);
}
if (has("ir")) {
  const R = { hall: { w: 32, d: 45, h: 16, rt60: 2.4, damping: 0.35 }, cathedrale: { w: 38, d: 90, h: 30, rt60: 6.5, damping: 0.45 }, studio: { w: 6, d: 7, h: 3, rt60: 0.35, damping: 0.6 }, chambre: { w: 4, d: 5, h: 2.6, rt60: 0.5, damping: 0.7 }, plaque: { w: 3, d: 4, h: 2.4, rt60: 1.8, damping: 0.1 }, grotte: { w: 18, d: 30, h: 9, rt60: 3.8, damping: 0.55 }, couloir: { w: 2.2, d: 28, h: 3, rt60: 1.4, damping: 0.3 }, entrepot: { w: 40, d: 60, h: 12, rt60: 3.2, damping: 0.5 }, salle_de_bain: { w: 2.5, d: 3, h: 2.5, rt60: 0.9, damping: 0.12 }, donjon: { w: 10, d: 14, h: 5, rt60: 2.1, damping: 0.4 } };
  const rows = [];
  Object.entries(R).forEach(([n, r], i) => put(rows, `audio-vault/impulse-responses/${n}.wav`, encodeWav24(simulateRoomIR(r, 48e3, i + 3)), { ...OWN, source: "Salle simul\xE9e (sources-images + queue diffuse), pas un enregistrement de lieu r\xE9el" }));
  done("ir", rows);
}
function grain(w, h, sigma, amount, seed) {
  const r = rng(seed), a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i += 2) {
    const u = Math.sqrt(-2 * Math.log(r() || 1e-9)), t = r() * 6.28318;
    a[i] = u * Math.cos(t);
    if (i + 1 < a.length) a[i + 1] = u * Math.sin(t);
  }
  const R = Math.ceil(sigma * 2.5), k = Float32Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * sigma * sigma))), b = new Float32Array(w * h);
  let e = 0;
  const s = k.reduce((x, y) => x + y, 0);
  for (const q of k) e += (q / s) ** 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let i = -R; i <= R; i++) v += a[y * w + (x + i + w) % w] * k[i + R];
    b[y * w + x] = v / s;
  }
  const o = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
    let v = 0;
    for (let i = -R; i <= R; i++) v += b[(y + i + h) % h * w + x] * k[i + R];
    o[y * w + x] = Math.max(0, Math.min(255, 128 + v / s / e * amount));
  }
  return o;
}
if (has("overlays")) {
  const rows = [], W = 4096, H = 2160;
  for (const [n, s, a] of [["Grain_35mm_fin_4K", 0.7, 16], ["Grain_35mm_pousse_4K", 1.1, 26], ["Grain_16mm_4K", 1.9, 34], ["Grain_Super8_4K", 3, 44]]) put(rows, `studio-vault/overlays/Grain/${n}.png`, png(grain(W, H, s, a, Math.round(s * 100)), W, H, 1), { ...OWN, source: "Grain argentique synth\xE9tis\xE9, raccordable" });
  const jpg = async (n, px, w2, h2) => put(rows, `studio-vault/overlays/${n}.jpg`, await ff(["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${w2}x${h2}`, "-i", "pipe:0", "-frames:v", "1", "-q:v", "2", "-f", "mjpeg", "pipe:1"], Buffer.from(px.buffer)), OWN);
  const w = 3840, h = 2160, blob = async (n, seed, cols, cnt, f) => {
    const r = rng(seed), B = Array.from({ length: cnt }, () => ({ ...f(r), c: hex(cols[Math.floor(r() * cols.length)]) })), qw = w / 2, qh = h / 2, o = new Uint8Array(qw * qh * 3);
    for (let y = 0; y < qh; y++) for (let x = 0; x < qw; x++) {
      let R = 0, G2 = 0, Bb = 0;
      for (const b of B) {
        const d = Math.hypot((x / qw - b.x) / b.rx, (y / qh - b.y) * (qh / qw) / b.ry);
        if (d > 3) continue;
        const v = b.a * (b.edge ? d < 1 ? 0.55 + 0.45 * d ** 6 : Math.max(0, 1 - (d - 1) * 26) : Math.exp(-d * d));
        R += b.c[0] * v;
        G2 += b.c[1] * v;
        Bb += b.c[2] * v;
      }
      const i = (y * qw + x) * 3;
      o[i] = Math.min(255, R);
      o[i + 1] = Math.min(255, G2);
      o[i + 2] = Math.min(255, Bb);
    }
    await jpg(n, o, qw, qh);
  };
  await blob("Lumiere/Fuite_de_lumiere_chaude", 4, ["#ff7a1c", "#ffb347", "#d8330a"], 7, (r) => ({ x: r() < 0.5 ? r() * 0.2 : 1 - r() * 0.2, y: r(), rx: 0.12 + r() * 0.2, ry: 0.15 + r() * 0.3, a: 0.5 + r() * 0.5, edge: 0 }));
  await blob("Lumiere/Fuite_de_lumiere_magenta", 9, ["#c2245f", "#ff8a3c", "#7d2bbf"], 7, (r) => ({ x: r(), y: r() < 0.5 ? r() * 0.12 : 0.9 + r() * 0.1, rx: 0.2 + r() * 0.3, ry: 0.06 + r() * 0.12, a: 0.5 + r() * 0.5, edge: 0 }));
  await blob("Lumiere/Bokeh_ville", 21, ["#ffcf87", "#ff9a57", "#8fc7ff", "#ffffff"], 60, (r) => {
    const s = 0.012 + r() * 0.03;
    return { x: r(), y: 0.3 + r() * 0.6, rx: s, ry: s, a: 0.12 + r() * 0.4, edge: 1 };
  });
  await blob("Lumiere/Bokeh_sapin", 33, ["#ff5b4a", "#ffd15c", "#63d08a", "#6fa8ff"], 80, (r) => {
    const s = 8e-3 + r() * 0.02;
    return { x: r(), y: r(), rx: s, ry: s, a: 0.15 + r() * 0.45, edge: 1 };
  });
  const line = async (n, seed, f) => {
    const o = new Uint8Array(w * h * 3), r = rng(seed);
    f(r, (x, y, a, s = 1) => {
      const R = Math.ceil(s);
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        const X = Math.round(x) + i, Y = Math.round(y) + j;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const v = a * Math.max(0, 1 - Math.hypot(i, j) / (s + 0.5)), k = (Y * w + X) * 3;
        for (let c = 0; c < 3; c++) o[k + c] = Math.min(255, o[k + c] + v * 255);
      }
    });
    await jpg(n, o, w, h);
  };
  await line("Pellicule/Poussieres_et_rayures", 7, (r, dot) => {
    for (let i = 0; i < 260; i++) dot(r() * w, r() * h, 0.3 + r() * 0.6, 0.6 + r() * 3);
    for (let i = 0; i < 9; i++) {
      let x = r() * w;
      const y0 = r() * h * 0.5, y1 = y0 + h * (0.3 + r() * 0.6);
      for (let y = y0; y < y1; y++) {
        x += (r() - 0.5) * 0.5;
        if (r() > 0.12) dot(x, y, 0.18 + r() * 0.2, 0.7);
      }
    }
    for (let i = 0; i < 14; i++) {
      let x = r() * w, y = r() * h, a = r() * 6.28;
      for (let k = 0; k < 120 + r() * 160; k++) {
        a += (r() - 0.5) * 0.18;
        x += Math.cos(a);
        y += Math.sin(a);
        dot(x, y, 0.4, 0.9);
      }
    }
  });
  await line("Meteo/Pluie", 11, (r, dot) => {
    for (let i = 0; i < 1500; i++) {
      const z = r(), x = r() * w * 1.1, y = r() * h, L = 40 + z * 170;
      for (let k = 0; k < L; k++) dot(x - k * 0.13, y + k, (0.05 + z * 0.13) * Math.sin(k / L * 3.14), 0.6 + z);
    }
  });
  await line("Meteo/Neige", 13, (r, dot) => {
    for (let i = 0; i < 2600; i++) {
      const z = r() ** 3;
      dot(r() * w, r() * h, 0.35 + r() * 0.5, 1 + z * 15);
    }
  });
  await line("Meteo/Etoiles", 17, (r, dot) => {
    for (let i = 0; i < 6500; i++) {
      const m = r() ** 9;
      dot(r() * w, r() * h, 0.15 + m * 0.9 + r() * 0.15, 0.6 + m * 4);
    }
  });
  done("overlays", rows);
}
if (has("brushes")) {
  const rows = [], N = 256;
  const packs = {
    Huile: [["Brosse plate", "oil", { spacing: 0.03, flow: 0.7, mix: 0.6 }, (_d, x, y, n) => Math.abs(x) < 0.92 && Math.abs(y) < 0.3 ? n(x * 26, y * 1.2) * 1.4 - 0.25 : 0], ["Brosse langue de chat", "oil", { spacing: 0.03, flow: 0.75, mix: 0.6 }, (_d, x, y, n) => Math.hypot(x, y * 2.1) < 0.9 ? n(x * 22, y * 2) * 1.3 - 0.15 : 0], ["Couteau", "oil", { spacing: 0.02, flow: 0.95, mix: 0.35 }, (_d, x, y, n) => Math.abs(x) < 0.95 && Math.abs(y) < 0.09 ? 0.75 + n(x * 9, y * 30) * 0.4 : 0], ["Eventail", "oil", { spacing: 0.04, flow: 0.6, mix: 0.5 }, (d, x, y, n) => {
      const a = Math.atan2(y + 0.9, x);
      return y > -0.75 && Math.hypot(x, y + 0.9) < 1.25 && Math.hypot(x, y + 0.9) > 0.85 && Math.abs(a - 1.57) < 0.85 ? (Math.sin(a * 46) > 0.1 ? 0.9 : 0) * (0.5 + n(x * 9, y * 9)) : d * 0;
    }]],
    Aquarelle: [["Lavis granuleux", "watercolor", { spacing: 0.1, flow: 0.08, opacity: 0.7, mix: 0.4, grain: 0.5 }, (d, x, y, n) => d + (n(x * 4, y * 4) - 0.5) * 0.3 < 0.85 ? 0.45 + 0.5 * Math.max(0, d) ** 5 + (n(x * 30, y * 30) - 0.5) * 0.4 : 0], ["Bord humide", "watercolor", { spacing: 0.07, flow: 0.06, opacity: 0.8, mix: 0.45, grain: 0.2 }, (d, x, y, n) => {
      const q = d + (n(x * 3, y * 3) - 0.5) * 0.25;
      return q < 0.88 ? 0.25 + 0.75 * Math.max(0, (q - 0.55) / 0.33) ** 3 : 0;
    }], ["Eclaboussures", "watercolor", { spacing: 0.55, flow: 0.5, jitter: 0.6, mix: 0.1, grain: 0.1 }, (_d, x, y, n) => n(x * 9, y * 9) > 0.72 && Math.hypot(x, y) < 0.95 ? 0.85 : 0]],
    Crayons: [["Graphite HB", "charcoal", { spacing: 0.09, flow: 0.35, grain: 0.75, sizePressure: 0.4 }, (d, x, y, n) => (d < 0.8 ? 0.5 + n(x * 28, y * 28) * 0.5 : 0) * (1 - d)], ["Graphite 6B", "charcoal", { spacing: 0.06, flow: 0.55, grain: 0.7, sizePressure: 0.35 }, (d, x, y, n) => d < 0.9 ? 0.35 + n(x * 18, y * 18) * 0.75 : 0], ["Craie seche", "charcoal", { spacing: 0.06, flow: 0.6, grain: 0.85, sizePressure: 0.1 }, (_d, x, y, n) => Math.abs(x) < 0.85 && Math.abs(y) < 0.6 ? n(x * 13, y * 13) > 0.42 ? 0.9 : 0.1 : 0], ["Pastel gras", "gouache", { spacing: 0.05, flow: 0.7, grain: 0.6, mix: 0.25 }, (d, x, y, n) => d + (n(x * 7, y * 7) - 0.5) * 0.25 < 0.82 ? 0.6 + n(x * 20, y * 20) * 0.5 : 0]],
    "Encre et manga": [["Plume G", "ink", { spacing: 0.04, flow: 1, sizePressure: 1 }, (d) => Math.min(1, Math.max(0, (0.92 - d) * 24))], ["Pinceau japonais", "ink", { spacing: 0.035, flow: 0.95, sizePressure: 0.9, grain: 0.2 }, (d, x, y, n) => d < 0.92 ? n(x * 20, y * 3) > 0.3 ? 1 : 0.35 : 0], ["Feutre biseaute", "marker", { spacing: 0.03, flow: 1, opacity: 0.75, sizePressure: 0 }, (_d, x, y) => Math.abs(x) < 0.95 && Math.abs(y) < 0.22 ? 1 : 0], ["Hachures", "ink", { spacing: 0.35, flow: 0.9, sizePressure: 0.3 }, (d, _x, y) => d < 0.95 && Math.abs((y * 5 + 50) % 1 - 0.5) < 0.13 ? 1 : 0]],
    Nature: [["Feuillage", "gouache", { spacing: 0.3, flow: 0.9, jitter: 0.5, sizePressure: 0.4 }, (_d, x, y) => {
      let v = 0;
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4, r = 0.18 + i % 3 * 0.24, X = x - Math.cos(a) * r, Y = y - Math.sin(a) * r, u = X * Math.cos(a * 1.7) + Y * Math.sin(a * 1.7), w = -X * Math.sin(a * 1.7) + Y * Math.cos(a * 1.7);
        if ((u / 0.24) ** 2 + (w / 0.1) ** 2 < 1) v = 0.75 + i % 2 * 0.25;
      }
      return v;
    }], ["Herbe", "gouache", { spacing: 0.22, flow: 0.9, jitter: 0.35 }, (_d, x, y) => {
      let v = 0;
      for (let i = 0; i < 11; i++) {
        const b = -0.8 + i * 0.16, t = (0.9 - y) / 1.7;
        if (t > 0 && t < 1 && Math.abs(x - b - Math.sin(i * 1.9) * 0.35 * t * t) < 0.05 * (1 - t)) v = 1;
      }
      return v;
    }], ["Nuage", "watercolor", { spacing: 0.16, flow: 0.12, jitter: 0.25, mix: 0.1 }, (d, x, y, n) => Math.max(0, 1 - d - (n(x * 4, y * 4) - 0.4) * 0.9) * 0.9], ["Roche", "gouache", { spacing: 0.2, flow: 0.8, jitter: 0.2 }, (d, x, y, n) => d < 0.95 && Math.abs(n(x * 5, y * 5) - 0.5) > 0.12 ? 0.9 : 0.15 * +(d < 0.95)], ["Ecorce", "oil", { spacing: 0.1, flow: 0.8, mix: 0.2 }, (d, x, y, n) => d < 0.9 && n(x * 14, y * 2.4) > 0.48 ? 0.95 : 0], ["Etincelles", "ink", { spacing: 0.7, flow: 1, jitter: 0.9, sizePressure: 0.5 }, (d, x, y) => Math.min(1, Math.max(0, 0.05 / (Math.abs(x) + 0.02) + 0.05 / (Math.abs(y) + 0.02) - 1.1) * Math.max(0, 1 - d))]]
  };
  for (const [pack, list] of Object.entries(packs)) {
    const defs = list.map(([name, kind, o, f], i) => {
      const r = rng(i * 77 + pack.length), T = Float32Array.from({ length: 4096 }, () => r()), n = (x, y) => {
        x += 300;
        y += 300;
        const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, g = (p, q) => T[p * 37 + q * 113 & 4095], s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
        return (g(a, b) * (1 - s) + g(a + 1, b) * s) * (1 - t) + (g(a, b + 1) * (1 - s) + g(a + 1, b + 1) * s) * t;
      };
      const px = new Uint8Array(N * N * 4), tip = `${name.replace(/ /g, "_")}.png`;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        let v = 0;
        for (let k = 0; k < 4; k++) {
          const X = (x + (k & 1) * 0.5) / N * 2 - 1, Y = (y + (k >> 1) * 0.5) / N * 2 - 1;
          v += Math.max(0, Math.min(1, f(Math.hypot(X, Y), X, Y, n)));
        }
        const e = (y * N + x) * 4;
        px[e] = px[e + 1] = px[e + 2] = 0;
        px[e + 3] = v / 4 * 255;
      }
      put(rows, `studio-vault/brushes/${pack}/${tip}`, png(px, N, N, 4), OWN);
      return { id: `${pack}-${i}`, name: `${pack} : ${name}`, kind, tip, spacing: 0.06, flow: 0.8, opacity: 1, sizePressure: 0.35, flowPressure: 0.3, jitter: 0, mix: 0, grain: 0.1, ...o };
    });
    put(rows, `studio-vault/brushes/${pack}/pack.json`, JSON.stringify({ name: pack, brushes: defs }, null, 1), OWN);
  }
  done("brushes", rows);
}
if (has("tilesets")) {
  const rows = [], TH = {
    Prairie: { top: ["#3f7a34", "#5fa044", "#8ac85a"], body: ["#5a3d28", "#7a5436", "#96693f"], line: "#2a2018", deco: ["#d84c4c", "#f0c84a", "#e8e8f0"], kind: "herbe" },
    Foret: { top: ["#234a33", "#34684a", "#4f8d5c"], body: ["#3b2c25", "#523d30", "#6d523c"], line: "#17120f", deco: ["#b4533c", "#c9a15a", "#7d5aa0"], kind: "herbe" },
    Automne: { top: ["#a5502a", "#cf7a34", "#eba94e"], body: ["#4a3226", "#664532", "#825b40"], line: "#231712", deco: ["#c8322b", "#f0c84a", "#8a5a3c"], kind: "herbe" },
    Neige: { top: ["#a9c4dc", "#d5e6f2", "#ffffff"], body: ["#4c5a74", "#63748f", "#8092ab"], line: "#262d3d", deco: ["#7fb7e0", "#dcecf7", "#4c5a74"], kind: "herbe" },
    Desert: { top: ["#c8944a", "#e3b566", "#f5d68c"], body: ["#9a6238", "#b87a45", "#cf9557"], line: "#4f2f1d", deco: ["#4f8d4a", "#7bb65a", "#e8dcc0"], kind: "lisse" },
    Donjon: { top: ["#4a4a58", "#626271", "#858596"], body: ["#2c2c37", "#3a3a47", "#4b4b5a"], line: "#15151c", deco: ["#e59a3a", "#a83232", "#c8c8d2"], kind: "pierre" },
    Volcan: { top: ["#c8360f", "#f0761c", "#ffc23d"], body: ["#2a2024", "#3c2d31", "#523d40"], line: "#120c0e", deco: ["#ffc23d", "#f0761c", "#7a6266"], kind: "pierre" },
    Station: { top: ["#5b7488", "#7f9bb0", "#b2c9d8"], body: ["#28323c", "#35424f", "#475766"], line: "#131a20", deco: ["#4ad0c0", "#e3563f", "#f0c84a"], kind: "pierre" }
  };
  let si = 1;
  for (const [name, t] of Object.entries(TH)) {
    const S = 16, W = 16 * S, H = 4 * S, px = new Uint8Array(W * H * 4), r = rng(si++ * 991), set = (x, y, h) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const c = hex(h), i = (y * W + x) * 4;
      px[i] = c[0];
      px[i + 1] = c[1];
      px[i + 2] = c[2];
      px[i + 3] = 255;
    };
    const body = (ox, oy, v) => {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        let c = t.body[1];
        if (t.kind === "pierre") {
          const row = y >> 2, off = (row & 1) * 4, m = x + off & 7;
          c = (y & 3) === 3 || m === 7 ? t.body[0] : (y & 3) === 0 && m < 6 ? t.body[2] : t.body[1];
        } else {
          const q = Math.sin(x * 1.7 + v * 3 + Math.sin(y * 1.1) * 2) + Math.cos(y * 1.9 - v + x * 0.4);
          c = q > 1.25 ? t.body[2] : q < -1.1 ? t.body[0] : t.body[1];
        }
        set(ox + x, oy + y, c);
      }
    };
    for (let m = 0; m < 16; m++) {
      const ox = m * S;
      body(ox, 0, m);
      for (let i = 0; i < S; i++) {
        if (!(m & 1)) {
          const d = 3 + (t.kind === "pierre" ? 0 : Math.round((Math.sin(i * 1.3) + Math.sin(i * 0.78 + 2)) * 0.9));
          for (let y = 0; y < d; y++) set(ox + i, y, y === 0 ? t.top[2] : y < d - 1 ? t.top[1] : t.top[0]);
          set(ox + i, d, t.line);
        }
        if (!(m & 2)) {
          set(ox + 15, i, t.line);
          if (i > 3) set(ox + 14, i, t.body[0]);
        }
        if (!(m & 8)) {
          set(ox, i, t.line);
          if (i > 3) set(ox + 1, i, t.body[2]);
        }
        if (!(m & 4)) {
          set(ox + i, 15, t.line);
          if (i > 0 && i < 15) set(ox + i, 14, t.body[0]);
        }
      }
    }
    for (let m = 0; m < 16; m++) {
      const ox = m * S, oy = S;
      body(ox, oy, m + 20);
      for (let k = 0; k < 1 + m % 4; k++) {
        const a = 2 + Math.floor(r() * 10), b = 2 + Math.floor(r() * 10);
        set(ox + a, oy + b, t.body[2]);
        set(ox + a + 1, oy + b, t.body[2]);
        set(ox + a, oy + b + 1, t.body[0]);
        set(ox + a + 1, oy + b + 1, t.line);
      }
    }
    for (let m = 0; m < 16; m++) {
      const ox = m * S, oy = 2 * S, d = t.deco[m % 3], k = m >> 2;
      if (k === 0) {
        for (let i = 0; i < 5; i++) {
          const x = 2 + i * 3, hh = 3 + Math.floor(r() * 5);
          for (let y = 0; y < hh; y++) set(ox + x + (y > 3 ? 1 : 0), oy + 15 - y, y > hh - 2 ? t.top[2] : t.top[1]);
        }
        if (m) {
          set(ox + 8, oy + 7, d);
          set(ox + 7, oy + 8, d);
          set(ox + 9, oy + 8, d);
          set(ox + 8, oy + 9, d);
          set(ox + 8, oy + 8, t.deco[1]);
        }
      } else if (k === 1) {
        const R = 3 + (m & 3);
        for (let y = -R; y <= 0; y++) for (let x = -R; x <= R; x++) if (x * x + y * y * 1.6 <= R * R) set(ox + 8 + x, oy + 15 + y, x + y < -R * 0.7 ? t.body[2] : x > R * 0.4 ? t.body[0] : t.body[1]);
      } else if (k === 2) {
        for (let y = 5; y < 16; y++) for (let x = 3; x < 13; x++) set(ox + x, oy + y, y === 5 || y === 15 || x === 3 || x === 12 ? t.line : (m & 1 ? x - 3 === y - 5 || 12 - x === y - 5 : y % 4 === 1) ? t.body[0] : t.body[2]);
      } else {
        for (let y = 6; y < 16; y++) {
          set(ox + 7, oy + y, t.body[2]);
          set(ox + 8, oy + y, t.body[0]);
        }
        for (let y = -3; y <= 2; y++) for (let x = -3 + Math.abs(y >> 1); x <= 3 - Math.abs(y >> 1); x++) set(ox + 8 + x, oy + 4 + y, y < 0 ? t.deco[1] : d);
      }
    }
    for (let m = 0; m < 16; m++) {
      const ox = m * S, oy = 3 * S;
      if (m < 6) {
        for (let x = 0; x < S; x++) {
          const e = m === 0 && x === 0 || m === 2 && x === 15;
          for (let y = 0; y < 5; y++) set(ox + x, oy + y, y === 4 || e ? t.line : y === 0 ? t.top[2] : t.top[1]);
        }
      } else if (m < 10) {
        const w = m - 6;
        for (let y = 3; y < 16; y++) for (let x = 0; x < S; x++) {
          const s = Math.sin((x + w * 4) * 0.785) * 1.2 + 4;
          if (y >= s) set(ox + x, oy + y, y < s + 1 ? t.deco[2] : y < s + 3 ? t.top[2] : t.top[0]);
        }
      } else {
        for (let i = 0; i < 4; i++) for (let y = 0; y < 7; y++) for (let x = -(y >> 2) - (y > 5 ? 1 : 0); x <= (y >> 2) + (y > 5 ? 1 : 0); x++) set(ox + 2 + i * 4 + x, m % 2 ? oy + 9 + y : oy + 6 - y, x < 0 ? "#e8e8f0" : "#8a8a9a");
      }
    }
    put(rows, `studio-vault/tilesets/${name}_16x16.png`, png(px, W, H, 4), OWN);
    const K = 4, up = new Uint8Array(W * K * H * K * 4);
    for (let y = 0; y < H * K; y++) for (let x = 0; x < W * K; x++) {
      const a = ((y >> 2) * W + (x >> 2)) * 4, b = (y * W * K + x) * 4;
      up[b] = px[a];
      up[b + 1] = px[a + 1];
      up[b + 2] = px[a + 2];
      up[b + 3] = px[a + 3];
    }
    put(rows, `studio-vault/tilesets/HD_64x64/${name}_64x64.png`, png(up, W * K, H * K, 4), OWN);
  }
  put(rows, "studio-vault/tilesets/LISEZMOI.md", "# Tilesets\n\nChaque planche fait 16 colonnes \xD7 4 lignes.\n\n- Ligne 1 : autotile 4 bits. Le num\xE9ro de colonne est la somme des voisins pleins : haut 1, droite 2, bas 4, gauche 8.\n- Ligne 2 : variantes de remplissage.\n- Ligne 3 : d\xE9cors (herbes, roches, caisses, panneaux).\n- Ligne 4 : plateformes, liquide anim\xE9 en 4 images (colonnes 7 \xE0 10), pointes.\n", OWN);
  done("tilesets", rows);
}
async function packGlb(zip, file) {
  const j = JSON.parse(await zip.file(file).async("string")), base = path.posix.dirname(file), parts = [];
  let off = 0;
  const add = (b) => {
    const at2 = off, pad = (4 - b.length % 4) % 4;
    parts.push(b, Buffer.alloc(pad));
    off += b.length + pad;
    return at2;
  }, load = async (u) => {
    if (u.startsWith("data:")) return Buffer.from(u.split(",")[1], "base64");
    const f = zip.file(path.posix.normalize(`${base}/${decodeURIComponent(u)}`));
    if (!f) throw new Error(`${file} : ${u} absent`);
    return Buffer.from(await f.async("uint8array"));
  };
  const at = [];
  for (const b of j.buffers || []) at.push(add(await load(b.uri)));
  for (const v of j.bufferViews || []) {
    v.byteOffset = (v.byteOffset || 0) + at[v.buffer];
    v.buffer = 0;
  }
  for (const im of j.images || []) if (im.uri) {
    const b = await load(im.uri);
    j.bufferViews.push({ buffer: 0, byteOffset: add(b), byteLength: b.length });
    im.bufferView = j.bufferViews.length - 1;
    im.mimeType = /\.jpe?g$/i.test(im.uri) ? "image/jpeg" : "image/png";
    delete im.uri;
  }
  j.buffers = [{ byteLength: off }];
  let s = Buffer.from(JSON.stringify(j));
  s = Buffer.concat([s, Buffer.alloc((4 - s.length % 4) % 4, 32)]);
  const bin = Buffer.concat(parts), h = Buffer.alloc(20), k = Buffer.alloc(8);
  h.write("glTF", 0, "latin1");
  h.writeUInt32LE(2, 4);
  h.writeUInt32LE(28 + s.length + bin.length, 8);
  h.writeUInt32LE(s.length, 12);
  h.write("JSON", 16, "latin1");
  k.writeUInt32LE(bin.length);
  k.write("BIN\0", 4, "latin1");
  return Buffer.concat([h, s, k, bin]);
}
if (has("models")) {
  const rows = [], CAT = [[/Skeletons/, "Creatures"], [/Adventures/, "Personnages"], [/City/, "Ville"], [/Dungeon/, "Donjon"], [/Furniture/, "Mobilier"], [/Halloween/, "Halloween"], [/Hexagon/, "Medieval"], [/Prototype/, "Prototype"], [/Restaurant/, "Restaurant"], [/Space/, "Spatial"]];
  for (const z of fs.readdirSync(path.join(C, "zips")).filter((f) => f.endsWith(".zip"))) {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(C, "zips", z))), cat = CAT.find(([r]) => r.test(z))[1], repo = z.replace(".zip", ""), m = { source: `https://github.com/KayKit-Game-Assets/${repo}`, license: "CC0-1.0", author: "Kay Lousberg (KayKit)" };
    for (const f of Object.keys(zip.files).filter((x) => /\.(glb|gltf)$/i.test(x) && !x.includes(".."))) {
      const n = path.posix.basename(f).replace(/\.(gltf\.glb|glb|gltf)$/i, "").replace(/[^\w-]/g, "_"), weapon = /(sword|axe|bow|dagger|staff|shield|wand|crossbow|arrow|quiver|blade|spellbook)/i.test(n) && /Character/.test(z), car = /(^car_|truck|rover|lander|spaceship|boat|ship)/i.test(n);
      put(rows, `studio-vault/models/${weapon ? "Armes" : car ? "Vehicules" : cat}/${n}.glb`, f.endsWith(".gltf") ? await packGlb(zip, f) : await zip.file(f).async("uint8array"), m);
    }
    const lic = Object.keys(zip.files).find((x) => /license/i.test(x));
    if (lic) put(rows, `studio-vault/models/licences/${repo}.txt`, await zip.file(lic).async("uint8array"), m);
  }
  done("models", rows);
}
if (has("fonts")) {
  const F = "bangers/Bangers-Regular luckiestguy/LuckiestGuy-Regular@apache pressstart2p/PressStart2P-Regular vt323/VT323-Regular silkscreen/Silkscreen-Regular silkscreen/Silkscreen-Bold bebasneue/BebasNeue-Regular righteous/Righteous-Regular creepster/Creepster-Regular metalmania/MetalMania-Regular pirataone/PirataOne-Regular medievalsharp/MedievalSharp blackopsone/BlackOpsOne-Regular bungee/Bungee-Regular bungeeshade/BungeeShade-Regular monoton/Monoton-Regular lobster/Lobster-Regular pacifico/Pacifico-Regular permanentmarker/PermanentMarker-Regular@apache patrickhand/PatrickHand-Regular indieflower/IndieFlower-Regular gloriahallelujah/GloriaHallelujah comicneue/ComicNeue-Regular comicneue/ComicNeue-Bold anton/Anton-Regular russoone/RussoOne-Regular specialelite/SpecialElite-Regular@apache audiowide/Audiowide-Regular pixelifysans/PixelifySans%5Bwght%5D orbitron/Orbitron%5Bwght%5D cinzel/Cinzel%5Bwght%5D caveat/Caveat%5Bwght%5D oswald/Oswald%5Bwght%5D reggaeone/ReggaeOne-Regular rocknrollone/RocknRollOne-Regular pottaone/PottaOne-Regular yujisyuku/YujiSyuku-Regular jersey10/Jersey10-Regular".split(" ");
  const rows = [], bad = [], get = async (u) => {
    for (let i = 0; ; i++) {
      const r = await fetch(u, { signal: AbortSignal.timeout(9e4) }).catch(() => null);
      if (r?.ok) return Buffer.from(await r.arrayBuffer());
      if (i > 3 || r?.status === 404) throw new Error(`${r?.status} ${u}`);
    }
  };
  await pool(F, 6, async (x) => {
    const [p, a] = x.split("@"), lic = a || "ofl", d = p.split("/")[0], n = decodeURIComponent(p.split("/")[1]).replace("[wght]", "-Variable");
    try {
      const cf = path.join(C, "fonts", `${n}.ttf`);
      let b;
      if (fs.existsSync(cf)) b = fs.readFileSync(cf);
      else {
        b = await get(`https://raw.githubusercontent.com/google/fonts/main/${lic}/${p}.ttf`);
        fs.mkdirSync(path.dirname(cf), { recursive: true });
        fs.writeFileSync(cf, b);
      }
      const m = { source: `https://github.com/google/fonts/tree/main/${lic}/${d}`, license: lic === "ofl" ? "OFL-1.1" : "Apache-2.0", author: `Google Fonts, ${d}` };
      put(rows, `studio-vault/fonts/${n}.ttf`, b, m);
      if (!rows.some((q) => q.file.endsWith(`licences/${d}.txt`))) put(rows, `studio-vault/fonts/licences/${d}.txt`, await get(`https://raw.githubusercontent.com/google/fonts/main/${lic}/${d}/${lic === "ofl" ? "OFL" : "LICENSE"}.txt`), m);
    } catch (e) {
      bad.push(String(e.message));
    }
  });
  done("fonts", rows);
  if (bad.length) console.log("\xC9checs :", bad);
}
var dualMono = (b) => {
  if (b.readUInt16LE(22) !== 2) return false;
  const d = b.indexOf("data") + 8;
  for (let i = d; i + 6 <= b.length; i += 6) if (Math.abs(b.readIntLE(i, 3) - b.readIntLE(i + 3, 3)) > 1) return false;
  return true;
};
if (has("sounds")) {
  const dir = path.join(C, "sounds"), list = JSON.parse(fs.readFileSync(path.join(dir, "files.json"), "utf8")), rows = [], bad = [], used = /* @__PURE__ */ new Set();
  const R = [
    [/Stradex|musicjingles|sfx-loops/i, "Musique"],
    [/kenney_(interface|ui)|sfxmint\/.*(click|tap|notification|ui-|button|beep|chime|pop)|interface|menu/i, "UI"],
    [/foot|step[-_ 0-9]|steps|walk|tiptoe|cartoon-run/i, "Pas"],
    [/creature|monster|zombie|dolphin|camel|growl|roar|\b(dog|cat|horse|cow|wolf|lion|pig|sheep|goat|frog)\b/i, "Creatures"],
    [/sci-?fi|laser|robot|space|digital|retro|synth|phase|electro|force_?field|thruster|computer|data-/i, "Sci-Fi"],
    [/whoosh|woosh|cinematic|riser|drone|boom|choir|crowd|applause|suspense|heartbeat|ambience|walla/i, "Cinema"],
    [/rain|wind|water|splash|slime|mud|thunder|bird|owl|crow|cricket|fire|forest|ocean|wave|river|leaf|leaves|cave|ice|snow|bubbl|insect|blizzard|stream/i, "Nature"],
    [/impact|hit|punch|sword|knife|blade|axe|gun|shot|bang|explo|slash|arrow|chain|metal|fight|chop|break|fall|smash|crash|shield|draw/i, "Combat"]
  ];
  await pool(list, 14, async (f) => {
    const src = path.join(dir, f.to);
    if (!fs.existsSync(src)) {
      bad.push(`absent ${f.to}`);
      return;
    }
    const folder = f.to.split("/")[0], cat = R.find(([r]) => r.test(f.to))?.[1] || "Objets", pk = folder.replace(/^(\d+-)?cc0-|-?sfx|kenney_/gi, "").replace(/[^\w]+/g, "_").replace(/^_|_$/g, ""), bn = path.basename(f.to).replace(/\.\w+$/, "").replace(/[^\w-]+/g, "_");
    let n = folder === "sfxmint" ? bn : `${pk}_${bn}`, k = 2;
    const b0 = n;
    while (used.has(`${cat}/${n}`.toLowerCase())) n = `${b0}_${k++}`;
    used.add(`${cat}/${n}`.toLowerCase());
    const rel = `audio-vault/foley/${cat}/${n}.wav`, out = path.join(V, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    try {
      await ff(["-y", "-i", src, "-map", "0:a:0", "-map_metadata", "-1", "-ar", "48000", "-c:a", "pcm_s24le", "-rf64", "never", out]);
      if (dualMono(fs.readFileSync(out))) await ff(["-y", "-i", src, "-map", "0:a:0", "-map_metadata", "-1", "-af", "pan=mono|c0=c0", "-ar", "48000", "-c:a", "pcm_s24le", out]);
      const b = fs.readFileSync(out);
      rows.push({ file: rel, bytes: b.length, sha256: crypto.createHash("sha256").update(b).digest("hex"), source: f.url, license: "CC0-1.0", author: folder === "sfxmint" ? "SFXMint" : `${folder} (CC0-Public-Domain-Sounds)` });
    } catch (e) {
      bad.push(`${f.to}: ${e.message}`);
    }
  });
  done("sounds", rows);
  console.log(Object.entries(rows.reduce((a, r) => {
    const c = r.file.split("/")[2];
    a[c] = (a[c] || 0) + 1;
    return a;
  }, {})));
  if (bad.length) console.log("\xC9checs :", bad.length, bad.slice(0, 5));
  process.exitCode = bad.length ? 1 : 0;
}
