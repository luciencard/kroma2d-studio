/** Image RGBA minimale, commune au navigateur, aux workers et aux tests Node. */
export interface Img { width: number; height: number; data: Uint8ClampedArray }
export const mkImg = (width: number, height: number, data?: Uint8ClampedArray): ImageData => {
  if (typeof ImageData !== 'undefined') { const im = new ImageData(width, height); if (data) im.data.set(data); return im; }
  return { width, height, data: data ? new Uint8ClampedArray(data) : new Uint8ClampedArray(width * height * 4), colorSpace: 'srgb' } as ImageData;
};
export const cloneImg = (i: Img) => mkImg(i.width, i.height, i.data);
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Générateur déterministe (mulberry32) : même graine, même suite. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hex2rgb = (h: string): [number, number, number] => { const s = h.replace('#', ''), f = s.length === 3 ? [...s].map((c) => c + c).join('') : s; return [parseInt(f.slice(0, 2), 16) || 0, parseInt(f.slice(2, 4), 16) || 0, parseInt(f.slice(4, 6), 16) || 0]; };
export const rgb2hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;
/** Échantillonnage bilinéaire en alpha prémultiplié ; hors image = transparent. */
export function sampleBilinear(im: Img, x: number, y: number, out: number[] = [0, 0, 0, 0]): number[] {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0; let r = 0, g = 0, b = 0, a = 0;
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const X = x0 + i, Y = y0 + j; if (X < 0 || Y < 0 || X >= im.width || Y >= im.height) continue;
    const k = (Y * im.width + X) * 4, w = (i ? fx : 1 - fx) * (j ? fy : 1 - fy) * im.data[k + 3];
    r += im.data[k] * w; g += im.data[k + 1] * w; b += im.data[k + 2] * w; a += w;
  }
  if (a > 0) { out[0] = r / a; out[1] = g / a; out[2] = b / a; out[3] = a; } else out[0] = out[1] = out[2] = out[3] = 0;
  return out;
}
export const luma = (im: Img): Float32Array => { const o = new Float32Array(im.width * im.height); for (let i = 0, k = 0; i < o.length; i++, k += 4) o[i] = (0.2126 * im.data[k] + 0.7152 * im.data[k + 1] + 0.0722 * im.data[k + 2]) * (im.data[k + 3] / 255); return o; };
