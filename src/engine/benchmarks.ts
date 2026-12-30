/** Mesures réelles, faites sur la machine de l'utilisateur au moment du clic. */
import { mkImg, rng } from './img';
import { generateMesh, autoWeights, deform } from './meshDeform';
import { GiantDoc } from './giant';
import { MemoryBacking } from './tiled';
import { forgePreset, evalForge } from './proceduralForge';
import { lucasKanade, pyramid } from './motionTracker';
import { analyzeAudio } from './audioReactive';
export interface Bench { name: string; value: number; unit: string }
const time = (f: () => void, n = 1) => { const t = performance.now(); for (let i = 0; i < n; i++) f(); return (performance.now() - t) / n; };
export function textured(w: number, h: number, seed = 1, ox = 0, oy = 0) { const o = mkImg(w, h), r = rng(seed), P = Array.from({ length: 60 }, () => [r() * w, r() * h, 4 + r() * 12, r() * 200]); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 30; for (const [a, b, s, c] of P) v += c * Math.exp(-((x - ox - a) ** 2 + (y - oy - b) ** 2) / (2 * s * s)); const i = (y * w + x) * 4; o.data[i] = o.data[i + 1] = o.data[i + 2] = v; o.data[i + 3] = 255; } return o; }
export async function runBenchmarks(prog: (p: number) => void = () => {}): Promise<Bench[]> { const out: Bench[] = [], add = async (name: string, value: number, unit = 'ms') => { out.push({ name, value: Math.round(value * 100) / 100, unit }); prog(out.length / 7); await new Promise((r) => setTimeout(r)); };
  const body = mkImg(512, 512); for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) if (Math.hypot(x - 256, (y - 256) * 0.8) < 200) body.data.set([200, 160, 120, 255], (y * 512 + x) * 4); let mesh = generateMesh(body, 16); await add('Maillage automatique 512 × 512', time(() => { mesh = generateMesh(body, 16); })); const bones = Array.from({ length: 12 }, (_, i) => ({ id: `${i}`, x: 256, y: 60 + i * 32, angle: 1.57, length: 32 })), weights = autoWeights(mesh, bones), rig = { mesh, bones, weights, params: [], blends: [], smart: [], warps: [] }; await add(`Déformation de ${mesh.rest.length / 2} sommets, 12 os`, time(() => deform(rig, {}, bones), 50));
  const g = new GiantDoc(8192, 8192, () => new MemoryBacking()), L = g.layers[0].id, st = time(() => { g.begin(); g.segment(L, 200, 200, 7900, 7900, { size: 60, hardness: 0.7, opacity: 1, flow: 0.6, color: '#ffffff', erase: false }); g.end(L); }); await add('Trait de 10 900 px sur une toile 8K, annulation comprise', st); await add('Annuler ce trait', time(() => g.undo()));
  const fg = forgePreset('sword', 64); await add('Forge : une épée 64 × 64', time(() => evalForge(fg, 7), 5)); const A = pyramid(textured(480, 270)), B = pyramid(textured(480, 270, 1, 5, 3)); await add('Lucas-Kanade : un point, 480 × 270', time(() => lucasKanade(A, B, 200, 130), 50)); const au = Float32Array.from({ length: 48000 * 10 }, (_, i) => Math.sin(i * 0.02)); await add('Analyse audio, 10 s de son', time(() => analyzeAudio(au, 48000))); return out; }
