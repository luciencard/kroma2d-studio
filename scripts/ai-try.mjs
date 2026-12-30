// Essai réel de l'IA locale : node scripts/ai-try.mjs <image> <dossier-sortie> [tâches,...]
import { createRequire } from 'node:module'; import { execFileSync } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs';
const root = path.resolve(import.meta.dirname, '..'), { createAiCore } = createRequire(import.meta.url)(path.join(root, 'electron/ai-core.cjs')), ff = path.join(root, 'vendor/bin/ffmpeg.exe');
const [file, out, list = 'status'] = process.argv.slice(2);
export const read = (f, w = 512, h = 512) => ({ width: w, height: h, data: new Uint8ClampedArray(execFileSync(ff, ['-v', 'error', '-i', f, '-vf', `scale=${w}:${h}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e9 })) });
export const write = (f, im, fmt = 'rgba') => execFileSync(ff, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', fmt, '-s', `${im.width}x${im.height}`, '-i', '-', f], { input: Buffer.from(im.data.buffer, im.data.byteOffset, im.data.byteLength) });
const core = createAiCore({ modelsDir: path.join(root, 'vendor/ai-models'), log: (m) => console.log('LOG', m) }), im = read(file), o = (n) => path.join(out, n);
const shift = (a, dx) => { const d = new Uint8ClampedArray(a.data.length); for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) { const s = (y * a.width + Math.max(0, x - dx)) * 4, t = (y * a.width + x) * 4; for (let c = 0; c < 4; c++) d[t + c] = a.data[s + c]; } return { ...a, data: d }; };
const T = {
  face: async () => { const r = await core.run('face', { image: im }); console.log(r.found, r.score, r.rollDeg, 'yeux', r.landmarks[33], r.landmarks[263], 'bouche', r.landmarks[13]); console.log(Object.entries(r.blendshapes).filter((x) => x[1] > 0.3).join(' ')); const c = { ...im, data: new Uint8ClampedArray(im.data) }; for (const p of r.landmarks) { const i = (Math.round(p[1] * 511) * 512 + Math.round(p[0] * 511)) * 4; c.data[i] = 0; c.data[i + 1] = 255; c.data[i + 2] = 0; } write(o('face.png'), c); },
  up: async () => { const s = read(file, 128, 128); write(o('up4.png'), (await core.run('upscale', { image: s, scale: 4 })).image); write(o('up2.png'), (await core.run('upscale', { image: s, scale: 2 })).image); },
  rife: async () => { const b = shift(im, 24), r = await core.run('interpolate', { a: im, b, times: [0.5] }), m = shift(im, 12); let e = 0, e0 = 0; for (let i = 0; i < m.data.length; i++) { e += Math.abs(m.data[i] - r.frames[0].data[i]); e0 += Math.abs(m.data[i] - (im.data[i] + b.data[i]) / 2); } console.log('erreur RIFE', e / m.data.length, 'fondu', e0 / m.data.length); write(o('rife.png'), r.frames[0]); },
  bg: async () => { for (const m of ['birefnet', 'isnet', 'isnetAnime']) try { write(o(`bg-${m}.png`), (await core.run('removeBackground', { image: im, model: m })).image); } catch (e) { console.log(m, e.message); } },
  depth: async () => { const d = await core.run('depth', { image: im }); write(o('depth.png'), { ...d, data: d.depth }, 'gray16le'); },
  pose: async () => { const r = await core.run('pose', { image: im }), r2 = await core.run('pose', { image: im }); console.log(r.found, r.score, r2.score); const c = { ...im, data: new Uint8ClampedArray(im.data) }; r.landmarks?.forEach((p) => { for (let y = -3; y < 4; y++) for (let x = -3; x < 4; x++) { const X = Math.round(p[0] * 512) + x, Y = Math.round(p[1] * 512) + y; if (X >= 0 && Y >= 0 && X < 512 && Y < 512) c.data.set(p[3] > 0.5 ? [0, 255, 0] : [255, 0, 0], (Y * 512 + X) * 4); } }); write(o('pose.png'), c); },
  movenet: async () => { const r = await core.run('poseFast', { image: im }); console.log(r.score, r.landmarks.slice(0, 7)); },
};
for (const t of list.split(',')) if (T[t]) { console.log('#', t); await T[t](); }
console.table((await core.run('status')).models.filter((m) => m.runs).map((m) => ({ id: m.id, backend: m.backend, ms: m.lastMs, load: m.loadMs, runs: m.runs })));
await core.dispose();
