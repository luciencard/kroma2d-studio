import {
  CameraProperty,
  EasingType,
  ParticlePreset,
  RigProject,
  SceneCamera,
  SceneProject,
  SceneProperty,
  SceneTrack,
} from '../types/studio';
import { createBlankImageData, hexToRgba } from './pixelOps';
import {
  applyCinemaPostProduction,
  applyParallax25D,
  drawShotTransitionEffect,
  getLitSpriteCanvas,
  resolveCinemaShot,
} from './cinemaEngine';
import { applyGlobalIllumination2D, EmissiveSource, OccluderRect } from './lightingGI';
import { renderRigToCanvas } from './rigEngine';

function applyEasing(t: number, easing: EasingType): number {
  const x = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'easeIn': return x * x;
    case 'easeOut': return 1 - (1 - x) * (1 - x);
    case 'easeInOut': return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    case 'bounce': {
      const n1 = 7.5625, d1 = 2.75;
      if (x < 1 / d1) return n1 * x * x;
      if (x < 2 / d1) return n1 * (x - 1.5 / d1) * (x - 1.5 / d1) + 0.75;
      if (x < 2.5 / d1) return n1 * (x - 2.25 / d1) * (x - 2.25 / d1) + 0.9375;
      return n1 * (x - 2.625 / d1) * (x - 2.625 / d1) + 0.984375;
    }
    case 'step': return 0;
    default: return x;
  }
}

function interpolateKeyframes<T extends { time: number; value: number; easing: EasingType }>(
  kfs: T[],
  fallback: number,
  time: number
): number {
  if (kfs.length === 0) return fallback;
  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  if (time <= sorted[0].time) return sorted[0].value;
  if (time >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (time >= a.time && time <= b.time) {
      const span = Math.max(1e-5, b.time - a.time);
      return a.value + (b.value - a.value) * applyEasing((time - a.time) / span, a.easing);
    }
  }
  return fallback;
}

export function evaluateTrackProperty(track: SceneTrack, prop: SceneProperty, time: number): number {
  return interpolateKeyframes(track.keyframes.filter((k) => k.property === prop), track[prop] as number, time);
}

export function evaluateTrackTransform(track: SceneTrack, time: number) {
  return {
    x: evaluateTrackProperty(track, 'x', time),
    y: evaluateTrackProperty(track, 'y', time),
    scaleX: evaluateTrackProperty(track, 'scaleX', time),
    scaleY: evaluateTrackProperty(track, 'scaleY', time),
    rotation: evaluateTrackProperty(track, 'rotation', time),
    opacity: Math.max(0, Math.min(1, evaluateTrackProperty(track, 'opacity', time))),
    animSpeed: evaluateTrackProperty(track, 'animSpeed', time),
  };
}

export function evaluateCamera(camera: SceneCamera, time: number): {
  x: number;
  y: number;
  zoom: number;
  rotation: number;
  shake: number;
} {
  const kfs = camera.keyframes || [];
  const evalProp = (prop: CameraProperty, fallback: number) =>
    interpolateKeyframes(kfs.filter((k) => k.property === prop), fallback, time);
  return {
    x: evalProp('x', camera.x),
    y: evalProp('y', camera.y),
    zoom: Math.max(0.2, evalProp('zoom', camera.zoom)),
    rotation: evalProp('rotation', camera.rotation),
    shake: Math.max(0, Math.min(2, evalProp('shake', camera.shake))),
  };
}

function seededRandom(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const a = hexToRgba(hexA);
  const b = hexToRgba(hexB);
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(a.r + (b.r - a.r) * k);
  const g = Math.round(a.g + (b.g - a.g) * k);
  const bl = Math.round(a.b + (b.b - a.b) * k);
  return `rgb(${r},${g},${bl})`;
}

export interface RenderSceneAssets {
  projectFrames: ImageData[];
  projectFps: number;
  projectTags: { id: string; from: number; to: number }[];
  getMitAssetFrames: (assetId: string) => { frames: ImageData[]; fps: number } | null;
  getCachedImage: (dataUrl: string) => HTMLImageElement | null;
  getSymbolFrames?: (symbolId: string) => { frames: ImageData[]; fps: number } | null;
  rig?: RigProject;
  getRigLayerImage?: (layerId: string) => ImageData | null;
}

const imgCanvasCache = new WeakMap<ImageData, HTMLCanvasElement>();
function getImageDataCanvas(img: ImageData): HTMLCanvasElement {
  let c = imgCanvasCache.get(img);
  if (!c) {
    c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d')!.putImageData(img, 0, 0);
    imgCanvasCache.set(img, c);
  }
  return c;
}

function drawBackground(ctx: CanvasRenderingContext2D, scene: SceneProject, time: number, assets: RenderSceneAssets) {
  const { width, height } = scene;
  switch (scene.bgKind) {
    case 'solid':
      ctx.fillStyle = scene.bgColor1;
      ctx.fillRect(0, 0, width, height);
      break;
    case 'gradient': {
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, scene.bgColor1);
      grad.addColorStop(1, scene.bgColor2);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      break;
    }
    case 'checker': {
      const s = 32;
      for (let y = 0; y < height; y += s) {
        for (let x = 0; x < width; x += s) {
          ctx.fillStyle = ((x / s + y / s) % 2 === 0) ? scene.bgColor1 : scene.bgColor2;
          ctx.fillRect(x, y, s, s);
        }
      }
      break;
    }
    case 'grid': {
      ctx.fillStyle = scene.bgColor1;
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = scene.bgColor2;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x < width; x += 48) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, height); }
      for (let y = 0; y < height; y += 48) { ctx.moveTo(0, y + 0.5); ctx.lineTo(width, y + 0.5); }
      ctx.stroke();
      break;
    }
    case 'parallax-stars': {
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, scene.bgColor1 || '#0b0b0e');
      grad.addColorStop(1, scene.bgColor2 || '#1a1a20');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      for (let i = 0; i < 120; i++) {
        const layer = (i % 3) + 1;
        const sx = ((seededRandom(i * 3.1) * width - time * layer * 22) % width + width) % width;
        const sy = seededRandom(i * 7.3) * height;
        const twinkle = 0.4 + 0.6 * Math.sin(time * 4 + i);
        ctx.fillStyle = `rgba(228,228,231,${twinkle.toFixed(2)})`;
        ctx.fillRect(sx, sy, layer === 3 ? 3 : 2, layer === 3 ? 3 : 2);
      }
      break;
    }
    case 'parallax-cyber': {
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, scene.bgColor1 || '#101014');
      grad.addColorStop(0.58, '#1a1a20');
      grad.addColorStop(1, scene.bgColor2 || '#0c0c10');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      const horizonY = height * 0.6;
      ctx.strokeStyle = 'rgba(212,212,216,0.2)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const scroll = (time * 0.85) % 1;
      for (let i = 0; i < 12; i++) {
        const p = Math.pow((i + scroll) / 12, 2.1);
        const y = horizonY + p * (height - horizonY);
        ctx.moveTo(0, y); ctx.lineTo(width, y);
      }
      for (let i = -8; i <= 8; i++) {
        ctx.moveTo(width * 0.5 + i * 36, horizonY);
        ctx.lineTo(width * 0.5 + i * 240, height);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(228,228,231,0.5)';
      ctx.beginPath(); ctx.moveTo(0, horizonY); ctx.lineTo(width, horizonY); ctx.stroke();
      ctx.fillStyle = '#0c0c0f';
      for (let i = 0; i < 20; i++) {
        const bw = width / 16;
        const bx = (((i * bw - time * 24) % (width + bw)) + (width + bw)) % (width + bw) - bw;
        const bh = 40 + seededRandom(i * 11.7) * 110;
        ctx.fillRect(bx, horizonY - bh, bw - 4, bh);
      }
      break;
    }
    case 'image':
      ctx.fillStyle = scene.bgColor1;
      ctx.fillRect(0, 0, width, height);
      if (scene.bgImageDataUrl) {
        const im = assets.getCachedImage(scene.bgImageDataUrl);
        if (im && im.complete) ctx.drawImage(im, 0, 0, width, height);
      }
      break;
  }
}

function drawParticles(ctx: CanvasRenderingContext2D, track: SceneTrack, time: number, width: number, height: number) {
  const count = Math.max(5, Math.min(220, track.particleCount || 45));
  const preset: ParticlePreset = track.particlePreset || 'sparks';
  const colorStart = track.particleColor || '#e4e4e7';
  const colorEnd = track.particleColorEnd || colorStart;
  const speed = Math.max(0.1, track.particleSpeed ?? 1);
  const gravity = track.particleGravity ?? 0;
  const lifetime = Math.max(0.3, track.particleLifetime ?? 1.2);
  const baseSize = Math.max(1, track.particleSize ?? 5);

  ctx.save();
  for (let i = 0; i < count; i++) {
    const r1 = seededRandom(i * 17.3 + 1.1);
    const r2 = seededRandom(i * 29.7 + 3.7);
    const r3 = seededRandom(i * 41.1 + 7.9);
    const life = ((time * speed) / lifetime + r1) % 1;
    let px = 0, py = 0, size = baseSize, alpha = 1;

    if (preset === 'snow') {
      px = ((r1 * width + Math.sin(time * 2 + i) * 28) % width + width) % width - width / 2;
      py = life * height - height / 2;
      size = baseSize * (0.6 + r2 * 0.7);
      alpha = 0.85;
    } else if (preset === 'rain') {
      px = r1 * width - width / 2;
      py = ((time * speed * 650 + r2 * height) % height) - height / 2;
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = colorStart;
      ctx.fillRect(px, py, Math.max(1, baseSize * 0.35), baseSize * 3.5);
      continue;
    } else if (preset === 'fire') {
      px = (r1 - 0.5) * 120 + Math.sin(time * 5 + i) * 16;
      py = -life * 200 * speed + 60 + 0.5 * gravity * life * life * 120;
      size = baseSize * (1.8 - life * 1.3);
      alpha = 1 - life;
    } else if (preset === 'smoke') {
      px = (r1 - 0.5) * 90 + Math.sin(time * 2.2 + i) * 32 * life;
      py = -life * 190 * speed + 60 + 0.5 * gravity * life * life * 80;
      size = baseSize * (1.2 + life * 3.0);
      alpha = (1 - life) * 0.45;
    } else if (preset === 'aura') {
      const ang = r1 * Math.PI * 2 + time * speed * (r3 > 0.5 ? 2.4 : -2.4);
      const rad = 50 + r2 * 70 + Math.sin(time * 3 + i) * 14;
      px = Math.cos(ang) * rad;
      py = Math.sin(ang) * rad * 0.85;
      size = baseSize * (0.7 + (1 - life) * 0.8);
      alpha = Math.sin(life * Math.PI) * 0.9;
    } else if (preset === 'sparks') {
      const ang = r1 * Math.PI * 2;
      const dist = life * (110 + r2 * 160);
      px = Math.cos(ang) * dist;
      py = Math.sin(ang) * dist + 0.5 * gravity * life * life * 220;
      size = baseSize * (1 - life * 0.7);
      alpha = 1 - life;
    } else if (preset === 'stars') {
      px = (r1 - 0.5) * width;
      py = (r2 - 0.5) * height;
      size = baseSize * (0.4 + Math.abs(Math.sin(time * 3 + i)));
      alpha = 0.3 + 0.7 * Math.abs(Math.sin(time * 3 + i));
    } else {
      px = ((r1 * width + time * 18 * speed * (r3 + 0.3)) % width) - width / 2;
      py = ((r2 * height + Math.sin(time + i) * 18) % height) - height / 2;
      size = baseSize * (0.5 + r3 * 0.6);
      alpha = 0.38;
    }

    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.fillStyle = colorStart === colorEnd ? colorStart : lerpHex(colorStart, colorEnd, life);
    ctx.fillRect(px - size / 2, py - size / 2, Math.max(1, size), Math.max(1, size));
  }
  ctx.restore();
}

/** Pure ImageData generator for exporting particle VFX as pixel-art sprite frames */
export function generateParticleSpriteFrames(opts: {
  preset: ParticlePreset;
  width: number;
  height: number;
  frames: number;
  color: string;
  colorEnd?: string;
  count?: number;
  speed?: number;
  gravity?: number;
}): ImageData[] {
  const w = Math.max(8, Math.min(256, Math.round(opts.width || 32)));
  const h = Math.max(8, Math.min(256, Math.round(opts.height || 32)));
  const nFrames = Math.max(2, Math.min(32, Math.round(opts.frames || 8)));
  const count = Math.max(4, Math.min(80, Math.round(opts.count || 20)));
  const speed = opts.speed ?? 1;
  const gravity = opts.gravity ?? 0.2;
  const cA = hexToRgba(opts.color || '#e4e4e7', 255);
  const cB = hexToRgba(opts.colorEnd || opts.color || '#a1a1aa', 255);

  const out: ImageData[] = [];
  for (let f = 0; f < nFrames; f++) {
    const img = createBlankImageData(w, h);
    const tNorm = f / nFrames;
    for (let i = 0; i < count; i++) {
      const r1 = seededRandom(i * 17.3 + 1.1);
      const r2 = seededRandom(i * 29.7 + 3.7);
      const life = (tNorm * speed + r1) % 1;
      let px = w / 2, py = h / 2, sz = 1, alpha = 1;

      if (opts.preset === 'sparks') {
        const ang = r1 * Math.PI * 2;
        const dist = life * (Math.min(w, h) * 0.45);
        px = w / 2 + Math.cos(ang) * dist;
        py = h / 2 + Math.sin(ang) * dist + gravity * life * life * (h * 0.35);
        alpha = 1 - life;
      } else if (opts.preset === 'fire') {
        px = w / 2 + (r1 - 0.5) * (w * 0.45) + Math.sin((tNorm + r2) * Math.PI * 2) * 2;
        py = h - 2 - life * (h * 0.85);
        sz = life < 0.45 ? 2 : 1;
        alpha = 1 - life;
      } else if (opts.preset === 'smoke') {
        px = w / 2 + (r1 - 0.5) * (w * 0.35) + Math.sin((tNorm + i) * 3) * 2;
        py = h - 3 - life * (h * 0.78);
        sz = life > 0.3 ? 3 : 2;
        alpha = (1 - life) * 0.75;
      } else if (opts.preset === 'aura') {
        const ang = r1 * Math.PI * 2 + tNorm * Math.PI * 2;
        const rad = Math.min(w, h) * (0.28 + r2 * 0.14);
        px = w / 2 + Math.cos(ang) * rad;
        py = h / 2 + Math.sin(ang) * rad;
        alpha = 0.5 + 0.5 * Math.sin(life * Math.PI * 2);
      } else if (opts.preset === 'rain') {
        px = r1 * w;
        py = ((tNorm + r2) % 1) * h;
        sz = 1;
      } else if (opts.preset === 'snow') {
        px = (r1 * w + Math.sin(tNorm * Math.PI * 2 + i) * 2 + w) % w;
        py = ((tNorm + r2) % 1) * h;
        alpha = 0.9;
      } else {
        px = (r1 * w + tNorm * 4) % w;
        py = (r2 * h + Math.sin(tNorm * Math.PI * 2 + i) * 2 + h) % h;
        alpha = 0.45 + 0.55 * Math.sin(life * Math.PI);
      }

      const r = Math.round(cA.r + (cB.r - cA.r) * life);
      const g = Math.round(cA.g + (cB.g - cA.g) * life);
      const b = Math.round(cA.b + (cB.b - cA.b) * life);
      const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
      for (let dy = 0; dy < sz; dy++) {
        for (let dx = 0; dx < sz; dx++) {
          const tx = Math.floor(px) + dx;
          const ty = Math.floor(py) + dy;
          if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
          const idx = (ty * w + tx) * 4;
          if (a >= img.data[idx + 3]) {
            img.data[idx] = r; img.data[idx + 1] = g; img.data[idx + 2] = b; img.data[idx + 3] = a;
          }
        }
      }
    }
    out.push(img);
  }
  return out;
}

export function renderSceneToCanvas(
  ctx: CanvasRenderingContext2D,
  scene: SceneProject,
  time: number,
  assets: RenderSceneAssets,
  selectedTrackId?: string | null
): void {
  const { width, height } = scene;
  const activeShot = scene.shots && scene.shots.length > 0 ? resolveCinemaShot(scene.shots, time) : null;
  const camBase = activeShot?.shot.cameraOverride ? { ...scene.camera, ...activeShot.shot.cameraOverride } : scene.camera;
  const cam = evaluateCamera(camBase, time);
  const lights = scene.lights || [];
  const hasActiveLights = lights.some((l) => l.enabled && l.kind !== 'ambient' && l.intensity > 0);
  const effectiveScene: SceneProject = activeShot?.shot.bgKind ? { ...scene, bgKind: activeShot.shot.bgKind } : scene;

  ctx.save();
  ctx.clearRect(0, 0, width, height);
  drawBackground(ctx, effectiveScene, time, assets);

  ctx.save();
  const shakeX = cam.shake > 0 ? Math.sin(time * 47.3) * cam.shake * 14 : 0;
  const shakeY = cam.shake > 0 ? Math.cos(time * 53.7) * cam.shake * 14 : 0;
  ctx.translate(width / 2 - cam.x + shakeX, height / 2 - cam.y + shakeY);
  ctx.rotate((cam.rotation * Math.PI) / 180);
  ctx.scale(cam.zoom, cam.zoom);

  const sorted = [...scene.tracks].sort((a, b) => (b.zDepth ?? 0) - (a.zDepth ?? 0) || a.zIndex - b.zIndex);
  const occluders: OccluderRect[] = [];
  const emissives: EmissiveSource[] = [];
  for (const track of sorted) {
    if (!track.visible) continue;
    const tr = evaluateTrackTransform(track, time);
    if (tr.opacity <= 0) continue;

    // 2.5D Parallax depth projection
    const p25 = applyParallax25D(tr.x, tr.y, track.zDepth ?? 0, cam.x, cam.y);
    const drawX = p25.x;
    const drawY = p25.y;

    const screenX = width / 2 + (drawX - cam.x) * cam.zoom;
    const screenY = height / 2 + (drawY - cam.y) * cam.zoom;
    if (track.isOccluder) {
      const ow = Math.max(24, 36 * Math.abs(tr.scaleX) * cam.zoom);
      const oh = Math.max(24, 36 * Math.abs(tr.scaleY) * cam.zoom);
      occluders.push({ x: screenX - ow / 2, y: screenY - oh / 2, w: ow, h: oh });
    }
    if (track.isEmissive) {
      emissives.push({
        x: screenX,
        y: screenY,
        radius: 160 * cam.zoom,
        color: track.emissiveColor || track.particleColor || '#e4e4e7',
        strength: track.emissiveStrength ?? 1.2,
      });
    }

    ctx.save();
    ctx.globalAlpha = tr.opacity;
    ctx.translate(drawX, drawY);
    ctx.rotate((tr.rotation * Math.PI) / 180);
    ctx.scale(
      tr.scaleX * p25.depthScale * (track.flipX ? -1 : 1),
      tr.scaleY * p25.depthScale * (track.flipY ? -1 : 1)
    );
    ctx.imageSmoothingEnabled = !track.pixelated;

    let selW = 80, selH = 80;

    if (track.kind === 'projectSprite' && assets.projectFrames.length > 0) {
      let from = 0, to = assets.projectFrames.length - 1;
      if (track.clipTagId) {
        const tag = assets.projectTags.find((t) => t.id === track.clipTagId);
        if (tag) {
          from = Math.max(0, Math.min(tag.from, assets.projectFrames.length - 1));
          to = Math.max(from, Math.min(tag.to, assets.projectFrames.length - 1));
        }
      }
      const len = Math.max(1, to - from + 1);
      const fIdx = from + (Math.floor(time * assets.projectFps * Math.max(0.05, tr.animSpeed)) % len);
      const frameImg = assets.projectFrames[fIdx];
      if (frameImg) {
        const c = hasActiveLights && track.receiveLighting !== false
          ? getLitSpriteCanvas(frameImg, lights, drawX, drawY)
          : getImageDataCanvas(frameImg);
        selW = c.width; selH = c.height;
        ctx.drawImage(c, -c.width / 2, -c.height / 2);
      }
    } else if (track.kind === 'symbol' && track.symbolId && assets.getSymbolFrames) {
      const sym = assets.getSymbolFrames(track.symbolId);
      if (sym && sym.frames.length > 0) {
        const fIdx = Math.floor(time * sym.fps * Math.max(0.05, tr.animSpeed)) % sym.frames.length;
        const frameImg = sym.frames[fIdx];
        const c = hasActiveLights && track.receiveLighting !== false
          ? getLitSpriteCanvas(frameImg, lights, drawX, drawY)
          : getImageDataCanvas(frameImg);
        selW = c.width; selH = c.height;
        ctx.drawImage(c, -c.width / 2, -c.height / 2);
      }
    } else if (track.kind === 'rig' && assets.rig) {
      renderRigToCanvas(
        ctx,
        assets.rig,
        (time * Math.max(0.05, tr.animSpeed)) % Math.max(0.1, assets.rig.duration),
        (lid) => assets.getRigLayerImage?.(lid) || null,
        0,
        0,
        false,
        null
      );
      selW = 120; selH = 120;
    } else if (track.kind === 'mitAsset' && track.mitAssetId) {
      const bundle = assets.getMitAssetFrames(track.mitAssetId);
      if (bundle && bundle.frames.length > 0) {
        const fIdx = Math.floor(time * bundle.fps * Math.max(0.05, tr.animSpeed)) % bundle.frames.length;
        const frameImg = bundle.frames[fIdx];
        const c = hasActiveLights && track.receiveLighting !== false
          ? getLitSpriteCanvas(frameImg, lights, drawX, drawY)
          : getImageDataCanvas(frameImg);
        selW = c.width; selH = c.height;
        ctx.drawImage(c, -c.width / 2, -c.height / 2);
      }
    } else if (track.kind === 'image' && track.imageDataUrl) {
      const im = assets.getCachedImage(track.imageDataUrl);
      if (im && im.complete) {
        selW = im.naturalWidth || im.width;
        selH = im.naturalHeight || im.height;
        ctx.drawImage(im, -selW / 2, -selH / 2);
      }
    } else if (track.kind === 'text') {
      const fs = track.fontSize || 48;
      ctx.font = `800 ${fs}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const txt = track.text || 'Kroma2D Studio';
      selW = ctx.measureText(txt).width + 20;
      selH = fs * 1.25;
      if (track.textOutline) {
        ctx.lineWidth = Math.max(3, fs * 0.12);
        ctx.strokeStyle = track.textOutline;
        ctx.lineJoin = 'round';
        ctx.strokeText(txt, 0, 0);
      }
      ctx.fillStyle = track.textColor || '#e4e4e7';
      ctx.fillText(txt, 0, 0);
    } else if (track.kind === 'shape') {
      const sw = track.shapeWidth || 120;
      const sh = track.shapeHeight || 120;
      selW = sw; selH = sh;
      ctx.fillStyle = track.shapeColor || '#a1a1aa';
      if (track.shapeKind === 'circle') {
        ctx.beginPath(); ctx.ellipse(0, 0, sw / 2, sh / 2, 0, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
      }
    } else if (track.kind === 'particles') {
      drawParticles(ctx, track, time, width, height);
    }

    if (selectedTrackId && track.id === selectedTrackId && track.kind !== 'particles') {
      ctx.strokeStyle = '#e4e4e7';
      ctx.lineWidth = 1.5 / Math.max(0.1, tr.scaleX);
      ctx.setLineDash([5 / Math.max(0.1, tr.scaleX), 4 / Math.max(0.1, tr.scaleX)]);
      ctx.strokeRect(-selW / 2 - 2, -selH / 2 - 2, selW + 4, selH + 4);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // Subtle ambient glow markers for active point/spot lights
  if (selectedTrackId !== null && hasActiveLights) {
    for (const l of lights) {
      if (!l.enabled || l.kind === 'ambient') continue;
      ctx.save();
      const grad = ctx.createRadialGradient(l.x, l.y, 4, l.x, l.y, Math.min(260, l.radius * 0.45));
      grad.addColorStop(0, 'rgba(255,255,255,0.12)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(l.x, l.y, Math.min(260, l.radius * 0.45), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.restore();

  // v5.0 — 2D Global Illumination, Raycast Shadows, God Rays, Fog & Day/Night Cycle
  if (scene.gi?.enabled) {
    applyGlobalIllumination2D(ctx, width, height, scene.gi, lights, occluders, emissives, time);
  }

  // Optional Motion Blur pass
  if (scene.grading && scene.grading.motionBlurFrames > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.28, scene.grading.motionBlurFrames * 0.07);
    ctx.drawImage(ctx.canvas, -scene.grading.motionBlurFrames * 2, 0, width, height);
    ctx.drawImage(ctx.canvas, scene.grading.motionBlurFrames * 2, 0, width, height);
    ctx.restore();
  }

  // Post-FX
  if (scene.postFX.chromaticAberration) {
    const shift = Math.max(1, Math.round(scene.postFX.chromaticStrength ?? 3));
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.18;
    ctx.drawImage(ctx.canvas, shift, 0, width, height);
    ctx.drawImage(ctx.canvas, -shift, 0, width, height);
    ctx.restore();
  }
  if (scene.postFX.crtScanlines) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < height; y += 4) ctx.fillRect(0, y, width, 1.5);
  }
  if (scene.postFX.vignette) {
    const vg = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.35, width / 2, height / 2, Math.max(width, height) * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.58)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, width, height);
  }
  if (scene.postFX.glow) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.14;
    ctx.filter = `blur(${8 * (ctx.getTransform?.().a ?? 1)}px)`; // un flou CSS ne suit pas l'échelle du rendu
    ctx.drawImage(ctx.canvas, 0, 0, width, height);
    ctx.restore();
  }

  // Cinema LUT Grading, Film Grain, 21:9 Letterbox & Animated Subtitles
  applyCinemaPostProduction(ctx, width, height, scene.grading, scene.subtitles, time);

  // Multi-shot cinema transitions
  if (activeShot && activeShot.transition !== 'cut') {
    drawShotTransitionEffect(ctx, width, height, activeShot.transition, activeShot.transitionAlpha);
  }

  ctx.restore();
}
