import ImageTracer from 'imagetracerjs';
import { rgbaToHex } from './pixelOps';

interface RectRun {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  opacity: number;
}

function buildMergedPixelRects(img: ImageData): RectRun[] {
  const { width, height, data } = img;
  const rects: RectRun[] = [];
  // Horizontal run-length merge
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (a === 0) {
        x++;
        continue;
      }
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      let w = 1;
      while (x + w < width) {
        const ni = (y * width + (x + w)) * 4;
        if (
          data[ni] === r &&
          data[ni + 1] === g &&
          data[ni + 2] === b &&
          data[ni + 3] === a
        ) {
          w++;
        } else {
          break;
        }
      }
      rects.push({
        x,
        y,
        w,
        h: 1,
        fill: rgbaToHex(r, g, b),
        opacity: +(a / 255).toFixed(3),
      });
      x += w;
    }
  }
  return rects;
}

/** Crisp pixel-art SVG using run-length merged <rect> elements */
export function exportCrispPixelSvg(img: ImageData, scale = 1): string {
  const rects = buildMergedPixelRects(img);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const body = rects
    .map((r) => {
      const op = r.opacity < 1 ? ` fill-opacity="${r.opacity}"` : '';
      return `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${r.fill}"${op}/>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${img.width} ${img.height}" width="${w}" height="${h}" shape-rendering="crispEdges">${body}</svg>`;
}

/** Animated pixel-art SVG driven by pure CSS @keyframes */
export function exportAnimatedPixelSvg(
  frames: { img: ImageData; durationMs: number }[],
  scale = 4
): string {
  if (frames.length === 0) return '<svg xmlns="http://www.w3.org/2000/svg"/>';
  const baseW = frames[0].img.width;
  const baseH = frames[0].img.height;
  const outW = Math.round(baseW * scale);
  const outH = Math.round(baseH * scale);
  const totalMs = Math.max(100, frames.reduce((s, f) => s + Math.max(20, f.durationMs), 0));
  const totalSec = (totalMs / 1000).toFixed(3);

  let cursor = 0;
  const cssParts: string[] = [];
  const groups: string[] = [];

  frames.forEach((f, idx) => {
    const startPct = (cursor / totalMs) * 100;
    const dur = Math.max(20, f.durationMs);
    const endPct = ((cursor + dur) / totalMs) * 100;
    cursor += dur;

    const animName = `pf_f${idx}`;
    const eps = 0.001;
    let kf = '';
    if (idx === 0) {
      kf = `@keyframes ${animName}{0%,${(endPct - eps).toFixed(3)}%{opacity:1}${endPct.toFixed(3)}%,100%{opacity:0}}`;
    } else if (idx === frames.length - 1) {
      kf = `@keyframes ${animName}{0%,${(startPct - eps).toFixed(3)}%{opacity:0}${startPct.toFixed(3)}%,100%{opacity:1}}`;
    } else {
      kf = `@keyframes ${animName}{0%,${(startPct - eps).toFixed(3)}%{opacity:0}${startPct.toFixed(3)}%,${(endPct - eps).toFixed(3)}%{opacity:1}${endPct.toFixed(3)}%,100%{opacity:0}}`;
    }
    cssParts.push(kf);
    cssParts.push(`.f${idx}{opacity:0;animation:${animName} ${totalSec}s steps(1,end) infinite;}`);

    const rects = buildMergedPixelRects(f.img)
      .map((r) => {
        const op = r.opacity < 1 ? ` fill-opacity="${r.opacity}"` : '';
        return `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${r.fill}"${op}/>`;
      })
      .join('');
    groups.push(`<g class="f${idx}">${rects}</g>`);
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${baseW} ${baseH}" width="${outW}" height="${outH}" shape-rendering="crispEdges"><style>${cssParts.join('')}</style>${groups.join('')}</svg>`;
}

/** Smooth vector Bezier SVG tracing via imagetracerjs */
export function exportSmoothVectorSvg(
  img: ImageData,
  options?: { numberOfColors?: number; scale?: number; blurRadius?: number }
): string {
  const tracer: any = (ImageTracer as any)?.default || ImageTracer;
  const svgStr: string = tracer.imagedataToSVG(img, {
    ltres: 1,
    qtres: 1,
    pathomit: 4,
    numberofcolors: options?.numberOfColors ?? 16,
    scale: options?.scale ?? 4,
    roundcoords: 1,
    blurradius: options?.blurRadius ?? 0,
    strokewidth: 0,
    rightangleenhance: false,
  });
  return svgStr;
}
