import { BgRemoverSettings, RGBA } from '../types/studio';
import { clamp, cloneImageData, colorDistance, hexToRgba } from './pixelOps';

/** Detect dominant border background color from the 4 corners and edge midpoints */
export function detectCornerBgColor(img: ImageData): RGBA {
  const { width, height, data } = img;
  const pts = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
    [Math.floor(width / 2), 0],
    [Math.floor(width / 2), height - 1],
    [0, Math.floor(height / 2)],
    [width - 1, Math.floor(height / 2)],
  ];
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  let count = 0;
  for (const [x, y] of pts) {
    const i = (y * width + x) * 4;
    if (data[i + 3] > 20) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      a += data[i + 3];
      count++;
    }
  }
  if (count === 0) return { r: 255, g: 255, b: 255, a: 0 };
  return {
    r: Math.round(r / count),
    g: Math.round(g / count),
    b: Math.round(b / count),
    a: Math.round(a / count),
  };
}

/** Flood-fill remove background starting from all image border pixels matching border color */
export function removeBgAutoCorners(img: ImageData, tolerance = 32): ImageData {
  const out = cloneImageData(img);
  const { width, height, data } = out;
  const bgColor = detectCornerBgColor(img);
  if (bgColor.a === 0) return out;

  const maxDist = tolerance * 2.2;
  const visited = new Uint8Array(width * height);
  const stack: number[] = [];

  const tryPush = (x: number, y: number) => {
    const p = y * width + x;
    if (visited[p]) return;
    const i = p * 4;
    if (data[i + 3] === 0) {
      visited[p] = 1;
      stack.push(x, y);
      return;
    }
    if (colorDistance(data[i], data[i + 1], data[i + 2], 255, bgColor.r, bgColor.g, bgColor.b, 255) <= maxDist) {
      visited[p] = 1;
      stack.push(x, y);
    }
  };

  for (let x = 0; x < width; x++) {
    tryPush(x, 0);
    tryPush(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    tryPush(0, y);
    tryPush(width - 1, y);
  }

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    const i = (y * width + x) * 4;
    data[i + 3] = 0;
    if (x + 1 < width) tryPush(x + 1, y);
    if (x - 1 >= 0) tryPush(x - 1, y);
    if (y + 1 < height) tryPush(x, y + 1);
    if (y - 1 >= 0) tryPush(x, y - 1);
  }

  return out;
}

/** Global multi-color chroma key removal (removes interior holes matching white/JPEG BG too) */
export function removeBgChromaKey(
  img: ImageData,
  keyColors: RGBA[],
  tolerance = 28
): ImageData {
  if (keyColors.length === 0) return cloneImageData(img);
  const out = cloneImageData(img);
  const { data } = out;
  const maxDist = tolerance * 2.2;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    for (const k of keyColors) {
      if (colorDistance(data[i], data[i + 1], data[i + 2], 255, k.r, k.g, k.b, 255) <= maxDist) {
        data[i + 3] = 0;
        break;
      }
    }
  }
  return out;
}

/** Shrink opaque edge by N pixels to eliminate stubborn halos */
export function erodeAlpha(img: ImageData, pixels = 1): ImageData {
  let curr = cloneImageData(img);
  const { width, height } = img;
  const count = Math.max(0, Math.min(4, Math.round(pixels)));
  for (let pass = 0; pass < count; pass++) {
    const next = cloneImageData(curr);
    const src = curr.data;
    const dst = next.data;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (src[i + 3] === 0) continue;
        let touchesTransparent = false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
            touchesTransparent = true;
            break;
          }
          if (src[(ny * width + nx) * 4 + 3] < 20) {
            touchesTransparent = true;
            break;
          }
        }
        if (touchesTransparent) {
          dst[i + 3] = 0;
        }
      }
    }
    curr = next;
  }
  return curr;
}

/** Remove bright/colored background fringe halos on edge pixels */
export function defringeAlpha(img: ImageData, bgColor: RGBA, strength = 0.6): ImageData {
  if (strength <= 0) return cloneImageData(img);
  const out = cloneImageData(img);
  const { width, height, data } = out;
  const src = img.data;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (src[i + 3] === 0) continue;
      let hasTransparentNeighbor = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && src[(ny * width + nx) * 4 + 3] < 16) {
          hasTransparentNeighbor = true;
          break;
        }
      }
      if (!hasTransparentNeighbor) continue;
      const dist = colorDistance(src[i], src[i + 1], src[i + 2], 255, bgColor.r, bgColor.g, bgColor.b, 255);
      if (dist < 140) {
        const factor = clamp((1 - dist / 140) * strength, 0, 1);
        // Darken & fade out fringe pixel closer to clean outline
        const alphaMult = 1 - factor * 0.85;
        data[i + 3] = Math.round(src[i + 3] * alphaMult);
        data[i] = clamp(Math.round(src[i] * (1 - factor * 0.45)), 0, 255);
        data[i + 1] = clamp(Math.round(src[i + 1] * (1 - factor * 0.45)), 0, 255);
        data[i + 2] = clamp(Math.round(src[i + 2] * (1 - factor * 0.45)), 0, 255);
      }
    }
  }
  return out;
}

/** Soften alpha edge slightly for non-pixel-art illustrations */
export function featherAlpha(img: ImageData, radius = 1): ImageData {
  if (radius <= 0) return cloneImageData(img);
  const out = cloneImageData(img);
  const { width, height, data } = out;
  const src = img.data;
  const r = Math.max(1, Math.min(3, Math.round(radius)));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (src[i + 3] === 0) continue;
      let sum = 0;
      let count = 0;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
            count++;
          } else {
            sum += src[(ny * width + nx) * 4 + 3];
            count++;
          }
        }
      }
      const avg = sum / count;
      if (avg < src[i + 3]) {
        data[i + 3] = Math.round(avg);
      }
    }
  }
  return out;
}

/** Full non-destructive background removal pipeline with optional manual override mask
 *  manualMask: 0 = auto, 1 = force restore, 2 = force erase
 */
export function applyBgPipeline(
  source: ImageData,
  settings: BgRemoverSettings,
  manualMask?: Uint8Array | null
): ImageData {
  const detectedBg = detectCornerBgColor(source);
  let work = cloneImageData(source);

  if (settings.autoCorners) {
    work = removeBgAutoCorners(work, settings.tolerance);
  }

  if (settings.keyColors.length > 0) {
    const keys = settings.keyColors.map((h) => hexToRgba(h, 255));
    work = removeBgChromaKey(work, keys, settings.keyTolerance);
  }

  if (settings.erode > 0) {
    work = erodeAlpha(work, settings.erode);
  }

  if (settings.defringe > 0) {
    const refColor = settings.keyColors.length > 0 ? hexToRgba(settings.keyColors[0], 255) : detectedBg;
    work = defringeAlpha(work, refColor, settings.defringe);
  }

  if (settings.feather > 0) {
    work = featherAlpha(work, settings.feather);
  }

  if (manualMask && manualMask.length === source.width * source.height) {
    for (let p = 0; p < manualMask.length; p++) {
      const m = manualMask[p];
      const i = p * 4;
      if (m === 1) {
        // Restore original pixel
        work.data[i] = source.data[i];
        work.data[i + 1] = source.data[i + 1];
        work.data[i + 2] = source.data[i + 2];
        work.data[i + 3] = source.data[i + 3];
      } else if (m === 2) {
        // Force erase
        work.data[i + 3] = 0;
      }
    }
  }

  return work;
}
