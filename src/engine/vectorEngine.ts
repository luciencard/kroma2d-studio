import { Point2D, VectorAnchor, VectorShape } from '../types/studio';
import { createBlankImageData, drawLinePixels, hexToRgba } from './pixelOps';

/** Evaluate a single point on a cubic Bézier curve */
export function sampleCubicBezier(
  p0: Point2D,
  c1: Point2D,
  c2: Point2D,
  p1: Point2D,
  t: number
): Point2D {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
    y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y,
  };
}

/** Build default rect or ellipse VectorShape */
export function createVectorRectShape(x: number, y: number, w: number, h: number, strokeColor: string, fillColor: string, fillEnabled: boolean, strokeWidth = 2): VectorShape {
  const pt = (px: number, py: number): VectorAnchor => ({ x: px, y: py, cx1: px, cy1: py, cx2: px, cy2: py });
  return {
    id: `vs-${Date.now()}`,
    kind: 'rect',
    closed: true,
    strokeColor,
    strokeWidth,
    fillColor,
    fillEnabled,
    points: [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)],
  };
}

export function createVectorEllipseShape(cx: number, cy: number, rx: number, ry: number, strokeColor: string, fillColor: string, fillEnabled: boolean, strokeWidth = 2): VectorShape {
  const k = 0.5522847498;
  return {
    id: `ve-${Date.now()}`,
    kind: 'ellipse',
    closed: true,
    strokeColor,
    strokeWidth,
    fillColor,
    fillEnabled,
    points: [
      { x: cx, y: cy - ry, cx1: cx - rx * k, cy1: cy - ry, cx2: cx + rx * k, cy2: cy - ry },
      { x: cx + rx, y: cy, cx1: cx + rx, cy1: cy - ry * k, cx2: cx + rx, cy2: cy + ry * k },
      { x: cx, y: cy + ry, cx1: cx + rx * k, cy1: cy + ry, cx2: cx - rx * k, cy2: cy + ry },
      { x: cx - rx, y: cy, cx1: cx - rx, cy1: cy + ry * k, cx2: cx - rx, cy2: cy - ry * k },
    ],
  };
}

/** Trace a VectorShape into a CanvasRenderingContext2D */
export function traceVectorShape(ctx: CanvasRenderingContext2D, shape: VectorShape, scale = 1): void {
  const pts = shape.points;
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x * scale, pts[0].y * scale);
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    ctx.bezierCurveTo(
      prev.cx2 * scale, prev.cy2 * scale,
      curr.cx1 * scale, curr.cy1 * scale,
      curr.x * scale, curr.y * scale
    );
  }
  if (shape.closed) {
    const last = pts[pts.length - 1];
    const first = pts[0];
    ctx.bezierCurveTo(
      last.cx2 * scale, last.cy2 * scale,
      first.cx1 * scale, first.cy1 * scale,
      first.x * scale, first.y * scale
    );
    ctx.closePath();
  }
}

/** Render vector layer shapes directly on a Canvas 2D context */
export function renderVectorShapesToCtx(
  ctx: CanvasRenderingContext2D,
  shapes: VectorShape[],
  scale = 1
): void {
  ctx.save();
  for (const sh of shapes) {
    traceVectorShape(ctx, sh, scale);
    if (sh.fillEnabled && sh.closed) {
      ctx.fillStyle = sh.fillColor;
      ctx.fill();
    }
    if (sh.strokeWidth > 0) {
      ctx.strokeStyle = sh.strokeColor;
      ctx.lineWidth = sh.strokeWidth * scale;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Rasterize vector Bézier shapes into ImageData (with crisp pixel-art binary alpha option) */
export function rasterizeVectorShapesToImageData(
  shapes: VectorShape[],
  width: number,
  height: number,
  crispPixelArt = true
): ImageData {
  // Browser / Electron path using native Canvas 2D Bézier renderer
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d')!;
    renderVectorShapesToCtx(ctx, shapes, 1);
    const img = ctx.getImageData(0, 0, width, height);
    if (crispPixelArt) {
      for (let i = 3; i < img.data.length; i += 4) {
        img.data[i] = img.data[i] >= 110 ? 255 : 0;
      }
    }
    return img;
  }

  // Pure-JS Node fallback (polyline approximation via Bresenham) for automated testing
  const out = createBlankImageData(width, height);
  for (const sh of shapes) {
    const pts = sh.points;
    if (pts.length < 2) continue;
    const stroke = hexToRgba(sh.strokeColor || '#e4e4e7', 255);
    const segCount = sh.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      let prev = { x: a.x, y: a.y };
      for (let s = 1; s <= 12; s++) {
        const cur = sampleCubicBezier(a, { x: a.cx2, y: a.cy2 }, { x: b.cx1, y: b.cy1 }, b, s / 12);
        drawLinePixels(out, Math.round(prev.x), Math.round(prev.y), Math.round(cur.x), Math.round(cur.y), stroke, { size: Math.max(1, Math.round(sh.strokeWidth || 1)), shape: 'square' });
        prev = cur;
      }
    }
  }
  return out;
}
