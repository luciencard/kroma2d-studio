/** Enregistreur d'étapes : ne garde que les différences entre deux états, avec un repère complet toutes les 40 étapes. */
import { mkImg } from './img';
import { applyDelta, deltaBytes, diffImages, ImageDelta, sameImage } from './tiled';
interface Step { at: number; w: number; h: number; key: boolean; d: ImageDelta }
export class TimelapseRecorder {
  steps: Step[] = []; private last: ImageData | null = null; private since = 0;
  push(im: ImageData, at = Date.now()): boolean { const same = this.last && this.last.width === im.width && this.last.height === im.height; if (same && sameImage(this.last!, im)) return false; const key = !same || this.since >= 40, copy = mkImg(im.width, im.height, im.data); this.steps.push({ at, w: im.width, h: im.height, key, d: diffImages(key ? mkImg(im.width, im.height) : this.last!, copy) }); this.since = key ? 1 : this.since + 1; this.last = copy; return true; }
  get count() { return this.steps.length; } get bytes() { return this.steps.reduce((a, s) => a + deltaBytes(s.d), 0); }
  clear() { this.steps = []; this.last = null; this.since = 0; }
  /** Lecteur : rapide vers l'avant, repart du repère précédent sinon. */
  reader() { let i = -1, im: ImageData | null = null; return (n: number): ImageData => { n = Math.max(0, Math.min(this.steps.length - 1, n)); if (i > n || i < 0) { i = n; while (!this.steps[i].key) i--; im = applyDelta(mkImg(this.steps[i].w, this.steps[i].h), this.steps[i].d); } while (i < n) { const s = this.steps[++i]; im = applyDelta(s.key ? mkImg(s.w, s.h) : im!, s.d); } return im!; }; }
}
/** Répartit les étapes sur la durée voulue ; la dernière reste affichée (10 % de la durée, 2 s au plus). */
export function timelapsePlan(steps: number, seconds: number, fps: number): number[] { const n = Math.round(seconds * fps), hold = Math.min(Math.round(2 * fps), Math.round(n * 0.1)), run = Math.max(1, n - hold); return Array.from({ length: n }, (_, i) => (steps ? Math.min(steps - 1, Math.floor((i / run) * steps)) : 0)); }
export interface Watermark { text: string; corner: 'tl' | 'tr' | 'bl' | 'br'; opacity: number; size: number; color: string }
export function drawWatermark(c: CanvasRenderingContext2D, w: number, h: number, m: Watermark) { if (!m.text.trim()) return; const s = Math.max(8, h * m.size), p = s * 0.8, r = m.corner[1] === 'r', b = m.corner[0] === 'b'; c.save(); c.globalAlpha = m.opacity; c.font = `600 ${s}px system-ui, sans-serif`; c.textAlign = r ? 'right' : 'left'; c.textBaseline = b ? 'alphabetic' : 'top'; c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = s * 0.25; c.fillStyle = m.color; c.fillText(m.text, r ? w - p : p, b ? h - p : p); c.restore(); }
