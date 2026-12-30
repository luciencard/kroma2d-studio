/** Typographie cinétique : chaque lettre ou mot reçoit sa transformation à l'instant t. */
import { clamp, rng } from './img';
export type KineticStyle = 'typewriter' | 'bounce' | 'wave' | 'glitch' | 'fade' | 'path' | 'zoom';
export interface KineticText { text: string; style: KineticStyle; unit: 'letter' | 'word'; stagger: number; duration: number; amplitude: number; hold: number; path: [number, number, number, number, number, number, number, number] } // Bézier en fraction du cadre
export const KINETIC_LABELS: Record<KineticStyle, string> = { typewriter: 'Machine à écrire', bounce: 'Rebond', wave: 'Vague', glitch: 'Glitch', fade: 'Fondu montant', path: 'Suivi de courbe', zoom: 'Zoom' };
export const defaultKinetic = (): KineticText => ({ text: 'KROMA2D', style: 'bounce', unit: 'letter', stagger: 0.06, duration: 0.6, amplitude: 1, hold: 1.5, path: [0.08, 0.7, 0.3, 0.1, 0.7, 0.9, 0.92, 0.35] });
export interface Glyph { char: string; dx: number; dy: number; rot: number; scale: number; alpha: number; split: number }
export const kineticUnits = (k: KineticText) => (k.unit === 'letter' ? [...k.text] : k.text.split(/(\s+)/).filter(Boolean));
export const kineticLength = (k: KineticText) => (kineticUnits(k).length - 1) * k.stagger + k.duration + k.hold;
const outBounce = (t: number): number => { const n = 7.5625, d = 2.75; return t < 1 / d ? n * t * t : t < 2 / d ? n * (t -= 1.5 / d) * t + 0.75 : t < 2.5 / d ? n * (t -= 2.25 / d) * t + 0.9375 : n * (t -= 2.625 / d) * t + 0.984375; };
/** Transformations en unités de corps de texte (1 = hauteur de police). */
export function kineticAt(k: KineticText, t: number, seed = 1): Glyph[] {
  return kineticUnits(k).map((char, i) => {
    const u = clamp((t - i * k.stagger) / Math.max(0.01, k.duration), 0, 1), on = t >= i * k.stagger, g: Glyph = { char, dx: 0, dy: 0, rot: 0, scale: 1, alpha: 1, split: 0 }, e = 1 - (1 - u) ** 3, A = k.amplitude;
    switch (k.style) { case 'typewriter': g.alpha = on ? 1 : 0; break; case 'bounce': g.dy = -(1 - outBounce(u)) * 1.6 * A; g.alpha = on ? Math.min(1, u * 5) : 0; break; case 'fade': g.dy = (1 - e) * 0.7 * A; g.alpha = e; break; case 'zoom': g.scale = 1 + (1 - e) * 2.2 * A; g.alpha = e; break; case 'path': g.alpha = on ? 1 : 0; break;
      case 'wave': g.dy = Math.sin(t * 5 - i * 0.55) * 0.22 * A; g.rot = Math.cos(t * 5 - i * 0.55) * 0.08 * A; g.alpha = Math.min(1, u * 3); break;
      case 'glitch': { const r = rng(seed * 977 + i * 131 + Math.floor(t * 18) * 7919), q = u < 1 || r() < 0.06 ? (1 - u * 0.85) * A : 0; g.dx = (r() - 0.5) * 0.9 * q; g.dy = (r() - 0.5) * 0.35 * q; g.split = q * 0.14; g.alpha = on ? 1 : 0; if (u < 0.7 && on && /\S/.test(char)) g.char = [...char].map((c) => (r() < 0.5 ? '#%&@$/\\<>*+=?'[Math.floor(r() * 13)] : c)).join(''); break; } } return g; });
}
export function drawKinetic(c: CanvasRenderingContext2D, k: KineticText, t: number, o: { x: number; y: number; size: number; color: string; font: string; outline?: string }) {
  const gs = kineticAt(k, t), us = kineticUnits(k); c.save(); c.font = `700 ${o.size}px ${o.font}`; c.textBaseline = 'middle'; c.textAlign = 'center'; c.lineJoin = 'round'; const ws = us.map((u) => c.measureText(u).width), W = ws.reduce((a, b) => a + b, 0); let x = -W / 2; const [X, Y] = [c.canvas.width, c.canvas.height], p = k.path, B = (a: number, b: number, d: number, e: number, q: number) => { const r = 1 - q; return r * r * r * a + 3 * r * r * q * b + 3 * r * q * q * d + q * q * q * e; };
  gs.forEach((g, i) => { const cx = x + ws[i] / 2; x += ws[i]; if (g.alpha <= 0.003) return; c.save(); if (k.style === 'path') { const f = clamp(0.5 + cx / (X * 0.9) - (1 - clamp(t / Math.max(0.1, k.duration + us.length * k.stagger), 0, 1)) * 0.9, 0, 1), at = (q: number) => [B(p[0], p[2], p[4], p[6], q) * X, B(p[1], p[3], p[5], p[7], q) * Y], a = at(f), b = at(Math.min(1, f + 0.01)), z = at(Math.max(0, f - 0.01)); c.translate(a[0], a[1]); c.rotate(Math.atan2(b[1] - z[1], b[0] - z[0])); if (f <= 0) g.alpha = 0; } else c.translate(o.x + cx + g.dx * o.size, o.y + g.dy * o.size); c.rotate(g.rot); c.scale(g.scale, g.scale); c.globalAlpha *= g.alpha;
    if (g.split > 0.004) { const d = g.split * o.size; c.globalCompositeOperation = 'lighter'; c.fillStyle = '#ff2d55'; c.fillText(g.char, -d, 0); c.fillStyle = '#19d3f0'; c.fillText(g.char, d, 0); c.globalCompositeOperation = 'source-over'; } if (o.outline) { c.strokeStyle = o.outline; c.lineWidth = o.size * 0.14; c.strokeText(g.char, 0, 0); } c.fillStyle = o.color; c.fillText(g.char, 0, 0); c.restore(); }); c.restore();
}
