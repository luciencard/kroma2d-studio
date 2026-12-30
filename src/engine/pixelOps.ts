import { applyAdjustments } from './retouch';
import { parseCube, sampleLut } from './v6/lut';
import {
  BlendMode,
  BrushShape,
  DitherPattern,
  LayerMeta,
  Point2D,
  RGBA,
  SelectionMask,
  ShadeInkMode,
  ShadeMode,
  SymmetryMode,
} from '../types/studio';

export function createBlankImageData(
  width: number,
  height: number,
  fill?: RGBA
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  if (fill && fill.a > 0) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = fill.r;
      data[i + 1] = fill.g;
      data[i + 2] = fill.b;
      data[i + 3] = fill.a;
    }
  }
  return new ImageData(data, width, height);
}

export function cloneImageData(img: ImageData): ImageData {
  return new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function hexToRgba(hex: string, alpha = 255): RGBA {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return { r, g, b, a: alpha };
  }
  const r = parseInt(clean.slice(0, 2) || '00', 16);
  const g = parseInt(clean.slice(2, 4) || '00', 16);
  const b = parseInt(clean.slice(4, 6) || '00', 16);
  const a = clean.length === 8 ? parseInt(clean.slice(6, 8), 16) : alpha;
  return { r, g, b, a };
}

export function rgbaToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function rgbaToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

export function hsvToRgba(h: number, s: number, v: number, a = 255): RGBA {
  const hn = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = v - c;
  let rn = 0;
  let gn = 0;
  let bn = 0;
  if (hn < 60) [rn, gn, bn] = [c, x, 0];
  else if (hn < 120) [rn, gn, bn] = [x, c, 0];
  else if (hn < 180) [rn, gn, bn] = [0, c, x];
  else if (hn < 240) [rn, gn, bn] = [0, x, c];
  else if (hn < 300) [rn, gn, bn] = [x, 0, c];
  else [rn, gn, bn] = [c, 0, x];
  return {
    r: Math.round((rn + m) * 255),
    g: Math.round((gn + m) * 255),
    b: Math.round((bn + m) * 255),
    a: clamp(Math.round(a), 0, 255),
  };
}

export function colorDistance(
  r1: number,
  g1: number,
  b1: number,
  a1: number,
  r2: number,
  g2: number,
  b2: number,
  a2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const da = (a1 - a2) * 0.5;
  return Math.sqrt(dr * dr + dg * dg + db * db + da * da);
}

function blendChannel(dst: number, src: number, mode: BlendMode): number {
  const d = dst / 255;
  const s = src / 255;
  let out = s;
  switch (mode) {
    case 'multiply':
      out = d * s;
      break;
    case 'screen':
      out = 1 - (1 - d) * (1 - s);
      break;
    case 'overlay':
      out = d < 0.5 ? 2 * d * s : 1 - 2 * (1 - d) * (1 - s);
      break;
    case 'add':
      out = Math.min(1, d + s);
      break;
    case 'darken':
      out = Math.min(d, s);
      break;
    case 'lighten':
      out = Math.max(d, s);
      break;
    default:
      out = s;
  }
  return clamp(Math.round(out * 255), 0, 255);
}

const cubes = new Map<string, (r: number, g: number, b: number) => number[]>();
/** Évalue un .cube en gardant sa table analysée. */
export function evalCube(text: string) {
  let f = cubes.get(text);
  if (!f) { const l = parseCube(text); f = (r, g, b) => sampleLut(l, r, g, b); if (cubes.size > 8) cubes.clear(); cubes.set(text, f); }
  return f;
}

export function compositeLayers(
  layers: LayerMeta[],
  getCel: (layerId: string) => ImageData | undefined,
  width: number,
  height: number,
  getMask?: (layerId: string) => ImageData | undefined,
  applyEffects?: (img: ImageData, layer: LayerMeta) => ImageData
): ImageData {
  const out = createBlankImageData(width, height);
  const dst = out.data;
  const layerMap = new Map<string, LayerMeta>();
  for (const l of layers) layerMap.set(l.id, l);

  const getEffectiveState = (layer: LayerMeta): { visible: boolean; opacity: number } => {
    let visible = layer.visible;
    let opacity = layer.opacity;
    let pid = layer.parentId;
    let guard = 0;
    while (pid && guard < 16) {
      const parent = layerMap.get(pid);
      if (!parent) break;
      if (!parent.visible) visible = false;
      opacity *= parent.opacity;
      pid = parent.parentId;
      guard++;
    }
    return { visible, opacity };
  };

  let base: ImageData | null = null; // dernier calque non écrêté : son alpha limite les calques « clip » posés dessus
  // Render bottom-to-top
  for (const layer of layers) {
    if (layer.isGroup) continue;
    const eff = getEffectiveState(layer);
    if (!layer.clip && !layer.adjustment) base = eff.visible ? getCel(layer.id) || createBlankImageData(width, height) : createBlankImageData(width, height);
    if (!eff.visible || eff.opacity <= 0) continue;
    if (layer.adjustment) {
      dst.set(applyAdjustments(out, [{ ...layer.adjustment, clip: Boolean(layer.clip), opacity: layer.adjustment.opacity * eff.opacity }], evalCube, layer.clip ? base : null).data);
      continue;
    }
    const rawCel = getCel(layer.id);
    if (!rawCel) continue;
    const cel = applyEffects && layer.effects?.enabled ? applyEffects(rawCel, layer) : rawCel;
    const mask =
      layer.hasMask && layer.maskEnabled !== false && getMask
        ? getMask(layer.id)
        : undefined;
    const src = cel.data;
    const cw = Math.min(width, cel.width);
    const ch = Math.min(height, cel.height);
    const mode = layer.blendMode;
    const lOp = eff.opacity;

    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const si = (y * cel.width + x) * 4;
        let sa = (src[si + 3] / 255) * lOp;
        if (sa <= 0) continue;
        if (layer.clip && base) {
          sa *= x < base.width && y < base.height ? base.data[(y * base.width + x) * 4 + 3] / 255 : 0;
          if (sa <= 0) continue;
        }
        if (mask && x < mask.width && y < mask.height) {
          const mi = (y * mask.width + x) * 4;
          const mLum = (mask.data[mi] * 0.299 + mask.data[mi + 1] * 0.587 + mask.data[mi + 2] * 0.114) / 255;
          const mAlpha = mask.data[mi + 3] / 255;
          sa *= mLum * mAlpha;
          if (sa <= 0) continue;
        }

        const di = (y * width + x) * 4;
        const da = dst[di + 3] / 255;

        const sr = src[si];
        const sg = src[si + 1];
        const sb = src[si + 2];

        if (da === 0) {
          dst[di] = sr;
          dst[di + 1] = sg;
          dst[di + 2] = sb;
          dst[di + 3] = Math.round(sa * 255);
          continue;
        }

        const br = blendChannel(dst[di], sr, mode);
        const bg = blendChannel(dst[di + 1], sg, mode);
        const bb = blendChannel(dst[di + 2], sb, mode);

        const outA = sa + da * (1 - sa);
        dst[di] = Math.round((br * sa + dst[di] * da * (1 - sa)) / outA);
        dst[di + 1] = Math.round((bg * sa + dst[di + 1] * da * (1 - sa)) / outA);
        dst[di + 2] = Math.round((bb * sa + dst[di + 2] * da * (1 - sa)) / outA);
        dst[di + 3] = Math.round(outA * 255);
      }
    }
  }
  return out;
}

/** Remove L-corner stair-step pixels during freehand pixel-art strokes */
export function filterPixelPerfect(points: Point2D[]): Point2D[] {
  if (points.length < 3) return points;
  const result: Point2D[] = [points[0]];
  let i = 1;
  while (i < points.length - 1) {
    const prev = result[result.length - 1];
    const curr = points[i];
    const next = points[i + 1];
    const isCorner =
      (prev.x === curr.x || prev.y === curr.y) &&
      (curr.x === next.x || curr.y === next.y) &&
      prev.x !== next.x &&
      prev.y !== next.y;
    if (isCorner) {
      i++; // skip the middle L-corner pixel
    } else {
      result.push(curr);
      i++;
    }
  }
  result.push(points[points.length - 1]);
  return result;
}

export function getSymmetryPoints(
  x: number,
  y: number,
  width: number,
  height: number,
  mode: SymmetryMode
): Point2D[] {
  const pts: Point2D[] = [{ x, y }];
  const mx = width - 1 - x;
  const my = height - 1 - y;
  if (mode === 'x' || mode === 'xy') {
    if (mx !== x) pts.push({ x: mx, y });
  }
  if (mode === 'y' || mode === 'xy') {
    if (my !== y) pts.push({ x, y: my });
  }
  if (mode === 'xy' && mx !== x && my !== y) {
    pts.push({ x: mx, y: my });
  }
  return pts;
}

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const BAYER8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

function bayerThreshold(x: number, y: number, pattern: DitherPattern): number {
  switch (pattern) {
    case 'checker':
      return (x + y) % 2 === 0 ? 0.25 : 0.75;
    case 'bayer2':
      return (((x & 1) + ((y & 1) << 1)) + 0.5) / 4;
    case 'bayer4':
      return (BAYER4[((y % 4) + 4) % 4][((x % 4) + 4) % 4] + 0.5) / 16;
    case 'bayer8':
      return (BAYER8[((y % 8) + 8) % 8][((x % 8) + 8) % 8] + 0.5) / 64;
    case 'diagonal':
      return ((((x - y) % 3) + 3) % 3 + 0.5) / 3;
  }
}

function matchDither(x: number, y: number, pattern: DitherPattern): boolean {
  return bayerThreshold(x, y, pattern) < 0.5;
}

export function shadePaletteStep(
  r: number,
  g: number,
  b: number,
  mode: ShadeMode,
  paletteHexes: string[]
): RGBA {
  if (paletteHexes.length === 0) return shadeHueShift(r, g, b, mode);
  const ramp = paletteHexes
    .map((h) => {
      const c = hexToRgba(h, 255);
      return { ...c, lum: c.r * 0.299 + c.g * 0.587 + c.b * 0.114 };
    })
    .sort((a, b) => a.lum - b.lum);
  let bestIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < ramp.length; i++) {
    const dr = r - ramp[i].r;
    const dg = g - ramp[i].g;
    const db = b - ramp[i].b;
    const d = dr * dr + dg * dg + db * db;
    if (d < bestD) { bestD = d; bestIdx = i; }
  }
  const nextIdx = clamp(bestIdx + (mode === 'lighten' ? 1 : -1), 0, ramp.length - 1);
  return { r: ramp[nextIdx].r, g: ramp[nextIdx].g, b: ramp[nextIdx].b, a: 255 };
}

export function shadeHueShift(r: number, g: number, b: number, mode: ShadeMode): RGBA {
  const hsv = rgbaToHsv(r, g, b);
  if (mode === 'lighten') {
    // Shift slightly toward warm yellow (60)
    const dh = hsv.h > 60 && hsv.h < 240 ? -6 : 6;
    return hsvToRgba(hsv.h + dh, clamp(hsv.s - 0.06, 0, 1), clamp(hsv.v + 0.1, 0, 1), 255);
  }
  // Darken: shift slightly toward cool purple/blue (240)
  const dh = hsv.h > 60 && hsv.h < 240 ? 8 : -8;
  return hsvToRgba(hsv.h + dh, clamp(hsv.s + 0.08, 0, 1), clamp(hsv.v - 0.1, 0, 1), 255);
}

export interface StampOptions {
  size: number;
  shape: BrushShape;
  alphaLock?: boolean;
  selection?: SelectionMask | null;
  eraser?: boolean;
  dither?: DitherPattern | null;
  shade?: ShadeMode | null;
  shadeInkMode?: ShadeInkMode;
  paletteColors?: string[];
  symmetry?: SymmetryMode;
  tileWrap?: boolean;
  visitedShade?: Set<number>;
}

export function drawBrushStamp(
  img: ImageData,
  cx: number,
  cy: number,
  rgba: RGBA,
  opts: StampOptions
): void {
  const { width, height, data } = img;
  const r = Math.floor(opts.size / 2);
  const start = -r;
  const end = opts.size % 2 === 0 ? r - 1 : r;
  const symPoints = getSymmetryPoints(cx, cy, width, height, opts.symmetry || 'none');

  for (const sp of symPoints) {
    for (let dy = start; dy <= end; dy++) {
      for (let dx = start; dx <= end; dx++) {
        if (opts.shape === 'circle' && opts.size > 2) {
          const dist = Math.hypot(dx + (opts.size % 2 === 0 ? 0.5 : 0), dy + (opts.size % 2 === 0 ? 0.5 : 0));
          if (dist > opts.size / 2) continue;
        }
        let px = sp.x + dx;
        let py = sp.y + dy;
        if (opts.tileWrap) {
          px = ((px % width) + width) % width;
          py = ((py % height) + height) % height;
        }
        if (px < 0 || py < 0 || px >= width || py >= height) continue;

        if (opts.selection && opts.selection.data[py * width + px] === 0) continue;
        if (opts.dither && !matchDither(px, py, opts.dither)) continue;

        const idx = (py * width + px) * 4;
        if (opts.eraser) {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 0;
          continue;
        }

        if (opts.alphaLock && data[idx + 3] === 0) continue;

        if (opts.shade) {
          if (data[idx + 3] === 0) continue;
          const pKey = py * width + px;
          if (opts.visitedShade) {
            if (opts.visitedShade.has(pKey)) continue;
            opts.visitedShade.add(pKey);
          }
          const shaded =
            opts.shadeInkMode === 'palette' && opts.paletteColors?.length
              ? shadePaletteStep(data[idx], data[idx + 1], data[idx + 2], opts.shade, opts.paletteColors)
              : shadeHueShift(data[idx], data[idx + 1], data[idx + 2], opts.shade);
          data[idx] = shaded.r;
          data[idx + 1] = shaded.g;
          data[idx + 2] = shaded.b;
          continue;
        }

        data[idx] = rgba.r;
        data[idx + 1] = rgba.g;
        data[idx + 2] = rgba.b;
        data[idx + 3] = rgba.a;
      }
    }
  }
}

export function bresenhamLine(x0: number, y0: number, x1: number, y1: number): Point2D[] {
  const pts: Point2D[] = [];
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;

  for (;;) {
    pts.push({ x: cx, y: cy });
    if (cx === tx && cy === ty) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return pts;
}

export function drawLinePixels(
  img: ImageData,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: RGBA,
  opts: StampOptions
): void {
  const pts = bresenhamLine(x0, y0, x1, y1);
  for (const p of pts) {
    drawBrushStamp(img, p.x, p.y, rgba, opts);
  }
}

export function drawRectPixels(
  img: ImageData,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: RGBA,
  filled: boolean,
  opts: StampOptions
): void {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  if (filled) {
    const unitOpts = { ...opts, size: 1 };
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        drawBrushStamp(img, x, y, rgba, unitOpts);
      }
    }
  } else {
    drawLinePixels(img, minX, minY, maxX, minY, rgba, opts);
    drawLinePixels(img, maxX, minY, maxX, maxY, rgba, opts);
    drawLinePixels(img, maxX, maxY, minX, maxY, rgba, opts);
    drawLinePixels(img, minX, maxY, minX, minY, rgba, opts);
  }
}

export function drawEllipsePixels(
  img: ImageData,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: RGBA,
  filled: boolean,
  opts: StampOptions
): void {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(0.5, (maxX - minX) / 2);
  const ry = Math.max(0.5, (maxY - minY) / 2);
  const unitOpts = filled ? { ...opts, size: 1 } : opts;

  if (filled) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const nx = (x - cx) / (rx + 0.3);
        const ny = (y - cy) / (ry + 0.3);
        if (nx * nx + ny * ny <= 1) {
          drawBrushStamp(img, x, y, rgba, unitOpts);
        }
      }
    }
  } else {
    const steps = Math.max(16, Math.ceil(Math.PI * (rx + ry) * 2));
    const seen = new Set<string>();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const px = Math.round(cx + Math.cos(a) * rx);
      const py = Math.round(cy + Math.sin(a) * ry);
      const key = `${px},${py}`;
      if (!seen.has(key)) {
        seen.add(key);
        drawBrushStamp(img, px, py, rgba, unitOpts);
      }
    }
  }
}

export function floodFill(
  img: ImageData,
  startX: number,
  startY: number,
  fillRgba: RGBA,
  tolerance = 0,
  contiguous = true,
  selection?: SelectionMask | null
): void {
  const { width, height, data } = img;
  if (startX < 0 || startY < 0 || startX >= width || startY >= height) return;
  const si = (startY * width + startX) * 4;
  const tr = data[si];
  const tg = data[si + 1];
  const tb = data[si + 2];
  const ta = data[si + 3];

  if (
    tolerance === 0 &&
    tr === fillRgba.r &&
    tg === fillRgba.g &&
    tb === fillRgba.b &&
    ta === fillRgba.a
  ) {
    return;
  }

  const maxDist = tolerance * 2.2;

  if (!contiguous) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (selection && selection.data[y * width + x] === 0) continue;
        const i = (y * width + x) * 4;
        if (colorDistance(data[i], data[i + 1], data[i + 2], data[i + 3], tr, tg, tb, ta) <= maxDist) {
          data[i] = fillRgba.r;
          data[i + 1] = fillRgba.g;
          data[i + 2] = fillRgba.b;
          data[i + 3] = fillRgba.a;
        }
      }
    }
    return;
  }

  const visited = new Uint8Array(width * height);
  const stack: number[] = [startX, startY];
  visited[startY * width + startX] = 1;

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    const p = y * width + x;
    if (selection && selection.data[p] === 0) continue;
    const i = p * 4;
    if (colorDistance(data[i], data[i + 1], data[i + 2], data[i + 3], tr, tg, tb, ta) > maxDist) {
      continue;
    }
    data[i] = fillRgba.r;
    data[i + 1] = fillRgba.g;
    data[i + 2] = fillRgba.b;
    data[i + 3] = fillRgba.a;

    const neighbors = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && ny >= 0 && nx < width && ny < height) {
        const np = ny * width + nx;
        if (!visited[np]) {
          visited[np] = 1;
          stack.push(nx, ny);
        }
      }
    }
  }
}

export function computeSelectionBounds(
  mask: Uint8Array,
  width: number,
  height: number
): { x: number; y: number; w: number; h: number } | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

export function rectSelectionMask(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number
): SelectionMask | null {
  const minX = clamp(Math.min(x0, x1), 0, width - 1);
  const maxX = clamp(Math.max(x0, x1), 0, width - 1);
  const minY = clamp(Math.min(y0, y1), 0, height - 1);
  const maxY = clamp(Math.max(y0, y1), 0, height - 1);
  const data = new Uint8Array(width * height);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      data[y * width + x] = 1;
    }
  }
  const bounds = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  return { width, height, data, bounds };
}

export function magicWandMask(
  img: ImageData,
  startX: number,
  startY: number,
  tolerance = 16,
  contiguous = true
): SelectionMask | null {
  const { width, height, data } = img;
  if (startX < 0 || startY < 0 || startX >= width || startY >= height) return null;
  const si = (startY * width + startX) * 4;
  const tr = data[si];
  const tg = data[si + 1];
  const tb = data[si + 2];
  const ta = data[si + 3];
  const maxDist = tolerance * 2.2;
  const mask = new Uint8Array(width * height);

  if (!contiguous) {
    for (let p = 0; p < width * height; p++) {
      const i = p * 4;
      if (colorDistance(data[i], data[i + 1], data[i + 2], data[i + 3], tr, tg, tb, ta) <= maxDist) {
        mask[p] = 1;
      }
    }
  } else {
    const visited = new Uint8Array(width * height);
    const stack: number[] = [startX, startY];
    visited[startY * width + startX] = 1;
    while (stack.length > 0) {
      const y = stack.pop()!;
      const x = stack.pop()!;
      const p = y * width + x;
      const i = p * 4;
      if (colorDistance(data[i], data[i + 1], data[i + 2], data[i + 3], tr, tg, tb, ta) > maxDist) continue;
      mask[p] = 1;
      if (x + 1 < width && !visited[p + 1]) { visited[p + 1] = 1; stack.push(x + 1, y); }
      if (x - 1 >= 0 && !visited[p - 1]) { visited[p - 1] = 1; stack.push(x - 1, y); }
      if (y + 1 < height && !visited[p + width]) { visited[p + width] = 1; stack.push(x, y + 1); }
      if (y - 1 >= 0 && !visited[p - width]) { visited[p - width] = 1; stack.push(x, y - 1); }
    }
  }

  const bounds = computeSelectionBounds(mask, width, height);
  if (!bounds) return null;
  return { width, height, data: mask, bounds };
}

export function lassoMask(points: Point2D[], width: number, height: number): SelectionMask | null {
  if (points.length < 3) return null;
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const xi = points[i].x;
        const yi = points[i].y;
        const xj = points[j].x;
        const yj = points[j].y;
        const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-6) + xi;
        if (intersect) inside = !inside;
      }
      if (inside) mask[y * width + x] = 1;
    }
  }
  const bounds = computeSelectionBounds(mask, width, height);
  if (!bounds) return null;
  return { width, height, data: mask, bounds };
}

export function flipImageData(img: ImageData, axis: 'x' | 'y'): ImageData {
  const { width, height, data } = img;
  const out = createBlankImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = axis === 'x' ? width - 1 - x : x;
      const sy = axis === 'y' ? height - 1 - y : y;
      const si = (sy * width + sx) * 4;
      const di = (y * width + x) * 4;
      out.data[di] = data[si];
      out.data[di + 1] = data[si + 1];
      out.data[di + 2] = data[si + 2];
      out.data[di + 3] = data[si + 3];
    }
  }
  return out;
}

export function rotate90(img: ImageData, cw = true): ImageData {
  const { width, height, data } = img;
  const out = createBlankImageData(height, width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = cw ? height - 1 - y : y;
      const dy = cw ? x : width - 1 - x;
      const si = (y * width + x) * 4;
      const di = (dy * height + dx) * 4;
      out.data[di] = data[si];
      out.data[di + 1] = data[si + 1];
      out.data[di + 2] = data[si + 2];
      out.data[di + 3] = data[si + 3];
    }
  }
  return out;
}

/** RotSprite-inspired crisp pixel-art rotation */
export function rotateFreeRotSprite(img: ImageData, angleDeg: number): ImageData {
  const { width, height } = img;
  const scale = 3;
  // Upscale 3x using nearest-neighbor + simple EPX-like smoothing
  const big = resizeImageData(img, width * scale, height * scale, 'nearest');
  const rad = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = width / 2;
  const cy = height / 2;
  const bcx = big.width / 2;
  const bcy = big.height / 2;

  const out = createBlankImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rx = (x + 0.5 - cx) * cos - (y + 0.5 - cy) * sin;
      const ry = (x + 0.5 - cx) * sin + (y + 0.5 - cy) * cos;
      const bx = Math.floor(bcx + rx * scale);
      const by = Math.floor(bcy + ry * scale);
      if (bx < 0 || by < 0 || bx >= big.width || by >= big.height) continue;
      const si = (by * big.width + bx) * 4;
      const di = (y * width + x) * 4;
      out.data[di] = big.data[si];
      out.data[di + 1] = big.data[si + 1];
      out.data[di + 2] = big.data[si + 2];
      out.data[di + 3] = big.data[si + 3];
    }
  }
  return out;
}

export function translateImageData(img: ImageData, dx: number, dy: number, wrap = false): ImageData {
  const { width, height, data } = img;
  const out = createBlankImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sx = x - dx;
      let sy = y - dy;
      if (wrap) {
        sx = ((sx % width) + width) % width;
        sy = ((sy % height) + height) % height;
      }
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
      const si = (sy * width + sx) * 4;
      const di = (y * width + x) * 4;
      out.data[di] = data[si];
      out.data[di + 1] = data[si + 1];
      out.data[di + 2] = data[si + 2];
      out.data[di + 3] = data[si + 3];
    }
  }
  return out;
}

export function resizeImageData(
  img: ImageData,
  newW: number,
  newH: number,
  mode: 'nearest' | 'bilinear' = 'nearest'
): ImageData {
  const nw = Math.max(1, Math.round(newW));
  const nh = Math.max(1, Math.round(newH));
  const out = createBlankImageData(nw, nh);
  const { width: sw, height: sh, data: src } = img;

  if (mode === 'nearest') {
    for (let y = 0; y < nh; y++) {
      const sy = Math.min(sh - 1, Math.floor((y * sh) / nh));
      for (let x = 0; x < nw; x++) {
        const sx = Math.min(sw - 1, Math.floor((x * sw) / nw));
        const si = (sy * sw + sx) * 4;
        const di = (y * nw + x) * 4;
        out.data[di] = src[si];
        out.data[di + 1] = src[si + 1];
        out.data[di + 2] = src[si + 2];
        out.data[di + 3] = src[si + 3];
      }
    }
    return out;
  }

  for (let y = 0; y < nh; y++) {
    const gy = ((y + 0.5) / nh) * sh - 0.5;
    const y0 = clamp(Math.floor(gy), 0, sh - 1);
    const y1 = clamp(y0 + 1, 0, sh - 1);
    const fy = clamp(gy - y0, 0, 1);
    for (let x = 0; x < nw; x++) {
      const gx = ((x + 0.5) / nw) * sw - 0.5;
      const x0 = clamp(Math.floor(gx), 0, sw - 1);
      const x1 = clamp(x0 + 1, 0, sw - 1);
      const fx = clamp(gx - x0, 0, 1);
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const di = (y * nw + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = src[i00 + c] * (1 - fx) + src[i10 + c] * fx;
        const bot = src[i01 + c] * (1 - fx) + src[i11 + c] * fx;
        out.data[di + c] = Math.round(top * (1 - fy) + bot * fy);
      }
    }
  }
  return out;
}

export function cropImageData(
  img: ImageData,
  x: number,
  y: number,
  w: number,
  h: number
): ImageData {
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  const out = createBlankImageData(cw, ch);
  for (let dy = 0; dy < ch; dy++) {
    const sy = y + dy;
    if (sy < 0 || sy >= img.height) continue;
    for (let dx = 0; dx < cw; dx++) {
      const sx = x + dx;
      if (sx < 0 || sx >= img.width) continue;
      const si = (sy * img.width + sx) * 4;
      const di = (dy * cw + dx) * 4;
      out.data[di] = img.data[si];
      out.data[di + 1] = img.data[si + 1];
      out.data[di + 2] = img.data[si + 2];
      out.data[di + 3] = img.data[si + 3];
    }
  }
  return out;
}

export function getOpaqueBounds(
  img: ImageData,
  alphaThreshold = 10
): { x: number; y: number; w: number; h: number } | null {
  const { width, height, data } = img;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > alphaThreshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

export function autoTrimImageData(img: ImageData, alphaThreshold = 10): ImageData {
  const bounds = getOpaqueBounds(img, alphaThreshold);
  if (!bounds) return cloneImageData(img);
  return cropImageData(img, bounds.x, bounds.y, bounds.w, bounds.h);
}

export function centerAlignImageData(
  img: ImageData,
  targetW: number,
  targetH: number,
  anchor: 'center' | 'bottom-center' = 'bottom-center'
): ImageData {
  const out = createBlankImageData(targetW, targetH);
  const ox = Math.floor((targetW - img.width) / 2);
  const oy =
    anchor === 'bottom-center'
      ? targetH - img.height
      : Math.floor((targetH - img.height) / 2);
  for (let y = 0; y < img.height; y++) {
    const dy = y + oy;
    if (dy < 0 || dy >= targetH) continue;
    for (let x = 0; x < img.width; x++) {
      const dx = x + ox;
      if (dx < 0 || dx >= targetW) continue;
      const si = (y * img.width + x) * 4;
      const di = (dy * targetW + dx) * 4;
      out.data[di] = img.data[si];
      out.data[di + 1] = img.data[si + 1];
      out.data[di + 2] = img.data[si + 2];
      out.data[di + 3] = img.data[si + 3];
    }
  }
  return out;
}

export function extractUniqueColors(img: ImageData, maxColors = 64): string[] {
  const counts = new Map<string, number>();
  const { data } = img;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 20) continue;
    const hex = rgbaToHex(data[i], data[i + 1], data[i + 2]);
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxColors)
    .map(([hex]) => hex);
}

export function imageDataToCanvas(img: ImageData, scale = 1, bgHex?: string | null): HTMLCanvasElement {
  const sw = Math.max(1, Math.round(img.width * scale));
  const sh = Math.max(1, Math.round(img.height * scale));
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext('2d')!;
  if (bgHex) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, sw, sh);
  }
  const tmp = document.createElement('canvas');
  tmp.width = img.width;
  tmp.height = img.height;
  tmp.getContext('2d')!.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, 0, 0, sw, sh);
  return c;
}

export function imageDataToDataURL(img: ImageData, scale = 1, bgHex?: string | null): string {
  return imageDataToCanvas(img, scale, bgHex).toDataURL('image/png');
}

export function loadImageToImageData(src: string): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      const c = document.createElement('canvas');
      c.width = Math.max(1, im.naturalWidth || im.width);
      c.height = Math.max(1, im.naturalHeight || im.height);
      const ctx = c.getContext('2d')!;
      ctx.drawImage(im, 0, 0);
      resolve(ctx.getImageData(0, 0, c.width, c.height));
    };
    im.onerror = (err) => reject(err);
    im.src = src;
  });
}

// ============================================================================
// Selection Region Extraction, Clearing, Inversion & Transforms
// ============================================================================

export function extractSelectedPixels(
  img: ImageData,
  selection: SelectionMask
): { extracted: ImageData; remainder: ImageData } {
  const { width, height, data } = img;
  const extracted = createBlankImageData(width, height);
  const remainder = cloneImageData(img);
  for (let p = 0; p < width * height; p++) {
    if (selection.data[p]) {
      const i = p * 4;
      extracted.data[i] = data[i];
      extracted.data[i + 1] = data[i + 1];
      extracted.data[i + 2] = data[i + 2];
      extracted.data[i + 3] = data[i + 3];
      remainder.data[i] = 0;
      remainder.data[i + 1] = 0;
      remainder.data[i + 2] = 0;
      remainder.data[i + 3] = 0;
    }
  }
  return { extracted, remainder };
}

export function clearSelectionPixels(img: ImageData, selection: SelectionMask): ImageData {
  const out = cloneImageData(img);
  for (let p = 0; p < img.width * img.height; p++) {
    if (selection.data[p]) {
      const i = p * 4;
      out.data[i] = 0;
      out.data[i + 1] = 0;
      out.data[i + 2] = 0;
      out.data[i + 3] = 0;
    }
  }
  return out;
}

export function stampFloatingPixels(
  base: ImageData,
  floating: ImageData,
  dx: number,
  dy: number
): ImageData {
  const out = cloneImageData(base);
  const { width, height } = base;
  for (let y = 0; y < floating.height; y++) {
    const ty = y + dy;
    if (ty < 0 || ty >= height) continue;
    for (let x = 0; x < floating.width; x++) {
      const tx = x + dx;
      if (tx < 0 || tx >= width) continue;
      const si = (y * floating.width + x) * 4;
      const sa = floating.data[si + 3] / 255;
      if (sa <= 0) continue;
      const di = (ty * width + tx) * 4;
      const da = out.data[di + 3] / 255;
      const outA = sa + da * (1 - sa);
      out.data[di] = Math.round((floating.data[si] * sa + out.data[di] * da * (1 - sa)) / outA);
      out.data[di + 1] = Math.round((floating.data[si + 1] * sa + out.data[di + 1] * da * (1 - sa)) / outA);
      out.data[di + 2] = Math.round((floating.data[si + 2] * sa + out.data[di + 2] * da * (1 - sa)) / outA);
      out.data[di + 3] = Math.round(outA * 255);
    }
  }
  return out;
}

export function translateSelectionMask(
  mask: SelectionMask,
  dx: number,
  dy: number
): SelectionMask | null {
  const { width, height } = mask;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= height) continue;
    for (let x = 0; x < width; x++) {
      const sx = x - dx;
      if (sx < 0 || sx >= width) continue;
      if (mask.data[sy * width + sx]) data[y * width + x] = 1;
    }
  }
  const bounds = computeSelectionBounds(data, width, height);
  if (!bounds) return null;
  return { width, height, data, bounds };
}

export function invertSelectionMask(mask: SelectionMask): SelectionMask | null {
  const data = new Uint8Array(mask.data.length);
  for (let i = 0; i < data.length; i++) data[i] = mask.data[i] ? 0 : 1;
  const bounds = computeSelectionBounds(data, mask.width, mask.height);
  if (!bounds) return null;
  return { width: mask.width, height: mask.height, data, bounds };
}

export function flipSelectionRegion(
  img: ImageData,
  selection: SelectionMask,
  axis: 'x' | 'y'
): { img: ImageData; selection: SelectionMask } {
  const { x: bx, y: by, w: bw, h: bh } = selection.bounds;
  const { extracted, remainder } = extractSelectedPixels(img, selection);
  const cropped = cropImageData(extracted, bx, by, bw, bh);
  const flipped = flipImageData(cropped, axis);
  const out = stampFloatingPixels(remainder, flipped, bx, by);

  const newData = new Uint8Array(selection.width * selection.height);
  for (let ry = 0; ry < bh; ry++) {
    for (let rx = 0; rx < bw; rx++) {
      const sx = axis === 'x' ? bx + (bw - 1 - rx) : bx + rx;
      const sy = axis === 'y' ? by + (bh - 1 - ry) : by + ry;
      if (selection.data[sy * selection.width + sx]) {
        newData[(by + ry) * selection.width + (bx + rx)] = 1;
      }
    }
  }
  return { img: out, selection: { ...selection, data: newData } };
}

export function rotateSelectionRegion90(
  img: ImageData,
  selection: SelectionMask,
  cw = true
): { img: ImageData; selection: SelectionMask } {
  const { x: bx, y: by, w: bw, h: bh } = selection.bounds;
  const { extracted, remainder } = extractSelectedPixels(img, selection);
  const cropped = cropImageData(extracted, bx, by, bw, bh);
  const rotated = rotate90(cropped, cw);
  const cx = bx + Math.floor(bw / 2);
  const cy = by + Math.floor(bh / 2);
  const dx = cx - Math.floor(rotated.width / 2);
  const dy = cy - Math.floor(rotated.height / 2);
  const out = stampFloatingPixels(remainder, rotated, dx, dy);

  const newData = new Uint8Array(selection.width * selection.height);
  for (let ry = 0; ry < bh; ry++) {
    for (let rx = 0; rx < bw; rx++) {
      if (!selection.data[(by + ry) * selection.width + (bx + rx)]) continue;
      const nrx = cw ? bh - 1 - ry : ry;
      const nry = cw ? rx : bw - 1 - rx;
      const tx = dx + nrx;
      const ty = dy + nry;
      if (tx >= 0 && ty >= 0 && tx < selection.width && ty < selection.height) {
        newData[ty * selection.width + tx] = 1;
      }
    }
  }
  const bounds = computeSelectionBounds(newData, selection.width, selection.height) || selection.bounds;
  return { img: out, selection: { width: selection.width, height: selection.height, data: newData, bounds } };
}

// ============================================================================
// Pro Studio Tools: Dithered Gradient, Custom Brush, Scale2x EPX & Skew
// ============================================================================

export function drawDitheredGradient(
  img: ImageData,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colorA: RGBA,
  colorB: RGBA,
  pattern: DitherPattern = 'bayer4',
  selection?: SelectionMask | null,
  alphaLock = false
): void {
  const { width, height, data } = img;
  const vx = x1 - x0;
  const vy = y1 - y0;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 0.001) return;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (selection && selection.data[y * width + x] === 0) continue;
      const i = (y * width + x) * 4;
      if (alphaLock && data[i + 3] === 0) continue;
      const t = clamp(((x - x0) * vx + (y - y0) * vy) / lenSq, 0, 1);
      const useB = t > bayerThreshold(x, y, pattern);
      const c = useB ? colorB : colorA;
      data[i] = c.r;
      data[i + 1] = c.g;
      data[i + 2] = c.b;
      data[i + 3] = c.a;
    }
  }
}

export function stampCustomBrush(
  img: ImageData,
  cx: number,
  cy: number,
  brush: ImageData,
  opts: {
    tintColor?: RGBA | null;
    alphaLock?: boolean;
    selection?: SelectionMask | null;
    symmetry?: SymmetryMode;
    tileWrap?: boolean;
  } = {}
): void {
  const { width, height, data } = img;
  const ox = Math.floor(brush.width / 2);
  const oy = Math.floor(brush.height / 2);
  const symPoints = getSymmetryPoints(cx, cy, width, height, opts.symmetry || 'none');

  for (const sp of symPoints) {
    for (let by = 0; by < brush.height; by++) {
      for (let bx = 0; bx < brush.width; bx++) {
        const bi = (by * brush.width + bx) * 4;
        if (brush.data[bi + 3] < 20) continue;
        let px = sp.x + bx - ox;
        let py = sp.y + by - oy;
        if (opts.tileWrap) {
          px = ((px % width) + width) % width;
          py = ((py % height) + height) % height;
        }
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        if (opts.selection && opts.selection.data[py * width + px] === 0) continue;
        const di = (py * width + px) * 4;
        if (opts.alphaLock && data[di + 3] === 0) continue;
        const col = opts.tintColor || {
          r: brush.data[bi],
          g: brush.data[bi + 1],
          b: brush.data[bi + 2],
          a: brush.data[bi + 3],
        };
        data[di] = col.r;
        data[di + 1] = col.g;
        data[di + 2] = col.b;
        data[di + 3] = col.a;
      }
    }
  }
}

/** Edge-preserving EPX / Scale2x pixel art 2x upscaler */
export function scale2xImageData(img: ImageData): ImageData {
  const { width: w, height: h, data } = img;
  const out = createBlankImageData(w * 2, h * 2);

  const pxEq = (x1: number, y1: number, x2: number, y2: number): boolean => {
    const cx1 = clamp(x1, 0, w - 1);
    const cy1 = clamp(y1, 0, h - 1);
    const cx2 = clamp(x2, 0, w - 1);
    const cy2 = clamp(y2, 0, h - 1);
    const i1 = (cy1 * w + cx1) * 4;
    const i2 = (cy2 * w + cx2) * 4;
    return data[i1] === data[i2] && data[i1 + 1] === data[i2 + 1] && data[i1 + 2] === data[i2 + 2] && data[i1 + 3] === data[i2 + 3];
  };

  const setOut = (ox: number, oy: number, sx: number, sy: number) => {
    const si = (clamp(sy, 0, h - 1) * w + clamp(sx, 0, w - 1)) * 4;
    const di = (oy * (w * 2) + ox) * 4;
    out.data[di] = data[si];
    out.data[di + 1] = data[si + 1];
    out.data[di + 2] = data[si + 2];
    out.data[di + 3] = data[si + 3];
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const B_eq_H = pxEq(x, y - 1, x, y + 1);
      const D_eq_F = pxEq(x - 1, y, x + 1, y);
      if (!B_eq_H && !D_eq_F) {
        if (pxEq(x - 1, y, x, y - 1)) setOut(x * 2, y * 2, x - 1, y);
        else setOut(x * 2, y * 2, x, y);

        if (pxEq(x, y - 1, x + 1, y)) setOut(x * 2 + 1, y * 2, x + 1, y);
        else setOut(x * 2 + 1, y * 2, x, y);

        if (pxEq(x - 1, y, x, y + 1)) setOut(x * 2, y * 2 + 1, x - 1, y);
        else setOut(x * 2, y * 2 + 1, x, y);

        if (pxEq(x, y + 1, x + 1, y)) setOut(x * 2 + 1, y * 2 + 1, x + 1, y);
        else setOut(x * 2 + 1, y * 2 + 1, x, y);
      } else {
        setOut(x * 2, y * 2, x, y);
        setOut(x * 2 + 1, y * 2, x, y);
        setOut(x * 2, y * 2 + 1, x, y);
        setOut(x * 2 + 1, y * 2 + 1, x, y);
      }
    }
  }
  return out;
}

/** Crisp pixel shear / skew transformation around canvas center */
export function skewImageData(img: ImageData, skewXDeg: number, skewYDeg: number): ImageData {
  const { width, height, data } = img;
  const out = createBlankImageData(width, height);
  const kx = Math.tan((clamp(skewXDeg, -65, 65) * Math.PI) / 180);
  const ky = Math.tan((clamp(skewYDeg, -65, 65) * Math.PI) / 180);
  const cx = width / 2;
  const cy = height / 2;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const sx = Math.round(cx + dx - kx * dy);
      const sy = Math.round(cy + dy - ky * dx);
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
      const si = (sy * width + sx) * 4;
      const di = (y * width + x) * 4;
      out.data[di] = data[si];
      out.data[di + 1] = data[si + 1];
      out.data[di + 2] = data[si + 2];
      out.data[di + 3] = data[si + 3];
    }
  }
  return out;
}
