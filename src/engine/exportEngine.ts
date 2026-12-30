import { PngPool } from './v6/pngPool';
import * as gifencNs from 'gifenc';
const gifencApi: typeof gifencNs =
  (gifencNs as any).default?.GIFEncoder ? (gifencNs as any).default : gifencNs;
const { GIFEncoder, applyPalette, quantize } = gifencApi;
import JSZip from 'jszip';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  AnimationTag,
  FrameCollisionData,
  FrameData,
  FrameSoundMarker,
  LayerMeta,
  LiveSyncConfig,
  ProjectSnapshot,
  RigProject,
  SymbolDef,
  VectorShape,
} from '../types/studio';
import { generateNormalMap } from './filters';
import {
  imageDataToCanvas,
  imageDataToDataURL,
  loadImageToImageData,
  resizeImageData,
} from './pixelOps';
import { exportCrispPixelSvg } from './svgExporter';

import { collectV6, V6Payload } from './v6/projectV6';
export interface GifExportOptions {
  scale: number;
  fps: number;
  loop: boolean;
  pingPong: boolean;
  transparent: boolean;
  bgColor: string;
}

/** Encode animated GIF bytes using gifenc (100% pure JS, supports transparency) */
export function encodeGif(
  frames: ImageData[],
  opts: GifExportOptions
): Uint8Array {
  if (frames.length === 0) return new Uint8Array();
  const seq =
    opts.pingPong && frames.length > 2
      ? [...frames, ...frames.slice(1, -1).reverse()]
      : frames;

  const scale = Math.max(1, Math.round(opts.scale || 1));
  const delayMs = Math.max(20, Math.round(1000 / Math.max(1, opts.fps || 8)));
  const gif = GIFEncoder();

  const bgRgb = parseHexRgb(opts.bgColor || '#000000');

  for (const rawFrame of seq) {
    const scaled =
      scale > 1
        ? resizeImageData(rawFrame, rawFrame.width * scale, rawFrame.height * scale, 'nearest')
        : rawFrame;

    const rgba = new Uint8ClampedArray(scaled.data);
    if (!opts.transparent) {
      // Flatten alpha against background color
      for (let i = 0; i < rgba.length; i += 4) {
        const a = rgba[i + 3] / 255;
        rgba[i] = Math.round(rgba[i] * a + bgRgb[0] * (1 - a));
        rgba[i + 1] = Math.round(rgba[i + 1] * a + bgRgb[1] * (1 - a));
        rgba[i + 2] = Math.round(rgba[i + 2] * a + bgRgb[2] * (1 - a));
        rgba[i + 3] = 255;
      }
    } else {
      // Binary alpha for clean GIF transparency
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] < 128) {
          rgba[i] = 0;
          rgba[i + 1] = 0;
          rgba[i + 2] = 0;
          rgba[i + 3] = 0;
        } else {
          rgba[i + 3] = 255;
        }
      }
    }

    const palette = quantize(rgba, 256, {
      format: opts.transparent ? 'rgba4444' : 'rgb565',
      oneBitAlpha: opts.transparent,
    });
    const index = applyPalette(rgba, palette, opts.transparent ? 'rgba4444' : 'rgb565');
    let transparentIndex = 0;
    if (opts.transparent) {
      transparentIndex = palette.findIndex((c: number[]) => c.length === 4 && c[3] === 0);
      if (transparentIndex < 0) transparentIndex = -1;
    }

    gif.writeFrame(index, scaled.width, scaled.height, {
      palette,
      delay: delayMs,
      repeat: opts.loop ? 0 : -1,
      transparent: opts.transparent && transparentIndex >= 0,
      transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
      dispose: opts.transparent ? 2 : 1,
    });
  }

  gif.finish();
  return gif.bytes();
}

function parseHexRgb(hex: string): [number, number, number] {
  const c = hex.replace('#', '');
  return [
    parseInt(c.slice(0, 2) || '00', 16),
    parseInt(c.slice(2, 4) || '00', 16),
    parseInt(c.slice(4, 6) || '00', 16),
  ];
}

export interface SpriteSheetOptions {
  layout: 'horizontal' | 'vertical' | 'grid' | 'packed';
  cols?: number;
  padding?: number;
  scale?: number;
  prefix?: string;
  tags?: AnimationTag[];
  layers?: LayerMeta[];
  frameDurations?: number[];
  frameIds?: string[];
  frameCollisions?: Record<string, FrameCollisionData>;
  soundEvents?: FrameSoundMarker[];
}

export interface SpriteSheetResult {
  canvas: HTMLCanvasElement;
  genericJson: string;
  phaser3Json: string;
  unityJson: string;
  godotTres: string;
  pixiJson: string;
  asepriteJson: string;
  unrealJson: string;
  typescriptDef: string;
  css: string;
}

export function buildSpriteSheet(
  frames: ImageData[],
  opts: SpriteSheetOptions
): SpriteSheetResult {
  const scale = Math.max(1, Math.round(opts.scale || 1));
  const pad = Math.max(0, Math.round(opts.padding || 0));
  const prefix = opts.prefix || 'frame';

  const fw = (frames[0]?.width || 1) * scale;
  const fh = (frames[0]?.height || 1) * scale;
  const n = Math.max(1, frames.length);

  let cols = n;
  let rows = 1;
  if (opts.layout === 'vertical') {
    cols = 1;
    rows = n;
  } else if (opts.layout === 'grid') {
    cols = Math.max(1, Math.min(n, opts.cols || Math.ceil(Math.sqrt(n))));
    rows = Math.ceil(n / cols);
  } else if (opts.layout === 'packed') {
    // Near-square shelf bin-packing layout (optimal power-of-2-friendly atlas)
    cols = Math.max(1, Math.ceil(Math.sqrt(n * (fh / Math.max(1, fw)))));
    rows = Math.ceil(n / cols);
  }

  const sheetW = cols * fw + (cols + 1) * pad;
  const sheetH = rows * fh + (rows + 1) * pad;

  const canvas = document.createElement('canvas');
  canvas.width = sheetW;
  canvas.height = sheetH;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const placements: { name: string; x: number; y: number; w: number; h: number; duration: number; collisions?: FrameCollisionData }[] = [];

  frames.forEach((f, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = pad + col * (fw + pad);
    const y = pad + row * (fh + pad);
    const fc = imageDataToCanvas(f, scale);
    ctx.drawImage(fc, x, y);
    const fId = opts.frameIds?.[idx];
    const colData = fId ? opts.frameCollisions?.[fId] : undefined;
    placements.push({
      name: `${prefix}_${String(idx).padStart(2, '0')}.png`,
      x,
      y,
      w: fw,
      h: fh,
      duration: opts.frameDurations?.[idx] ?? 125,
      collisions: colData,
    });
  });

  const scaleCollisions = (c?: FrameCollisionData) => {
    if (!c) return { hitboxes: [], hurtboxes: [], colliders: [], sockets: [] };
    return {
      hitboxes: c.boxes.filter((b) => b.kind === 'hitbox').map((b) => ({ name: b.name, x: b.x * scale, y: b.y * scale, w: b.w * scale, h: b.h * scale })),
      hurtboxes: c.boxes.filter((b) => b.kind === 'hurtbox').map((b) => ({ name: b.name, x: b.x * scale, y: b.y * scale, w: b.w * scale, h: b.h * scale })),
      colliders: c.boxes.filter((b) => b.kind === 'collider').map((b) => ({ name: b.name, x: b.x * scale, y: b.y * scale, w: b.w * scale, h: b.h * scale })),
      sockets: c.sockets.map((sk) => ({ name: sk.name, x: sk.x * scale, y: sk.y * scale })),
    };
  };

  const generic = {
    meta: { app: 'Kroma2D Studio', version: '9.0.2', format: 'RGBA8888', size: { w: sheetW, h: sheetH }, scale, layout: opts.layout },
    tags: opts.tags || [],
    soundEvents: (opts.soundEvents || []).map((ev) => ({ frame: ev.frameIndex, sound: ev.sfxName, sfxId: ev.sfxId, volume: ev.volume })),
    frames: placements.map((p) => ({
      filename: p.name,
      frame: { x: p.x, y: p.y, w: p.w, h: p.h },
      sourceSize: { w: p.w, h: p.h },
      duration: p.duration,
      ...scaleCollisions(p.collisions),
    })),
  };

  const phaserFrames: Record<string, any> = {};
  placements.forEach((p) => {
    phaserFrames[p.name] = {
      frame: { x: p.x, y: p.y, w: p.w, h: p.h },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: p.w, h: p.h },
      sourceSize: { w: p.w, h: p.h },
      collisions: scaleCollisions(p.collisions),
    };
  });
  const phaser3 = {
    frames: phaserFrames,
    meta: { app: 'Kroma2D Studio', version: '9.0.2', format: 'RGBA8888', size: { w: sheetW, h: sheetH }, scale: '1' },
  };

  const pixiAnimations: Record<string, string[]> = {};
  (opts.tags || []).forEach((t) => {
    const names: string[] = [];
    for (let i = Math.max(0, t.from); i <= Math.min(placements.length - 1, t.to); i++) {
      names.push(placements[i].name);
    }
    if (names.length > 0) pixiAnimations[t.name] = names;
  });
  const pixi = {
    frames: phaserFrames,
    animations: pixiAnimations,
    meta: { image: `${prefix}_sheet.png`, format: 'RGBA8888', size: { w: sheetW, h: sheetH }, scale: '1', app: 'Kroma2D Studio' },
  };

  const aseprite = {
    frames: placements.map((p) => ({
      filename: p.name,
      frame: { x: p.x, y: p.y, w: p.w, h: p.h },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: p.w, h: p.h },
      sourceSize: { w: p.w, h: p.h },
      duration: p.duration,
      data: scaleCollisions(p.collisions),
    })),
    meta: {
      app: 'Kroma2D Studio',
      version: '4.0.0',
      image: `${prefix}_sheet.png`,
      format: 'RGBA8888',
      size: { w: sheetW, h: sheetH },
      scale: String(scale),
      frameTags: (opts.tags || []).map((t) => ({ name: t.name, from: t.from, to: t.to, direction: t.direction })),
      layers: (opts.layers || []).map((l) => ({ name: l.name, opacity: Math.round(l.opacity * 255), blendMode: l.blendMode })),
    },
  };

  const unity = {
    textureSize: { w: sheetW, h: sheetH },
    sprites: placements.map((p) => ({
      name: p.name.replace('.png', ''),
      rect: { x: p.x, y: sheetH - p.y - p.h, w: p.w, h: p.h },
      pivot: { x: 0.5, y: 0.0 },
      ...scaleCollisions(p.collisions),
    })),
  };

  // Unreal Paper2D Sprite Sheet JSON
  const unreal = {
    frames: placements.reduce((acc, p) => {
      acc[p.name] = {
        frame: { x: p.x, y: p.y, w: p.w, h: p.h },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: p.w, h: p.h },
        sourceSize: { w: p.w, h: p.h },
        pivot: { x: 0.5, y: 0.5 },
        sockets: scaleCollisions(p.collisions).sockets,
        hitboxes: scaleCollisions(p.collisions).hitboxes,
      };
      return acc;
    }, {} as Record<string, any>),
    meta: {
      app: 'Kroma2D Studio Paper2D Exporter',
      version: '4.0.0',
      image: `${prefix}_sheet.png`,
      format: 'RGBA8888',
      size: { w: sheetW, h: sheetH },
      scale: '1',
    },
  };

  // Godot 4 AtlasTexture .tres resource
  const godotSub = placements
    .map(
      (p, i) =>
        `[sub_resource type="AtlasTexture" id="Atlas_${i}"]\natlas = ExtResource("1_tex")\nregion = Rect2(${p.x}, ${p.y}, ${p.w}, ${p.h})`
    )
    .join('\n\n');
  const godotFrames = placements.map((_, i) => `{"duration": 1.0, "texture": SubResource("Atlas_${i}")}`).join(', ');
  const godotAnims = (opts.tags || []).length > 0
    ? (opts.tags || []).map((t) => {
        const sub = [];
        for (let i = Math.max(0, t.from); i <= Math.min(placements.length - 1, t.to); i++) {
          sub.push(`{"duration": 1.0, "texture": SubResource("Atlas_${i}")}`);
        }
        return `{"frames": [${sub.join(', ')}], "loop": true, "name": &"${t.name.toLowerCase()}", "speed": 8.0}`;
      }).join(', ')
    : `{"frames": [${godotFrames}], "loop": true, "name": &"default", "speed": 8.0}`;
  const godotTres = `[gd_resource type="SpriteFrames" load_steps=${placements.length + 2} format=3]\n\n[ext_resource type="Texture2D" path="res://${prefix}_sheet.png" id="1_tex"]\n\n${godotSub}\n\n[resource]\nanimations = [${godotAnims}]\n`;

  const safeConst = prefix.replace(/[^a-zA-Z0-9_]/g, '_') || 'KromaAtlas';
  const typescriptDef = `// Généré par Kroma2D Studio v4.0\nexport const ${safeConst}Atlas = ${JSON.stringify(generic, null, 2)} as const;\n`;

  const cssRules = [
    `.sprite { display: inline-block; background-image: url('${prefix}_sheet.png'); background-repeat: no-repeat; image-rendering: pixelated; }`,
    ...placements.map(
      (p, i) =>
        `.sprite-${i} { width: ${p.w}px; height: ${p.h}px; background-position: -${p.x}px -${p.y}px; }`
    ),
  ].join('\n');

  return {
    canvas,
    genericJson: JSON.stringify(generic, null, 2),
    phaser3Json: JSON.stringify(phaser3, null, 2),
    unityJson: JSON.stringify(unity, null, 2),
    godotTres,
    pixiJson: JSON.stringify(pixi, null, 2),
    asepriteJson: JSON.stringify(aseprite, null, 2),
    unrealJson: JSON.stringify(unreal, null, 2),
    typescriptDef,
    css: cssRules,
  };
}

/** Convert Canvas to PNG Uint8Array */
export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType = 'image/png',
  quality = 0.95
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Canvas toBlob failed'))),
      mimeType,
      quality
    );
  });
}

export async function canvasToUint8Array(
  canvas: HTMLCanvasElement,
  mimeType = 'image/png',
  quality = 0.95
): Promise<Uint8Array> {
  const blob = await canvasToBlob(canvas, mimeType, quality);
  return new Uint8Array(await blob.arrayBuffer());
}

/** Encode valid multi-size Windows .ICO binary (16, 32, 48, 64, 128) */
export async function encodeIco(img: ImageData): Promise<Uint8Array> {
  const sizes = [16, 32, 48, 64, 128];
  const pngs: Uint8Array[] = [];
  for (const s of sizes) {
    const r = resizeImageData(img, s, s, 'nearest');
    const c = imageDataToCanvas(r, 1);
    pngs.push(await canvasToUint8Array(c, 'image/png'));
  }

  const totalSize = 6 + sizes.length * 16 + pngs.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(totalSize);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0, true); // reserved
  dv.setUint16(2, 1, true); // ICO type
  dv.setUint16(4, sizes.length, true);

  let offset = 6 + sizes.length * 16;
  sizes.forEach((s, i) => {
    const entry = 6 + i * 16;
    out[entry] = s >= 256 ? 0 : s;
    out[entry + 1] = s >= 256 ? 0 : s;
    out[entry + 2] = 0;
    out[entry + 3] = 0;
    dv.setUint16(entry + 4, 1, true);
    dv.setUint16(entry + 6, 32, true);
    dv.setUint32(entry + 8, pngs[i].length, true);
    dv.setUint32(entry + 12, offset, true);
    out.set(pngs[i], offset);
    offset += pngs[i].length;
  });
  return out;
}

/** Encode uncompressed 32-bit BGRA Windows .BMP binary */
export function encodeBmp(img: ImageData): Uint8Array {
  const { width, height, data } = img;
  const pixelBytes = width * height * 4;
  const fileSize = 54 + pixelBytes;
  const buf = new Uint8Array(fileSize);
  const dv = new DataView(buf.buffer);

  // BITMAPFILEHEADER
  buf[0] = 0x42; // 'B'
  buf[1] = 0x4d; // 'M'
  dv.setUint32(2, fileSize, true);
  dv.setUint32(10, 54, true);

  // BITMAPINFOHEADER
  dv.setUint32(14, 40, true);
  dv.setInt32(18, width, true);
  dv.setInt32(22, -height, true); // top-down
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 32, true);
  dv.setUint32(34, pixelBytes, true);

  let ptr = 54;
  for (let i = 0; i < data.length; i += 4) {
    buf[ptr++] = data[i + 2]; // B
    buf[ptr++] = data[i + 1]; // G
    buf[ptr++] = data[i];     // R
    buf[ptr++] = data[i + 3]; // A
  }
  return buf;
}

/** Export array of sprites/frames as ZIP archive */
export async function exportFramesZip(
  items: { name: string; imageData: ImageData }[],
  format: 'png' | 'jpg' | 'svg' | 'webp' = 'png',
  scale = 1,
  bgHex = '#ffffff'
): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const item of items) {
    const cleanName = item.name.replace(/\.(png|jpg|svg|webp)$/i, '');
    if (format === 'svg') {
      zip.file(`${cleanName}.svg`, exportCrispPixelSvg(item.imageData, scale));
    } else if (format === 'jpg') {
      const c = imageDataToCanvas(item.imageData, scale, bgHex);
      zip.file(`${cleanName}.jpg`, await canvasToUint8Array(c, 'image/jpeg', 0.94));
    } else if (format === 'webp') {
      const c = imageDataToCanvas(item.imageData, scale);
      zip.file(`${cleanName}.webp`, await canvasToUint8Array(c, 'image/webp', 0.95));
    } else {
      const c = imageDataToCanvas(item.imageData, scale);
      zip.file(`${cleanName}.png`, await canvasToUint8Array(c, 'image/png'));
    }
  }
  return await zip.generateAsync({ type: 'uint8array' });
}

export interface VideoExportResult {
  ok: boolean;
  outputPath?: string;
  bytes?: Uint8Array;
  size?: number;
  method: 'ffmpeg' | 'webcodecs';
  error?: string;
}

export interface VideoAudioTrackInput {
  filePath?: string;
  base64?: string;
  ext?: string;
  startSec: number;
  trimStartSec: number;
  trimEndSec: number;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  muted?: boolean;
}

export interface VideoExportOptions {
  codec?: string;
  audioTracks?: VideoAudioTrackInput[];
  durationSec?: number;
}

/** Export MP4 (H.264/H.265) / WebM / Animated WebP / FFmpeg-GIF / PNG-Sequence from arbitrary frame renderer */
export async function exportVideo(
  renderFrame: (index: number, total: number) => HTMLCanvasElement,
  totalFrames: number,
  width: number,
  height: number,
  fps: number,
  format: 'mp4' | 'webm' | 'mov' | 'webp' | 'gif' | 'png-seq',
  quality: 'low' | 'medium' | 'high' | 'lossless',
  outputPath: string | null,
  onProgress?: (pct: number, label: string) => void,
  extraOpts?: VideoExportOptions
): Promise<VideoExportResult> {
  const api = window.kromaAPI;
  const info = api ? await api.getAppInfo() : null;

  // Numbered PNG sequence directly to folder
  if (format === 'png-seq' && api && outputPath) {
    const files: { name: string; data: Uint8Array }[] = [];
    for (let i = 0; i < totalFrames; i++) {
      const c = renderFrame(i, totalFrames);
      const bytes = await canvasToUint8Array(c, 'image/png');
      files.push({ name: `frame_${String(i + 1).padStart(6, '0')}.png`, data: bytes });
      onProgress?.(Math.round(((i + 1) / totalFrames) * 90), `Frame ${i + 1}/${totalFrames}...`);
    }
    await api.writeMultipleFiles({ folderPath: outputPath, files });
    onProgress?.(100, 'Séquence PNG exportée !');
    return { ok: true, method: 'ffmpeg', outputPath, size: files.reduce((s, f) => s + f.data.length, 0) };
  }

  // Primary: Native FFmpeg via Electron IPC (with H.265 & real audio mixing support)
  if (api && info?.ffmpegAvailable && outputPath) {
    const start = await api.videoStart({
      width,
      height,
      fps,
      format,
      codec: extraOpts?.codec || (format === 'webm' ? 'vp9' : 'h264'),
      quality,
      outputPath,
    });
    if (!start.ok || !start.sessionId) {
      return { ok: false, method: 'ffmpeg', error: start.error || 'Échec démarrage FFmpeg' };
    }
    const sid = start.sessionId, pool = await PngPool.create();
    try {
      for (let i = 0; i < totalFrames; i++) {
        await pool.push(renderFrame(i, totalFrames), async (pngBytes) => {
          const res = await api.videoPushFrame({ sessionId: sid, frameIndex: i + 1, pngBytes });
          if (!res.ok) throw new Error(res.error || 'Erreur écriture frame');
        });
        onProgress?.(Math.round(((i + 1) / totalFrames) * 85), `Rendu frame ${i + 1}/${totalFrames}...`);
      }
      await pool.flush();
      onProgress?.(92, `Encodage ${format.toUpperCase()} (${extraOpts?.codec || 'h264'}) via FFmpeg...`);
      const fin = await api.videoFinish({
        sessionId: sid,
        outputPath,
        durationSec: extraOpts?.durationSec,
        audioTracks: extraOpts?.audioTracks,
      });
      if (!fin.ok) return { ok: false, method: 'ffmpeg', error: fin.error };
      onProgress?.(100, 'Terminé !');
      return {
        ok: true,
        method: 'ffmpeg',
        outputPath: fin.outputPath,
        size: fin.size,
      };
    } catch (err: any) {
      await api.videoCancel(sid);
      return { ok: false, method: 'ffmpeg', error: String(err?.message || err) };
    } finally { pool.dispose(); }
  }

  // Fallback: Pure browser WebCodecs H.264 + mp4-muxer (for MP4 without FFmpeg)
  if (format === 'mp4' && typeof (window as any).VideoEncoder !== 'undefined') {
    const evenW = width % 2 === 0 ? width : width + 1;
    const evenH = height % 2 === 0 ? height : height + 1;
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width: evenW, height: evenH },
      fastStart: 'in-memory',
    });

    const bitrateMap = { low: 1_500_000, medium: 3_500_000, high: 6_000_000, lossless: 12_000_000 };
    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => console.error('WebCodecs error:', err),
    });

    encoder.configure({
      codec: 'avc1.42001f',
      width: evenW,
      height: evenH,
      bitrate: bitrateMap[quality] || 4_000_000,
      framerate: fps,
    });

    const padCanvas = document.createElement('canvas');
    padCanvas.width = evenW;
    padCanvas.height = evenH;
    const pCtx = padCanvas.getContext('2d')!;

    for (let i = 0; i < totalFrames; i++) {
      const src = renderFrame(i, totalFrames);
      pCtx.fillStyle = '#000000';
      pCtx.fillRect(0, 0, evenW, evenH);
      pCtx.drawImage(src, 0, 0);
      const vf = new VideoFrame(padCanvas, {
        timestamp: Math.round((i * 1_000_000) / fps),
        duration: Math.round(1_000_000 / fps),
      });
      encoder.encode(vf, { keyFrame: i % fps === 0 });
      vf.close();
      onProgress?.(Math.round(((i + 1) / totalFrames) * 90), `Encodage MP4 ${i + 1}/${totalFrames}...`);
    }

    await encoder.flush();
    muxer.finalize();
    const bytes = new Uint8Array(target.buffer);
    onProgress?.(100, 'Terminé !');
    return { ok: true, method: 'webcodecs', bytes, size: bytes.length };
  }

  return {
    ok: false,
    method: 'webcodecs',
    error: `Encodage ${format.toUpperCase()} indisponible sans FFmpeg. Installez FFmpeg ou utilisez GIF/MP4.`,
  };
}

/** Browser download or native Electron save helper */
export async function saveBytesSmart(
  bytes: Uint8Array | string,
  defaultName: string,
  filters: { name: string; extensions: string[] }[],
  mimeType = 'application/octet-stream'
): Promise<{ saved: boolean; filePath?: string }> {
  const api = window.kromaAPI;
  if (api) {
    const dlg = await api.saveFile({ defaultPath: defaultName, filters });
    if (dlg.canceled || !dlg.filePath) return { saved: false };
    await api.writeFile({
      filePath: dlg.filePath,
      data: bytes,
      encoding: typeof bytes === 'string' ? 'utf8' : undefined,
    });
    return { saved: true, filePath: dlg.filePath };
  }

  // Web fallback
  const blobPart: BlobPart =
    typeof bytes === 'string' ? bytes : new Uint8Array(bytes).buffer;
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true };
}

/** Run Live-Sync auto-export directly into an external game engine folder */
export async function runLiveSyncExport(params: {
  config: LiveSyncConfig;
  projectName: string;
  frames: ImageData[];
  frameIds: string[];
  frameDurations: number[];
  tags: AnimationTag[];
  layers: LayerMeta[];
  frameCollisions: Record<string, FrameCollisionData>;
}): Promise<{ ok: boolean; count: number; error?: string }> {
  const api = window.kromaAPI;
  if (!api || !params.config.targetFolder) {
    return { ok: false, count: 0, error: 'Dossier Live-Sync non configuré.' };
  }
  const safeBase = params.projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'asset';
  const res = buildSpriteSheet(params.frames, {
    layout: 'packed',
    padding: 2,
    scale: Math.max(1, params.config.scale || 1),
    prefix: safeBase,
    tags: params.tags,
    layers: params.layers,
    frameDurations: params.frameDurations,
    frameIds: params.frameIds,
    frameCollisions: params.config.includeHitboxes ? params.frameCollisions : {},
  });

  const sheetPng = await canvasToUint8Array(res.canvas, 'image/png');
  const metaMap: Record<string, { ext: string; content: string }> = {
    unity: { ext: 'json', content: res.unityJson },
    godot: { ext: 'tres', content: res.godotTres },
    phaser3: { ext: 'json', content: res.phaser3Json },
    pixijs: { ext: 'json', content: res.pixiJson },
    unreal: { ext: 'json', content: res.unrealJson },
    aseprite: { ext: 'json', content: res.asepriteJson },
    typescript: { ext: 'ts', content: res.typescriptDef },
    generic: { ext: 'json', content: res.genericJson },
  };
  const chosen = metaMap[params.config.engine] || metaMap.generic;
  const files: { name: string; data: Uint8Array | string; encoding?: 'utf8' | 'base64' }[] = [
    { name: `${safeBase}_sheet.png`, data: sheetPng },
    { name: `${safeBase}_sheet_${params.config.engine}.${chosen.ext}`, data: chosen.content, encoding: 'utf8' },
  ];

  if (params.config.includeNormalMap) {
    const sheetImg = res.canvas.getContext('2d')!.getImageData(0, 0, res.canvas.width, res.canvas.height);
    const nm = generateNormalMap(sheetImg, 2.5);
    const nmBytes = await canvasToUint8Array(imageDataToCanvas(nm, 1), 'image/png');
    files.push({ name: `${safeBase}_normal.png`, data: nmBytes });
  }

  const writeRes = await api.writeMultipleFiles({ folderPath: params.config.targetFolder, files });
  return { ok: writeRes.ok, count: writeRes.count };
}

/** Serialize project to compact .k2d v4 JSON string */
export function serializeProject(state: {
  projectName: string;
  width: number;
  height: number;
  fps: number;
  layers: LayerMeta[];
  frames: FrameData[];
  cels: Record<string, ImageData>;
  masks?: Record<string, ImageData>;
  tags: AnimationTag[];
  frameCollisions?: Record<string, FrameCollisionData>;
  vectorShapes?: Record<string, VectorShape[]>;
  rig?: RigProject;
  snapshots?: ProjectSnapshot[];
  symbols?: SymbolDef[];
  liveSync?: LiveSyncConfig;
  v6?: V6Payload;
}): string {
  const serializedCels: Record<string, string> = {};
  for (const [k, img] of Object.entries(state.cels)) {
    serializedCels[k] = imageDataToDataURL(img, 1);
  }
  const serializedMasks: Record<string, string> = {};
  for (const [k, img] of Object.entries(state.masks || {})) {
    serializedMasks[k] = imageDataToDataURL(img, 1);
  }
  const serializedSymbols = (state.symbols || []).map((sym) => ({
    id: sym.id,
    name: sym.name,
    width: sym.width,
    height: sym.height,
    fps: sym.fps,
    updatedAt: sym.updatedAt,
    frames: sym.frames.map((f) => imageDataToDataURL(f, 1)),
  }));
  return JSON.stringify(
    {
      format: 'kroma2d',
      version: 6,
      projectName: state.projectName,
      width: state.width,
      height: state.height,
      fps: state.fps,
      layers: state.layers,
      frames: state.frames,
      tags: state.tags,
      cels: serializedCels,
      masks: serializedMasks,
      frameCollisions: state.frameCollisions || {},
      vectorShapes: state.vectorShapes || {},
      rig: state.rig,
      snapshots: (state.snapshots || []).map((sn) => ({ ...sn, serializedK2d: sn.serializedK2d })),
      symbols: serializedSymbols,
      liveSync: state.liveSync,
      v6: state.v6 ?? collectV6(),
    },
    null,
    2
  );
}

export async function deserializeProject(jsonText: string): Promise<{
  projectName: string;
  width: number;
  height: number;
  fps: number;
  layers: LayerMeta[];
  frames: FrameData[];
  tags: AnimationTag[];
  cels: Record<string, ImageData>;
  masks: Record<string, ImageData>;
  frameCollisions: Record<string, FrameCollisionData>;
  vectorShapes: Record<string, VectorShape[]>;
  rig?: RigProject;
  snapshots: ProjectSnapshot[];
  symbols: SymbolDef[];
  liveSync?: LiveSyncConfig;
  v6?: V6Payload;
}> {
  const raw = JSON.parse(jsonText);
  const cels: Record<string, ImageData> = {};
  for (const [k, url] of Object.entries(raw.cels || {})) {
    cels[k] = await loadImageToImageData(url as string);
  }
  const masks: Record<string, ImageData> = {};
  for (const [k, url] of Object.entries(raw.masks || {})) {
    masks[k] = await loadImageToImageData(url as string);
  }
  const symbols: SymbolDef[] = [];
  for (const sym of raw.symbols || []) {
    const frames: ImageData[] = [];
    for (const url of sym.frames || []) {
      frames.push(await loadImageToImageData(url));
    }
    symbols.push({
      id: sym.id,
      name: sym.name,
      width: sym.width,
      height: sym.height,
      fps: sym.fps || 8,
      updatedAt: sym.updatedAt || Date.now(),
      frames,
    });
  }
  return {
    projectName: raw.projectName || 'Projet importé',
    width: raw.width || 32,
    height: raw.height || 32,
    fps: raw.fps || 8,
    layers: raw.layers || [],
    frames: raw.frames || [],
    tags: raw.tags || [],
    cels,
    masks,
    frameCollisions: raw.frameCollisions || {},
    vectorShapes: raw.vectorShapes || {},
    rig: raw.rig,
    snapshots: raw.snapshots || [],
    symbols,
    liveSync: raw.liveSync,
    v6: raw.v6,
  };
}
