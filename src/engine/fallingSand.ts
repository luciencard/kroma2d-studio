/** Automate cellulaire : matières qui tombent, coulent, brûlent et réagissent. Aucune dépendance : partagé par l'atelier, le Playtest et les jeux exportés. */
export const MATS = ['Vide', 'Sable', 'Eau', 'Lave', 'Acide', 'Feu', 'Fumée', 'Vapeur', 'Bois', 'Pierre', 'Glace', 'Poudre', 'Électricité', 'Plante', 'Mur', 'Métal', 'Gravats'] as const;
export const [EMPTY, SAND, WATER, LAVA, ACID, FIRE, SMOKE, STEAM, WOOD, STONE, ICE, POWDER, SPARK, PLANT, WALL, METAL, RUBBLE] = MATS.map((_, i) => i);
const BASE: [number, number, number][] = [[0, 0, 0], [214, 180, 110], [58, 120, 196], [238, 98, 32], [140, 214, 56], [255, 160, 44], [84, 84, 92], [176, 190, 204], [122, 82, 48], [124, 124, 132], [168, 214, 236], [62, 58, 64], [250, 240, 140], [74, 150, 62], [70, 70, 78], [150, 156, 168], [118, 112, 108]];
const VARY = [0, 26, 10, 34, 20, 70, 20, 18, 20, 18, 14, 14, 30, 34, 10, 10, 26];
/** Densité relative : une matière descend dans ce qui est plus léger qu'elle. 255 : ne bouge pas. */
const DENS = [10, 80, 40, 60, 42, 6, 4, 5, 255, 255, 255, 70, 8, 255, 255, 255, 85];
const POWDERS = new Set([SAND, POWDER, RUBBLE]), LIQUID = new Set([WATER, LAVA, ACID]), GAS = new Set([FIRE, SMOKE, STEAM]);
const SOLID = new Uint8Array(17); for (const m of [SAND, WOOD, STONE, ICE, POWDER, PLANT, WALL, METAL, RUBBLE]) SOLID[m] = 1;
export const isSolidMat = (m: number) => SOLID[m] === 1;
export interface Debris { x: number; y: number; vx: number; vy: number; rgb: number; bounce: number; life: number }
export interface SandEvent { kind: 'explosion'; x: number; y: number; r: number }

export class SandWorld {
  readonly mat: Uint8Array; readonly aux: Uint8Array; readonly rgb: Uint32Array; private done: Uint8Array; private awake: Uint8Array; private next: Uint8Array; private cw: number; private ch: number; private seed: number; private tick = 0;
  debris: Debris[] = []; events: SandEvent[] = []; wind = 0; active = 0;
  constructor(readonly w: number, readonly h: number, seed = 1) { const n = w * h; this.mat = new Uint8Array(n); this.aux = new Uint8Array(n); this.rgb = new Uint32Array(n); this.done = new Uint8Array(n); this.cw = Math.ceil(w / 16); this.ch = Math.ceil(h / 16); this.awake = new Uint8Array(this.cw * this.ch); this.next = new Uint8Array(this.cw * this.ch); this.seed = seed >>> 0 || 1; }
  rnd(): number { let s = this.seed; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; this.seed = s >>> 0; return this.seed / 4294967296; }
  private wake(x: number, y: number) { const a = Math.max(0, (x - 1) >> 4), b = Math.min(this.cw - 1, (x + 1) >> 4), c = Math.max(0, (y - 1) >> 4), d = Math.min(this.ch - 1, (y + 1) >> 4); for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) this.next[j * this.cw + i] = 1; }
  tint(m: number): number { const b = BASE[m], v = (this.rnd() - 0.5) * VARY[m], c = (q: number) => Math.max(0, Math.min(255, q + v)) | 0; return (c(b[0]) << 16) | (c(b[1]) << 8) | c(b[2]); }
  at(x: number, y: number): number { return x < 0 || y < 0 || x >= this.w || y >= this.h ? WALL : this.mat[y * this.w + x]; }
  put(x: number, y: number, m: number, rgb?: number): void { if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; const i = y * this.w + x; this.mat[i] = m; this.aux[i] = this.life(m); this.rgb[i] = rgb ?? this.tint(m); this.wake(x, y); }
  private life(m: number): number { return m === FIRE ? 20 + this.rnd() * 40 : m === SMOKE ? 90 + this.rnd() * 120 : m === STEAM ? 120 + this.rnd() * 120 : m === SPARK ? 4 : 0; }
  paint(x: number, y: number, r: number, m: number, density = 1): void { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r + r * 0.5 && (density >= 1 || this.rnd() < density) && this.at(x + i, y + j) !== WALL + (m === EMPTY || m === WALL ? 99 : 0)) this.put(x + i, y + j, m); }
  line(x0: number, y0: number, x1: number, y1: number, r: number, m: number, density = 1): void { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(1, r * 0.6))); for (let k = 0; k <= n; k++) this.paint(Math.round(x0 + ((x1 - x0) * k) / n), Math.round(y0 + ((y1 - y0) * k) / n), r, m, density); }
  /** Pulvérise la matière : le noyau disparaît, le reste part en débris qui rebondissent. */
  explode(x: number, y: number, r: number, power = 1, hot = true): number {
    let n = 0; this.events.push({ kind: 'explosion', x, y, r }); for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const d = Math.hypot(i, j); if (d > r) continue; const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= this.w || Y >= this.h) continue; const k = Y * this.w + X, m = this.mat[k]; if (m === WALL) continue;
      if (m === POWDER && d > 1) { this.aux[k] = Math.max(1, 1 + (d / 3) | 0); this.wake(X, Y); continue; } if (SOLID[m]) { n++; if (this.debris.length < 4000 && (hot ? d > r * 0.35 || this.rnd() < 0.5 : this.rnd() < 0.28)) { const a = Math.atan2(j, i) + (this.rnd() - 0.5) * 0.7, v = (0.6 + this.rnd()) * power * (2.6 - (1.6 * d) / r); this.debris.push({ x: X, y: Y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.8 * power, rgb: this.rgb[k], bounce: 2 + ((this.rnd() * 3) | 0), life: 400 }); } }
      this.put(X, Y, hot && d < r * 0.8 && this.rnd() < 0.55 ? FIRE : hot && this.rnd() < 0.3 ? SMOKE : EMPTY); } return n;
  }
  private swap(a: number, b: number, bx: number, by: number, ax: number, ay: number): void { const m = this.mat, u = this.aux, c = this.rgb, tm = m[a], tu = u[a], tc = c[a]; m[a] = m[b]; u[a] = u[b]; c[a] = c[b]; m[b] = tm; u[b] = tu; c[b] = tc; this.done[b] = this.done[a] = this.tick & 255; this.wake(ax, ay); this.wake(bx, by); }
  private set(i: number, x: number, y: number, m: number): void { this.mat[i] = m; this.aux[i] = this.life(m); this.rgb[i] = this.tint(m); this.done[i] = this.tick & 255; this.wake(x, y); }
  private canEnter(m: number, x: number, y: number): boolean { if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false; const o = this.mat[y * this.w + x]; return DENS[o] < DENS[m] && DENS[o] !== 255; }
  private move(i: number, x: number, y: number, dx: number, dy: number): boolean { const X = x + dx, Y = y + dy; if (!this.canEnter(this.mat[i], X, Y)) return false; if (dx && dy && this.at(x + dx, y) !== EMPTY && SOLID[this.at(x + dx, y)] && SOLID[this.at(x, y + dy)]) return false; this.swap(i, Y * this.w + X, X, Y, x, y); return true; }
  step(n = 1): void { for (let k = 0; k < n; k++) this.once(); }
  private once(): void {
    this.tick = (this.tick % 250) + 1; const { w, h, mat, cw } = this, t = this.awake; this.awake = this.next; this.next = t; this.next.fill(0); this.active = 0; const flip = this.tick & 1;
    for (let y = h - 1; y >= 0; y--) { const cy = (y >> 4) * cw; for (let q = 0; q < cw; q++) { const cx = flip ? q : cw - 1 - q; if (!this.awake[cy + cx]) continue; const x0 = cx << 4, x1 = Math.min(w, x0 + 16); for (let p = 0; p < x1 - x0; p++) { const x = flip ? x0 + p : x1 - 1 - p, i = y * w + x, m = mat[i]; if (m === EMPTY || m === WALL || this.done[i] === this.tick) continue; this.active++; this.update(i, x, y, m); } } }
    this.flyDebris();
  }
  private each(x: number, y: number, f: (i: number, x: number, y: number, m: number) => boolean | void): void { const { w, h } = this; if (y > 0 && f((y - 1) * w + x, x, y - 1, this.mat[(y - 1) * w + x])) return; if (x > 0 && f(y * w + x - 1, x - 1, y, this.mat[y * w + x - 1])) return; if (x < w - 1 && f(y * w + x + 1, x + 1, y, this.mat[y * w + x + 1])) return; if (y < h - 1) f((y + 1) * w + x, x, y + 1, this.mat[(y + 1) * w + x]); }
  private update(i: number, x: number, y: number, m: number): void {
    const r = this.rnd(), { aux } = this;
    if (m === FIRE || m === LAVA || m === SPARK) {
      let out = false, fuel = false; this.each(x, y, (j, X, Y, o) => {
        if (o === WATER) { if (m === LAVA) { this.set(i, x, y, STONE); this.set(j, X, Y, STEAM); out = true; return true; } if (m === FIRE) { this.set(i, x, y, EMPTY); this.set(j, X, Y, this.rnd() < 0.5 ? STEAM : WATER); out = true; return true; } }
        if (o === WOOD || o === PLANT) fuel = true;
        if (o === ICE && m !== SPARK) { if (this.rnd() < 0.25) this.set(j, X, Y, WATER); }
        else if (o === POWDER) { if (!aux[j]) { aux[j] = 2; this.wake(X, Y); } }
        else if ((o === WOOD && this.rnd() < (m === LAVA ? 0.08 : 0.035)) || (o === PLANT && this.rnd() < 0.14)) this.set(j, X, Y, FIRE);
        if (m === SPARK && (o === WATER || o === METAL) && !aux[j]) { aux[j] = 12; this.wake(X, Y); }
      }); if (out) return;
      // Une flamme reste sur son combustible tant qu'il en reste.
      if (m === FIRE && fuel && aux[i] > 1) { this.wake(x, y); if (r < 0.5) aux[i]--; this.rgb[i] = (255 << 16) | (((90 + r * 140) | 0) << 8) | 30; return; }
    }
    if (m === POWDER && aux[i]) { this.wake(x, y); if (--aux[i] === 0) { let c = 0; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (this.at(x + a, y + b) === POWDER) c++; this.set(i, x, y, FIRE); if (c > 4) this.explode(x, y, Math.min(16, 4 + Math.round(Math.sqrt(c) * 1.1)), 1.2); } return; }
    // Courant : 12 → 9 conduit, 8 → 1 repos, ce qui empêche l'onde de revenir en arrière.
    if ((m === WATER || m === METAL) && aux[i]) { this.wake(x, y); const v = aux[i]--; if (v === 11) this.each(x, y, (j, X, Y, o) => { if ((o === WATER || o === METAL) && !aux[j]) { aux[j] = 12; this.wake(X, Y); } else if (o === POWDER && !aux[j]) { aux[j] = 2; this.wake(X, Y); } else if (o === EMPTY && this.rnd() < 0.02) this.set(j, X, Y, SPARK); else if ((o === WOOD || o === PLANT) && this.rnd() < 0.1) this.set(j, X, Y, FIRE); }); if (m === METAL) return; }
    if (m === ACID) { let used = false; this.each(x, y, (j, X, Y, o) => { if (o !== EMPTY && o !== ACID && o !== WALL && !GAS.has(o) && o !== WATER && o !== SPARK && this.rnd() < (o === METAL ? 0.02 : o === STONE ? 0.05 : 0.1)) { this.set(j, X, Y, this.rnd() < 0.25 ? SMOKE : EMPTY); if (this.rnd() < 0.35) used = true; return true; } if (o !== EMPTY && !GAS.has(o)) this.wake(x, y); }); if (used) { this.set(i, x, y, EMPTY); return; } }
    if (m === PLANT) { this.each(x, y, (j, X, Y, o) => { if (o === WATER) { this.wake(x, y); if (this.rnd() < 0.05) { this.set(j, X, Y, PLANT); return true; } } }); return; }
    if (m === ICE) { this.each(x, y, (j, X, Y, o) => { if (o === WATER) { this.wake(x, y); if (this.rnd() < 0.004) this.set(j, X, Y, ICE); } }); return; }
    if (m === SPARK) { this.wake(x, y); if (!aux[i] || --aux[i] === 0) { this.set(i, x, y, EMPTY); return; } this.move(i, x, y, r < 0.33 ? -1 : r < 0.66 ? 1 : 0, 1); return; }
    if (GAS.has(m)) {
      this.wake(x, y); if (!aux[i] || --aux[i] === 0) { this.set(i, x, y, m === FIRE ? (r < 0.3 ? SMOKE : EMPTY) : m === STEAM ? (r < 0.5 ? WATER : EMPTY) : EMPTY); return; } if (m === FIRE) { const k = aux[i] / 60; this.rgb[i] = (255 << 16) | (((60 + 170 * Math.min(1, k + r * 0.3)) | 0) << 8) | ((90 * k) | 0); if (r < 0.45) return; }
      const s = this.wind > r * 2 ? 1 : -this.wind > r * 2 ? -1 : this.rnd() < 0.5 ? -1 : 1, free = (dx: number, dy: number) => { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= this.w || Y >= this.h) return false; const o = this.mat[Y * this.w + X]; if (o !== EMPTY && !LIQUID.has(o)) return false; this.swap(i, Y * this.w + X, X, Y, x, y); return true; };
      if (y === 0 && m === SMOKE) { this.set(i, x, y, EMPTY); return; } if (r < 0.7 && free(0, -1)) return; if (free(s, -1)) return; free(s, 0); return;
    }
    if (POWDERS.has(m)) { if (this.move(i, x, y, 0, 1)) return; const s = r < 0.5 ? -1 : 1; if (this.move(i, x, y, s, 1)) return; this.move(i, x, y, -s, 1); return; }
    if (LIQUID.has(m)) {
      if (m === LAVA) { this.wake(x, y); const g = (r * 60) | 0; this.rgb[i] = (238 << 16) | ((70 + g) << 8) | 28; if (r < 0.55) return; if (r > 0.997 && this.at(x, y - 1) === EMPTY) this.set(i - this.w, x, y - 1, FIRE); }
      if (this.move(i, x, y, 0, 1)) return; const s = r < 0.5 ? -1 : 1; if (this.move(i, x, y, s, 1) || this.move(i, x, y, -s, 1)) return;
      // Étalement : jusqu'à cinq cases d'un coup, sans traverser d'obstacle.
      const run = m === LAVA ? 1 : 5; for (const d of [s, -s]) { let k = 0; while (k < run && this.canEnter(m, x + d * (k + 1), y)) { k++; if (this.canEnter(m, x + d * k, y + 1)) break; } if (k) { this.swap(i, y * this.w + x + d * k, x + d * k, y, x, y); return; } }
    }
  }
  private flyDebris(): void {
    const L = this.debris; let n = 0; for (const d of L) { d.vy += 0.16; d.vx += this.wind * 0.01; const st = Math.max(1, Math.ceil(Math.max(Math.abs(d.vx), Math.abs(d.vy)))); let live = --d.life > 0;
      for (let k = 0; k < st && live; k++) { const nx = d.x + d.vx / st, ny = d.y + d.vy / st, X = Math.round(nx), Y = Math.round(ny); if (X < 0 || X >= this.w) { d.vx *= -0.5; break; } if (Y >= this.h || (Y >= 0 && SOLID[this.at(X, Y)])) { const side = Y >= 0 && Y < this.h && SOLID[this.at(X, Math.round(d.y))]; if (d.bounce-- > 0 && Math.hypot(d.vx, d.vy) > 0.5) { if (side) d.vx *= -0.5; else { d.vy *= -0.45; d.vx *= 0.7; } break; } const ox = Math.max(0, Math.min(this.w - 1, Math.round(d.x))), oy = Math.max(0, Math.min(this.h - 1, Math.round(d.y))); if (!SOLID[this.at(ox, oy)]) this.put(ox, oy, RUBBLE, d.rgb); live = false; break; } d.x = nx; d.y = ny; }
      if (live) L[n++] = d; } L.length = n;
  }
  /** Rendu RGBA. `glow` éclaircit autour du feu et de la lave. */
  render(out: Uint8ClampedArray, bg?: Uint8ClampedArray | null): void {
    const { mat, rgb, aux } = this; for (let i = 0, p = 0; i < mat.length; i++, p += 4) { const m = mat[i]; if (m === EMPTY) { if (bg) { out[p] = bg[p]; out[p + 1] = bg[p + 1]; out[p + 2] = bg[p + 2]; out[p + 3] = bg[p + 3]; } else out[p] = out[p + 1] = out[p + 2] = out[p + 3] = 0; continue; } let c = rgb[i]; if ((m === WATER || m === METAL) && aux[i] > 8) c = 0xf4f0a0; const a = m === SMOKE ? Math.min(150, aux[i]) : m === STEAM ? Math.min(130, aux[i]) : m === WATER ? 215 : 255; const r = c >> 16, g = (c >> 8) & 255, b = c & 255; if (a < 255 && bg && bg[p + 3]) { const k = a / 255; out[p] = r * k + bg[p] * (1 - k); out[p + 1] = g * k + bg[p + 1] * (1 - k); out[p + 2] = b * k + bg[p + 2] * (1 - k); out[p + 3] = 255; } else { out[p] = r; out[p + 1] = g; out[p + 2] = b; out[p + 3] = a; } }
    for (const d of this.debris) { const x = Math.round(d.x), y = Math.round(d.y); if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue; const p = (y * this.w + x) * 4; out[p] = d.rgb >> 16; out[p + 1] = (d.rgb >> 8) & 255; out[p + 2] = d.rgb & 255; out[p + 3] = 255; }
  }
  count(m: number): number { let n = 0; for (const v of this.mat) if (v === m) n++; return n; }
  /** Pose une image : chaque pixel opaque devient une case qui garde sa couleur. */
  stamp(im: { width: number; height: number; data: ArrayLike<number> }, ox: number, oy: number, m: number | 'auto', scale = 1): number { let n = 0; const W = Math.round(im.width * scale), H = Math.round(im.height * scale); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = (Math.floor(y / scale) * im.width + Math.floor(x / scale)) * 4; if (im.data[p + 3] < 110) continue; const r = im.data[p], g = im.data[p + 1], b = im.data[p + 2]; this.put(ox + x, oy + y, m === 'auto' ? guessMat(r, g, b) : m, (r << 16) | (g << 8) | b); n++; } return n; }
  pack(): SandPack { let s = ''; const L = this.mat; for (let i = 0; i < L.length;) { let k = 1; while (i + k < L.length && L[i + k] === L[i]) k++; s += `${L[i].toString(36)}${k === 1 ? '' : k}|`; i += k; } return { w: this.w, h: this.h, rle: s }; }
}
export interface SandPack { w: number; h: number; rle: string }
export function unpackSand(p: SandPack, seed = 1): SandWorld { const s = new SandWorld(p.w, p.h, seed); let i = 0; for (const q of p.rle.split('|')) { if (!q) continue; const m = parseInt(q[0], 36), n = Number(q.slice(1)) || 1; for (let k = 0; k < n; k++, i++) if (m) s.put(i % p.w, Math.floor(i / p.w), m); } return s; }
/** Matière la plus plausible d'après la teinte. */
export function guessMat(r: number, g: number, b: number): number { const hi = Math.max(r, g, b), lo = Math.min(r, g, b), s = hi ? (hi - lo) / hi : 0; if (s < 0.16) return hi > 215 ? ICE : hi < 46 ? STONE : STONE; if (hi === g && g > r * 1.08) return PLANT; if (hi === b) return hi > 200 && s < 0.35 ? ICE : b > r * 1.35 ? WATER : STONE; if (r > 200 && g > 70 && g < 150 && b < 90 && s > 0.7) return LAVA; if (r > 170 && g > 130 && b < 170) return SAND; return WOOD; }

export interface SandPreset { label: string; build: (s: SandWorld) => void; tick?: (s: SandWorld, f: number) => void }
const floor = (s: SandWorld, m = WALL) => { for (let x = 0; x < s.w; x++) { s.put(x, s.h - 1, m); s.put(x, s.h - 2, m); } };
export const SAND_PRESETS: Record<string, SandPreset> = {
  volcan: { label: 'Volcan et mer', build: (s) => { floor(s); for (let x = 0; x < s.w; x++) { const d = Math.abs(x - s.w * 0.36) / (s.w * 0.3), top = d < 1 ? s.h * (0.3 + d * 0.62) : s.h * 0.92; for (let y = Math.round(top); y < s.h - 2; y++) s.put(x, y, d < 0.1 && y < s.h * 0.75 ? LAVA : STONE); } for (let x = Math.round(s.w * 0.62); x < s.w; x++) for (let y = Math.round(s.h * 0.74); y < s.h - 2; y++) if (s.at(x, y) === EMPTY) s.put(x, y, WATER); }, tick: (s) => s.paint(Math.round(s.w * 0.36), Math.round(s.h * 0.31), 2, LAVA, 0.5) },
  foret: { label: 'Forêt en feu', build: (s) => { floor(s); for (let x = 0; x < s.w; x++) for (let y = Math.round(s.h * 0.88); y < s.h - 2; y++) s.put(x, y, SAND); for (let k = 0; k < Math.max(3, s.w / 34); k++) { const x = Math.round((k + 0.5) * 34), h = Math.round(s.h * (0.3 + s.rnd() * 0.2)), b = Math.round(s.h * 0.88); for (let y = b - h; y < b; y++) for (let i = -1; i <= 1; i++) s.put(x + i, y, WOOD); s.paint(x, b - h, 9, PLANT, 0.85); } s.paint(20, Math.round(s.h * 0.55), 3, FIRE); } },
  barrage: { label: 'Barrage de glace', build: (s) => { floor(s); for (let y = Math.round(s.h * 0.35); y < s.h - 2; y++) { for (let x = 2; x < s.w * 0.4; x++) s.put(x, y, WATER); for (let i = 0; i < 5; i++) s.put(Math.round(s.w * 0.4) + i, y, ICE); } for (let k = 0; k < 4; k++) for (let y = Math.round(s.h * (0.6 + k * 0.08)); y < s.h - 2; y++) for (let i = 0; i < 8; i++) s.put(Math.round(s.w * (0.58 + k * 0.1)) + i, y, k % 2 ? WOOD : STONE); }, tick: (s, f) => { if (f > 20 && f < 120) s.paint(Math.round(s.w * 0.43), Math.round(s.h * 0.6), 2, LAVA, 0.3); } },
  explosion: { label: 'Explosion d’un mur', build: (s) => { floor(s); for (let y = Math.round(s.h * 0.25); y < s.h - 2; y++) for (let x = Math.round(s.w * 0.4); x < s.w * 0.6; x++) s.put(x, y, (Math.floor(y / 6) + Math.floor((x + (Math.floor(y / 6) % 2) * 5) / 10)) % 7 === 0 ? WOOD : STONE); s.paint(Math.round(s.w * 0.5), Math.round(s.h * 0.72), 6, POWDER); }, tick: (s, f) => { if (f === 12) s.explode(Math.round(s.w * 0.5), Math.round(s.h * 0.68), Math.round(s.h * 0.17), 1.6); } },
  orage: { label: 'Circuit sous l’eau', build: (s) => { floor(s, METAL); for (let y = Math.round(s.h * 0.7); y < s.h - 2; y++) for (let x = 0; x < s.w; x++) s.put(x, y, WATER); for (let y = Math.round(s.h * 0.3); y < s.h * 0.75; y++) s.put(Math.round(s.w / 2), y, METAL); s.paint(Math.round(s.w * 0.8), Math.round(s.h * 0.66), 5, WOOD); }, tick: (s, f) => { if (f % 45 === 5) s.paint(Math.round(s.w / 2), Math.round(s.h * 0.27), 2, SPARK); } },
  acide: { label: 'Pluie acide', build: (s) => { floor(s); for (let k = 0; k < 3; k++) for (let y = 0; y < 7; y++) for (let x = Math.round(s.w * (0.1 + k * 0.3)); x < s.w * (0.32 + k * 0.3); x++) s.put(x, Math.round(s.h * (0.45 + k * 0.14)) + y, k === 1 ? METAL : STONE); }, tick: (s, f) => { if (f < 240) for (let k = 0; k < 3; k++) s.put((s.rnd() * s.w) | 0, 0, ACID); } },
};
