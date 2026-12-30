import { WetOpts, WetSession } from '../wetPaint';
export type BrushKind = 'ink' | 'watercolor' | 'charcoal' | 'marker' | 'oil' | 'gouache' | 'eraser';
export interface BrushDef { id: string; name: string; kind: BrushKind; spacing: number; flow: number; opacity: number; sizePressure: number; flowPressure: number; jitter: number; mix: number; grain: number; tipUrl?: string }
const B = (id: string, name: string, kind: BrushKind, spacing: number, flow: number, opacity: number, sizePressure: number, flowPressure: number, jitter: number, mix: number, grain: number): BrushDef => ({ id, name, kind, spacing, flow, opacity, sizePressure, flowPressure, jitter, mix, grain });
export const BRUSHES: BrushDef[] = [
  B('ink', 'Encre de Chine', 'ink', 0.06, 1, 1, 0.95, 0, 0, 0, 0),
  B('ink-dry', 'Encre sèche', 'ink', 0.05, 0.9, 1, 0.7, 0.4, 0.02, 0, 0.55),
  B('watercolor', 'Aquarelle humide', 'watercolor', 0.09, 0.07, 0.75, 0.35, 0.7, 0.12, 0.45, 0.35),
  B('charcoal', 'Fusain', 'charcoal', 0.07, 0.3, 0.95, 0.3, 0.9, 0.05, 0, 0.9),
  B('marker', 'Marqueur', 'marker', 0.05, 1, 0.6, 0, 0, 0, 0, 0.06),
  B('oil', 'Huile', 'oil', 0.05, 0.75, 1, 0.25, 0.3, 0.015, 0.65, 0.15),
  B('gouache', 'Gouache', 'gouache', 0.05, 0.85, 0.97, 0.35, 0.25, 0.01, 0.2, 0.22),
  B('eraser', 'Gomme', 'eraser', 0.06, 1, 1, 0.5, 0, 0, 0, 0),
];

/** Mélange soustractif de pigments (Kubelka-Munk à une constante, par canal) : bleu + jaune tire vers le vert. */
export function mixPigments(a: number[], b: number[], t: number): number[] {
  return a.map((x, i) => {
    const ks = (v: number) => { const r = Math.max(0.02, Math.min(0.98, v / 255)); return (1 - r) ** 2 / (2 * r); };
    const k = ks(x) * (1 - t) + ks(b[i]) * t;
    const mixed = (1 + k - Math.sqrt(k * k + 2 * k)) * 255;
    return Math.round(t <= 0 ? x : t >= 1 ? b[i] : mixed);
  });
}

function hash(x: number, y: number, s: number) { let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x: number, y: number, s: number) { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return (hash(i, j, s) * (1 - u) + hash(i + 1, j, s) * u) * (1 - v) + (hash(i, j + 1, s) * (1 - u) + hash(i + 1, j + 1, s) * u) * v; }

/** Pointe de brosse en niveaux d'alpha (0..255), calculée en haute définition. */
export function buildTip(kind: BrushKind, size = 128): Uint8ClampedArray {
  const a = new Uint8ClampedArray(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = ((x + 0.5) / size) * 2 - 1, v = ((y + 0.5) / size) * 2 - 1, r = Math.hypot(u, v), edge = (e: number, s: number) => Math.max(0, Math.min(1, (e - r) / s)), n = vnoise(x / 6, y / 6, 3), fine = vnoise(x / 1.7, y / 1.7, 9);
    let k: number;
    switch (kind) {
      case 'watercolor': k = edge(0.94 + (vnoise(u * 3 + 5, v * 3 + 5, 1) - 0.5) * 0.3, 0.12) * (0.55 + 0.75 * Math.pow(Math.min(1, r), 5)) * (0.75 + n * 0.4); break;
      case 'charcoal': k = edge(0.98, 0.5) * (fine > 0.42 ? 1 : 0.12) * (0.4 + n); break;
      case 'marker': k = Math.max(0, Math.min(1, (0.97 - Math.max(Math.abs(u) * 2.2, Math.abs(v))) / 0.04)); break;
      case 'oil': k = edge(0.98, 0.1) * (0.25 + 0.95 * Math.pow(vnoise(x / 1.6, 7, 21), 0.8)); break;
      case 'gouache': k = edge(0.96, 0.16) * (0.72 + 0.4 * vnoise(x / 2.4, y / 9, 5)); break;
      default: k = edge(0.98, 0.05);
    }
    a[y * size + x] = k * 255;
  }
  return a;
}
const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export interface PaintLayer { id: string; name: string; visible: boolean; opacity: number; blend: GlobalCompositeOperation; canvas: HTMLCanvasElement }
export interface PenSample { x: number; y: number; pressure: number; tiltX: number; tiltY: number }

export class PaintDocument {
  /** Séance humide en cours : sa toile remplace le calque jusqu'au séchage. */
  wet: { s: WetSession; layer: string } | null = null;
  wetStart(o: WetOpts): WetSession { const l = this.layers[this.active]; if (this.wet && this.wet.layer !== l.id) this.settle(); if (!this.wet) { this.wet = { s: new WetSession(l.canvas, o), layer: l.id }; this.wet.s.show(); } this.wet.s.o = o; return this.wet.s; }
  /** Sèche et range la peinture humide dans son calque, en une seule étape d'annulation. */
  settle() { const e = this.wet; if (!e) return; this.wet = null; const l = this.layers.find((q) => q.id === e.layer); if (l) { const x = l.canvas.getContext('2d', { willReadFrequently: true })!; this.undoStack.push({ layer: l.id, img: x.getImageData(0, 0, this.w, this.h), x: 0, y: 0 }); if (this.undoStack.length > 40) this.undoStack.shift(); this.redoStack = []; e.s.dry(); x.clearRect(0, 0, this.w, this.h); x.drawImage(e.s.canvas, 0, 0); } e.s.dispose(); }
  layers: PaintLayer[] = [];
  active = 0;
  private undoStack: { layer: string; img: ImageData; x: number; y: number }[] = [];
  private redoStack: { layer: string; img: ImageData; x: number; y: number }[] = [];
  private tips = new Map<string, HTMLCanvasElement>();
  private stroke: HTMLCanvasElement; private before: HTMLCanvasElement; private paper: HTMLCanvasElement;
  private cur: { b: BrushDef; size: number; color: number[]; load: number[]; last: PenSample; rest: number; box: number[]; seed: number } | null = null;
  private tinted = mk(256, 256);
  constructor(public w: number, public h: number) {
    this.stroke = mk(w, h); this.before = mk(w, h);
    this.paper = mk(256, 256); const pc = this.paper.getContext('2d')!, im = pc.createImageData(256, 256);
    for (let i = 0; i < 65536; i++) { const x = i & 255, y = i >> 8; im.data[i * 4 + 3] = Math.max(0, Math.min(255, (vnoise(x / 1.5, y / 1.5, 4) * 0.6 + vnoise(x / 4, y / 4, 8) * 0.4 - 0.25) * 420)); }
    pc.putImageData(im, 0, 0);
    this.addLayer('Papier'); const c = this.ctx(0); c.fillStyle = '#f6f3ec'; c.fillRect(0, 0, w, h);
    this.addLayer('Dessin');
  }
  ctx(i = this.active) { if (this.wet && this.wet.layer === this.layers[i].id) this.settle(); return this.layers[i].canvas.getContext('2d', { willReadFrequently: true })!; }
  addLayer(name: string) { this.layers.push({ id: `p${Date.now().toString(36)}${this.layers.length}`, name, visible: true, opacity: 1, blend: 'source-over', canvas: mk(this.w, this.h) }); this.active = this.layers.length - 1; }
  removeLayer(i: number) { this.settle(); if (this.layers.length > 1) { this.layers.splice(i, 1); this.active = Math.min(this.active, this.layers.length - 1); } }
  composite(out: HTMLCanvasElement) { if (out.width !== this.w || out.height !== this.h) { out.width = this.w; out.height = this.h; } const c = out.getContext('2d')!; c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.clearRect(0, 0, this.w, this.h); for (const l of this.layers) if (l.visible) { c.globalAlpha = l.opacity; c.globalCompositeOperation = l.blend; c.drawImage(this.wet?.layer === l.id ? this.wet.s.canvas : l.canvas, 0, 0); } c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; }

  async loadTip(b: BrushDef) { if (!b.tipUrl || this.tips.has(b.id)) return; const im = new Image(); im.src = b.tipUrl; await im.decode(); const c = mk(256, 256); c.getContext('2d')!.drawImage(im, 0, 0, 256, 256); this.tips.set(b.id, c); }
  private tip(b: BrushDef) {
    let c = this.tips.get(b.id);
    if (!c) { c = mk(128, 128); const x = c.getContext('2d')!, im = x.createImageData(128, 128), a = buildTip(b.kind); for (let i = 0; i < a.length; i++) im.data[i * 4 + 3] = a[i]; x.putImageData(im, 0, 0); this.tips.set(b.id, c); }
    return c;
  }
  begin(b: BrushDef, size: number, hex: string, s: PenSample) {
    const v = parseInt(hex.slice(1), 16), color = [v >> 16, (v >> 8) & 255, v & 255];
    this.settle(); this.stroke.getContext('2d')!.clearRect(0, 0, this.w, this.h);
    const bc = this.before.getContext('2d')!; bc.clearRect(0, 0, this.w, this.h); bc.drawImage(this.layers[this.active].canvas, 0, 0);
    this.cur = { b, size, color, load: color, last: s, rest: 0, box: [1e9, 1e9, -1e9, -1e9], seed: 1 };
    this.dab(s, 0); this.flush();
  }
  move(s: PenSample) {
    const c = this.cur; if (!c) return;
    const d = Math.hypot(s.x - c.last.x, s.y - c.last.y), an = Math.atan2(s.y - c.last.y, s.x - c.last.x), step = Math.max(0.6, c.size * c.b.spacing);
    let t = step - c.rest;
    for (; t <= d; t += step) { const f = t / d, L = (a: number, b: number) => a + (b - a) * f; this.dab({ x: L(c.last.x, s.x), y: L(c.last.y, s.y), pressure: L(c.last.pressure, s.pressure), tiltX: s.tiltX, tiltY: s.tiltY }, an); }
    c.rest = d - (t - step); c.last = s; this.flush();
  }
  /** Mandala : renvoie toutes les copies d'une empreinte. */
  copies: ((s: PenSample) => PenSample[]) | null = null;
  private dab(s: PenSample, dir: number) { for (const q of this.copies ? this.copies(s) : [s]) this.dabOne(q, dir); }
  private dabOne(s: PenSample, dir: number) {
    const c = this.cur!, { b } = c, r1 = hash(c.seed++, 3, 1) - 0.5, r2 = hash(c.seed, 5, 2) - 0.5, p = Math.max(0.02, s.pressure);
    const sz = Math.max(0.8, c.size * (1 - b.sizePressure + b.sizePressure * p)), x = s.x + r1 * b.jitter * c.size, y = s.y + r2 * b.jitter * c.size;
    if (b.mix > 0 && b.kind !== 'eraser') {
      const q = this.ctx().getImageData(Math.max(0, Math.min(this.w - 3, Math.round(x) - 1)), Math.max(0, Math.min(this.h - 3, Math.round(y) - 1)), 3, 3).data; let R = 0, G = 0, Bb = 0, A = 0;
      for (let i = 0; i < 36; i += 4) { const a = q[i + 3]; R += q[i] * a; G += q[i + 1] * a; Bb += q[i + 2] * a; A += a; }
      if (A > 255) c.load = mixPigments(c.load, [R / A, G / A, Bb / A], b.mix * 0.12 * Math.min(1, A / 2295));
      c.load = mixPigments(c.load, c.color, 0.04);
    }
    const tc = this.tinted.getContext('2d')!; tc.globalCompositeOperation = 'copy'; tc.drawImage(this.tip(b), 0, 0, 256, 256); tc.globalCompositeOperation = 'source-in'; tc.fillStyle = `rgb(${c.load.join()})`; tc.fillRect(0, 0, 256, 256);
    const k = this.stroke.getContext('2d')!, tilt = Math.min(1, Math.hypot(s.tiltX, s.tiltY) / 60);
    k.save(); k.globalAlpha = b.flow * (1 - b.flowPressure + b.flowPressure * p); k.translate(x, y);
    k.rotate(tilt > 0.1 ? Math.atan2(s.tiltY, s.tiltX) : b.kind === 'oil' || b.kind === 'gouache' ? dir + Math.PI / 2 : b.kind === 'marker' ? -0.7 : b.kind === 'ink' ? 0 : r1 * 6.28); k.scale(1 + tilt * (b.kind === 'charcoal' ? 1.8 : 0.7), 1);
    k.drawImage(this.tinted, -sz / 2, -sz / 2, sz, sz); k.restore();
    const m = sz * 1.6 + 2; c.box = [Math.min(c.box[0], x - m), Math.min(c.box[1], y - m), Math.max(c.box[2], x + m), Math.max(c.box[3], y + m)];
  }
  private flush() {
    const c = this.cur!, x = this.ctx(), [l, t, r, bt] = this.rect(c.box), w = r - l, h = bt - t; if (w <= 0 || h <= 0) return;
    let src = this.stroke;
    if (c.b.grain > 0) { src = mk(w, h); const g = src.getContext('2d')!; g.drawImage(this.stroke, l, t, w, h, 0, 0, w, h); g.globalCompositeOperation = 'destination-out'; g.globalAlpha = c.b.grain; g.fillStyle = g.createPattern(this.paper, 'repeat')!; g.translate(-l % 256, -t % 256); g.fillRect(0, 0, w + 256, h + 256); }
    x.save(); x.clearRect(l, t, w, h); x.drawImage(this.before, l, t, w, h, l, t, w, h); x.globalAlpha = c.b.opacity; x.globalCompositeOperation = c.b.kind === 'eraser' ? 'destination-out' : 'source-over';
    if (src === this.stroke) x.drawImage(src, l, t, w, h, l, t, w, h); else x.drawImage(src, l, t); x.restore();
  }
  private rect(b: number[]) { return [Math.max(0, Math.floor(b[0])), Math.max(0, Math.floor(b[1])), Math.min(this.w, Math.ceil(b[2])), Math.min(this.h, Math.ceil(b[3]))]; }
  end() { const c = this.cur; if (!c) return; const [l, t, r, b] = this.rect(c.box); if (r > l && b > t) this.push(this.before.getContext('2d', { willReadFrequently: true })!.getImageData(l, t, r - l, b - t), l, t); this.cur = null; }
  /** Applique un dessin libre (trame, cases, bulles) avec annulation. */
  edit(fn: (c: CanvasRenderingContext2D) => void) { const x = this.ctx(); this.push(x.getImageData(0, 0, this.w, this.h), 0, 0); x.save(); fn(x); x.restore(); }
  private push(img: ImageData, x: number, y: number) { this.undoStack.push({ layer: this.layers[this.active].id, img, x, y }); if (this.undoStack.length > 40) this.undoStack.shift(); this.redoStack = []; }
  private swap(from: typeof this.undoStack, to: typeof this.undoStack) { const e = from.pop(); if (!e) return false; const i = this.layers.findIndex((l) => l.id === e.layer); if (i < 0) return false; const x = this.ctx(i); to.push({ ...e, img: x.getImageData(e.x, e.y, e.img.width, e.img.height) }); x.putImageData(e.img, e.x, e.y); return true; }
  undo() { if (this.wet) { if (this.wet.s.undo()) { this.wet.s.show(); return true; } this.settle(); } return this.swap(this.undoStack, this.redoStack); }
  redo() { return this.swap(this.redoStack, this.undoStack); }
}
