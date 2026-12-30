export interface Pt { x: number; y: number }
/** Cases de BD : `rows` donne le nombre de cases par bande ; `slant` incline les gouttières verticales. */
export function layoutPanels(w: number, h: number, rows: number[], gutter: number, margin: number, slant = 0): Pt[][] {
  const out: Pt[][] = [], H = (h - margin * 2 - gutter * (rows.length - 1)) / rows.length;
  rows.forEach((n, r) => {
    const y0 = margin + r * (H + gutter), y1 = y0 + H, W = (w - margin * 2 - gutter * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      const dir = r % 2 ? -1 : 1, sl = i > 0 ? slant * dir : 0, sr = i < n - 1 ? slant * dir : 0, x0 = margin + i * (W + gutter), x1 = x0 + W;
      out.push([{ x: x0 + sl, y: y0 }, { x: x1 + sr, y: y0 }, { x: x1 - sr, y: y1 }, { x: x0 - sl, y: y1 }]);
    }
  });
  return out;
}
export const tracePoly = (c: CanvasRenderingContext2D, p: Pt[]) => { c.beginPath(); p.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath(); };
export function drawPanels(c: CanvasRenderingContext2D, w: number, h: number, panels: Pt[][], line: number, gutterColor = '#ffffff') {
  c.fillStyle = gutterColor; c.beginPath(); c.rect(0, 0, w, h); for (const p of panels) { p.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath(); } c.fill('evenodd');
  c.strokeStyle = '#111'; c.lineWidth = line; c.lineJoin = 'miter'; for (const p of panels) { tracePoly(c, p); c.stroke(); }
}
export type ToneKind = 'dots' | 'lines' | 'cross';
/** Trame : `density` 0..1 = part d'encre. `gradient` fait varier la densité vers le bas. */
export function toneCoverage(kind: ToneKind, x: number, y: number, pitch: number, angleDeg: number, density: number): boolean {
  const a = (angleDeg * Math.PI) / 180, u = (x * Math.cos(a) + y * Math.sin(a)) / pitch, v = (-x * Math.sin(a) + y * Math.cos(a)) / pitch, fu = Math.abs(u - Math.round(u)), fv = Math.abs(v - Math.round(v));
  if (kind === 'lines') return fv < density / 2;
  if (kind === 'cross') { const d = (1 - Math.sqrt(1 - density)) / 2; return fv < d || fu < d; }
  if (density <= Math.PI / 4) return Math.hypot(fu, fv) < Math.sqrt(density / Math.PI);
  return Math.hypot(0.5 - fu, 0.5 - fv) >= Math.sqrt((1 - density) / Math.PI);
}
export function drawTone(c: CanvasRenderingContext2D, box: { x: number; y: number; w: number; h: number }, o: { kind: ToneKind; pitch: number; angle: number; density: number; gradient: number; color: string }) {
  const w = Math.round(box.w), h = Math.round(box.h); if (w < 1 || h < 1) return;
  const im = new ImageData(w, h), v = parseInt(o.color.slice(1), 16);
  for (let y = 0; y < h; y++) { const d = Math.max(0, Math.min(1, o.density * (1 - o.gradient * (1 - y / h)))); for (let x = 0; x < w; x++) { let k = 0; for (let s = 0; s < 4; s++) if (toneCoverage(o.kind, x + (s & 1) * 0.5, y + (s >> 1) * 0.5, o.pitch, o.angle, d)) k++; const i = (y * w + x) * 4; im.data[i] = v >> 16; im.data[i + 1] = (v >> 8) & 255; im.data[i + 2] = v & 255; im.data[i + 3] = k * 63.75; } }
  const t = document.createElement('canvas'); t.width = w; t.height = h; t.getContext('2d')!.putImageData(im, 0, 0); c.drawImage(t, box.x, box.y);
}
export function speedLines(w: number, h: number, o: { mode: 'radial' | 'parallel'; cx: number; cy: number; inner: number; count: number; angle: number; seed?: number }): Pt[][] {
  let s = (o.seed ?? 5) >>> 0; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296), R = Math.hypot(w, h), out: Pt[][] = [];
  for (let i = 0; i < o.count; i++) {
    if (o.mode === 'radial') { const a = ((i + rnd() * 0.8) / o.count) * Math.PI * 2, d = (0.12 + rnd()) * (Math.PI / o.count) * 0.7, r = o.inner * (0.85 + rnd() * 0.6), P = (an: number, q: number) => ({ x: o.cx + Math.cos(an) * q, y: o.cy + Math.sin(an) * q }); out.push([P(a, r), P(a - d, R), P(a + d, R)]); }
    else { const a = (o.angle * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), off = (rnd() - 0.5) * R, st = (rnd() - 0.7) * R, len = (0.3 + rnd() * 0.7) * R, t = 0.5 + rnd() * 3, bx = w / 2 - uy * off + ux * st, by = h / 2 + ux * off + uy * st; out.push([{ x: bx - uy * t, y: by + ux * t }, { x: bx + uy * t, y: by - ux * t }, { x: bx + ux * len, y: by + uy * len }]); }
  }
  return out;
}
export type BubbleKind = 'speech' | 'shout' | 'thought' | 'box';
export interface Bubble { kind: BubbleKind; x: number; y: number; w: number; h: number; tailX: number; tailY: number; text: string; fontSize: number; font: string }
export function wrapText(measure: (s: string) => number, text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) { let line = ''; for (const word of para.split(/\s+/)) { const t = line ? `${line} ${word}` : word; if (line && measure(t) > max) { out.push(line); line = word; } else line = t; } out.push(line); }
  return out;
}
export function drawBubble(c: CanvasRenderingContext2D, b: Bubble) {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2, ry = b.h / 2; c.fillStyle = '#fff'; c.strokeStyle = '#111'; c.lineWidth = Math.max(2, b.fontSize / 9); c.lineJoin = 'round';
  c.beginPath();
  if (b.kind === 'box') c.rect(b.x, b.y, b.w, b.h);
  else if (b.kind === 'shout') { const n = 22, ta = Math.atan2(b.tailY - cy, b.tailX - cx), ti = Math.round((((ta + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)) * n) % n; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, a2 = ((i + 0.5) / n) * Math.PI * 2, k = 1.12 + (i % 3) * 0.09; const px = i === ti ? b.tailX : cx + Math.cos(a) * rx * k, py = i === ti ? b.tailY : cy + Math.sin(a) * ry * k; i ? c.lineTo(px, py) : c.moveTo(px, py); c.lineTo(cx + Math.cos(a2) * rx * 0.9, cy + Math.sin(a2) * ry * 0.9); } c.closePath(); }
  else if (b.kind === 'thought') { const n = 12; for (let i = 0; i < n; i++) { const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, m = (a0 + a1) / 2; if (!i) c.moveTo(cx + rx * 0.92, cy); c.quadraticCurveTo(cx + Math.cos(m) * rx * 1.22, cy + Math.sin(m) * ry * 1.22, cx + Math.cos(a1) * rx * 0.92, cy + Math.sin(a1) * ry * 0.92); } c.closePath(); }
  else { const ta = Math.atan2((b.tailY - cy) / ry, (b.tailX - cx) / rx), g = 0.16; c.ellipse(cx, cy, rx, ry, 0, ta + g, ta - g + Math.PI * 2); c.lineTo(b.tailX, b.tailY); c.closePath(); }
  c.fill(); c.stroke();
  if (b.kind === 'thought') for (let i = 1; i <= 3; i++) { const f = 0.55 + i * 0.15; c.beginPath(); c.arc(cx + (b.tailX - cx) * f, cy + (b.tailY - cy) * f, Math.max(2, b.fontSize * (0.5 - i * 0.1)), 0, 7); c.fill(); c.stroke(); }
  c.fillStyle = '#111'; c.font = `600 ${b.fontSize}px ${b.font}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  const lines = wrapText((s) => c.measureText(s).width, b.text, b.w * (b.kind === 'box' ? 0.9 : 0.76)), lh = b.fontSize * 1.18; lines.forEach((l, i) => c.fillText(l, cx, cy + (i - (lines.length - 1) / 2) * lh));
}
