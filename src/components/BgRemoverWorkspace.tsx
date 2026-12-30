import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BrainCircuit, Check, Eraser, ImagePlus, Paintbrush, Pipette, RotateCcw, Scissors, Trash2 } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { BgRemoverSettings } from '../types/studio';
import { aiRemoveBackground, MatteModel } from '../engine/v6/ai';
import { applyBgPipeline } from '../engine/bgRemover';
import { imageDataToDataURL, loadImageToImageData, rgbaToHex } from '../engine/pixelOps';
import { BlenderSlider, ProButton, ProSection, ProSegmented, ProSelect, ProToggle } from './ui/ProControls';

export const BgRemoverWorkspace: React.FC = () => {
  const s = useStudioStore();
  const [sourceImg, setSourceImg] = useState<ImageData | null>(() => s.bgRemoverSourceImage || s.getCompositeFrame(s.activeFrameIndex));
  const [settings, setSettings] = useState<BgRemoverSettings>({
    autoCorners: true,
    tolerance: 34,
    keyColors: [],
    keyTolerance: 28,
    erode: 0,
    defringe: 0.45,
    feather: 0,
  });
  const [manualMask, setManualMask] = useState<Uint8Array | null>(null);
  const [interactMode, setInteractMode] = useState<'none' | 'pickKey' | 'restore' | 'erase'>('none');
  const [brushSize, setBrushSize] = useState(6);
  const [splitPos, setSplitPos] = useState(50);
  const [backdrop, setBackdrop] = useState<'checker' | 'dark' | 'gray' | 'white'>('checker');
  const paintingRef = useRef(false);
  const [aiBusy, setAiBusy] = useState('');
  const [aiModel, setAiModel] = useState<MatteModel>('isnetAnime');
  /** Le détourage IA garde la retouche au pinceau : l'image détourée devient la nouvelle source. */
  const runAi = async (all: boolean) => {
    if (aiBusy || !sourceImg) return;
    setAiBusy('Détourage…');
    try {
      const input = all ? s.getAllCompositeFrames() : [sourceImg];
      const out = await aiRemoveBackground(input, { model: aiModel, threshold: sourceImg.width <= 256 ? 0.5 : 0 }, (p) => setAiBusy(`Détourage ${Math.round(p * 100)} %`));
      if (all) s.openFramesInNewTab(`${s.projectName}_détouré`, out, s.fps, 'animate');
      else { setSourceImg(out[0]); setManualMask(null); setSettings((q) => ({ ...q, autoCorners: false, keyColors: [], defringe: 0 })); }
    } catch (e: any) { s.addToast(`IA : ${e.message}`, 'error'); } finally { setAiBusy(''); }
  };

  useEffect(() => {
    if (s.bgRemoverSourceImage) {
      setSourceImg(s.bgRemoverSourceImage);
      setManualMask(null);
    }
  }, [s.bgRemoverSourceImage]);

  const processedImg = useMemo(() => (sourceImg ? applyBgPipeline(sourceImg, settings, manualMask) : null), [sourceImg, settings, manualMask]);
  const beforeUrl = useMemo(() => (sourceImg ? imageDataToDataURL(sourceImg, 1) : ''), [sourceImg]);
  const afterUrl = useMemo(() => (processedImg ? imageDataToDataURL(processedImg, 1) : ''), [processedImg]);

  const handleOpenImage = async () => {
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
    s.setBgRemoverSourceImage(img);
    setManualMask(null);
  };

  const getCoord = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!sourceImg) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * sourceImg.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * sourceImg.height);
    if (x < 0 || y < 0 || x >= sourceImg.width || y >= sourceImg.height) return null;
    return { x, y };
  };

  const paintMask = (x: number, y: number, val: number) => {
    if (!sourceImg) return;
    const mask = manualMask ? new Uint8Array(manualMask) : new Uint8Array(sourceImg.width * sourceImg.height);
    const r = Math.max(1, Math.floor(brushSize / 2));
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const px = x + dx;
        const py = y + dy;
        if (px >= 0 && py >= 0 && px < sourceImg.width && py < sourceImg.height) mask[py * sourceImg.width + px] = val;
      }
    }
    setManualMask(mask);
  };

  const backdropClass =
    backdrop === 'checker' ? 'checker-bg' : backdrop === 'dark' ? 'bg-[#09090b]' : backdrop === 'gray' ? 'bg-[#52525b]' : 'bg-white';

  return (
    <div className="flex flex-1 min-h-0 bg-[#18181a]">
      <aside className="w-[268px] bg-[#1e1e21] border-r border-[#333338] flex flex-col overflow-y-auto shrink-0">
        <div className="p-2.5 border-b border-[#333338] bg-[#222225] space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#e4e4e7]">
            <Eraser size={12} /> Suppression de Fond
          </div>
          <ProButton variant="primary" className="w-full" onClick={handleOpenImage}>
            <ImagePlus size={12} /> Importer image...
          </ProButton>
          <ProButton className="w-full" onClick={() => { setSourceImg(s.getCompositeFrame(s.activeFrameIndex)); setManualMask(null); }}>
            Charger frame courante
          </ProButton>
        </div>

        {window.kromaAPI && <ProSection title="Détourage IA (hors-ligne)">
          <ProSelect compact value={aiModel} options={[{ value: 'isnetAnime', label: 'Dessins et sprites' }, { value: 'isnet', label: 'Photos, rapide' }, { value: 'birefnet', label: 'Détails fins (BiRefNet)' }]} onChange={(v) => setAiModel(v)} />
          <ProButton className="w-full" disabled={Boolean(aiBusy) || !sourceImg} onClick={() => runAi(false)}><BrainCircuit size={11} /> {aiBusy || 'Détourer cette image'}</ProButton>
          {s.frames.length > 1 && <ProButton compact className="w-full" disabled={Boolean(aiBusy)} onClick={() => runAi(true)}>Toute l’animation ({s.frames.length} images)</ProButton>}
        </ProSection>}

        <ProSection title="Détection Bords">
          <ProToggle compact checked={settings.autoCorners} onChange={(v) => setSettings({ ...settings, autoCorners: v })} label="Auto-détection par les bords" />
          <BlenderSlider compact label="Tolérance" value={settings.tolerance} min={0} max={100} onChange={(v) => setSettings({ ...settings, tolerance: v })} />
        </ProSection>

        <ProSection
          title="Chroma Key"
          rightSlot={
            <ProButton compact active={interactMode === 'pickKey'} onClick={() => setInteractMode(interactMode === 'pickKey' ? 'none' : 'pickKey')}>
              <Pipette size={10} /> Pipette
            </ProButton>
          }
        >
          {settings.keyColors.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {settings.keyColors.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setSettings((p) => ({ ...p, keyColors: p.keyColors.filter((c) => c !== hex) }))}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[#2e2e32] border border-[#3f3f46] text-[10px] font-mono text-[#d4d4d8] cursor-pointer"
                >
                  <span className="w-2.5 h-2.5 rounded-[1px] border border-black/40" style={{ backgroundColor: hex }} />
                  {hex} ×
                </button>
              ))}
            </div>
          )}
          <BlenderSlider compact label="Tol. clé" value={settings.keyTolerance} min={0} max={90} onChange={(v) => setSettings({ ...settings, keyTolerance: v })} />
        </ProSection>

        <ProSection title="Affinage Contours">
          <BlenderSlider compact label="Érosion" value={settings.erode} min={0} max={3} unit="px" onChange={(v) => setSettings({ ...settings, erode: v })} />
          <BlenderSlider compact label="Defringe" value={Math.round(settings.defringe * 100)} min={0} max={100} unit="%" onChange={(v) => setSettings({ ...settings, defringe: v / 100 })} />
          <BlenderSlider compact label="Adoucir" value={settings.feather} min={0} max={2} unit="px" onChange={(v) => setSettings({ ...settings, feather: v })} />
        </ProSection>

        <ProSection
          title="Retouche Manuelle"
          rightSlot={
            manualMask && (
              <button type="button" onClick={() => setManualMask(null)} className="text-[10px] text-[#a1a1aa] hover:text-white inline-flex items-center gap-0.5 cursor-pointer">
                <RotateCcw size={9} /> Reset
              </button>
            )
          }
        >
          <div className="grid grid-cols-2 gap-1">
            <ProButton compact active={interactMode === 'restore'} onClick={() => setInteractMode(interactMode === 'restore' ? 'none' : 'restore')}>
              <Paintbrush size={10} /> Restaurer
            </ProButton>
            <ProButton compact active={interactMode === 'erase'} onClick={() => setInteractMode(interactMode === 'erase' ? 'none' : 'erase')}>
              <Trash2 size={10} /> Effacer
            </ProButton>
          </div>
          <BlenderSlider compact label="Brosse" value={brushSize} min={2} max={32} unit="px" onChange={setBrushSize} />
        </ProSection>

        <div className="mt-auto p-2.5 space-y-1.5 border-t border-[#333338] bg-[#222225]">
          <ProButton
            variant="primary"
            className="w-full"
            onClick={() => {
              if (!processedImg) return;
              s.loadFramesAsProject(`${s.projectName}_nobg`, [processedImg], s.fps, 'draw');
              s.addToast('Fond supprimé & chargé dans l’éditeur', 'success');
            }}
          >
            <Check size={12} /> Appliquer → Éditeur
          </ProButton>
          <ProButton
            className="w-full"
            onClick={() => {
              s.applyFilterToActiveCel((img) => applyBgPipeline(img, settings), true, 'Suppr. fond (toutes frames)');
              s.addToast('Appliqué à toutes les frames', 'success');
            }}
          >
            Appliquer à toutes les frames
          </ProButton>
          <ProButton
            compact
            className="w-full"
            onClick={() => {
              if (!processedImg) return;
              s.setSlicerSourceImage(processedImg);
              s.setWorkspace('slicer');
            }}
          >
            <Scissors size={11} /> Envoyer → Séparateur
          </ProButton>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        <div className="h-[28px] bg-[#222225] border-b border-[#333338] px-3 flex items-center justify-between gap-3">
          <div className="w-56">
            <BlenderSlider compact label="Avant / Après" value={splitPos} min={0} max={100} unit="%" onChange={setSplitPos} />
          </div>
          <ProSegmented
            compact
            value={backdrop}
            options={[
              { value: 'checker', label: 'Damier' },
              { value: 'dark', label: 'Noir' },
              { value: 'gray', label: 'Gris' },
              { value: 'white', label: 'Blanc' },
            ]}
            onChange={(v) => setBackdrop(v)}
          />
        </div>

        <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-[#18181a]">
          {sourceImg && (
            <div
              onPointerDown={(e) => {
                if (interactMode === 'none') return;
                const pt = getCoord(e);
                if (!pt) return;
                if (interactMode === 'pickKey') {
                  const i = (pt.y * sourceImg.width + pt.x) * 4;
                  const hex = rgbaToHex(sourceImg.data[i], sourceImg.data[i + 1], sourceImg.data[i + 2]);
                  if (!settings.keyColors.includes(hex)) setSettings((p) => ({ ...p, keyColors: [...p.keyColors, hex] }));
                  setInteractMode('none');
                  return;
                }
                paintingRef.current = true;
                paintMask(pt.x, pt.y, interactMode === 'restore' ? 1 : 2);
              }}
              onPointerMove={(e) => {
                if (!paintingRef.current || (interactMode !== 'restore' && interactMode !== 'erase')) return;
                const pt = getCoord(e);
                if (pt) paintMask(pt.x, pt.y, interactMode === 'restore' ? 1 : 2);
              }}
              onPointerUp={() => { paintingRef.current = false; }}
              onPointerLeave={() => { paintingRef.current = false; }}
              className={`relative shadow-2xl border border-[#3a3a40] ${backdropClass} ${
                interactMode === 'pickKey' ? 'cursor-crosshair' : interactMode === 'none' ? 'cursor-default' : 'cursor-cell'
              }`}
              style={{
                width: Math.min(720, Math.max(280, sourceImg.width * 8)),
                aspectRatio: `${sourceImg.width} / ${sourceImg.height}`,
              }}
            >
              <img src={afterUrl} alt="after" className="absolute inset-0 w-full h-full object-contain pixelated pointer-events-none" />
              <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}>
                <img src={beforeUrl} alt="before" className="w-full h-full object-contain pixelated" />
              </div>
              <div className="absolute top-0 bottom-0 w-px bg-[#e4e4e7] pointer-events-none" style={{ left: `${splitPos}%` }} />
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
