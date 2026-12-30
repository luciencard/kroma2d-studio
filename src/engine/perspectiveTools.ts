/** Guides magnétiques, symétrie radiale et stabilisation du trait. */
export type P = { x: number; y: number };
export type GuideKind = 'none' | 'persp1' | 'persp2' | 'persp3' | 'fisheye' | 'iso' | 'radial';
export interface GuideSettings { kind: GuideKind; snap: boolean; visible: boolean; vps: P[]; axes: number; mirror: boolean; center: P } // vps et center en fraction de la toile
export const defaultGuides = (): GuideSettings => ({ kind: 'none', snap: true, visible: true, axes: 8, mirror: false, center: { x: 0.5, y: 0.5 }, vps: [{ x: -0.35, y: 0.42 }, { x: 1.35, y: 0.42 }, { x: 0.5, y: 2.2 }] });
export const guideDirections = (g: GuideSettings, a: P, w: number, h: number): P[] => {
  const to = (v: P): P => { const x = v.x * w - a.x, y = v.y * h - a.y, l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; }, H = { x: 1, y: 0 }, V = { x: 0, y: 1 }, c = Math.cos(Math.atan(0.5)), s = Math.sin(Math.atan(0.5));
  switch (g.kind) { case 'persp1': return [to(g.center), H, V]; case 'persp2': return [to(g.vps[0]), to(g.vps[1]), V]; case 'persp3': return g.vps.map(to); case 'iso': return [{ x: c, y: s }, { x: c, y: -s }, V]; default: return []; } // iso 2:1, la convention du pixel art
};
/** Cercle du « fisheye » passant par les deux pôles et le point donné. */
function fisheyeArc(a: P, w: number, h: number, vertical: boolean) { const R = Math.min(w, h) / 2, x = a.x - w / 2, y = a.y - h / 2, [u, v] = vertical ? [x, y] : [y, x]; if (Math.abs(u) < 1e-3) return null; const c = (u * u + v * v - R * R) / (2 * u); return { cx: vertical ? w / 2 + c : w / 2, cy: vertical ? h / 2 : h / 2 + c, r: Math.hypot(c, R) }; }
/** Verrouille un trait commencé en `start` sur la ligne de guide la plus proche de son mouvement. */
export function makeSnapper(g: GuideSettings, start: P, w: number, h: number): (p: P) => P {
  if (!g.snap || g.kind === 'none' || g.kind === 'radial') return (p) => p; let lock: ((p: P) => P) | null = null;
  return (p) => {
    if (!lock) {
      const dx = p.x - start.x, dy = p.y - start.y, l = Math.hypot(dx, dy); if (l < 3) return start;
      if (g.kind === 'fisheye') { const c = [true, false].map((v) => { const a = fisheyeArc(start, w, h, v); if (!a) return { d: Math.abs(v ? dx : dy) / l, f: (q: P) => (v ? { x: start.x, y: q.y } : { x: q.x, y: start.y }) }; return { d: Math.abs(Math.hypot(p.x - a.cx, p.y - a.cy) - a.r) / l, f: (q: P) => { const k = a.r / (Math.hypot(q.x - a.cx, q.y - a.cy) || 1); return { x: a.cx + (q.x - a.cx) * k, y: a.cy + (q.y - a.cy) * k }; } }; }); lock = c[0].d < c[1].d ? c[0].f : c[1].f; }
      else { const D = guideDirections(g, start, w, h), b = D.reduce((m, d) => (Math.abs(d.x * dx + d.y * dy) > Math.abs(m.x * dx + m.y * dy) ? d : m)); lock = (q) => { const t = (q.x - start.x) * b.x + (q.y - start.y) * b.y; return { x: start.x + b.x * t, y: start.y + b.y * t }; }; }
    }
    return lock(p);
  };
}
/** Copies radiales d'un point (2 à 32 axes, miroir en option). */
export function radialCopies(p: P, g: GuideSettings, w: number, h: number): P[] { if (g.kind !== 'radial') return [p]; const cx = g.center.x * w, cy = g.center.y * h, x = p.x - cx, y = p.y - cy, o: P[] = []; for (let i = 0; i < g.axes; i++) { const a = (i / g.axes) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); o.push({ x: cx + x * c - y * s, y: cy + x * s + y * c }); if (g.mirror) o.push({ x: cx - x * c - y * s, y: cy - x * s + y * c }); } return o; }
/** Lignes à dessiner par-dessus la toile. */
export function guideLines(g: GuideSettings, w: number, h: number, density = 12): P[][] {
  const o: P[][] = [], C = { x: g.center.x * w, y: g.center.y * h }, far = Math.hypot(w, h) * 4, ray = (v: P, n: number) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; o.push([v, { x: v.x + Math.cos(a) * far, y: v.y + Math.sin(a) * far }]); } };
  if (g.kind === 'persp1') { ray(C, density * 2); o.push([{ x: 0, y: C.y }, { x: w, y: C.y }]); } else if (g.kind === 'persp2' || g.kind === 'persp3') { const v = g.vps.slice(0, g.kind === 'persp2' ? 2 : 3).map((q) => ({ x: q.x * w, y: q.y * h })); v.forEach((q) => ray(q, density * 5)); o.push([v[0], v[1]]); }
  else if (g.kind === 'iso') { const st = w / density; for (let x = -h * 2; x < w + h * 2; x += st) { o.push([{ x, y: 0 }, { x: x + h * 2, y: h }], [{ x, y: 0 }, { x: x - h * 2, y: h }]); } for (let x = 0; x <= w; x += st) o.push([{ x, y: 0 }, { x, y: h }]); }
  else if (g.kind === 'fisheye') { const R = Math.min(w, h) / 2; for (const v of [true, false]) for (let i = 1; i < density; i++) { const t = (i / density) * 2 - 1, a0: P = v ? { x: w / 2 + t * R, y: h / 2 } : { x: w / 2, y: h / 2 + t * R }, c = fisheyeArc(a0, w, h, v); if (!c) { o.push(v ? [{ x: w / 2, y: h / 2 - R }, { x: w / 2, y: h / 2 + R }] : [{ x: w / 2 - R, y: h / 2 }, { x: w / 2 + R, y: h / 2 }]); continue; } const L: P[] = []; for (let k = 0; k <= 40; k++) { const u = (k / 40) * 2 - 1, s = Math.sqrt(Math.max(0, c.r ** 2 - (u * R) ** 2)); if (v) L.push({ x: c.cx + (c.cx < a0.x ? s : -s), y: h / 2 + u * R }); else L.push({ x: w / 2 + u * R, y: c.cy + (c.cy < a0.y ? s : -s) }); } o.push(L); } o.push(Array.from({ length: 65 }, (_, i) => ({ x: w / 2 + Math.cos((i / 32) * Math.PI) * R, y: h / 2 + Math.sin((i / 32) * Math.PI) * R }))); }
  else if (g.kind === 'radial') for (let i = 0; i < g.axes; i++) { const a = (i / g.axes) * Math.PI * 2 - Math.PI / 2; o.push([C, { x: C.x + Math.cos(a) * far, y: C.y + Math.sin(a) * far }]); } return o;
}
export type StabMode = 'off' | 'average' | 'string' | 'spring';
export interface StabSettings { mode: StabMode; amount: number; catchUp: boolean } // amount 1..100
/** Stabilisateur : moyenne pondérée, corde tirée ou ressort amorti ; `end` rattrape le curseur. */
export class Stabilizer {
  private buf: P[] = []; private pos: P = { x: 0, y: 0 }; private vel: P = { x: 0, y: 0 }; private raw: P = { x: 0, y: 0 };
  constructor(private s: StabSettings, private scale = 1) {}
  start(p: P): P { this.buf = [p]; this.pos = { ...p }; this.raw = { ...p }; this.vel = { x: 0, y: 0 }; return p; }
  get anchor() { return this.pos; } get cursor() { return this.raw; } get rope() { return (this.s.amount * this.scale) / 2; }
  move(p: P): P[] {
    this.raw = p; const { mode, amount } = this.s; if (mode === 'off') { this.pos = p; return [p]; }
    if (mode === 'average') { const n = Math.max(1, Math.round(amount / 4)); this.buf.push(p); if (this.buf.length > n) this.buf.shift(); let w = 0, x = 0, y = 0; this.buf.forEach((q, i) => { const k = i + 1; w += k; x += q.x * k; y += q.y * k; }); this.pos = { x: x / w, y: y / w }; return [this.pos]; }
    if (mode === 'string') { const dx = p.x - this.pos.x, dy = p.y - this.pos.y, d = Math.hypot(dx, dy), L = this.rope; if (d <= L) return []; this.pos = { x: p.x - (dx / d) * L, y: p.y - (dy / d) * L }; return [this.pos]; }
    const k = 0.5 / (1 + amount * 0.12), o: P[] = []; for (let i = 0; i < 2; i++) { this.vel = { x: (this.vel.x + (p.x - this.pos.x) * k) * 0.55, y: (this.vel.y + (p.y - this.pos.y) * k) * 0.55 }; this.pos = { x: this.pos.x + this.vel.x, y: this.pos.y + this.vel.y }; o.push({ ...this.pos }); } return o;
  }
  end(): P[] { if (!this.s.catchUp || this.s.mode === 'off') return []; const a = this.pos, b = this.raw, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3)), o = Array.from({ length: n }, (_, i) => ({ x: a.x + ((b.x - a.x) * (i + 1)) / n, y: a.y + ((b.y - a.y) * (i + 1)) / n })); this.pos = b; return o; }
}
