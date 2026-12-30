import {
  CinemaShot,
  ColorGradingSettings,
  Light2D,
  ShotTransition,
  SubtitleCue,
} from '../types/studio';
import { hexToRgba } from './pixelOps';
import { generateNormalMap } from './filters';

export interface ActiveShotInfo {
  shotIndex: number;
  shot: CinemaShot;
  localTime: number;
  prevShotIndex: number | null;
  transition: ShotTransition;
  transitionAlpha: number; // 0 = prev/black, 1 = fully active shot
}

/** Resolve which CinemaShot is active at globalTime and compute transition progress */
export function resolveCinemaShot(shots: CinemaShot[], globalTime: number): ActiveShotInfo | null {
  if (!shots || shots.length === 0) return null;
  let acc = 0;
  for (let i = 0; i < shots.length; i++) {
    const sh = shots[i];
    const start = acc;
    const end = acc + Math.max(0.1, sh.durationSec);
    if (globalTime >= start && (globalTime < end || i === shots.length - 1)) {
      const localTime = Math.max(0, globalTime - start);
      const tDur = Math.max(0.05, Math.min(sh.durationSec * 0.5, sh.transitionDurationSec || 0.35));
      const inTransition = sh.transition !== 'cut' && localTime < tDur;
      return {
        shotIndex: i,
        shot: sh,
        localTime,
        prevShotIndex: i > 0 ? i - 1 : null,
        transition: inTransition ? sh.transition : 'cut',
        transitionAlpha: inTransition ? Math.max(0, Math.min(1, localTime / tDur)) : 1,
      };
    }
    acc = end;
  }
  return null;
}

/** True 2.5D parallax projection based on layer Z-depth (-5 far .. +5 close) */
export function applyParallax25D(
  trackX: number,
  trackY: number,
  zDepth: number,
  camX: number,
  camY: number
): { x: number; y: number; depthScale: number } {
  // Positive zDepth = further away (moves slower), Negative zDepth = foreground (moves faster)
  const clampedZ = Math.max(-5, Math.min(5, zDepth || 0));
  const factor = Math.max(0.25, Math.min(1.8, 1 / (1 + clampedZ * 0.2)));
  return {
    x: trackX + camX * (1 - factor),
    y: trackY + camY * (1 - factor),
    depthScale: factor,
  };
}

const normalCache = new WeakMap<ImageData, ImageData>();
function getCachedNormalMap(img: ImageData): ImageData {
  let nm = normalCache.get(img);
  if (!nm) {
    nm = generateNormalMap(img, 2.8);
    normalCache.set(img, nm);
  }
  return nm;
}

/** Pure Lambertian + Blinn-Phong 2D Normal Map lighting (testable in Node!) */
export function computeDynamicLightingImageData(
  sprite: ImageData,
  normalMap: ImageData,
  lights: Light2D[],
  worldX: number,
  worldY: number
): ImageData {
  const active = lights.filter((l) => l.enabled && l.intensity > 0);
  if (active.length === 0) return sprite;

  const { width, height, data } = sprite;
  const nd = normalMap.data;
  const out = new Uint8ClampedArray(data.length);

  let ambR = 0.22, ambG = 0.22, ambB = 0.24;
  const ambLight = active.find((l) => l.kind === 'ambient');
  if (ambLight) {
    const c = hexToRgba(ambLight.color);
    ambR = (c.r / 255) * ambLight.intensity;
    ambG = (c.g / 255) * ambLight.intensity;
    ambB = (c.b / 255) * ambLight.intensity;
  }

  const pointLights = active.filter((l) => l.kind !== 'ambient').map((l) => {
    const c = hexToRgba(l.color);
    return {
      ...l,
      cr: c.r / 255,
      cg: c.g / 255,
      cb: c.b / 255,
      dirX: Math.cos((l.angle * Math.PI) / 180),
      dirY: Math.sin((l.angle * Math.PI) / 180),
      cosSpread: Math.cos(((l.spread || 35) * Math.PI) / 180),
    };
  });

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (a === 0) continue;

      // Normal vector from Sobel normal map (-1..1)
      const nx = (nd[i] / 255) * 2 - 1;
      const ny = (nd[i + 1] / 255) * 2 - 1;
      const nz = Math.max(0.05, (nd[i + 2] / 255) * 2 - 1);

      let lr = ambR, lg = ambG, lb = ambB;
      const px = worldX + (x - width / 2) * 4;
      const py = worldY + (y - height / 2) * 4;

      for (const l of pointLights) {
        const lx = l.x - px;
        const ly = l.y - py;
        const lz = Math.max(20, l.z || 80);
        const dist = Math.hypot(lx, ly, lz);
        const rad = Math.max(40, l.radius || 450);
        if (dist > rad) continue;

        const atten = Math.pow(1 - dist / rad, 2) * l.intensity;
        const dlx = lx / dist, dly = ly / dist, dlz = lz / dist;

        let spotFactor = 1;
        if (l.kind === 'spot') {
          const dotSpot = -(dlx * l.dirX + dly * l.dirY);
          if (dotSpot < l.cosSpread) continue;
          spotFactor = Math.max(0, (dotSpot - l.cosSpread) / Math.max(0.01, 1 - l.cosSpread));
        }

        const lambert = Math.max(0, nx * dlx + ny * dly + nz * dlz);
        const contrib = (0.3 + lambert * 1.1) * atten * spotFactor;
        lr += l.cr * contrib;
        lg += l.cg * contrib;
        lb += l.cb * contrib;
      }

      out[i] = Math.min(255, Math.round(data[i] * lr));
      out[i + 1] = Math.min(255, Math.round(data[i + 1] * lg));
      out[i + 2] = Math.min(255, Math.round(data[i + 2] * lb));
      out[i + 3] = a;
    }
  }
  return new ImageData(out, width, height);
}

export function getLitSpriteCanvas(
  sprite: ImageData,
  lights: Light2D[],
  worldX: number,
  worldY: number
): HTMLCanvasElement {
  const nm = getCachedNormalMap(sprite);
  const lit = computeDynamicLightingImageData(sprite, nm, lights, worldX, worldY);
  const c = document.createElement('canvas');
  c.width = lit.width;
  c.height = lit.height;
  c.getContext('2d')!.putImageData(lit, 0, 0);
  return c;
}

/** Pure Color Grading / LUT Transform on ImageData (testable in Node!) */
export function applyColorGradingImageData(img: ImageData, grading: ColorGradingSettings): ImageData {
  const out = new Uint8ClampedArray(img.data.length);
  const expMul = Math.pow(2, grading.exposure || 0);
  const contrast = grading.contrast ?? 1;
  const sat = grading.saturation ?? 1;
  const temp = grading.temperature ?? 0;

  for (let i = 0; i < img.data.length; i += 4) {
    let r = img.data[i] / 255;
    let g = img.data[i + 1] / 255;
    let b = img.data[i + 2] / 255;

    // Exposure & Temperature
    r = r * expMul + temp * 0.08;
    g = g * expMul;
    b = b * expMul - temp * 0.08;

    // Contrast
    r = (r - 0.5) * contrast + 0.5;
    g = (g - 0.5) * contrast + 0.5;
    b = (b - 0.5) * contrast + 0.5;

    // Saturation
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = lum + (r - lum) * sat;
    g = lum + (g - lum) * sat;
    b = lum + (b - lum) * sat;

    // Cinema LUT Presets
    switch (grading.lut) {
      case 'tealOrange': {
        const sh = Math.max(0, 1 - lum * 1.4);
        const hi = Math.max(0, (lum - 0.35) * 1.4);
        r += hi * 0.14 - sh * 0.08;
        g += sh * 0.03 + hi * 0.03;
        b += sh * 0.14 - hi * 0.11;
        break;
      }
      case 'noir': {
        const n = Math.max(0, Math.min(1, (lum - 0.5) * 1.38 + 0.5));
        r = n; g = n; b = n;
        break;
      }
      case 'vintage': {
        const rr = r * 0.92 + g * 0.12 + 0.04;
        const gg = g * 0.88 + r * 0.06 + 0.03;
        const bb = b * 0.72 + 0.06;
        r = rr; g = gg; b = bb;
        break;
      }
      case 'cyberCold': {
        r = r * 0.86;
        g = g * 0.98 + 0.02;
        b = b * 1.14 + 0.05;
        break;
      }
      case 'bleachBypass': {
        r = lum * 0.55 + r * 0.45;
        g = lum * 0.55 + g * 0.45;
        b = lum * 0.55 + b * 0.45;
        r = (r - 0.5) * 1.25 + 0.5;
        g = (g - 0.5) * 1.25 + 0.5;
        b = (b - 0.5) * 1.25 + 0.5;
        break;
      }
      default:
        break;
    }

    out[i] = Math.max(0, Math.min(255, Math.round(r * 255)));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
    out[i + 3] = img.data[i + 3];
  }
  return new ImageData(out, img.width, img.height);
}

/** Draw cinema LUT filter, Film Grain, 21:9 Cinemascope bars & animated subtitles */
export function applyCinemaPostProduction(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  grading: ColorGradingSettings | undefined,
  subtitles: SubtitleCue[] | undefined,
  time: number
): void {
  if (grading) {
    // Fast CSS-filter-assisted grading on preview canvas when active
    const needsPixelLut =
      grading.lut !== 'none' ||
      Math.abs(grading.exposure) > 0.01 ||
      Math.abs(grading.contrast - 1) > 0.01 ||
      Math.abs(grading.saturation - 1) > 0.01 ||
      Math.abs(grading.temperature) > 0.01;
    if (needsPixelLut) {
      const frame = ctx.getImageData(0, 0, ctx.canvas?.width || width, ctx.canvas?.height || height); // pixels réels, même en rendu 4K
      ctx.putImageData(applyColorGradingImageData(frame, grading), 0, 0);
    }

    // Animated Film Grain
    if (grading.filmGrain > 0.005) {
      const alpha = Math.min(0.35, grading.filmGrain);
      ctx.save();
      ctx.globalAlpha = alpha;
      const step = Math.max(2, Math.floor(Math.min(width, height) / 140));
      for (let i = 0; i < 420; i++) {
        const rx = ((Math.sin(i * 12.9898 + time * 91.7) * 43758.5453) % 1 + 1) % 1;
        const ry = ((Math.sin(i * 78.233 + time * 47.3) * 43758.5453) % 1 + 1) % 1;
        ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#000000';
        ctx.fillRect(rx * width, ry * height, step, step);
      }
      ctx.restore();
    }

    // 21:9 Cinemascope Letterbox bars
    if (grading.cinemascope219) {
      const targetH = width / (21 / 9);
      if (targetH < height) {
        const barH = Math.round((height - targetH) / 2);
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, barH);
        ctx.fillRect(0, height - barH, width, barH);
      }
    }
  }

  // Animated Subtitles
  if (subtitles && subtitles.length > 0) {
    for (const cue of subtitles) {
      if (time < cue.startSec || time > cue.endSec || !cue.text.trim()) continue;
      const dur = Math.max(0.1, cue.endSec - cue.startSec);
      const local = time - cue.startSec;
      const fade = Math.min(1, local / Math.min(0.25, dur * 0.2), (cue.endSec - time) / Math.min(0.25, dur * 0.2));
      const fs = Math.max(12, Math.round(cue.fontSize || height * 0.05));
      const y = Math.round((cue.yPos ?? 0.86) * height);

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, fade));
      ctx.font = `600 ${fs}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (cue.style === 'box') {
        const metrics = ctx.measureText(cue.text);
        const padX = Math.round(fs * 0.6);
        const padY = Math.round(fs * 0.3);
        ctx.fillStyle = 'rgba(0,0,0,0.72)';
        ctx.fillRect(width / 2 - metrics.width / 2 - padX, y - fs / 2 - padY, metrics.width + padX * 2, fs + padY * 2);
      }
      if (cue.style === 'outline' || cue.style === 'clean') {
        ctx.lineWidth = cue.style === 'outline' ? Math.max(3, fs * 0.14) : 2;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineJoin = 'round';
        ctx.strokeText(cue.text, width / 2, y);
      }
      ctx.fillStyle = '#f4f4f5';
      ctx.fillText(cue.text, width / 2, y);
      ctx.restore();
    }
  }
}

/** Apply transition overlay between shots */
export function drawShotTransitionEffect(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  transition: ShotTransition,
  alpha: number
): void {
  if (transition === 'cut' || alpha >= 0.99) return;
  ctx.save();
  if (transition === 'fadeBlack') {
    ctx.fillStyle = `rgba(0,0,0,${(1 - alpha).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  } else if (transition === 'wipeLeft') {
    const x = Math.round(width * alpha);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(x, 0, width - x, height);
  } else if (transition === 'wipeRight') {
    const w = Math.round(width * (1 - alpha));
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, w, height);
  } else if (transition === 'crossfade') {
    ctx.fillStyle = `rgba(18,18,22,${((1 - alpha) * 0.65).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}
