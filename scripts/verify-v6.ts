/** Vérifie les moteurs v6 (calcul pur) et l'intégrité du coffre hors-ligne. npm run test:v6 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openSoundFont } from '../src/engine/v6/soundfont';
import { composeSong, renderSong, encodeWav24, decodeWav, encodeMidi, convolve, songSeconds, makeTrack } from '../src/engine/v6/daw';
import { parseCube, sampleLut, buildLut, writeCube } from '../src/engine/v6/lut';
import { mixPigments, BRUSHES, buildTip } from '../src/engine/v6/paint';
import { layoutPanels, toneCoverage, speedLines, wrapText } from '../src/engine/v6/manga';
import { makePanel, storyDuration, panelAtTime, timecode, buildStoryboardPdf } from '../src/engine/v6/storyboard';
import { normalFromDepth, encodePng16, detectPixelGrid, smartDownscale } from '../src/engine/v6/imaging';
import { COMP_DEFS, COMP_PRESETS, connectNodes, maskAt, makeCompNode } from '../src/engine/v6/compositor';
import { retimePlan, jointAngles, type Pt4 } from '../src/engine/v6/ai';

const V = path.resolve(import.meta.dirname, '../vendor'); let failed = 0;
const test = async (name: string, f: () => unknown) => { if (process.env.KROMA_SANS_RESSOURCES && /^(soundfont |LUT du coffre|manifestes : |bruitages 24)/.test(name)) { console.log(`SAUTÉ [${name}] : demande les sons ou les modèles d'IA, absents ici`); return; } const t = Date.now(); try { const r = await f(); console.log(`PASS [${name}] ${r ?? ''} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL [${name}] ${(e as Error).message}`); } };
const near = (a: number, b: number, e: number, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} ≠ ${b} ±${e}`);
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

for (const f of ['GeneralUser-GS.sf2', 'MuseScore_General.sf2']) await test(`soundfont ${f}`, async () => {
  const p = path.join(V, 'audio-vault/soundfonts', f), h = fs.openSync(p, 'r');
  try {
    const sf = await openSoundFont({ size: fs.fstatSync(h).size, read: async (o: number, l: number) => { const b = Buffer.alloc(l); fs.readSync(h, b, 0, l, o); return new Uint8Array(b); } } as never);
    const song = composeSong('orchestral', { bars: 2, seed: 1 }), r = await renderSong(song, sf, null, { sampleRate: 48000 });
    const e = r.mix.L.reduce((a, v) => a + v * v, 0) / r.mix.L.length; assert.ok(e > 1e-6, 'silence'); assert.ok(r.mix.L.every(Number.isFinite), 'NaN'); assert.ok(r.peakDb <= 0.01, `crête ${r.peakDb} dB`); assert.equal(r.stems.length, song.tracks.length);
    return `${sf.presets.length} instruments, crête ${r.peakDb.toFixed(1)} dB`;
  } finally { fs.closeSync(h); }
});
await test('synthé chip : justesse', async () => {
  const song = { ...composeSong('chiptune', { bars: 1, bpm: 60, seed: 1 }), tracks: [makeTrack({ engine: 'chip', wave: 'triangle', notes: [{ id: 'a', start: 0, dur: 4, key: 69, vel: 100 }] })] };
  const { mix } = await renderSong(song, null, null, { sampleRate: 48000 }); let z = 0; for (let i = 24001; i <= 72000; i++) if (mix.L[i - 1] < 0 && mix.L[i] >= 0) z++; near(z, 440, 2, 'la 440'); return `${z} Hz`;
});
await test('convolution FFT = directe', () => {
  const r = (n: number, s: number) => Float32Array.from({ length: n }, (_, i) => Math.sin(i * s) * 0.5), x = r(300, 0.7), h = r(90, 1.3), y = convolve(x, h);
  for (const n of [0, 45, 150, 299]) { let d = 0; for (let k = 0; k < h.length; k++) d += (x[n - k] ?? 0) * h[k]; near(y[n], d, 1e-3); }
});
await test('WAV 24 bits aller-retour', () => { const L = Float32Array.from({ length: 480 }, (_, i) => Math.sin(i / 9) * 0.8), w = encodeWav24({ L, R: L.map((v) => -v) }), d = new DataView(w.buffer, w.byteOffset); assert.equal(d.getUint16(34, true), 24); assert.equal(d.getUint32(24, true), 48000); const b = decodeWav(w); L.forEach((v, i) => { near(b.audio.L[i], v, 2e-7); near(b.audio.R[i], -v, 2e-7); }); });
await test('MIDI', () => { const s = composeSong('electro', { bars: 2 }); assert.equal(Buffer.from(encodeMidi(s)).toString('latin1', 0, 4), 'MThd'); assert.ok(songSeconds(s) > 0); });
await test('LUT identité et écriture', () => { const l = parseCube(writeCube(buildLut('id', {}, 17))), [r, g, b] = sampleLut(l, 0.33, 0.61, 0.9); near(r, 0.33, 0.01); near(g, 0.61, 0.01); near(b, 0.9, 0.01); });
await test('LUT du coffre', () => { const f = walk(path.join(V, 'studio-vault/luts')).filter((p) => p.endsWith('.cube')); assert.ok(f.length >= 50); for (const p of f) { const l = parseCube(fs.readFileSync(p, 'utf8')); assert.equal(l.data.length, l.size ** 3 * 3, p); assert.ok(l.data.every(Number.isFinite), p); } return `${f.length} fichiers .cube`; });
await test('pigments : jaune + bleu = vert', () => { const [r, g, b] = mixPigments([250, 220, 30], [30, 70, 200], 0.5); assert.ok(g > r && g > b, `${r},${g},${b}`); });
await test('pinceaux', () => { assert.ok(BRUSHES.length >= 8); for (const b of BRUSHES) assert.ok(buildTip(b.kind, 64).some((v) => v > 0), b.id); });
await test('manga', () => { assert.equal(layoutPanels(800, 1100, [1, 2, 3], 12, 30).length, 6); let n = 0; for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) if (toneCoverage('dots', x, y, 8, 45, 0.3)) n++; near(n / 40000, 0.3, 0.04, 'densité'); assert.ok(speedLines(400, 300, { mode: 'radial', cx: 200, cy: 150, inner: 60, count: 40, angle: 0 }).length >= 40); assert.deepEqual(wrapText((s) => s.length, 'aa bb cc', 5), ['aa bb', 'cc']); });
await test('storyboard et PDF', () => { const sb = { title: 'Été', author: '', fps: 24, panels: [makePanel(1), makePanel(2, { durationSec: 3 })] }; assert.equal(storyDuration(sb), 5); assert.equal(panelAtTime(sb, 2.5).index, 1); assert.equal(timecode(61.5, 24), '01:01:12'); const p = Buffer.from(buildStoryboardPdf(sb, [null, null])).toString('latin1'), x = Number(/startxref\s+(\d+)/.exec(p)![1]); assert.equal(p.slice(x, x + 4), 'xref'); });
await test('normal map', () => { const flat = normalFromDepth(new Uint16Array(64).fill(3e4), 8, 8); near(flat[0], 128, 1); near(flat[1], 128, 1); assert.ok(flat[2] >= 254); const ramp = normalFromDepth(Uint16Array.from({ length: 64 }, (_, i) => (i % 8) * 4000), 8, 8); assert.notEqual(ramp[4 * 27], 128); });
await test('PNG 16 bits', async () => { const p = await encodePng16(Uint16Array.from({ length: 16 }, (_, i) => i * 4000), 4, 4); assert.equal(p[24], 16); assert.equal(p[25], 0); });
await test('Smart Clean retrouve la grille', () => { const n = 24, k = 6, d = new Uint8ClampedArray((n * k) ** 2 * 4), c = [[200, 40, 40], [40, 160, 60], [30, 40, 120], [240, 230, 200]], at = (x: number, y: number) => c[(x * 7 + y * 13 + ((x * y) % 5)) % 4]; for (let y = 0; y < n * k; y++) for (let x = 0; x < n * k; x++) d.set([...at(Math.floor(x / k), Math.floor(y / k)), 255], (y * n * k + x) * 4); const im = { data: d, width: n * k, height: n * k }; near(detectPixelGrid(im).step, k, 0.05); const r = smartDownscale(im, { colors: 4 }); assert.equal(r.image.width, n); for (let i = 0; i < n * n; i++) at(i % n, Math.floor(i / n)).forEach((v, q) => near(r.image.data[i * 4 + q], v, 2)); return `pas ${r.step}`; });
await test('compositeur', () => { for (const [k, p] of Object.entries(COMP_PRESETS)) { const g = p.build(), ids = new Set(g.nodes.map((n) => n.id)); assert.ok(g.nodes.some((n) => n.kind === 'output'), k); g.edges.forEach((e) => assert.ok(ids.has(e.from) && ids.has(e.to), k)); g.nodes.forEach((n) => assert.ok(COMP_DEFS[n.kind], n.kind)); } const g = { nodes: [makeCompNode('glow', 0, 0, {}, 'a'), makeCompNode('color', 0, 0, {}, 'b')], edges: [] }, one = connectNodes(g, 'a', 'b', COMP_DEFS.color.inputs[0].id); assert.equal(one.edges.length, 1); assert.throws(() => connectNodes(one, 'b', 'a', COMP_DEFS.glow.inputs[0].id), /boucle/); });
await test('masque animé', () => { const p = maskAt([{ time: 0, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }, { time: 2, points: [{ x: 1, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }], 1); near(p[0].x, 0.5, 1e-6); });
await test('plan RIFE 12 → 24/30/60', () => { for (const [f, n] of [[24, 24], [30, 30], [60, 60]]) near(retimePlan(12, 12, f, true).length, n, 1, `${f} i/s`); });
await test('mocap : angles', () => { const l = Array.from({ length: 33 }, () => [0.5, 0.5, 0, 1] as Pt4); l[11] = [0.4, 0.3, 0, 1]; l[13] = [0.4, 0.5, 0, 1]; near(Math.abs(jointAngles(l, 1).armL!), 90, 0.5, 'bras vertical'); });
await test('manifestes : présence, taille, licence', () => { let n = 0; for (const m of fs.readdirSync(V).filter((f) => /^manifest-.*\.json$/.test(f))) { const raw = JSON.parse(fs.readFileSync(path.join(V, m), 'utf8')), rows = (Array.isArray(raw) ? raw : raw.files ?? raw.items) as Record<string, any>[]; for (const r of rows) { const f = r.file ?? r.path; assert.ok(fs.existsSync(path.join(V, f)), `${m} : ${f} absent`); assert.equal(fs.statSync(path.join(V, f)).size, r.bytes, `${m} : taille de ${f}`); assert.ok(r.license, `${m} : licence de ${f}`); n++; } } return `${n} fichiers`; });
await test('bruitages 24 bits', () => { const f = walk(path.join(V, 'audio-vault/foley')).filter((p) => p.endsWith('.wav')), b = Buffer.alloc(64); for (const p of f) { const h = fs.openSync(p, 'r'); fs.readSync(h, b, 0, 64, 0); fs.closeSync(h); const o = b.indexOf('fmt '); assert.equal(b.toString('latin1', 0, 4), 'RIFF', p); assert.equal(b.readUInt16LE(o + 22), 24, p); assert.equal(b.readUInt32LE(o + 12), 48000, p); } return `${f.length} WAV`; });
console.log(failed ? `\n${failed} ÉCHEC(S)` : '\nTOUS LES TESTS V6 SONT VALIDÉS'); process.exitCode = failed ? 1 : 0;
