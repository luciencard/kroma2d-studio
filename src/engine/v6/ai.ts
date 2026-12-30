import { depthToImage, normalFromDepth, Rgba } from './imaging';

export type MatteModel = 'birefnet' | 'isnet' | 'isnetAnime';
export interface AiModelInfo { id: string; file: string; label: string; task: string; license: string; installed: boolean; bytes: number; loaded: boolean; backend: string | null; lastMs: number | null; loadMs: number | null; runs: number }
export interface AiStatus { gpuEnabled: boolean; device: number | null; devices: { id: number; ms: number }[]; modelsDir: string; runtime: string; models: AiModelInfo[] }
type Prog = (p: number) => void;

let tag = 0;
export async function aiRun<T = any>(task: string, args: unknown = {}, onProgress?: Prog): Promise<T & { ms: number }> {
  const api = window.kromaAPI;
  if (!api) throw new Error('L’IA locale nécessite l’application de bureau');
  const id = `j${++tag}`, off = onProgress ? api.onAiProgress((p) => { if (p.job === id) onProgress(p.progress); }) : null;
  try { const r = await api.aiRun(task, args, id); if (!r.ok) throw new Error(r.error || 'Échec IA'); return r.result; } finally { off?.(); }
}
export const aiStatus = () => aiRun<AiStatus>('status');
export const toImageData = (r: Rgba) => { const im = new ImageData(r.width, r.height); im.data.set(r.data); return im; };
const plain = (i: Rgba) => ({ data: i.data, width: i.width, height: i.height });
const toIm = toImageData;

/** Détoure une image ou toute une séquence, avec stabilisation temporelle entre images. */
export async function aiRemoveBackground(imgs: ImageData[], o: { model?: MatteModel; threshold?: number; temporal?: boolean } = {}, onProgress?: Prog): Promise<ImageData[]> {
  const out: ImageData[] = []; let prevAlpha: Uint8ClampedArray | null = null, prevImage: Uint8ClampedArray | null = null;
  for (const im of imgs) {
    const keep = o.temporal !== false && imgs.length > 1 && prevImage && prevImage.length === im.data.length;
    const r: { image: Rgba; alpha: Uint8ClampedArray } = await aiRun('removeBackground', { image: plain(im), model: o.model, threshold: o.threshold || 0, prevAlpha: keep ? prevAlpha : null, prevImage: keep ? prevImage : null, count: imgs.length });
    out.push(toIm(r.image)); prevAlpha = r.alpha; prevImage = im.data; onProgress?.(out.length / imgs.length);
  }
  return out;
}
export async function aiUpscale(imgs: ImageData[], scale: 2 | 4, onProgress?: Prog): Promise<ImageData[]> {
  const out: ImageData[] = [];
  for (const im of imgs) { const r = await aiRun('upscale', { image: plain(im), scale }, (p) => onProgress?.((out.length + p) / imgs.length)); out.push(toIm(r.image)); }
  return out;
}
export async function aiDepth(im: ImageData, strength = 4, detail = 0): Promise<{ depth: Uint16Array; depthImage: ImageData; normalImage: ImageData }> {
  const r: { depth: Uint16Array } = await aiRun('depth', { image: plain(im) }), d = new Uint16Array(r.depth);
  return { depth: d, depthImage: depthToImage(d, im.width, im.height), normalImage: toImageData({ data: normalFromDepth(d, im.width, im.height, strength, detail, im), width: im.width, height: im.height }) };
}
/** Instants à calculer pour passer de `srcFps` à `dstFps` : [image de départ, fraction]. */
export function retimePlan(count: number, srcFps: number, dstFps: number, loop: boolean): { i: number; t: number }[] {
  const dur = loop ? count : count - 1, n = Math.max(1, Math.round((dur * dstFps) / srcFps)) + (loop ? 0 : 1), out = [];
  for (let k = 0; k < n; k++) { const p = Math.min(dur, (k * srcFps) / dstFps), i = Math.min(Math.floor(p + 1e-6), loop ? count - 1 : count - 1), t = p - i; out.push({ i, t: t < 0.02 ? 0 : t }); }
  return out;
}
/** Interpolation RIFE vers une nouvelle cadence ; les images d'origine sont conservées telles quelles. */
export async function aiInterpolate(imgs: ImageData[], srcFps: number, dstFps: number, loop = false, onProgress?: Prog): Promise<ImageData[]> {
  if (imgs.length < 2) throw new Error('Il faut au moins 2 images à interpoler');
  if (dstFps <= srcFps) throw new Error(`La cadence cible (${dstFps}) doit dépasser la cadence actuelle (${srcFps})`);
  const plan = retimePlan(imgs.length, srcFps, dstFps, loop), out: ImageData[] = [];
  for (let k = 0; k < plan.length;) {
    const { i } = plan[k], group = []; let e = k; while (e < plan.length && plan[e].i === i) group.push(plan[e++].t);
    const times = group.filter((t) => t > 0), next = imgs[(i + 1) % imgs.length];
    const fr: Rgba[] = times.length ? (await aiRun('interpolate', { a: plain(imgs[i]), b: plain(next), times })).frames : [];
    for (const t of group) out.push(t > 0 ? toIm(fr.shift()!) : imgs[i]);
    k = e; onProgress?.(k / plan.length);
  }
  return out;
}

export type Pt4 = [number, number, number, number];
export interface PoseResult { found: boolean; score?: number; landmarks?: Pt4[]; world?: [number, number, number][] }
export interface FaceResult { found: boolean; landmarks?: [number, number, number][]; blendshapes?: Record<string, number>; rollDeg?: number }
export async function aiMocap(im: ImageData, o: { reset?: boolean; face?: boolean } = {}): Promise<{ pose: PoseResult; face: FaceResult; ms: number }> {
  const t = performance.now(), pose = await aiRun<PoseResult>('pose', { image: plain(im), reset: o.reset });
  let hint = null;
  if (pose.found && pose.landmarks) { const l = pose.landmarks, d = Math.max(Math.abs(l[7][0] - l[8][0]), 0.02); hint = { x: l[0][0], y: l[0][1], size: Math.max(d * 3.2, 0.12) }; }
  const face = o.face === false ? { found: false } : await aiRun<FaceResult>('face', { image: plain(im), hint });
  return { pose, face, ms: performance.now() - t };
}
export const POSE_BONES: [number, number][] = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32], [15, 17], [15, 19], [15, 21], [16, 18], [16, 20], [16, 22], [0, 2], [2, 7], [0, 5], [5, 8], [9, 10]];
export type JointId = 'head' | 'torso' | 'armL' | 'foreL' | 'armR' | 'foreR' | 'thighL' | 'shinL' | 'thighR' | 'shinR';
export const JOINT_LABELS: Record<JointId, string> = { torso: 'Buste', head: 'Tête', armL: 'Bras gauche', foreL: 'Avant-bras gauche', armR: 'Bras droit', foreR: 'Avant-bras droit', thighL: 'Cuisse gauche', shinL: 'Tibia gauche', thighR: 'Cuisse droite', shinR: 'Tibia droit' };
/** Angles absolus à l'écran (degrés, 0 = droite, 90 = bas) des segments du corps. */
export function jointAngles(l: Pt4[], aspect: number): Partial<Record<JointId, number>> {
  const mid = (a: number, b: number): Pt4 => [(l[a][0] + l[b][0]) / 2, (l[a][1] + l[b][1]) / 2, 0, Math.min(l[a][3], l[b][3])], out: Partial<Record<JointId, number>> = {};
  const put = (id: JointId, a: Pt4, b: Pt4) => { if (Math.min(a[3], b[3]) > 0.35) out[id] = (Math.atan2(b[1] - a[1], (b[0] - a[0]) * aspect) * 180) / Math.PI; };
  put('torso', mid(23, 24), mid(11, 12)); put('head', mid(11, 12), mid(7, 8));
  put('armL', l[11], l[13]); put('foreL', l[13], l[15]); put('armR', l[12], l[14]); put('foreR', l[14], l[16]);
  put('thighL', l[23], l[25]); put('shinL', l[25], l[27]); put('thighR', l[24], l[26]); put('shinR', l[26], l[28]);
  return out;
}
