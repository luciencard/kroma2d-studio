import { applyHitFlash, applyOuterGlow } from './filters';
import {
  cloneImageData,
  createBlankImageData,
  hexToRgba,
  rotateFreeRotSprite,
  translateImageData,
} from './pixelOps';

export type AutoAnimKind =
  | 'idleBreathe'
  | 'squishStretch'
  | 'walkBob'
  | 'hitFlash'
  | 'float'
  | 'spin'
  | 'pulseGlow'
  | 'pixelShift';

export interface AutoAnimOptions {
  framesCount?: number;
  intensity?: number; // 0.3..2.0
  glowHex?: string;
  flashHex?: string;
}

function squashFrame(img: ImageData, sx: number, sy: number): ImageData {
  const { width, height, data } = img;
  const out = createBlankImageData(width, height);
  const anchorX = width / 2;
  const anchorY = height - 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const srcX = Math.floor(anchorX + (x - anchorX) / sx);
      const srcY = Math.floor(anchorY + (y - anchorY) / sy);
      if (srcX < 0 || srcY < 0 || srcX >= width || srcY >= height) continue;
      const si = (srcY * width + srcX) * 4;
      const di = (y * width + x) * 4;
      out.data[di] = data[si];
      out.data[di + 1] = data[si + 1];
      out.data[di + 2] = data[si + 2];
      out.data[di + 3] = data[si + 3];
    }
  }
  return out;
}

export function generateAutoAnimation(
  baseFrame: ImageData,
  kind: AutoAnimKind,
  glowHexOrOpts: string | AutoAnimOptions = '#e4e4e7'
): ImageData[] {
  const opts: AutoAnimOptions =
    typeof glowHexOrOpts === 'string' ? { glowHex: glowHexOrOpts } : glowHexOrOpts;
  const n = Math.max(2, Math.min(16, Math.round(opts.framesCount || 6)));
  const k = Math.max(0.2, Math.min(2.5, opts.intensity ?? 1));
  const glowHex = opts.glowHex || '#e4e4e7';
  const flashHex = opts.flashHex || '#ffffff';

  switch (kind) {
    case 'idleBreathe':
      return Array.from({ length: n }, (_, i) => {
        const wave = Math.sin((i / n) * Math.PI * 2);
        return squashFrame(baseFrame, 1 + wave * 0.05 * k, 1 - wave * 0.06 * k);
      });

    case 'squishStretch':
      return Array.from({ length: n }, (_, i) => {
        const t = i / n;
        if (t < 0.25) return squashFrame(baseFrame, 1 + 0.14 * k, 1 - 0.16 * k);
        if (t < 0.5) return translateImageData(squashFrame(baseFrame, 1 - 0.1 * k, 1 + 0.14 * k), 0, -Math.round(3 * k));
        if (t < 0.75) return translateImageData(squashFrame(baseFrame, 1 + 0.08 * k, 1 - 0.08 * k), 0, 0);
        return cloneImageData(baseFrame);
      });

    case 'walkBob':
      return Array.from({ length: n }, (_, i) => {
        const phase = (i / n) * Math.PI * 2;
        const dx = Math.round(Math.sin(phase) * 1 * k);
        const dy = -Math.round(Math.abs(Math.sin(phase)) * 2 * k);
        const sx = 1 + Math.cos(phase * 2) * 0.04 * k;
        const sy = 1 - Math.cos(phase * 2) * 0.04 * k;
        return translateImageData(squashFrame(baseFrame, sx, sy), dx, dy);
      });

    case 'hitFlash': {
      const flashCol = hexToRgba(flashHex, 255);
      return Array.from({ length: n }, (_, i) => {
        const fade = 1 - i / Math.max(1, n - 1);
        const shake = i % 2 === 0 ? -Math.round(2 * k * fade) : Math.round(2 * k * fade);
        const flashed = i < Math.ceil(n / 2) ? applyHitFlash(baseFrame, flashCol, fade) : cloneImageData(baseFrame);
        return translateImageData(flashed, shake, 0);
      });
    }

    case 'float':
      return Array.from({ length: n }, (_, i) => {
        const dy = Math.round(Math.sin((i / n) * Math.PI * 2) * 2.5 * k);
        return translateImageData(baseFrame, 0, dy);
      });

    case 'spin':
      return Array.from({ length: n }, (_, i) => {
        const ang = (i / n) * 360;
        return ang === 0 ? cloneImageData(baseFrame) : rotateFreeRotSprite(baseFrame, ang);
      });

    case 'pulseGlow': {
      const c = hexToRgba(glowHex, 220);
      return Array.from({ length: n }, (_, i) => {
        const s = 0.5 - 0.5 * Math.cos((i / n) * Math.PI * 2);
        const rad = Math.max(1, Math.round(1 + s * 2 * k));
        if (s < 0.1) return cloneImageData(baseFrame);
        return applyOuterGlow(baseFrame, { ...c, a: Math.round(100 + s * 140) }, rad);
      });
    }

    case 'pixelShift':
      return Array.from({ length: n }, (_, i) => {
        const shift = Math.round((i / n) * baseFrame.width);
        return translateImageData(baseFrame, shift, 0, true);
      });
  }
}
