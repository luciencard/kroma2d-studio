import React, { useState } from 'react';
import { Check, Copy, FolderOpen, Layers, Play, X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { loadImageToImageData, resizeImageData } from '../engine/pixelOps';
import { removeBgAutoCorners } from '../engine/bgRemover';
import { applyAutoOutline, applyPaletteRemapByLuminance } from '../engine/filters';
import { buildSpriteSheet, canvasToUint8Array, encodeGif } from '../engine/exportEngine';
import { PALETTES } from '../assets/palettes';
import { BlenderSlider, ProButton, ProSelect, ProToggle } from './ui/ProControls';

export const BatchProcessorModal: React.FC = () => {
  const s = useStudioStore();
  const [inputDir, setInputDir] = useState('');
  const [outputDir, setOutputDir] = useState('');
  const [doRemoveBg, setDoRemoveBg] = useState(true);
  const [bgTol, setBgTol] = useState(28);
  const [doOutline, setDoOutline] = useState(false);
  const [doPaletteSwap, setDoPaletteSwap] = useState(false);
  const [paletteId, setPaletteId] = useState(PALETTES[0].id);
  const [doResize, setDoResize] = useState(false);
  const [targetSize, setTargetSize] = useState(64);
  const [format, setFormat] = useState<'png' | 'atlas' | 'gif'>('png');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [copiedCli, setCopiedCli] = useState(false);

  if (!s.showBatchModal) return null;

  const opsList = [
    doRemoveBg ? `removeBg:${bgTol}` : null,
    doOutline ? 'outline:#0a0a0c' : null,
    doResize ? `resize:${targetSize}x${targetSize}` : null,
  ].filter(Boolean).join(',');

  const cliCommand = `Kroma2D-Studio.exe --batch --input="${inputDir || 'C:\\sprites\\in'}" --output="${outputDir || 'C:\\sprites\\out'}"${opsList ? ` --ops="${opsList}"` : ''} --format=${format}`;

  const pickFolder = async (setter: (v: string) => void) => {
    const res = await window.kromaAPI?.selectFolder();
    if (res && !res.canceled && res.folderPath) setter(res.folderPath);
  };

  const handleRun = async () => {
    const api = window.kromaAPI;
    if (!api) {
      s.addToast('Le traitement par lots nécessite l’application installée', 'warning');
      return;
    }
    if (!inputDir || !outputDir) {
      s.addToast('Choisissez un dossier d’entrée et de sortie.', 'warning');
      return;
    }
    setRunning(true); setProgress(0); setStatus('Analyse du dossier...');
    try {
      const scan = await api.listImagesInFolder(inputDir);
      if (!scan.ok || scan.files.length === 0) {
        s.addToast('Aucune image trouvée dans ce dossier.', 'error');
        return;
      }
      const pal = PALETTES.find((p) => p.id === paletteId) || PALETTES[0];
      const results: { name: string; imageData: ImageData }[] = [];

      for (let i = 0; i < scan.files.length; i++) {
        const f = scan.files[i];
        setStatus(`Traitement ${f.name} (${i + 1}/${scan.files.length})...`);
        const read = await api.readImageBase64(f.filePath);
        if (!read.ok || !read.base64) continue;
        let img = await loadImageToImageData(`data:${read.mimeType || 'image/png'};base64,${read.base64}`);
        if (doRemoveBg) img = removeBgAutoCorners(img, bgTol);
        if (doOutline) img = applyAutoOutline(img, { r: 10, g: 10, b: 14, a: 255 }, 1, 4, false);
        if (doPaletteSwap) img = applyPaletteRemapByLuminance(img, pal.colors);
        if (doResize) img = resizeImageData(img, targetSize, targetSize, 'nearest');
        results.push({ name: f.name.replace(/\.[^.]+$/, '.png'), imageData: img });
        setProgress(Math.round(((i + 1) / scan.files.length) * 80));
      }

      setStatus('Écriture des fichiers...');
      if (format === 'atlas') {
        const atlas = buildSpriteSheet(results.map((r) => r.imageData), { layout: 'packed', padding: 2, scale: 1, prefix: 'batch' });
        const pngBytes = await canvasToUint8Array(atlas.canvas, 'image/png');
        await api.writeMultipleFiles({
          folderPath: outputDir,
          files: [
            { name: 'batch_atlas.png', data: pngBytes },
            { name: 'batch_atlas.json', data: atlas.genericJson, encoding: 'utf8' },
          ],
        });
      } else if (format === 'gif') {
        const bytes = encodeGif(results.map((r) => r.imageData), { scale: 1, fps: 8, loop: true, pingPong: false, transparent: true, bgColor: '#18181a' });
        await api.writeMultipleFiles({ folderPath: outputDir, files: [{ name: 'batch_anim.gif', data: bytes }] });
      } else {
        const outFiles: { name: string; data: Uint8Array }[] = [];
        for (const r of results) {
          const c = document.createElement('canvas');
          c.width = r.imageData.width; c.height = r.imageData.height;
          c.getContext('2d')!.putImageData(r.imageData, 0, 0);
          outFiles.push({ name: r.name, data: await canvasToUint8Array(c, 'image/png') });
        }
        await api.writeMultipleFiles({ folderPath: outputDir, files: outFiles });
      }
      setProgress(100);
      setStatus(`${results.length} image(s) traitées avec succès.`);
      s.addToast(`Batch terminé (${results.length} images)`, 'success', outputDir);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/65 flex items-center justify-center z-[70]">
      <div className="w-[540px] bg-[#222225] border border-[#424249] rounded-[4px] shadow-2xl overflow-hidden">
        <div className="h-[32px] px-3 bg-[#26262a] border-b border-[#333338] flex items-center justify-between">
          <span className="text-[12px] font-semibold text-[#e4e4e7] flex items-center gap-1.5"><Layers size={13} /> Traitement par Lots (Batch Processor & CLI)</span>
          <button type="button" onClick={() => s.setModal('showBatchModal', false)} className="text-[#a1a1aa] hover:text-white cursor-pointer"><X size={14} /></button>
        </div>

        <div className="p-4 space-y-3 text-[11px]">
          <div className="grid grid-cols-1 gap-2">
            <div className="flex items-center gap-1.5">
              <input value={inputDir} onChange={(e) => setInputDir(e.target.value)} placeholder="Dossier source (PNG/JPG/WebP)..." className="flex-1 h-[24px] px-2 rounded-[2px] bg-[#151517] border border-[#333338] font-mono text-[10px] outline-none" />
              <ProButton compact onClick={() => pickFolder(setInputDir)}><FolderOpen size={11} /> Entrée</ProButton>
            </div>
            <div className="flex items-center gap-1.5">
              <input value={outputDir} onChange={(e) => setOutputDir(e.target.value)} placeholder="Dossier de sortie..." className="flex-1 h-[24px] px-2 rounded-[2px] bg-[#151517] border border-[#333338] font-mono text-[10px] outline-none" />
              <ProButton compact onClick={() => pickFolder(setOutputDir)}><FolderOpen size={11} /> Sortie</ProButton>
            </div>
          </div>

          <div className="bg-[#1b1b1e] border border-[#333338] rounded-[3px] p-2.5 space-y-2">
            <div className="text-[10px] uppercase tracking-wider text-[#71717a] font-semibold">Chaîne d'opérations</div>
            <div className="flex items-center gap-3">
              <ProToggle compact checked={doRemoveBg} onChange={setDoRemoveBg} label="Supprimer le fond" />
              {doRemoveBg && <div className="w-28"><BlenderSlider compact label="Tol." value={bgTol} min={5} max={80} onChange={setBgTol} /></div>}
            </div>
            <ProToggle compact checked={doOutline} onChange={setDoOutline} label="Auto-Outline 1px (#0a0a0c)" />
            <div className="flex items-center gap-3">
              <ProToggle compact checked={doPaletteSwap} onChange={setDoPaletteSwap} label="Palette Swap" />
              {doPaletteSwap && <ProSelect compact className="flex-1" value={paletteId} options={PALETTES.map((p) => ({ value: p.id, label: p.name }))} onChange={setPaletteId} />}
            </div>
            <div className="flex items-center gap-3">
              <ProToggle compact checked={doResize} onChange={setDoResize} label="Redimensionner" />
              {doResize && <div className="w-28"><BlenderSlider compact label="Px" value={targetSize} min={8} max={256} onChange={setTargetSize} /></div>}
            </div>
            <div className="flex items-center justify-between pt-1 border-t border-[#2e2e32]">
              <span className="text-[#a1a1aa]">Format de sortie</span>
              <ProSelect compact className="w-36" value={format} options={[{ value: 'png', label: 'PNG individuels' }, { value: 'atlas', label: 'Atlas Packed + JSON' }, { value: 'gif', label: 'GIF Animé' }]} onChange={(v) => setFormat(v)} />
            </div>
          </div>

          <div className="bg-[#151517] border border-[#333338] rounded-[3px] p-2 space-y-1">
            <div className="flex items-center justify-between text-[9px] text-[#71717a] uppercase tracking-wider font-semibold">
              <span>Équivalent Ligne de Commande (CI/CD)</span>
              <button type="button" onClick={() => { navigator.clipboard.writeText(cliCommand); setCopiedCli(true); setTimeout(() => setCopiedCli(false), 1500); }} className="inline-flex items-center gap-1 text-[#a1a1aa] hover:text-white cursor-pointer">
                {copiedCli ? <Check size={10} /> : <Copy size={10} />} Copier
              </button>
            </div>
            <pre className="text-[9px] font-mono text-[#d4d4d8] overflow-x-auto whitespace-pre-wrap break-all">{cliCommand}</pre>
          </div>

          {running && (
            <div className="space-y-1">
              <div className="h-1.5 bg-[#151517] rounded-[1px] overflow-hidden border border-[#333338]"><div className="h-full bg-[#e4e4e7]" style={{ width: `${progress}%` }} /></div>
              <div className="text-[10px] font-mono text-[#a1a1aa]">{status}</div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <ProButton onClick={() => s.setModal('showBatchModal', false)}>Fermer</ProButton>
            <ProButton variant="primary" disabled={running} onClick={handleRun}><Play size={11} /> Lancer le Traitement</ProButton>
          </div>
        </div>
      </div>
    </div>
  );
};
