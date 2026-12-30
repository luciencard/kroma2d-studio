import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brush,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Crop,
  FlipHorizontal,
  FlipVertical,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import { PALETTES } from '../assets/palettes';
import { celKey, useStudioStore } from '../store/useStudioStore';
import { registerViewportCapture, useV5Store } from '../store/useV5Store';
import { sharedCollabClient } from '../engine/collab';
import { applyLayerEffects } from '../engine/filters';
import {
  cloneImageData,
  compositeLayers,
  createBlankImageData,
  drawBrushStamp,
  drawDitheredGradient,
  drawEllipsePixels,
  drawLinePixels,
  drawRectPixels,
  extractSelectedPixels,
  filterPixelPerfect,
  floodFill,
  hexToRgba,
  imageDataToDataURL,
  lassoMask,
  magicWandMask,
  rectSelectionMask,
  rgbaToHex,
  stampCustomBrush,
  stampFloatingPixels,
  translateImageData,
  translateSelectionMask,
} from '../engine/pixelOps';
import { Point2D, SelectionMask } from '../types/studio';
import { CanvasOverlays } from './CanvasOverlays';
import { QaOverlay, useQaFilter } from './omega/QaOverlay';
import { AidedStroke, aidedStroke, copiesOf, GuideOverlay, StabIndicator } from './apex/DrawAids';

export const CanvasViewport: React.FC = () => {
  const s = useStudioStore(), qaFilter = useQaFilter();
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const [mosaicUrl, setMosaicUrl] = useState('');
  const [hoverPixel, setHoverPixel] = useState<Point2D | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [previewPos, setPreviewPos] = useState({ x: 16, y: 16 });
  const [previewDrag, setPreviewDrag] = useState<{ sx: number; sy: number; ox: number; oy: number } | null>(null);

  const aidRef = useRef<AidedStroke | null>(null);
  const isDrawingRef = useRef(false);
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, px: 0, py: 0 });
  const dragStartPxRef = useRef<Point2D | null>(null);
  const strokePointsRef = useRef<Point2D[]>([]);
  const previewCelRef = useRef<ImageData | null>(null);
  const moveStartCelRef = useRef<ImageData | null>(null);
  const moveExtractedRef = useRef<{ extracted: ImageData; remainder: ImageData; origSel: SelectionMask } | null>(null);
  const shadeVisitedRef = useRef<Set<number>>(new Set());
  const buttonRef = useRef(0);

  useEffect(() => {
    if (!s.previewFloating) return;
    if (s.frames.length <= 1) { setPreviewIdx(0); return; }
    const timer = window.setInterval(() => setPreviewIdx((p) => (p + 1) % s.frames.length), Math.max(40, Math.round(1000 / Math.max(1, s.fps))));
    return () => window.clearInterval(timer);
  }, [s.previewFloating, s.frames.length, s.fps]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) setSpaceDown(true);
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') setSpaceDown(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  const renderCanvas = useCallback((overrideImg?: ImageData | null, isMaskOverride = false) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return;
    const state = useStudioStore.getState();
    const { width, height, layers, frames, activeFrameIndex, activeLayerId, onionSkin, cels, masks, editingMaskLayerId } = state;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, width, height);

    const drawTintedFrame = (frameIdx: number, tintHex: string, alpha: number) => {
      const f = frames[frameIdx];
      if (!f) return;
      const comp = compositeLayers(layers, (lid) => cels[celKey(f.id, lid)], width, height, (lid) => masks[lid], (im, l) => applyLayerEffects(im, l.effects));
      const tr = parseInt(tintHex.slice(1, 3), 16), tg = parseInt(tintHex.slice(3, 5), 16), tb = parseInt(tintHex.slice(5, 7), 16);
      for (let i = 0; i < comp.data.length; i += 4) {
        if (comp.data[i + 3] > 0) {
          comp.data[i] = tr; comp.data[i + 1] = tg; comp.data[i + 2] = tb;
          comp.data[i + 3] = Math.round(comp.data[i + 3] * alpha);
        }
      }
      const tmp = document.createElement('canvas');
      tmp.width = width; tmp.height = height;
      tmp.getContext('2d')!.putImageData(comp, 0, 0);
      ctx.drawImage(tmp, 0, 0);
    };

    if (onionSkin.enabled && !state.isPlaying) {
      for (let i = onionSkin.prevFrames; i >= 1; i--) if (activeFrameIndex - i >= 0) drawTintedFrame(activeFrameIndex - i, onionSkin.prevColor, onionSkin.opacity / i);
      for (let i = 1; i <= onionSkin.nextFrames; i++) if (activeFrameIndex + i < frames.length) drawTintedFrame(activeFrameIndex + i, onionSkin.nextColor, onionSkin.opacity / i);
    }

    const activeFrame = frames[activeFrameIndex];
    if (!activeFrame) return;
    const comp = compositeLayers(
      layers,
      (lid) => (!isMaskOverride && overrideImg && lid === activeLayerId ? overrideImg : cels[celKey(activeFrame.id, lid)]),
      width,
      height,
      (lid) => (isMaskOverride && overrideImg && lid === editingMaskLayerId ? overrideImg : masks[lid]),
      (im, l) => applyLayerEffects(im, l.effects)
    );
    const tmp = document.createElement('canvas');
    tmp.width = width; tmp.height = height;
    tmp.getContext('2d')!.putImageData(comp, 0, 0);
    ctx.drawImage(tmp, 0, 0);
    if (state.mosaicView) setMosaicUrl(canvas.toDataURL('image/png'));
  }, []);

  useEffect(() => {
    renderCanvas(null, false);
  }, [s.canvasVersion, s.activeFrameIndex, s.onionSkin, s.width, s.height, s.layers, s.isPlaying, s.masks, s.mosaicView, renderCanvas]);

  useEffect(() => {
    return registerViewportCapture('canvas', () => displayCanvasRef.current?.toDataURL('image/png') || null);
  }, []);

  const collabPeers = useV5Store((st) => st.collab.peers);

  const getPixelCoords = (e: React.PointerEvent<HTMLDivElement>): Point2D => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.floor(((e.clientX - rect.left) / rect.width) * s.width),
      y: Math.floor(((e.clientY - rect.top) / rect.height) * s.height),
    };
  };

  /** Même position, sans arrondi : les guides et le stabilisateur travaillent entre les pixels. */
  const getExactCoords = (e: { clientX: number; clientY: number }): Point2D => {
    const r = displayCanvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * s.width, y: ((e.clientY - r.top) / r.height) * s.height };
  };
  /** Copies d'un pixel dans le mandala (une seule copie sans mandala). */
  const spread = (p: Point2D): Point2D[] => copiesOf({ x: p.x + 0.5, y: p.y + 0.5 }, s.width, s.height).map((q) => ({ x: Math.floor(q.x + 1e-6), y: Math.floor(q.y + 1e-6) }));
  const stampAll = (work: ImageData, p: Point2D, rgba: Parameters<typeof drawBrushStamp>[3], opts: Parameters<typeof drawBrushStamp>[4]) => spread(p).forEach((q) => drawBrushStamp(work, q.x, q.y, rgba, opts));
  const lineAll = (work: ImageData, a: Point2D, b: Point2D, rgba: Parameters<typeof drawLinePixels>[5], opts: Parameters<typeof drawLinePixels>[6]) => { const B = spread(b); spread(a).forEach((q, i) => drawLinePixels(work, q.x, q.y, B[i].x, B[i].y, rgba, opts)); };

  const activePalette = PALETTES.find((p) => p.id === s.activePaletteId) || PALETTES[0];

  const getStampOpts = (isMaskMode: boolean) => {
    const layer = s.layers.find((l) => l.id === s.activeLayerId);
    return {
      size: s.brushSize,
      shape: s.brushShape,
      alphaLock: !isMaskMode && (layer?.alphaLock ?? false),
      selection: s.selection,
      eraser: s.activeTool === 'eraser',
      dither: s.activeTool === 'dither' ? s.ditherPattern : null,
      shade: s.activeTool === 'shade' ? s.shadeMode : null,
      shadeInkMode: s.shadeInkMode,
      paletteColors: activePalette.colors,
      symmetry: s.symmetry,
      tileWrap: s.tileWrap || s.mosaicView,
      visitedShade: shadeVisitedRef.current,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 1 || spaceDown) {
      isPanningRef.current = true;
      panStartRef.current = { x: e.clientX, y: e.clientY, px: s.panX, py: s.panY };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const activeLayer = s.layers.find((l) => l.id === s.activeLayerId);
    if (!activeLayer || activeLayer.isGroup || activeLayer.locked) {
      s.addToast('Calque verrouillé ou groupe sélectionné', 'warning');
      return;
    }

    const isMaskMode = Boolean(s.editingMaskLayerId);
    const pt = getPixelCoords(e);
    buttonRef.current = e.button;
    const isRight = e.button === 2;
    const colorHex = isMaskMode
      ? isRight || s.activeTool === 'eraser' ? '#000000' : '#ffffff'
      : isRight ? s.secondaryColor : s.primaryColor;
    const rgba = hexToRgba(colorHex, 255);

    if (s.activeTool === 'eyedropper' && !isMaskMode) {
      const comp = s.getCompositeFrame(s.activeFrameIndex);
      if (pt.x >= 0 && pt.y >= 0 && pt.x < comp.width && pt.y < comp.height) {
        const i = (pt.y * comp.width + pt.x) * 4;
        if (comp.data[i + 3] > 0) {
          const hex = rgbaToHex(comp.data[i], comp.data[i + 1], comp.data[i + 2]);
          if (isRight) s.setSecondaryColor(hex); else s.setPrimaryColor(hex);
        }
      }
      return;
    }

    if (s.activeTool === 'magicWand') {
      s.setSelection(magicWandMask(s.getCompositeFrame(s.activeFrameIndex), pt.x, pt.y, s.tolerance, s.contiguous));
      return;
    }

    if (s.activeTool === 'bucket') {
      const base = isMaskMode
        ? s.getActiveMask() || createBlankImageData(s.width, s.height, { r: 255, g: 255, b: 255, a: 255 })
        : s.getActiveCel() || createBlankImageData(s.width, s.height);
      const copy = cloneImageData(base);
      floodFill(copy, pt.x, pt.y, rgba, s.tolerance, s.contiguous, s.selection);
      if (isMaskMode) s.commitActiveMask(copy, 'Remplissage masque'); else s.commitActiveCel(copy, 'Remplissage');
      return;
    }

    if (s.activeTool === 'tileStamp' && !isMaskMode) {
      const stamp = s.tileStampImage || s.customBrush;
      if (!stamp) {
        s.addToast('Capturez un pinceau/tuile (ou sélectionnez un asset MIT)', 'warning');
        return;
      }
      const grid = s.tileGridSize > 0 ? s.tileGridSize : stamp.width;
      const sx = Math.floor(pt.x / grid) * grid;
      const sy = Math.floor(pt.y / grid) * grid;
      const base = s.getActiveCel() || createBlankImageData(s.width, s.height);
      const copy = stampFloatingPixels(base, stamp, sx, sy);
      s.commitActiveCel(copy, 'Placement tuile');
      return;
    }

    isDrawingRef.current = true;
    dragStartPxRef.current = pt;
    strokePointsRef.current = [pt];
    shadeVisitedRef.current = new Set();

    const base = isMaskMode
      ? s.getActiveMask() || createBlankImageData(s.width, s.height, { r: 255, g: 255, b: 255, a: 255 })
      : s.getActiveCel() || createBlankImageData(s.width, s.height);
    const work = cloneImageData(base);
    previewCelRef.current = work;
    moveStartCelRef.current = cloneImageData(base);
    moveExtractedRef.current = s.activeTool === 'move' && !isMaskMode && s.selection
      ? { ...extractSelectedPixels(base, s.selection), origSel: s.selection }
      : null;

    e.currentTarget.setPointerCapture(e.pointerId);
    aidRef.current = ['pencil', 'eraser', 'dither', 'shade', 'customBrush', 'line'].includes(s.activeTool) ? aidedStroke(getExactCoords(e), s.width, s.height, 1 / s.zoom) : null;

    if (s.activeTool === 'customBrush' && s.customBrush) {
      for (const q of spread(pt)) stampCustomBrush(work, q.x, q.y, s.customBrush, {
        tintColor: s.customBrushTint ? rgba : null,
        alphaLock: activeLayer.alphaLock,
        selection: s.selection,
        symmetry: s.symmetry,
        tileWrap: s.tileWrap || s.mosaicView,
      });
      renderCanvas(work, isMaskMode);
    } else if (['pencil', 'eraser', 'dither', 'shade'].includes(s.activeTool)) {
      stampAll(work, pt, rgba, { ...getStampOpts(isMaskMode), eraser: !isMaskMode && s.activeTool === 'eraser' });
      renderCanvas(work, isMaskMode);
    }
  };

  /** Prolonge le trait en cours avec les points fournis par le stabilisateur. */
  const extendStroke = (list: Point2D[], rgba: Parameters<typeof drawBrushStamp>[3], isMaskMode: boolean) => {
    const pts = strokePointsRef.current, opts = { ...getStampOpts(isMaskMode), eraser: !isMaskMode && s.activeTool === 'eraser' };
    let changed = false;
    for (const f of list) {
      const p = { x: Math.floor(f.x), y: Math.floor(f.y) }, last = pts[pts.length - 1];
      if (last.x === p.x && last.y === p.y) continue;
      pts.push(p); changed = true;
      if (s.activeTool === 'customBrush') { for (const q of spread(p)) stampCustomBrush(previewCelRef.current!, q.x, q.y, s.customBrush!, { tintColor: s.customBrushTint ? rgba : null, selection: s.selection, symmetry: s.symmetry, tileWrap: s.tileWrap || s.mosaicView }); }
      else lineAll(previewCelRef.current!, last, p, rgba, opts);
    }
    if (!changed) return;
    if (s.activeTool === 'pencil' && s.pixelPerfect && s.brushSize === 1 && !s.tileWrap && !s.mosaicView) {
      const clean = filterPixelPerfect(pts), rebuilt = cloneImageData(moveStartCelRef.current!);
      clean.forEach((q, i) => (i ? lineAll(rebuilt, clean[i - 1], q, rgba, opts) : stampAll(rebuilt, q, rgba, opts)));
      previewCelRef.current = rebuilt;
    }
    renderCanvas(previewCelRef.current!, isMaskMode);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getPixelCoords(e);
    setHoverPixel(pt);
    if (useV5Store.getState().collab.running) {
      sharedCollabClient.sendCursor(pt.x, pt.y, s.activeLayerId);
    }

    if (isPanningRef.current) {
      s.setPan(panStartRef.current.px + (e.clientX - panStartRef.current.x), panStartRef.current.py + (e.clientY - panStartRef.current.y));
      return;
    }
    if (!isDrawingRef.current || !previewCelRef.current || !dragStartPxRef.current) return;

    const isMaskMode = Boolean(s.editingMaskLayerId);
    const isRight = buttonRef.current === 2;
    const colorHex = isMaskMode
      ? isRight || s.activeTool === 'eraser' ? '#000000' : '#ffffff'
      : isRight ? s.secondaryColor : s.primaryColor;
    const rgba = hexToRgba(colorHex, 255);
    const rgbaSec = hexToRgba(isRight ? s.primaryColor : s.secondaryColor, 255);
    const start = dragStartPxRef.current;

    if ((s.activeTool === 'customBrush' && s.customBrush) || ['pencil', 'eraser', 'dither', 'shade'].includes(s.activeTool)) {
      extendStroke(aidRef.current ? aidRef.current.push(getExactCoords(e)) : [pt], rgba, isMaskMode);
      return;
    }

    if (s.activeTool === 'gradient' && moveStartCelRef.current) {
      const rebuilt = cloneImageData(moveStartCelRef.current);
      const activeLayer = s.layers.find((l) => l.id === s.activeLayerId);
      drawDitheredGradient(rebuilt, start.x, start.y, pt.x, pt.y, rgba, rgbaSec, s.ditherPattern, s.selection, !isMaskMode && Boolean(activeLayer?.alphaLock));
      previewCelRef.current = rebuilt;
      renderCanvas(rebuilt, isMaskMode);
      return;
    }

    if (s.activeTool === 'move' && moveStartCelRef.current) {
      const dx = pt.x - start.x, dy = pt.y - start.y;
      if (moveExtractedRef.current) {
        const stamped = stampFloatingPixels(moveExtractedRef.current.remainder, moveExtractedRef.current.extracted, dx, dy);
        previewCelRef.current = stamped;
        renderCanvas(stamped, isMaskMode);
        s.setSelection(translateSelectionMask(moveExtractedRef.current.origSel, dx, dy));
      } else {
        const shifted = translateImageData(moveStartCelRef.current, dx, dy, s.tileWrap || s.mosaicView);
        previewCelRef.current = shifted;
        renderCanvas(shifted, isMaskMode);
      }
      return;
    }

    if (s.activeTool === 'selectRect') {
      s.setSelection(rectSelectionMask(start.x, start.y, pt.x, pt.y, s.width, s.height));
      return;
    }
    if (s.activeTool === 'selectLasso') { strokePointsRef.current.push(pt); return; }

    if (['line', 'rect', 'filledRect', 'ellipse', 'filledEllipse'].includes(s.activeTool) && moveStartCelRef.current) {
      const rebuilt = cloneImageData(moveStartCelRef.current);
      const opts = { ...getStampOpts(isMaskMode), eraser: false };
      if (s.activeTool === 'line') { const q = aidRef.current ? aidRef.current.snap(getExactCoords(e)) : pt; lineAll(rebuilt, start, { x: Math.floor(q.x), y: Math.floor(q.y) }, rgba, opts); }
      else if (s.activeTool === 'rect') drawRectPixels(rebuilt, start.x, start.y, pt.x, pt.y, rgba, false, opts);
      else if (s.activeTool === 'filledRect') drawRectPixels(rebuilt, start.x, start.y, pt.x, pt.y, rgba, true, opts);
      else if (s.activeTool === 'ellipse') drawEllipsePixels(rebuilt, start.x, start.y, pt.x, pt.y, rgba, false, opts);
      else if (s.activeTool === 'filledEllipse') drawEllipsePixels(rebuilt, start.x, start.y, pt.x, pt.y, rgba, true, opts);
      previewCelRef.current = rebuilt;
      renderCanvas(rebuilt, isMaskMode);
    }
  };

  const handlePointerUp = () => {
    if (isPanningRef.current) { isPanningRef.current = false; return; }
    if (!isDrawingRef.current) return;
    if (aidRef.current && previewCelRef.current && s.activeTool !== 'line') { // rattrapage du curseur
      const mask = Boolean(s.editingMaskLayerId), right = buttonRef.current === 2;
      extendStroke(aidRef.current.end(), hexToRgba(mask ? (right || s.activeTool === 'eraser' ? '#000000' : '#ffffff') : right ? s.secondaryColor : s.primaryColor, 255), mask);
    }
    aidRef.current = null;
    isDrawingRef.current = false;
    if (s.activeTool === 'selectLasso') { s.setSelection(lassoMask(strokePointsRef.current, s.width, s.height)); previewCelRef.current = null; return; }
    if (s.activeTool === 'selectRect') { previewCelRef.current = null; return; }
    if (previewCelRef.current) {
      const labels: Record<string, string> = {
        pencil: 'Crayon', eraser: 'Gomme', dither: 'Tramage', shade: 'Shading Ink', gradient: 'Dégradé tramé',
        customBrush: 'Pinceau perso', line: 'Ligne', rect: 'Rectangle', filledRect: 'Rect. plein',
        ellipse: 'Ellipse', filledEllipse: 'Ellipse pleine', move: moveExtractedRef.current ? 'Déplacer sélection' : 'Déplacer calque',
      };
      if (s.editingMaskLayerId) s.commitActiveMask(previewCelRef.current, 'Édition masque');
      else s.commitActiveCel(previewCelRef.current, labels[s.activeTool] || 'Modification');
      previewCelRef.current = null;
      moveExtractedRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    s.setZoom(Number((s.zoom * (e.deltaY < 0 ? 1.18 : 1 / 1.18)).toFixed(2)));
  };

  const scaledW = Math.round(s.width * s.zoom);
  const scaledH = Math.round(s.height * s.zoom);
  const showPixelGrid = s.showGrid && s.zoom >= 5;
  const rulerStep = s.zoom >= 16 ? 2 : s.zoom >= 8 ? 4 : s.zoom >= 4 ? 8 : 16;
  const gridAlpha = s.preferences.gridOpacity;
  const checkerClass =
    s.preferences.checkerTheme === 'light'
      ? 'bg-[#d4d4d8]'
      : s.preferences.checkerTheme === 'medium'
      ? 'checker-bg brightness-125'
      : 'checker-bg';

  const previewUrl = imageDataToDataURL(s.getCompositeFrame(Math.min(previewIdx, s.frames.length - 1)), 1);

  return (
    <div
      className="relative flex-1 flex flex-col bg-[#18181a] overflow-hidden min-w-0 min-h-0"
      onPointerMove={(e) => {
        if (previewDrag) setPreviewPos({ x: Math.max(8, previewDrag.ox + (e.clientX - previewDrag.sx)), y: Math.max(8, previewDrag.oy + (e.clientY - previewDrag.sy)) });
      }}
      onPointerUp={() => setPreviewDrag(null)}
    >
      {s.editingMaskLayerId && (
        <div className="h-[22px] bg-[#2a2a2f] border-b border-[#4a4a52] px-3 flex items-center justify-between text-[10px] text-[#e4e4e7] shrink-0">
          <span>Mode Masque : <strong>{s.layers.find((l) => l.id === s.editingMaskLayerId)?.name}</strong> — Blanc = visible · Noir/Gomme = masqué</span>
          <button type="button" onClick={() => s.setEditingMaskLayerId(null)} className="text-[#a1a1aa] hover:text-white cursor-pointer">Quitter</button>
        </div>
      )}

      {s.showRulers && (
        <div className="h-[18px] flex bg-[#1e1e21] border-b border-[#333338] shrink-0 select-none overflow-hidden">
          <div className="w-[18px] h-[18px] border-r border-[#333338] bg-[#222225] shrink-0" />
          <div className="flex-1 relative overflow-hidden">
            {Array.from({ length: Math.ceil(s.width / rulerStep) + 1 }, (_, i) => i * rulerStep).map((px) => (
              <div key={px} className="absolute top-0 bottom-0 border-l border-[#3f3f46] text-[8px] font-mono text-[#71717a] pl-0.5 leading-[11px]" style={{ left: `calc(50% + ${(px - s.width / 2) * s.zoom + s.panX}px)` }}>{px}</div>
            ))}
            {hoverPixel && <div className="absolute top-0 bottom-0 w-px bg-[#e4e4e7] pointer-events-none" style={{ left: `calc(50% + ${(hoverPixel.x - s.width / 2) * s.zoom + s.panX}px)` }} />}
          </div>
        </div>
      )}

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {s.showRulers && (
          <div className="w-[18px] bg-[#1e1e21] border-r border-[#333338] relative overflow-hidden shrink-0 select-none">
            {Array.from({ length: Math.ceil(s.height / rulerStep) + 1 }, (_, i) => i * rulerStep).map((py) => (
              <div key={py} className="absolute left-0 right-0 border-t border-[#3f3f46] text-[8px] font-mono text-[#71717a] pl-[1px] leading-[10px]" style={{ top: `calc(50% + ${(py - s.height / 2) * s.zoom + s.panY}px)` }}>{py}</div>
            ))}
            {hoverPixel && <div className="absolute left-0 right-0 h-px bg-[#e4e4e7] pointer-events-none" style={{ top: `calc(50% + ${(hoverPixel.y - s.height / 2) * s.zoom + s.panY}px)` }} />}
          </div>
        )}

        <div
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => setHoverPixel(null)}
          onContextMenu={(e) => e.preventDefault()}
          className={`relative flex-1 bg-[#18181a] overflow-hidden flex items-center justify-center ${
            spaceDown ? 'cursor-grab' : s.activeTool === 'move' ? 'cursor-move' : 'cursor-crosshair'
          }`}
        >
          {/* Selection Floating Bar */}
          {s.selection && (
            <div onPointerDown={(e) => e.stopPropagation()} className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 bg-[#222225]/95 border border-[#4a4a52] rounded-[3px] shadow-xl px-1.5 py-1 flex items-center gap-1">
              <span className="text-[10px] font-mono text-[#a1a1aa] px-1">{s.selection.bounds.w}×{s.selection.bounds.h}</span>
              <div className="h-3 w-px bg-[#333338]" />
              <button type="button" onClick={() => s.flipSelection('x')} title="Miroir H" className="p-1 rounded-[2px] hover:bg-[#3a3a40] text-[#d4d4d8] cursor-pointer"><FlipHorizontal size={12} /></button>
              <button type="button" onClick={() => s.flipSelection('y')} title="Miroir V" className="p-1 rounded-[2px] hover:bg-[#3a3a40] text-[#d4d4d8] cursor-pointer"><FlipVertical size={12} /></button>
              <button type="button" onClick={() => s.rotateSelection90(true)} title="Rotation 90°" className="p-1 rounded-[2px] hover:bg-[#3a3a40] text-[#d4d4d8] cursor-pointer"><RotateCw size={12} /></button>
              <button type="button" onClick={() => s.captureSelectionAsBrush()} title="Capturer comme pinceau personnalisé" className="p-1 rounded-[2px] hover:bg-[#3a3a40] text-[#e4e4e7] cursor-pointer"><Brush size={12} /></button>
              <button type="button" onClick={() => s.copySelection()} title="Copier (Ctrl+C)" className="p-1 rounded-[2px] hover:bg-[#3a3a40] text-[#d4d4d8] cursor-pointer"><Copy size={12} /></button>
              <button type="button" onClick={() => s.cropToSelection()} title="Recadrer" className="p-1 rounded-[2px] hover:bg-[#3a3a40] text-[#d4d4d8] cursor-pointer"><Crop size={12} /></button>
              <button type="button" onClick={() => s.deleteSelection()} title="Effacer (Suppr)" className="p-1 rounded-[2px] hover:bg-[#3f2326] text-[#d4d4d8] hover:text-[#fca5a5] cursor-pointer"><Trash2 size={12} /></button>
              <button type="button" onClick={() => s.setSelection(null)} title="Désélectionner" className="p-1 rounded-[2px] hover:bg-[#3a3a40] text-[#a1a1aa] cursor-pointer"><X size={12} /></button>
            </div>
          )}

          {/* Canvas + optional 3×3 seamless Mosaic tiles */}
          <div className="relative" style={{ width: scaledW, height: scaledH, transform: `translate(${s.panX}px, ${s.panY}px)` }}>
            {s.mosaicView && mosaicUrl && [-1, 0, 1].map((gy) =>
              [-1, 0, 1].map((gx) => {
                if (gx === 0 && gy === 0) return null;
                return (
                  <img
                    key={`${gx},${gy}`}
                    src={mosaicUrl}
                    alt=""
                    className="absolute pixelated pointer-events-none opacity-65 border border-[#333338]/70"
                    style={{ left: gx * scaledW, top: gy * scaledH, width: scaledW, height: scaledH }}
                  />
                );
              })
            )}

            <div className={`relative w-full h-full shadow-2xl border border-[#4a4a52] ${checkerClass}`}>
              {s.referenceImage?.visible && s.referenceImage.dataUrl && (
                <img src={s.referenceImage.dataUrl} alt="ref" className="absolute inset-0 w-full h-full object-contain pointer-events-none" style={{ opacity: s.referenceImage.opacity }} />
              )}
              <canvas ref={displayCanvasRef} className="absolute inset-0 w-full h-full pixelated pointer-events-none" style={{ filter: qaFilter }} />
              <QaOverlay w={s.width} h={s.height} />

              {showPixelGrid && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    backgroundImage: `linear-gradient(to right, rgba(255,255,255,${gridAlpha}) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,${gridAlpha}) 1px, transparent 1px)`,
                    backgroundSize: `${s.zoom}px ${s.zoom}px`,
                  }}
                />
              )}

              {s.tileGridSize > 0 && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    backgroundImage: 'linear-gradient(to right, rgba(228,228,231,0.28) 1px, transparent 1px), linear-gradient(to bottom, rgba(228,228,231,0.28) 1px, transparent 1px)',
                    backgroundSize: `${s.tileGridSize * s.zoom}px ${s.tileGridSize * s.zoom}px`,
                  }}
                />
              )}

              {(s.symmetry === 'x' || s.symmetry === 'xy') && <div className="absolute top-0 bottom-0 w-px bg-[#e4e4e7]/55 pointer-events-none" style={{ left: '50%' }} />}
              {(s.symmetry === 'y' || s.symmetry === 'xy') && <div className="absolute left-0 right-0 h-px bg-[#e4e4e7]/55 pointer-events-none" style={{ top: '50%' }} />}

              {s.selection && (
                <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox={`0 0 ${s.width} ${s.height}`}>
                  <rect x={s.selection.bounds.x} y={s.selection.bounds.y} width={s.selection.bounds.w} height={s.selection.bounds.h} fill="rgba(255,255,255,0.08)" stroke="#e4e4e7" strokeWidth={1.2 / Math.max(1, s.zoom / 6)} strokeDasharray={`${3 / Math.max(1, s.zoom / 6)},${2.5 / Math.max(1, s.zoom / 6)}`} className="marching-ants" />
                </svg>
              )}

              <GuideOverlay w={s.width} h={s.height} zoom={s.zoom} />
              <StabIndicator stroke={aidRef} w={s.width} h={s.height} zoom={s.zoom} tick={hoverPixel?.x ?? 0} />
              <CanvasOverlays width={s.width} height={s.height} zoom={s.zoom} />

              {/* v5.0 Live Collaborator Named Cursors */}
              {collabPeers.filter((p) => p.id !== sharedCollabClient.selfId).map((p) => (
                <div
                  key={p.id}
                  className="absolute pointer-events-none z-30 flex items-center gap-1"
                  style={{ left: p.cursorX * s.zoom, top: p.cursorY * s.zoom }}
                >
                  <span className="w-2 h-2 rounded-full border border-[#18181a]" style={{ backgroundColor: p.color }} />
                  <span className="px-1 py-[1px] rounded-[2px] bg-[#18181a]/90 border border-[#4a4a52] text-[8px] font-mono text-[#e4e4e7] whitespace-nowrap">
                    {p.name}
                  </span>
                </div>
              ))}

              {hoverPixel && hoverPixel.x >= 0 && hoverPixel.y >= 0 && hoverPixel.x < s.width && hoverPixel.y < s.height && !spaceDown && (
                <div
                  className="absolute pointer-events-none border border-[#ffffff]/80 mix-blend-difference"
                  style={{
                    left: (hoverPixel.x - Math.floor((s.activeTool === 'customBrush' && s.customBrush ? s.customBrush.width : s.brushSize) / 2)) * s.zoom,
                    top: (hoverPixel.y - Math.floor((s.activeTool === 'customBrush' && s.customBrush ? s.customBrush.height : s.brushSize) / 2)) * s.zoom,
                    width: (s.activeTool === 'customBrush' && s.customBrush ? s.customBrush.width : s.brushSize) * s.zoom,
                    height: (s.activeTool === 'customBrush' && s.customBrush ? s.customBrush.height : s.brushSize) * s.zoom,
                    borderRadius: s.brushShape === 'circle' && s.brushSize > 2 && s.activeTool !== 'customBrush' ? '9999px' : '0px',
                  }}
                />
              )}
            </div>
          </div>

          {/* Floating Preview */}
          {s.previewFloating && (
            <div onPointerDown={(e) => e.stopPropagation()} className="absolute z-20 bg-[#222225] border border-[#3a3a40] rounded-[3px] shadow-2xl overflow-hidden" style={{ right: previewPos.x, bottom: previewPos.y, width: Math.max(118, s.width * s.previewScale + 12) }}>
              <div onPointerDown={(e) => { e.stopPropagation(); setPreviewDrag({ sx: e.clientX, sy: e.clientY, ox: previewPos.x, oy: previewPos.y }); }} className="h-[20px] px-1.5 bg-[#2a2a2e] border-b border-[#333338] flex items-center justify-between text-[9px] text-[#a1a1aa] cursor-move select-none">
                <span className="font-semibold uppercase tracking-wider">Aperçu</span>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => s.setLayout({ previewScale: s.previewScale >= 4 ? 2 : s.previewScale + 1 })} className="hover:text-white font-mono cursor-pointer">{s.previewScale}×</button>
                  <button type="button" onClick={() => s.setIsPlaying(!s.isPlaying)} className="hover:text-white cursor-pointer">{s.isPlaying ? <Pause size={9} /> : <Play size={9} />}</button>
                  <button type="button" onClick={() => s.setLayout({ previewFloating: false })} className="hover:text-white cursor-pointer"><X size={9} /></button>
                </div>
              </div>
              <div className="p-1.5 checker-bg flex items-center justify-center">
                <img src={previewUrl} alt="preview" className="pixelated" style={{ width: s.width * s.previewScale, height: s.height * s.previewScale }} />
              </div>
            </div>
          )}

          {s.showDpad && (
            <div onPointerDown={(e) => e.stopPropagation()} className="absolute bottom-3 left-3 w-14 h-14 rounded-full bg-[#222225]/95 text-[#d4d4d8] shadow-xl border border-[#4a4a52] flex items-center justify-center z-10">
              <button type="button" onClick={() => s.setPan(s.panX, s.panY + 48)} className="absolute top-0.5 left-1/2 -translate-x-1/2 hover:text-white cursor-pointer"><ChevronUp size={13} /></button>
              <button type="button" onClick={() => s.setPan(s.panX, s.panY - 48)} className="absolute bottom-0.5 left-1/2 -translate-x-1/2 hover:text-white cursor-pointer"><ChevronDown size={13} /></button>
              <button type="button" onClick={() => s.setPan(s.panX + 48, s.panY)} className="absolute left-0.5 top-1/2 -translate-y-1/2 hover:text-white cursor-pointer"><ChevronLeft size={13} /></button>
              <button type="button" onClick={() => s.setPan(s.panX - 48, s.panY)} className="absolute right-0.5 top-1/2 -translate-y-1/2 hover:text-white cursor-pointer"><ChevronRight size={13} /></button>
              <button type="button" onClick={s.resetView} className="w-5 h-5 rounded-full bg-[#3a3a40] hover:bg-[#52525b] flex items-center justify-center cursor-pointer"><RotateCcw size={10} /></button>
            </div>
          )}

          {hoverPixel && (
            <div className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-[2px] bg-[#18181a]/85 border border-[#333338] text-[10px] font-mono text-[#a1a1aa] pointer-events-none">
              {hoverPixel.x}, {hoverPixel.y}{s.mosaicView ? ' · 3×3' : ''}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
