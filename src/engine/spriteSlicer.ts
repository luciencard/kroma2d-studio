import { SliceBox } from '../types/studio';
import { removeBgAutoCorners } from './bgRemover';
import {
  autoTrimImageData,
  centerAlignImageData,
  cloneImageData,
  cropImageData,
  getOpaqueBounds,
} from './pixelOps';

export interface AutoDetectOptions {
  alphaThreshold?: number;
  bgAutoDetect?: boolean;
  bgTolerance?: number;
  mergeGap?: number;
  minSize?: number;
}

interface RawBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  pixels: number;
}

function boxesOverlapOrNear(a: RawBox, b: RawBox, gap: number): boolean {
  return !(
    a.maxX + gap < b.minX ||
    b.maxX + gap < a.minX ||
    a.maxY + gap < b.minY ||
    b.maxY + gap < a.minY
  );
}

/** Auto-detect individual sprites using 8-connected components + gap merging + row-major sorting */
export function detectSpritesAuto(
  sourceImg: ImageData,
  opts: AutoDetectOptions = {}
): SliceBox[] {
  const alphaThreshold = opts.alphaThreshold ?? 18;
  const bgAutoDetect = opts.bgAutoDetect ?? true;
  const bgTolerance = opts.bgTolerance ?? 32;
  const mergeGap = opts.mergeGap ?? 4;
  const minSize = opts.minSize ?? 8;

  const work = bgAutoDetect
    ? removeBgAutoCorners(sourceImg, bgTolerance)
    : cloneImageData(sourceImg);

  const { width, height, data } = work;
  const visited = new Uint8Array(width * height);
  const components: RawBox[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const startP = y * width + x;
      if (visited[startP]) continue;
      if (data[startP * 4 + 3] <= alphaThreshold) continue;

      let minX = x;
      let minY = y;
      let maxX = x;
      let maxY = y;
      let pixels = 0;

      const stack: number[] = [x, y];
      visited[startP] = 1;

      while (stack.length > 0) {
        const cy = stack.pop()!;
        const cx = stack.pop()!;
        pixels++;
        if (cx < minX) minX = cx;
        if (cy < minY) minY = cy;
        if (cx > maxX) maxX = cx;
        if (cy > maxY) maxY = cy;

        // 8-connectivity
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= width) continue;
            const np = ny * width + nx;
            if (!visited[np] && data[np * 4 + 3] > alphaThreshold) {
              visited[np] = 1;
              stack.push(nx, ny);
            }
          }
        }
      }

      if (pixels >= 3) {
        components.push({ minX, minY, maxX, maxY, pixels });
      }
    }
  }

  // Iteratively merge nearby bounding boxes (keeps slash arcs, sparks, dust attached to character)
  let merged = [...components];
  let didMerge = true;
  while (didMerge) {
    didMerge = false;
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        if (boxesOverlapOrNear(merged[i], merged[j], mergeGap)) {
          merged[i] = {
            minX: Math.min(merged[i].minX, merged[j].minX),
            minY: Math.min(merged[i].minY, merged[j].minY),
            maxX: Math.max(merged[i].maxX, merged[j].maxX),
            maxY: Math.max(merged[i].maxY, merged[j].maxY),
            pixels: merged[i].pixels + merged[j].pixels,
          };
          merged.splice(j, 1);
          didMerge = true;
          j--;
        }
      }
    }
  }

  // Filter out tiny noise speckles
  merged = merged.filter(
    (b) => b.maxX - b.minX + 1 >= minSize && b.maxY - b.minY + 1 >= minSize
  );

  // Sort into visual rows by vertical overlap / center Y
  merged.sort((a, b) => a.minY - b.minY);
  const rows: RawBox[][] = [];
  for (const box of merged) {
    const midY = (box.minY + box.maxY) / 2;
    const targetRow = rows.find((row) => {
      const rMinY = Math.min(...row.map((r) => r.minY));
      const rMaxY = Math.max(...row.map((r) => r.maxY));
      const rMidY = (rMinY + rMaxY) / 2;
      const boxH = box.maxY - box.minY + 1;
      const rH = rMaxY - rMinY + 1;
      return Math.abs(midY - rMidY) < Math.min(boxH, rH) * 0.65;
    });
    if (targetRow) targetRow.push(box);
    else rows.push([box]);
  }

  const results: SliceBox[] = [];
  let counter = 1;
  rows.forEach((row, rIdx) => {
    row.sort((a, b) => a.minX - b.minX);
    row.forEach((b) => {
      results.push({
        id: `slice-${counter}`,
        x: b.minX,
        y: b.minY,
        w: b.maxX - b.minX + 1,
        h: b.maxY - b.minY + 1,
        name: `sprite_${String(counter).padStart(2, '0')}`,
        enabled: true,
        row: rIdx + 1,
      });
      counter++;
    });
  });

  return results;
}

export interface GridSliceOptions {
  mode: 'count' | 'size';
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  offsetX: number;
  offsetY: number;
  spacingX: number;
  spacingY: number;
  skipEmpty: boolean;
  bgAutoDetect?: boolean;
  bgTolerance?: number;
}

export function sliceSpritesGrid(img: ImageData, opts: GridSliceOptions): SliceBox[] {
  const work = opts.bgAutoDetect
    ? removeBgAutoCorners(img, opts.bgTolerance ?? 32)
    : img;

  const cw =
    opts.mode === 'count'
      ? Math.max(1, Math.floor((img.width - opts.offsetX - opts.spacingX * Math.max(0, opts.cols - 1)) / Math.max(1, opts.cols)))
      : Math.max(1, opts.cellW);
  const ch =
    opts.mode === 'count'
      ? Math.max(1, Math.floor((img.height - opts.offsetY - opts.spacingY * Math.max(0, opts.rows - 1)) / Math.max(1, opts.rows)))
      : Math.max(1, opts.cellH);

  const cols =
    opts.mode === 'count'
      ? Math.max(1, opts.cols)
      : Math.max(1, Math.floor((img.width - opts.offsetX + opts.spacingX) / (cw + opts.spacingX)));
  const rows =
    opts.mode === 'count'
      ? Math.max(1, opts.rows)
      : Math.max(1, Math.floor((img.height - opts.offsetY + opts.spacingY) / (ch + opts.spacingY)));

  const boxes: SliceBox[] = [];
  let counter = 1;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = opts.offsetX + c * (cw + opts.spacingX);
      const y = opts.offsetY + r * (ch + opts.spacingY);
      if (x >= img.width || y >= img.height) continue;
      const w = Math.min(cw, img.width - x);
      const h = Math.min(ch, img.height - y);
      if (opts.skipEmpty) {
        const sub = cropImageData(work, x, y, w, h);
        if (!getOpaqueBounds(sub, 15)) continue;
      }
      boxes.push({
        id: `grid-${counter}`,
        x,
        y,
        w,
        h,
        name: `sprite_${String(counter).padStart(2, '0')}`,
        enabled: true,
        row: r + 1,
      });
      counter++;
    }
  }
  return boxes;
}

export interface ExtractOptions {
  removeBg?: boolean;
  bgTolerance?: number;
  trimEach?: boolean;
  normalizeSize?: boolean;
  targetW?: number;
  targetH?: number;
  anchor?: 'center' | 'bottom-center';
}

export interface ExtractedSprite {
  name: string;
  imageData: ImageData;
  box: SliceBox;
}

export function extractSlicedSprites(
  sourceImg: ImageData,
  boxes: SliceBox[],
  opts: ExtractOptions = {}
): ExtractedSprite[] {
  const active = boxes.filter((b) => b.enabled);
  if (active.length === 0) return [];

  const prepared = opts.removeBg
    ? removeBgAutoCorners(sourceImg, opts.bgTolerance ?? 32)
    : sourceImg;

  const rawSprites = active.map((box) => {
    let sub = cropImageData(prepared, box.x, box.y, box.w, box.h);
    if (opts.trimEach) {
      sub = autoTrimImageData(sub, 12);
    }
    return { name: box.name, imageData: sub, box };
  });

  if (!opts.normalizeSize) return rawSprites;

  const maxW = opts.targetW || Math.max(...rawSprites.map((s) => s.imageData.width), 1);
  const maxH = opts.targetH || Math.max(...rawSprites.map((s) => s.imageData.height), 1);
  const anchor = opts.anchor || 'bottom-center';

  return rawSprites.map((s) => ({
    ...s,
    imageData: centerAlignImageData(s.imageData, maxW, maxH, anchor),
  }));
}
