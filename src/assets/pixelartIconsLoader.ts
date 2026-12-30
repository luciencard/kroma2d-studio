import {
  BundledPixelIcon,
  PIXELART_ICONS,
  PIXELART_ICONS_LICENSE,
} from './generatedPixelartIcons';

export type { BundledPixelIcon };
export { PIXELART_ICONS, PIXELART_ICONS_LICENSE };

export const PIXEL_ICON_CATEGORIES = [
  'Tout',
  'UI',
  'Navigation',
  'Média',
  'Jeu & Combat',
  'Objets & Monde',
  'Divers',
];

export function buildIconSvgString(
  icon: BundledPixelIcon,
  size = 24,
  color = '#22d3ee'
): string {
  const coloredBody = icon.body.replace(/currentColor/g, color);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icon.viewBox}" width="${size}" height="${size}" fill="${color}" shape-rendering="crispEdges">${coloredBody}</svg>`;
}

export function rasterizeIconToImageData(
  icon: BundledPixelIcon,
  size = 24,
  color = '#22d3ee'
): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const svg = buildIconSvgString(icon, size, color);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(im, 0, 0, size, size);
      const id = ctx.getImageData(0, 0, size, size);
      // Clean semi-transparent anti-aliasing for crisp pixel art look
      for (let i = 0; i < id.data.length; i += 4) {
        if (id.data[i + 3] > 90) id.data[i + 3] = 255;
        else id.data[i + 3] = 0;
      }
      resolve(id);
    };
    im.onerror = (err) => reject(err);
    im.src = dataUrl;
  });
}
