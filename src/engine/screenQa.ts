/** Contrôle visuel : vision des couleurs, silhouette et repères de cadrage. */
export type Cvd = 'none' | 'protan' | 'deutan' | 'tritan';
export const CVD_LABEL: Record<Cvd, string> = { none: 'Vision normale', protan: 'Protanopie', deutan: 'Deutéranopie', tritan: 'Tritanopie' };
/** Matrices de Machado, Oliveira et Fernandes (2009), sévérité totale, en lumière linéaire. */
export const CVD_MATRIX: Record<Cvd, number[]> = { none: [1, 0, 0, 0, 1, 0, 0, 0, 1], protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998], deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881], tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039] };
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), srgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export function seeAs(rgb: number[], k: Cvd): number[] { const l = rgb.map((v) => lin(v / 255)), m = CVD_MATRIX[k]; return [0, 1, 2].map((i) => Math.round(255 * srgb(Math.max(0, Math.min(1, m[i * 3] * l[0] + m[i * 3 + 1] * l[1] + m[i * 3 + 2] * l[2]))))); }
/** Couleurs du dessin qui deviennent impossibles à distinguer pour une vision donnée. */
export function confusions(palette: string[], k: Cvd, near = 12, far = 40): [string, string][] { const p = palette.map((h) => { const v = parseInt(h.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; }), q = p.map((c) => seeAs(c, k)), d = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i])), o: [string, string][] = []; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (d(p[i], p[j]) > far && d(q[i], q[j]) < near) o.push([palette[i], palette[j]]); return o; }
export interface Guide { label: string; aspect: number; boxes: { x: number; y: number; w: number; h: number; label: string; hide?: boolean }[] }
/** Zones en fraction du cadre. `hide` : couvert par l'interface de la plateforme. Valeurs indicatives, les applications bougent. */
export const GUIDES: Record<string, Guide> = {
  cinema: { label: 'Cinéma et TV', aspect: 16 / 9, boxes: [{ x: 0.035, y: 0.035, w: 0.93, h: 0.93, label: 'Action 93 %' }, { x: 0.05, y: 0.05, w: 0.9, h: 0.9, label: 'Titres 90 %' }, { x: 0, y: 0.128, w: 1, h: 0.744, label: 'Cadre 2,39:1' }] },
  youtube: { label: 'YouTube', aspect: 16 / 9, boxes: [{ x: 0, y: 0.88, w: 1, h: 0.12, label: 'Barre de lecture', hide: true }, { x: 0.87, y: 0.8, w: 0.12, h: 0.07, label: 'Durée', hide: true }, { x: 0.05, y: 0.05, w: 0.9, h: 0.8, label: 'Zone sûre' }] },
  tiktok: { label: 'TikTok, Reels, Shorts', aspect: 9 / 16, boxes: [{ x: 0, y: 0, w: 1, h: 0.068, label: 'Onglets', hide: true }, { x: 0.87, y: 0.35, w: 0.13, h: 0.43, label: 'Boutons', hide: true }, { x: 0, y: 0.8, w: 1, h: 0.2, label: 'Légende', hide: true }, { x: 0.055, y: 0.08, w: 0.8, h: 0.71, label: 'Zone sûre' }] },
};
export function fitGuide(g: Guide, w: number, h: number) { const s = Math.min(w / g.aspect, h), W = s * g.aspect; return { x: (w - W) / 2, y: (h - s) / 2, w: W, h: s }; }
