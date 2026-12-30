import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clapperboard,
  Film,
  FolderOutput,
  ImagePlus,
  LayoutGrid,
  PackageOpen,
  Scissors,
} from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { SliceBox } from '../types/studio';
import { detectSpritesAuto, extractSlicedSprites, sliceSpritesGrid } from '../engine/spriteSlicer';
import { buildSpriteSheet, canvasToUint8Array, exportFramesZip, saveBytesSmart } from '../engine/exportEngine';
import { imageDataToDataURL, loadImageToImageData } from '../engine/pixelOps';
import {
  BlenderSlider,
  ProButton,
  ProSection,
  ProSegmented,
  ProSelect,
  ProToggle,
} from './ui/ProControls';

export const SlicerWorkspace: React.FC = () => {
  const s = useStudioStore();
  const [sourceImg, setSourceImg] = useState<ImageData | null>(s.slicerSourceImage);
  const [mode, setMode] = useState<'auto' | 'grid'>('auto');
  const [bgAutoDetect, setBgAutoDetect] = useState(true);
  const [bgTolerance, setBgTolerance] = useState(34);
  const [mergeGap, setMergeGap] = useState(5);
  const [minSize, setMinSize] = useState(8);
  const [gridMode, setGridMode] = useState<'count' | 'size'>('count');
  const [cols, setCols] = useState(4);
  const [rows, setRows] = useState(2);
  const [cellW, setCellW] = useState(32);
  const [cellH, setCellH] = useState(32);
  const [skipEmpty, setSkipEmpty] = useState(true);
  const [removeBgExport, setRemoveBgExport] = useState(true);
  const [trimEach, setTrimEach] = useState(true);
  const [normalizeSize, setNormalizeSize] = useState(true);
  const [anchor, setAnchor] = useState<'bottom-center' | 'center'>('bottom-center');
  const [boxes, setBoxes] = useState<SliceBox[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (s.slicerSourceImage) {
      setSourceImg(s.slicerSourceImage);
    } else if (!sourceImg) {
      const frames = s.getAllCompositeFrames();
      if (frames.length > 0) {
        const sheet = buildSpriteSheet(frames, { layout: 'grid', cols: Math.min(4, frames.length), padding: 6, scale: 2 });
        setSourceImg(sheet.canvas.getContext('2d')!.getImageData(0, 0, sheet.canvas.width, sheet.canvas.height));
      }
    }
  }, [s.slicerSourceImage]);

  useEffect(() => {
    if (!sourceImg) return setBoxes([]);
    if (mode === 'auto') {
      setBoxes(detectSpritesAuto(sourceImg, { alphaThreshold: 18, bgAutoDetect, bgTolerance, mergeGap, minSize }));
    } else {
      setBoxes(
        sliceSpritesGrid(sourceImg, {
          mode: gridMode,
          cols,
          rows,
          cellW,
          cellH,
          offsetX: 0,
          offsetY: 0,
          spacingX: 0,
          spacingY: 0,
          skipEmpty,
          bgAutoDetect,
          bgTolerance,
        })
      );
    }
  }, [sourceImg, mode, bgAutoDetect, bgTolerance, mergeGap, minSize, gridMode, cols, rows, cellW, cellH, skipEmpty]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !sourceImg) return;
    c.width = sourceImg.width;
    c.height = sourceImg.height;
    c.getContext('2d')!.putImageData(sourceImg, 0, 0);
  }, [sourceImg]);

  const enabledBoxes = useMemo(() => boxes.filter((b) => b.enabled), [boxes]);

  const handleOpenSheet = async () => {
    let dataUrl: string | null = null;
    if (window.kromaAPI) {
      const res = await window.kromaAPI.openImage();
      if (res.canceled || !res.base64) return;
      dataUrl = `data:${res.mimeType || 'image/png'};base64,${res.base64}`;
    } else {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      dataUrl = await new Promise<string | null>((resolve) => {
        input.onchange = () => {
          const f = input.files?.[0];
          if (!f) return resolve(null);
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.readAsDataURL(f);
        };
        input.click();
      });
    }
    if (!dataUrl) return;
    const img = await loadImageToImageData(dataUrl);
    setSourceImg(img);
    s.setSlicerSourceImage(img);
  };

  const getExtracted = () => {
    if (!sourceImg) return [];
    return extractSlicedSprites(sourceImg, boxes, {
      removeBg: removeBgExport,
      bgTolerance,
      trimEach,
      normalizeSize,
      anchor,
    });
  };

  const handleSendToAnim = () => {
    const list = getExtracted();
    if (list.length === 0) return;
    s.loadFramesAsProject(`${s.projectName}_sliced`, list.map((x) => x.imageData), s.fps, 'animate');
    s.addToast(`${list.length} sprites envoyés vers la Timeline`, 'success');
  };

  const handleSendToScene = () => {
    const list = getExtracted();
    if (list.length === 0) return;
    s.loadFramesAsProject(`${s.projectName}_sliced`, list.map((x) => x.imageData), s.fps, 'scene');
    s.addToast(`${list.length} sprites envoyés vers la Scène`, 'success');
  };

  const handleExportZip = async () => {
    const list = getExtracted();
    if (list.length === 0) return;
    const bytes = await exportFramesZip(list, 'png', 1);
    const res = await saveBytesSmart(bytes, `${s.projectName}_sprites.zip`, [{ name: 'ZIP', extensions: ['zip'] }], 'application/zip');
    if (res.saved) s.addToast(`${list.length} PNG exportés (ZIP)`, 'success', res.filePath);
  };

  const handleExportFolder = async () => {
    const api = window.kromaAPI;
    if (!api) return handleExportZip();
    const list = getExtracted();
    if (list.length === 0) return;
    const pick = await api.selectFolder({ title: 'Dossier des sprites PNG' });
    if (pick.canceled || !pick.folderPath) return;
    const files = list.map((item) => ({
      name: `${item.name}.png`,
      data: imageDataToDataURL(item.imageData, 1).split(',')[1],
      encoding: 'base64' as const,
    }));
    const res = await api.writeMultipleFiles({ folderPath: pick.folderPath, files });
    s.addToast(`${res.count} PNG enregistrés`, 'success', pick.folderPath);
  };

  const handleBuildCleanSheet = async () => {
    const list = getExtracted();
    if (list.length === 0) return;
    const sheet = buildSpriteSheet(list.map((x) => x.imageData), { layout: 'grid', cols: Math.ceil(Math.sqrt(list.length)), padding: 4, scale: 1 });
    const bytes = await canvasToUint8Array(sheet.canvas, 'image/png');
    const res = await saveBytesSmart(bytes, `${s.projectName}_sheet.png`, [{ name: 'PNG', extensions: ['png'] }], 'image/png');
    if (res.saved) s.addToast('Sprite Sheet alignée exportée', 'success', res.filePath);
  };

  return (
    <div className="flex flex-1 min-h-0 bg-[#18181a]">
      <aside className="w-[268px] bg-[#1e1e21] border-r border-[#333338] flex flex-col overflow-y-auto shrink-0">
        <div className="p-2.5 border-b border-[#333338] bg-[#222225] space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#e4e4e7]">
            <Scissors size={12} /> Séparateur de Sprites
          </div>
          <ProButton variant="primary" className="w-full" onClick={handleOpenSheet}>
            <ImagePlus size={12} /> Importer Sprite Sheet...
          </ProButton>
          <ProButton
            className="w-full"
            onClick={() => {
              const frames = s.getAllCompositeFrames();
              const sheet = buildSpriteSheet(frames, { layout: 'grid', cols: Math.min(4, frames.length), padding: 6, scale: 2 });
              setSourceImg(sheet.canvas.getContext('2d')!.getImageData(0, 0, sheet.canvas.width, sheet.canvas.height));
            }}
          >
            Utiliser l'animation courante
          </ProButton>
        </div>

        <div className="p-2 border-b border-[#333338]">
          <ProSegmented
            className="w-full"
            value={mode}
            options={[
              { value: 'auto', label: 'Auto-Îlots' },
              { value: 'grid', label: 'Grille' },
            ]}
            onChange={(v) => setMode(v)}
          />
        </div>

        <ProSection title="Détection">
          <ProToggle compact checked={bgAutoDetect} onChange={setBgAutoDetect} label="Ignorer fond uni (blanc/JPEG)" />
          {bgAutoDetect && (
            <BlenderSlider compact label="Tolérance fond" value={bgTolerance} min={5} max={95} onChange={setBgTolerance} />
          )}
          {mode === 'auto' ? (
            <>
              <BlenderSlider compact label="Fusion effets" value={mergeGap} min={0} max={28} unit="px" onChange={setMergeGap} />
              <BlenderSlider compact label="Taille min." value={minSize} min={2} max={64} unit="px" onChange={setMinSize} />
            </>
          ) : (
            <>
              <ProSegmented
                compact
                className="w-full"
                value={gridMode}
                options={[
                  { value: 'count', label: 'Colonnes/Lignes' },
                  { value: 'size', label: 'Taille px' },
                ]}
                onChange={(v) => setGridMode(v)}
              />
              {gridMode === 'count' ? (
                <div className="grid grid-cols-2 gap-1.5">
                  <BlenderSlider compact label="Col" value={cols} min={1} max={32} onChange={setCols} showArrows />
                  <BlenderSlider compact label="Lig" value={rows} min={1} max={32} onChange={setRows} showArrows />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  <BlenderSlider compact label="L" value={cellW} min={4} max={512} onChange={setCellW} showArrows />
                  <BlenderSlider compact label="H" value={cellH} min={4} max={512} onChange={setCellH} showArrows />
                </div>
              )}
              <ProToggle compact checked={skipEmpty} onChange={setSkipEmpty} label="Ignorer cellules vides" />
            </>
          )}
        </ProSection>

        <ProSection title="Extraction">
          <ProToggle compact checked={removeBgExport} onChange={setRemoveBgExport} label="Supprimer fond" />
          <ProToggle compact checked={trimEach} onChange={setTrimEach} label="Auto-Trim chaque sprite" />
          <ProToggle compact checked={normalizeSize} onChange={setNormalizeSize} label="Taille uniforme" />
          {normalizeSize && (
            <ProSelect
              compact
              value={anchor}
              options={[
                { value: 'bottom-center', label: 'Ancrage Bas-Centre (Pieds)' },
                { value: 'center', label: 'Ancrage Centre' },
              ]}
              onChange={(v) => setAnchor(v)}
            />
          )}
        </ProSection>

        <div className="mt-auto p-2.5 space-y-1.5 border-t border-[#333338] bg-[#222225]">
          <ProButton variant="primary" className="w-full" disabled={enabledBoxes.length === 0} onClick={handleSendToAnim}>
            <Film size={12} /> Envoyer {enabledBoxes.length} → Animation
          </ProButton>
          <ProButton className="w-full" disabled={enabledBoxes.length === 0} onClick={handleSendToScene}>
            <Clapperboard size={12} /> Envoyer → Scène Vidéo
          </ProButton>
          <div className="grid grid-cols-2 gap-1">
            <ProButton compact disabled={enabledBoxes.length === 0} onClick={handleExportZip}>
              <PackageOpen size={11} /> ZIP PNGs
            </ProButton>
            <ProButton compact disabled={enabledBoxes.length === 0} onClick={handleExportFolder}>
              <FolderOutput size={11} /> Dossier
            </ProButton>
          </div>
          <ProButton compact className="w-full" disabled={enabledBoxes.length === 0} onClick={handleBuildCleanSheet}>
            <LayoutGrid size={11} /> Générer Sprite Sheet alignée
          </ProButton>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        <div className="h-[28px] bg-[#222225] border-b border-[#333338] px-3 flex items-center justify-between text-[11px] text-[#a1a1aa]">
          <span>
            <strong className="text-[#e4e4e7]">{enabledBoxes.length}</strong> / {boxes.length} sprites actifs (clic sur une boîte pour activer/désactiver)
          </span>
          {sourceImg && <span className="font-mono text-[#71717a]">{sourceImg.width}×{sourceImg.height}px</span>}
        </div>

        <div className="flex-1 overflow-auto p-6 flex items-center justify-center checker-bg">
          {sourceImg ? (
            <div className="relative inline-block border border-[#3a3a40] shadow-2xl">
              <canvas ref={canvasRef} className="block max-w-[780px] max-h-[620px] w-auto h-auto pixelated" />
              <svg viewBox={`0 0 ${sourceImg.width} ${sourceImg.height}`} className="absolute inset-0 w-full h-full">
                {boxes.map((b, i) => (
                  <g key={b.id} onClick={() => setBoxes((prev) => prev.map((x) => (x.id === b.id ? { ...x, enabled: !x.enabled } : x)))} className="cursor-pointer">
                    <rect
                      x={b.x}
                      y={b.y}
                      width={b.w}
                      height={b.h}
                      fill={b.enabled ? 'rgba(228,228,231,0.12)' : 'rgba(239,68,68,0.14)'}
                      stroke={b.enabled ? '#e4e4e7' : '#ef4444'}
                      strokeWidth={Math.max(1, sourceImg.width / 320)}
                      strokeDasharray={b.enabled ? undefined : '4,3'}
                    />
                    <rect x={b.x} y={b.y} width={Math.min(b.w, Math.max(11, sourceImg.width / 34))} height={Math.max(9, sourceImg.height / 34)} fill={b.enabled ? '#222225' : '#7f1d1d'} />
                    <text x={b.x + 2} y={b.y + Math.max(7, sourceImg.height / 42)} fontSize={Math.max(6, sourceImg.height / 44)} fill="#e4e4e7" fontWeight="bold">
                      {i + 1}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          ) : (
            <div className="text-center text-[#71717a] text-xs">Importez une sprite sheet pour lancer la détection.</div>
          )}
        </div>
      </main>
    </div>
  );
};
