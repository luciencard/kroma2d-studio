export interface Lut3D { title: string; size: number; data: Float32Array }

export function parseCube(text: string): Lut3D {
  let title = 'LUT', size = 0; const v: number[] = []; let lo = [0, 0, 0], hi = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l[0] === '#') continue;
    if (l.startsWith('TITLE')) title = l.slice(5).trim().replace(/^"|"$/g, '');
    else if (l.startsWith('LUT_3D_SIZE')) size = parseInt(l.split(/\s+/)[1], 10);
    else if (l.startsWith('LUT_1D_SIZE')) throw new Error('LUT 1D non prise en charge (attendu : LUT_3D_SIZE)');
    else if (l.startsWith('DOMAIN_MIN')) lo = l.split(/\s+/).slice(1).map(Number);
    else if (l.startsWith('DOMAIN_MAX')) hi = l.split(/\s+/).slice(1).map(Number);
    else { const p = l.split(/\s+/).map(Number); if (p.length === 3 && p.every(Number.isFinite)) v.push(...p); }
  }
  if (size < 2 || size > 129 || v.length !== size ** 3 * 3) throw new Error(`Fichier .cube invalide (${v.length / 3} entrées pour ${size}³)`);
  if (lo.some((x) => x !== 0) || hi.some((x) => x !== 1)) throw new Error('Domaine de LUT non standard (attendu 0..1)');
  return { title, size, data: Float32Array.from(v) };
}
export function sampleLut(l: Lut3D, r: number, g: number, b: number): [number, number, number] {
  const n = l.size, f = (x: number) => Math.max(0, Math.min(1, x)) * (n - 1), R = f(r), Gg = f(g), B = f(b), r0 = Math.min(n - 2, R | 0), g0 = Math.min(n - 2, Gg | 0), b0 = Math.min(n - 2, B | 0), o: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 8; i++) {
    const x = i & 1, y = (i >> 1) & 1, z = i >> 2, w = (x ? R - r0 : 1 - R + r0) * (y ? Gg - g0 : 1 - Gg + g0) * (z ? B - b0 : 1 - B + b0), k = ((b0 + z) * n * n + (g0 + y) * n + r0 + x) * 3;
    o[0] += l.data[k] * w; o[1] += l.data[k + 1] * w; o[2] += l.data[k + 2] * w;
  }
  return o;
}
export function applyLut(img: ImageData, l: Lut3D, mix = 1): void {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) { const c = sampleLut(l, d[i] / 255, d[i + 1] / 255, d[i + 2] / 255); for (let k = 0; k < 3; k++) d[i + k] = d[i + k] + (c[k] * 255 - d[i + k]) * mix; }
}
export function writeCube(l: Lut3D): string {
  const out = [`TITLE "${l.title}"`, `LUT_3D_SIZE ${l.size}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0'];
  for (let i = 0; i < l.data.length; i += 3) out.push(`${l.data[i].toFixed(6)} ${l.data[i + 1].toFixed(6)} ${l.data[i + 2].toFixed(6)}`);
  return out.join('\n') + '\n';
}
export interface Grade { lift?: number[]; gamma?: number[]; gain?: number[]; contrast?: number; sat?: number; shadowTint?: number[]; highTint?: number[]; tint?: number; bleach?: number; mono?: number[]; fade?: number; hueShift?: number }
/** Étalonnage lift/gamma/gain + courbe filmique + split-toning, échantillonné dans une grille 3D */
export function buildLut(title: string, g: Grade, size = 33): Lut3D {
  const data = new Float32Array(size ** 3 * 3), cl = (x: number) => Math.max(0, Math.min(1, x)); let o = 0;
  const h = ((g.hueShift ?? 0) * Math.PI) / 180, ch = Math.cos(h), sh = Math.sin(h);
  for (let b = 0; b < size; b++) for (let gg = 0; gg < size; gg++) for (let r = 0; r < size; r++) {
    let c = [r, gg, b].map((x) => x / (size - 1));
    const L0 = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    if (h) { const y = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114, i = c[0] * 0.596 - c[1] * 0.274 - c[2] * 0.322, q = c[0] * 0.211 - c[1] * 0.523 + c[2] * 0.312, i2 = i * ch - q * sh, q2 = i * sh + q * ch; c = [y + 0.956 * i2 + 0.621 * q2, y - 0.272 * i2 - 0.647 * q2, y - 1.106 * i2 + 1.703 * q2].map(cl); }
    if (g.mono) { const m = c[0] * g.mono[0] + c[1] * g.mono[1] + c[2] * g.mono[2]; c = [m, m, m]; }
    if (g.sat !== undefined) c = c.map((x) => L0 + (x - L0) * g.sat!);
    c = c.map((x, i) => Math.pow(cl(x * (g.gain?.[i] ?? 1) + (g.lift?.[i] ?? 0) * (1 - x)), 1 / (g.gamma?.[i] ?? 1)));
    if (g.contrast) { const k = g.contrast; c = c.map((x) => { const s = x * x * (3 - 2 * x); return x + (s - x) * k; }); }
    if (g.bleach) c = c.map((x) => x + ((L0 < 0.5 ? 2 * L0 * x : 1 - 2 * (1 - L0) * (1 - x)) - x) * g.bleach!);
    const sw = Math.pow(1 - L0, 2), hw = Math.pow(L0, 1.5);
    c = c.map((x, i) => x + (g.shadowTint?.[i] ?? 0) * sw + (g.highTint?.[i] ?? 0) * hw);
    if (g.fade) c = c.map((x) => g.fade! + x * (1 - g.fade! * 1.4));
    for (const x of c) data[o++] = cl(x);
  }
  return { title, size, data };
}
