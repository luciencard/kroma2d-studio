/** Texture 9-slice minimale d'un élément : coins à l'échelle 2, centre réduit au strict nécessaire. */
import type { UiNode } from './uiDesigner';
export function bakeUiPart(n: UiNode, im: (CanvasImageSource & { width: number; height: number }) | null): { sheet: HTMLCanvasElement; slice: [number, number, number, number] } {
  const c = document.createElement('canvas'), g = c.getContext('2d')!; if (im) { c.width = im.width; c.height = im.height; g.drawImage(im, 0, 0); return { sheet: c, slice: [...n.style.slice] }; }
  const k = 2, e = Math.ceil(Math.max(n.style.radius, n.style.line)) + 1, s = (e * 2 + 2) * k; c.width = c.height = s; g.scale(k, k); const w = s / k, l = n.style.line, box = (i: number) => { g.beginPath(); g.roundRect(i, i, w - i * 2, w - i * 2, Math.max(0, n.style.radius - i)); }; g.globalAlpha = n.style.opacity; if (n.style.fill) { box(0); g.fillStyle = n.style.fill; g.fill(); } if (n.style.stroke && l) { box(l / 2); g.strokeStyle = n.style.stroke; g.lineWidth = l; g.stroke(); } return { sheet: c, slice: [e * k, e * k, e * k, e * k] };
}
