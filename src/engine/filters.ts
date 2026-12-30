import { LayerEffects, RGBA } from '../types/studio';
import {
  clamp,
  cloneImageData,
  colorDistance,
  createBlankImageData,
  hexToRgba,
  hsvToRgba,
  resizeImageData,
  rgbaToHsv,
} from './pixelOps';

export function applyAutoOutline(
  img: ImageData,
  color: RGBA,
  thickness: 1 | 2 = 1,
  connectivity: 4 | 8 = 4,
  autoDarken = false
): ImageData {
  let current = cloneImageData(img);
  const { width, height } = img;
  const dirs4 = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const dirs8 = [
    ...dirs4,
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  const dirs = connectivity === 8 ? dirs8 : dirs4;

  for (let pass = 0; pass < thickness; pass++) {
    const next = cloneImageData(current);
    const src = current.data;
    const dst = next.data;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (src[i + 3] > 20) continue;
        let nr = 0;
        let ng = 0;
        let nb = 0;
        let count = 0;
        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = (ny * width + nx) * 4;
          if (src[ni + 3] > 20) {
            nr += src[ni];
            ng += src[ni + 1];
            nb += src[ni + 2];
            count++;
          }
        }
        if (count > 0) {
          if (autoDarken) {
            const avgR = nr / count;
            const avgG = ng / count;
            const avgB = nb / count;
            const hsv = rgbaToHsv(avgR, avgG, avgB);
            const col = hsvToRgba(hsv.h, clamp(hsv.s + 0.15, 0, 1), clamp(hsv.v * 0.35, 0.05, 0.5), 255);
            dst[i] = col.r;
            dst[i + 1] = col.g;
            dst[i + 2] = col.b;
            dst[i + 3] = 255;
          } else {
            dst[i] = color.r;
            dst[i + 1] = color.g;
            dst[i + 2] = color.b;
            dst[i + 3] = color.a;
          }
        }
      }
    }
    current = next;
  }
  return current;
}

export function applyDropShadow(
  img: ImageData,
  offsetX: number,
  offsetY: number,
  color: RGBA
): ImageData {
  const { width, height, data } = img;
  const out = createBlankImageData(width, height);
  // First draw shadow
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const si = (y * width + x) * 4;
      if (data[si + 3] <= 20) continue;
      const dx = x + Math.round(offsetX);
      const dy = y + Math.round(offsetY);
      if (dx < 0 || dy < 0 || dx >= width || dy >= height) continue;
      const di = (dy * width + dx) * 4;
      out.data[di] = color.r;
      out.data[di + 1] = color.g;
      out.data[di + 2] = color.b;
      out.data[di + 3] = Math.round((data[si + 3] / 255) * color.a);
    }
  }
  // Then draw sprite on top
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const si = (y * width + x) * 4;
      const sa = data[si + 3] / 255;
      if (sa <= 0) continue;
      const da = out.data[si + 3] / 255;
      const outA = sa + da * (1 - sa);
      out.data[si] = Math.round((data[si] * sa + out.data[si] * da * (1 - sa)) / outA);
      out.data[si + 1] = Math.round((data[si + 1] * sa + out.data[si + 1] * da * (1 - sa)) / outA);
      out.data[si + 2] = Math.round((data[si + 2] * sa + out.data[si + 2] * da * (1 - sa)) / outA);
      out.data[si + 3] = Math.round(outA * 255);
    }
  }
  return out;
}

export function applyOuterGlow(img: ImageData, color: RGBA, radius = 2): ImageData {
  const { width, height, data } = img;
  const out = createBlankImageData(width, height);
  const r = Math.max(1, Math.min(6, Math.round(radius)));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const si = (y * width + x) * 4;
      if (data[si + 3] > 20) {
        out.data[si] = data[si];
        out.data[si + 1] = data[si + 1];
        out.data[si + 2] = data[si + 2];
        out.data[si + 3] = data[si + 3];
        continue;
      }
      let best = 0;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const d = Math.hypot(dx, dy);
          if (d > r + 0.25) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const a = data[(ny * width + nx) * 4 + 3];
          if (a > 20) {
            const strength = 1 - d / (r + 0.6);
            if (strength > best) best = strength;
          }
        }
      }
      if (best > 0) {
        out.data[si] = color.r;
        out.data[si + 1] = color.g;
        out.data[si + 2] = color.b;
        out.data[si + 3] = Math.round(best * color.a);
      }
    }
  }
  return out;
}

export function applyHslAdjust(
  img: ImageData,
  hueDelta: number,
  satDelta: number,
  lightDelta: number,
  contrastDelta = 0
): ImageData {
  const out = cloneImageData(img);
  const d = out.data;
  const cf = (259 * (contrastDelta + 255)) / (255 * (259 - contrastDelta));

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const hsv = rgbaToHsv(d[i], d[i + 1], d[i + 2]);
    const c = hsvToRgba(
      hsv.h + hueDelta,
      clamp(hsv.s + satDelta / 100, 0, 1),
      clamp(hsv.v + lightDelta / 100, 0, 1),
      d[i + 3]
    );
    if (contrastDelta !== 0) {
      d[i] = clamp(Math.round(cf * (c.r - 128) + 128), 0, 255);
      d[i + 1] = clamp(Math.round(cf * (c.g - 128) + 128), 0, 255);
      d[i + 2] = clamp(Math.round(cf * (c.b - 128) + 128), 0, 255);
    } else {
      d[i] = c.r;
      d[i + 1] = c.g;
      d[i + 2] = c.b;
    }
  }
  return out;
}

export function applyColorReplace(
  img: ImageData,
  fromRgba: RGBA,
  toRgba: RGBA,
  tolerance = 10
): ImageData {
  const out = cloneImageData(img);
  const d = out.data;
  const maxDist = tolerance * 2.2;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    if (colorDistance(d[i], d[i + 1], d[i + 2], d[i + 3], fromRgba.r, fromRgba.g, fromRgba.b, fromRgba.a) <= maxDist) {
      d[i] = toRgba.r;
      d[i + 1] = toRgba.g;
      d[i + 2] = toRgba.b;
      d[i + 3] = toRgba.a;
    }
  }
  return out;
}

const BAYER4_NORM = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
];

function nearestPaletteColor(r: number, g: number, b: number, palette: RGBA[]): RGBA {
  let best = palette[0];
  let bestD = Infinity;
  for (const p of palette) {
    const dr = r - p.r;
    const dg = g - p.g;
    const db = b - p.b;
    const d = dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

export function applyPaletteQuantize(
  img: ImageData,
  paletteHexes: string[],
  dither: 'none' | 'bayer' | 'floyd' = 'none'
): ImageData {
  if (paletteHexes.length === 0) return cloneImageData(img);
  const palette = paletteHexes.map((h) => hexToRgba(h, 255));
  const out = cloneImageData(img);
  const { width, height, data } = out;

  if (dither === 'floyd') {
    const work = new Float32Array(data);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (work[i + 3] < 20) continue;
        const oldR = work[i];
        const oldG = work[i + 1];
        const oldB = work[i + 2];
        const p = nearestPaletteColor(oldR, oldG, oldB, palette);
        data[i] = p.r;
        data[i + 1] = p.g;
        data[i + 2] = p.b;
        const er = oldR - p.r;
        const eg = oldG - p.g;
        const eb = oldB - p.b;
        const spread = (nx: number, ny: number, w: number) => {
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) return;
          const ni = (ny * width + nx) * 4;
          if (work[ni + 3] < 20) return;
          work[ni] += er * w;
          work[ni + 1] += eg * w;
          work[ni + 2] += eb * w;
        };
        spread(x + 1, y, 7 / 16);
        spread(x - 1, y + 1, 3 / 16);
        spread(x, y + 1, 5 / 16);
        spread(x + 1, y + 1, 1 / 16);
      }
    }
    return out;
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 20) continue;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      if (dither === 'bayer') {
        const bias = (BAYER4_NORM[y & 3][x & 3] - 0.5) * 32;
        r = clamp(r + bias, 0, 255);
        g = clamp(g + bias, 0, 255);
        b = clamp(b + bias, 0, 255);
      }
      const p = nearestPaletteColor(r, g, b, palette);
      data[i] = p.r;
      data[i + 1] = p.g;
      data[i + 2] = p.b;
    }
  }
  return out;
}

export function applyPixelateDownscale(
  img: ImageData,
  targetW: number,
  targetH: number,
  paletteHexes?: string[]
): ImageData {
  let small = resizeImageData(img, targetW, targetH, 'nearest');
  if (paletteHexes && paletteHexes.length > 0) {
    small = applyPaletteQuantize(small, paletteHexes, 'none');
  }
  return resizeImageData(small, img.width, img.height, 'nearest');
}

export function cleanStrayPixels(img: ImageData): ImageData {
  const { width, height, data } = img;
  const out = cloneImageData(img);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] === 0) continue;
      let neighbors = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && data[(ny * width + nx) * 4 + 3] > 20) {
          neighbors++;
        }
      }
      if (neighbors === 0) {
        out.data[i] = 0;
        out.data[i + 1] = 0;
        out.data[i + 2] = 0;
        out.data[i + 3] = 0;
      }
    }
  }
  return out;
}

/** Generate a Sobel-based 2D Normal Map for Godot / Unity 2D lighting */
export function generateNormalMap(img: ImageData, strength = 2.0): ImageData {
  const { width, height, data } = img;
  const heightMap = new Float32Array(width * height);

  // Estimate surface height using alpha + luminance
  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    const a = data[i + 3] / 255;
    const lum = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
    heightMap[p] = a * (0.65 + lum * 0.35);
  }

  const sample = (x: number, y: number) => {
    const cx = clamp(x, 0, width - 1);
    const cy = clamp(y, 0, height - 1);
    return heightMap[cy * width + cx];
  };

  const out = createBlankImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 10) {
        out.data[i] = 128;
        out.data[i + 1] = 128;
        out.data[i + 2] = 255;
        out.data[i + 3] = 0;
        continue;
      }
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dx;
      const ny = dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      out.data[i] = clamp(Math.round(((nx / len) * 0.5 + 0.5) * 255), 0, 255);
      out.data[i + 1] = clamp(Math.round(((ny / len) * 0.5 + 0.5) * 255), 0, 255);
      out.data[i + 2] = clamp(Math.round(((nz / len) * 0.5 + 0.5) * 255), 0, 255);
      out.data[i + 3] = data[i + 3];
    }
  }
  return out;
}

// ============================================================================
// Non-Destructive Layer Effects & Palette Swap Studio Tools
// ============================================================================

export function applyHitFlash(img: ImageData, color: RGBA, intensity = 0.85): ImageData {
  const k = clamp(intensity, 0, 1);
  if (k <= 0) return cloneImageData(img);
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 10) continue;
    d[i] = Math.round(d[i] * (1 - k) + color.r * k);
    d[i + 1] = Math.round(d[i + 1] * (1 - k) + color.g * k);
    d[i + 2] = Math.round(d[i + 2] * (1 - k) + color.b * k);
  }
  return out;
}

export function applyMotionBlur(img: ImageData, angleDeg = 0, distance = 3): ImageData {
  const steps = Math.max(1, Math.min(12, Math.round(distance)));
  if (steps <= 0) return cloneImageData(img);
  const { width, height, data } = img;
  const out = createBlankImageData(width, height);
  const rad = (angleDeg * Math.PI) / 180;
  const vx = Math.cos(rad);
  const vy = Math.sin(rad);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, aSum = 0, count = 0;
      for (let s = -steps; s <= steps; s++) {
        const sx = Math.round(x + vx * s);
        const sy = Math.round(y + vy * s);
        count++;
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
        const si = (sy * width + sx) * 4;
        const a = data[si + 3];
        if (a > 0) {
          r += data[si] * a;
          g += data[si + 1] * a;
          b += data[si + 2] * a;
          aSum += a;
        }
      }
      const di = (y * width + x) * 4;
      if (aSum > 0) {
        out.data[di] = Math.round(r / aSum);
        out.data[di + 1] = Math.round(g / aSum);
        out.data[di + 2] = Math.round(b / aSum);
        out.data[di + 3] = Math.round(aSum / count);
      }
    }
  }
  return out;
}

const fxCache = new WeakMap<ImageData, { key: string; out: ImageData }>();

export function applyLayerEffects(img: ImageData, fx?: LayerEffects): ImageData {
  if (!fx || !fx.enabled) return img;
  const anyActive =
    fx.outline.enabled ||
    fx.dropShadow.enabled ||
    fx.glow.enabled ||
    fx.hitFlash.enabled ||
    fx.motionBlur.enabled;
  if (!anyActive) return img;

  const key = JSON.stringify(fx);
  const cached = fxCache.get(img);
  if (cached && cached.key === key) return cached.out;

  let curr = img;
  if (fx.motionBlur.enabled) {
    curr = applyMotionBlur(curr, fx.motionBlur.angle, fx.motionBlur.distance);
  }
  if (fx.hitFlash.enabled) {
    curr = applyHitFlash(curr, hexToRgba(fx.hitFlash.color, 255), fx.hitFlash.intensity);
  }
  if (fx.outline.enabled) {
    curr = applyAutoOutline(curr, hexToRgba(fx.outline.color, 255), fx.outline.thickness, 4, Boolean(fx.outline.autoDarken));
  }
  if (fx.glow.enabled) {
    curr = applyOuterGlow(curr, hexToRgba(fx.glow.color, Math.round(fx.glow.opacity * 255)), fx.glow.radius);
  }
  if (fx.dropShadow.enabled) {
    curr = applyDropShadow(
      curr,
      fx.dropShadow.offsetX,
      fx.dropShadow.offsetY,
      hexToRgba(fx.dropShadow.color, Math.round(fx.dropShadow.opacity * 255))
    );
  }

  fxCache.set(img, { key, out: curr });
  return curr;
}

/** Swap multiple color pairs in a single pass */
export function applyPaletteSwap(
  img: ImageData,
  pairs: { from: string; to: string }[],
  tolerance = 8
): ImageData {
  if (pairs.length === 0) return cloneImageData(img);
  const out = cloneImageData(img);
  const d = out.data;
  const compiled = pairs.map((p) => ({ f: hexToRgba(p.from, 255), t: hexToRgba(p.to, 255) }));
  const maxDist = tolerance * 2.2;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 10) continue;
    for (const pair of compiled) {
      if (colorDistance(d[i], d[i + 1], d[i + 2], 255, pair.f.r, pair.f.g, pair.f.b, 255) <= maxDist) {
        d[i] = pair.t.r;
        d[i + 1] = pair.t.g;
        d[i + 2] = pair.t.b;
        break;
      }
    }
  }
  return out;
}

/** 1-Click Skin Variant: remap unique sprite colors sorted by luminance onto any target palette */
export function applyPaletteRemapByLuminance(img: ImageData, targetPaletteHexes: string[]): ImageData {
  if (targetPaletteHexes.length === 0) return cloneImageData(img);
  const srcUnique = new Map<string, RGBA>();
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] < 15) continue;
    const key = `${img.data[i]},${img.data[i + 1]},${img.data[i + 2]}`;
    if (!srcUnique.has(key)) {
      srcUnique.set(key, { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2], a: 255 });
    }
  }
  const lum = (c: RGBA) => c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
  const sortedSrc = [...srcUnique.entries()].sort((a, b) => lum(a[1]) - lum(b[1]));
  const sortedTarget = targetPaletteHexes.map((h) => hexToRgba(h, 255)).sort((a, b) => lum(a) - lum(b));
  const lut = new Map<string, RGBA>();
  sortedSrc.forEach(([key], idx) => {
    const t = sortedSrc.length === 1 ? 0.5 : idx / (sortedSrc.length - 1);
    const ti = Math.min(sortedTarget.length - 1, Math.round(t * (sortedTarget.length - 1)));
    lut.set(key, sortedTarget[ti]);
  });

  const out = cloneImageData(img);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < 15) continue;
    const mapped = lut.get(`${out.data[i]},${out.data[i + 1]},${out.data[i + 2]}`);
    if (mapped) {
      out.data[i] = mapped.r;
      out.data[i + 1] = mapped.g;
      out.data[i + 2] = mapped.b;
    }
  }
  return out;
}
