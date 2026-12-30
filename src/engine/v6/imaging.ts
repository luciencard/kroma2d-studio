/** Traitements image v6 purs : normal map, PNG 16 bits, nettoyage de faux pixel art. */
export interface Rgba { data: Uint8ClampedArray; width: number; height: number }

/** Normal map tangente (OpenGL, Y vers le haut) depuis une profondeur 16 bits, avec micro-relief de la luminance. */
export function normalFromDepth(depth: Uint16Array, w: number, h: number, strength = 4, detail = 0, src?: Rgba): Uint8ClampedArray {
  const z = new Float32Array(w * h), out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < z.length; i++) z[i] = (depth[i] / 65535) * strength * (Math.max(w, h) / 32) + (src && detail ? ((src.data[i * 4] * 0.299 + src.data[i * 4 + 1] * 0.587 + src.data[i * 4 + 2] * 0.114) / 255) * detail * 2 : 0);
  const op = (x: number, y: number) => !src || src.data[(y * w + x) * 4 + 3] > 16;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, c = z[i];
    // Au bord du sujet on n'utilise que les voisins opaques : pas de fausse falaise vers le vide.
    const at = (a: number, b: number) => (a < 0 || b < 0 || a >= w || b >= h || !op(a, b) ? c : z[b * w + a]);
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) / 8;
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) / 8;
    const l = Math.hypot(dx, dy, 1);
    out[i * 4] = (-dx / l) * 127.5 + 127.5; out[i * 4 + 1] = (dy / l) * 127.5 + 127.5; out[i * 4 + 2] = (1 / l) * 127.5 + 127.5; out[i * 4 + 3] = op(x, y) ? 255 : 0;
  }
  return out;
}
export function depthToImage(depth: Uint16Array, w: number, h: number): ImageData {
  const im = new ImageData(w, h);
  for (let i = 0; i < depth.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = depth[i] >> 8; im.data[i * 4 + 3] = 255; }
  return im;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** PNG niveaux de gris 16 bits : le canvas du navigateur ne sait écrire que du 8 bits. */
export async function encodePng16(depth: Uint16Array, w: number, h: number): Promise<Uint8Array> {
  const raw = new Uint8Array(h * (1 + w * 2));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (1 + w * 2) + 1 + x * 2, v = depth[y * w + x]; raw[o] = v >> 8; raw[o + 1] = v & 255; }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (t: string, d: Uint8Array) => { const b = new Uint8Array(12 + d.length), v = new DataView(b.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) b[4 + i] = t.charCodeAt(i); b.set(d, 8); v.setUint32(8 + d.length, crc(b.subarray(4, 8 + d.length))); return b; };
  const hd = new Uint8Array(13), v = new DataView(hd.buffer); v.setUint32(0, w); v.setUint32(4, h); hd[8] = 16; hd[9] = 0;
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', hd), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))], out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Retrouve la vraie taille des « gros pixels » d'une image (générée par IA, capture agrandie…). */
export function detectPixelGrid(im: Rgba): { step: number; offX: number; offY: number; confidence: number } {
  const { data: d, width: w, height: h } = im;
  const energy = (n: number, m: number, idx: (a: number, b: number) => number) => {
    const e = new Float32Array(n + 1);
    for (let a = 1; a < n; a++) { let s = 0; for (let b = 0; b < m; b++) { const i = idx(a, b) * 4, j = idx(a - 1, b) * 4; s += Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]) + Math.abs(d[i + 3] - d[j + 3]); } e[a] = s / m; }
    return e;
  };
  const ex = energy(w, h, (x, y) => y * w + x), ey = energy(h, w, (y, x) => y * w + x);
  const best = (e: Float32Array, n: number, p: number): [number, number] => {
    let bs = -1, bo = 0;
    for (let o = 0; o < p; o += Math.max(0.25, p / 24)) { let s = 0, c = 0; for (let q = o; q < n; q += p) { const r = Math.round(q); if (r > 0) { s += e[r]; c++; } } if (c > 2 && s / c > bs) { bs = s / c; bo = o; } }
    return [bs, bo];
  };
  const mean = (e: Float32Array) => e.reduce((a, b) => a + b, 0) / Math.max(1, e.length - 2), mx = mean(ex) || 1e-6, my = mean(ey) || 1e-6;
  const rows: { p: number; s: number; ox: number; oy: number }[] = [];
  for (let p = 2; p <= Math.min(48, w / 6, h / 6); p += 0.1) { p = Math.round(p * 10) / 10; const [a, ox] = best(ex, w, p), [b, oy] = best(ey, h, p); rows.push({ p, s: Math.sqrt((a / mx) * (b / my)), ox, oy }); }
  const top = rows.reduce((a, b) => Math.max(a, b.s), 0);
  if (top < 1.6) return { step: 1, offX: 0, offY: 0, confidence: 0 };
  // Les multiples du pas réel ont le même score : on garde le premier sommet local assez haut.
  const i = rows.findIndex((r, k) => r.s >= top * 0.8 && r.s >= (rows[k + 1]?.s ?? 0) && r.s >= (rows[k - 1]?.s ?? 0)), r = rows[Math.max(0, i)];
  return { step: r.p, offX: r.ox, offY: r.oy, confidence: Math.min(1, (top - 1) / 4) };
}

/** Une case de grille → un pixel (couleur dominante, pas la moyenne), puis palette réduite. */
export function smartDownscale(im: Rgba, o: { step?: number; colors?: number } = {}): { image: Rgba; step: number; palette: number[][]; confidence: number } {
  const g = o.step ? { step: o.step, offX: 0, offY: 0, confidence: 1 } : detectPixelGrid(im), { data: d, width: w, height: h } = im;
  if (g.step <= 1) return { ...quantize(im, o.colors ?? 32), step: 1, confidence: g.confidence };
  const x0 = g.offX > 0.6 ? g.offX - g.step : 0, y0 = g.offY > 0.6 ? g.offY - g.step : 0, W = Math.max(1, Math.round((w - x0) / g.step)), H = Math.max(1, Math.round((h - y0) / g.step)), out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const bins = new Map<number, number[]>(); let n = 0, op = 0; const m = g.step * 0.18;
    for (let v = Math.max(0, Math.ceil(y0 + y * g.step + m)); v <= Math.min(h - 1, y0 + (y + 1) * g.step - m - 0.5); v++) for (let u = Math.max(0, Math.ceil(x0 + x * g.step + m)); u <= Math.min(w - 1, x0 + (x + 1) * g.step - m - 0.5); u++) {
      const i = (v * w + u) * 4; n++; if (d[i + 3] < 128) continue; op++;
      const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4), b = bins.get(k) || [0, 0, 0, 0]; b[0]++; b[1] += d[i]; b[2] += d[i + 1]; b[3] += d[i + 2]; bins.set(k, b);
    }
    if (op * 2 < n || !op) continue;
    const b = [...bins.values()].reduce((p, q) => (q[0] > p[0] ? q : p)), t = (y * W + x) * 4;
    out[t] = b[1] / b[0]; out[t + 1] = b[2] / b[0]; out[t + 2] = b[3] / b[0]; out[t + 3] = 255;
  }
  return { ...quantize({ data: out, width: W, height: H }, o.colors ?? 32), step: g.step, confidence: g.confidence };
}
/** Palette optimale par k-moyennes (graines éloignées, résultat déterministe). */
export function quantize(im: Rgba, colors: number): { image: Rgba; palette: number[][] } {
  const cnt = new Map<number, number>(), { data: d } = im;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; cnt.set(k, (cnt.get(k) || 0) + 1); }
  let pts = [...cnt].map(([k, n]) => [k >> 16, (k >> 8) & 255, k & 255, n]);
  if (pts.length > 6000) pts = pts.sort((a, b) => b[3] - a[3]).slice(0, 6000);
  const dist = (a: number[], b: number[]) => 2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2;
  let pal: number[][] = [];
  if (pts.length <= colors) pal = pts.map((p) => p.slice(0, 3));
  else {
    pal.push(pts.reduce((a, b) => (b[3] > a[3] ? b : a)).slice(0, 3)); const near = pts.map((p) => dist(p, pal[0]));
    while (pal.length < colors) { let bi = 0, bv = -1; pts.forEach((p, i) => { const v = near[i] * Math.sqrt(p[3]); if (v > bv) { bv = v; bi = i; } }); pal.push(pts[bi].slice(0, 3)); pts.forEach((p, i) => { near[i] = Math.min(near[i], dist(p, pal[pal.length - 1])); }); }
    for (let it = 0; it < 8; it++) { const s = pal.map(() => [0, 0, 0, 0]); for (const p of pts) { let b = 0, bv = Infinity; for (let i = 0; i < pal.length; i++) { const v = dist(p, pal[i]); if (v < bv) { bv = v; b = i; } } s[b][0] += p[0] * p[3]; s[b][1] += p[1] * p[3]; s[b][2] += p[2] * p[3]; s[b][3] += p[3]; } pal = pal.map((c, i) => (s[i][3] ? [s[i][0] / s[i][3], s[i][1] / s[i][3], s[i][2] / s[i][3]] : c)); }
    pal = pal.map((c) => c.map(Math.round));
  }
  const out = new Uint8ClampedArray(d.length), memo = new Map<number, number[]>();
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128 && pal.length) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; let c = memo.get(k); if (!c) { const p = [d[i], d[i + 1], d[i + 2]]; c = pal.reduce((a, b) => (dist(p, b) < dist(p, a) ? b : a)); memo.set(k, c); } out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = 255; }
  return { image: { data: out, width: im.width, height: im.height }, palette: pal };
}
