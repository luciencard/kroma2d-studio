import React, { useEffect, useState } from 'react';
import { Code2, Download, FileCode2, Film, FolderOpen, Image, Layers, LayoutGrid, Package, RefreshCw, Video } from 'lucide-react';
import { exportInter, INTER, InterFormat } from '../engine/apexExports';
import { projectJson } from '../engine/projectIO';
import { codecOptions } from '../engine/v6/codecs';
import { useStudioStore } from '../store/useStudioStore';
import { useV5Store } from '../store/useV5Store';
import {
  buildSpriteSheet,
  canvasToUint8Array,
  encodeBmp,
  encodeGif,
  encodeIco,
  exportFramesZip,
  exportVideo,
  runLiveSyncExport,
  saveBytesSmart,
} from '../engine/exportEngine';
import { LiveSyncEngine } from '../types/studio';
import { generateNormalMap } from '../engine/filters';
import { exportAnimatedPixelSvg, exportCrispPixelSvg, exportSmoothVectorSvg } from '../engine/svgExporter';
import { imageDataToCanvas, imageDataToDataURL } from '../engine/pixelOps';
import { BlenderSlider, ProButton, ProColorButton, ProSelect, ProToggle } from './ui/ProControls';

type ExportFormat =
  | 'png'
  | 'png-zip'
  | 'sheet'
  | 'normalmap'
  | 'svg-pixel'
  | 'svg-anim'
  | 'svg-vector'
  | 'gif'
  | 'mp4'
  | 'webm'
  | 'mov'
  | 'jpg'
  | 'webp'
  | 'ico'
  | 'bmp'
  | 'k2d'
  | InterFormat;

const FORMAT_CARDS: { id: ExportFormat; title: string; desc: string; tag: string; icon: React.ReactNode }[] = [
  { id: 'sheet', title: 'Atlas Game Engine', desc: 'Packed + Unity/Godot/Phaser/Pixi/Aseprite', tag: 'ATLAS', icon: <LayoutGrid size={14} /> },
  { id: 'normalmap', title: 'Normal Map 2D', desc: 'Éclairage dynamique Godot/Unity', tag: 'NRM', icon: <Layers size={14} /> },
  { id: 'png', title: 'PNG (Transp.)', desc: 'Frame courante', tag: 'IMG', icon: <Image size={14} /> },
  { id: 'png-zip', title: 'Séquence PNG (ZIP)', desc: 'Toutes les frames séparées', tag: 'ZIP', icon: <Package size={14} /> },
  { id: 'svg-pixel', title: 'SVG Pixel Crisp', desc: 'Rectangles fusionnés nets', tag: 'SVG', icon: <FileCode2 size={14} /> },
  { id: 'svg-anim', title: 'SVG Animé CSS', desc: 'Mini-animation vectorielle', tag: 'SVG+', icon: <FileCode2 size={14} /> },
  { id: 'svg-vector', title: 'SVG Vectoriel Lissé', desc: 'Tracé Bezier auto', tag: 'VEC', icon: <FileCode2 size={14} /> },
  { id: 'gif', title: 'GIF Animé', desc: 'Boucle & transparence', tag: 'GIF', icon: <Film size={14} /> },
  { id: 'mp4', title: 'Vidéo MP4 (H.264)', desc: 'FFmpeg HD / WebCodecs', tag: 'MP4', icon: <Video size={14} /> },
  { id: 'webm', title: 'Vidéo WebM (VP9)', desc: 'Canal Alpha transparent', tag: 'WEBM', icon: <Video size={14} /> },
  { id: 'mov', title: 'ProRes 4444 (MOV)', desc: 'Montage pro, alpha 10 bits', tag: 'MOV', icon: <Video size={14} /> },
  { id: 'jpg', title: 'JPG / JPEG', desc: 'Image légère fond uni', tag: 'JPG', icon: <Image size={14} /> },
  { id: 'webp', title: 'WebP', desc: 'Format web compressé', tag: 'WEBP', icon: <Image size={14} /> },
  { id: 'ico', title: 'ICO (Windows)', desc: 'Multi-tailles 16→128px', tag: 'ICO', icon: <Image size={14} /> },
  { id: 'bmp', title: 'BMP 32-bit', desc: 'Bitmap non compressé', tag: 'BMP', icon: <Image size={14} /> },
  { id: 'aseprite', title: 'Aseprite', desc: 'Calques, images et étiquettes', tag: 'ASE', icon: <Layers size={14} /> },
  { id: 'psd', title: 'Photoshop', desc: 'Calques, masques et fusions', tag: 'PSD', icon: <Layers size={14} /> },
  { id: 'spine', title: 'Spine 4.1', desc: 'Squelette, maillage et images', tag: 'SPINE', icon: <Package size={14} /> },
  { id: 'lottie', title: 'Lottie', desc: 'Animation pour site et appli', tag: 'JSON', icon: <Film size={14} /> },
  { id: 'apng', title: 'PNG animé', desc: 'Transparence complète', tag: 'APNG', icon: <Film size={14} /> },
  { id: 'awebp', title: 'WebP animé', desc: 'Léger, transparence complète', tag: 'WEBP+', icon: <Film size={14} /> },
  { id: 'k2d', title: 'Projet .k2d', desc: 'Calques, FX & frames Kroma2D', tag: 'K2D', icon: <Package size={14} /> },
];

export const ExportWorkspace: React.FC = () => {
  const s = useStudioStore();
  const [format, setFormat] = useState<ExportFormat>('sheet');
  const [scale, setScale] = useState(4);
  const [transparent, setTransparent] = useState(true);
  const [bgColor, setBgColor] = useState('#18181a');
  const [gifFps, setGifFps] = useState(s.fps);
  const [pingPong, setPingPong] = useState(false);
  const [videoLoops, setVideoLoops] = useState(3);
  const [videoQuality, setVideoQuality] = useState<'low' | 'medium' | 'high' | 'lossless'>('high');
  const [sheetLayout, setSheetLayout] = useState<'packed' | 'horizontal' | 'vertical' | 'grid'>('packed');
  const [sheetAtlas, setSheetAtlas] = useState<'none' | 'unity' | 'godot' | 'phaser3' | 'pixijs' | 'unreal' | 'aseprite' | 'typescript' | 'generic' | 'css'>('aseprite');
  const [videoCodec, setVideoCodec] = useState('h264');
  const [hwEncoders, setHwEncoders] = useState<string[]>([]);
  useEffect(() => { window.kromaAPI?.videoEncoders().then(setHwEncoders).catch(() => {}); }, []);
  const [normalStrength, setNormalStrength] = useState(2.5);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (s.frames.length <= 1) return;
    const t = window.setInterval(() => setPreviewIdx((p) => (p + 1) % s.frames.length), Math.max(40, Math.round(1000 / Math.max(1, gifFps))));
    return () => window.clearInterval(t);
  }, [s.frames.length, gifFps]);

  const previewImg = s.getCompositeFrame(Math.min(previewIdx, s.frames.length - 1));
  const previewUrl = imageDataToDataURL(format === 'normalmap' ? generateNormalMap(previewImg, normalStrength) : previewImg, 1);
  const safeBase = s.projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'asset';
  const outW = s.width * scale;
  const outH = s.height * scale;

  const handleExport = async () => {
    setBusy(true); setProgress(0); setStatusMsg('Exportation...');
    const frames = s.getAllCompositeFrames();
    const active = frames[s.activeFrameIndex] || frames[0];

    try {
      if (format === 'png') {
        const bytes = await canvasToUint8Array(imageDataToCanvas(active, scale, transparent ? null : bgColor), 'image/png');
        const res = await saveBytesSmart(bytes, `${safeBase}.png`, [{ name: 'PNG', extensions: ['png'] }], 'image/png');
        if (res.saved) s.addToast(`PNG ${outW}×${outH} exporté`, 'success', res.filePath);
      } else if (format === 'normalmap') {
        const nmap = generateNormalMap(active, normalStrength);
        const bytes = await canvasToUint8Array(imageDataToCanvas(nmap, scale), 'image/png');
        const res = await saveBytesSmart(bytes, `${safeBase}_normal.png`, [{ name: 'PNG Normal Map', extensions: ['png'] }], 'image/png');
        if (res.saved) s.addToast(`Normal Map 2D exportée`, 'success', res.filePath);
      } else if (format === 'jpg') {
        const bytes = await canvasToUint8Array(imageDataToCanvas(active, scale, bgColor), 'image/jpeg', 0.94);
        const res = await saveBytesSmart(bytes, `${safeBase}.jpg`, [{ name: 'JPEG', extensions: ['jpg'] }], 'image/jpeg');
        if (res.saved) s.addToast(`JPG exporté`, 'success', res.filePath);
      } else if (format === 'webp') {
        const bytes = await canvasToUint8Array(imageDataToCanvas(active, scale, transparent ? null : bgColor), 'image/webp', 0.95);
        const res = await saveBytesSmart(bytes, `${safeBase}.webp`, [{ name: 'WebP', extensions: ['webp'] }], 'image/webp');
        if (res.saved) s.addToast(`WebP exporté`, 'success', res.filePath);
      } else if (format === 'ico') {
        const res = await saveBytesSmart(await encodeIco(active), `${safeBase}.ico`, [{ name: 'ICO', extensions: ['ico'] }], 'image/x-icon');
        if (res.saved) s.addToast('ICO Windows exporté', 'success', res.filePath);
      } else if (format === 'bmp') {
        const c = imageDataToCanvas(active, scale, transparent ? null : bgColor);
        const res = await saveBytesSmart(encodeBmp(c.getContext('2d')!.getImageData(0, 0, c.width, c.height)), `${safeBase}.bmp`, [{ name: 'BMP', extensions: ['bmp'] }], 'image/bmp');
        if (res.saved) s.addToast('BMP exporté', 'success', res.filePath);
      } else if (format === 'svg-pixel') {
        const res = await saveBytesSmart(exportCrispPixelSvg(active, scale), `${safeBase}.svg`, [{ name: 'SVG', extensions: ['svg'] }], 'image/svg+xml');
        if (res.saved) s.addToast('SVG Pixel exporté', 'success', res.filePath);
      } else if (format === 'svg-anim') {
        const svg = exportAnimatedPixelSvg(frames.map((img, i) => ({ img, durationMs: s.frames[i]?.durationMs || 125 })), scale);
        const res = await saveBytesSmart(svg, `${safeBase}_anim.svg`, [{ name: 'SVG', extensions: ['svg'] }], 'image/svg+xml');
        if (res.saved) s.addToast('SVG Animé exporté', 'success', res.filePath);
      } else if (format === 'svg-vector') {
        const res = await saveBytesSmart(exportSmoothVectorSvg(active, { numberOfColors: 16, scale }), `${safeBase}_vector.svg`, [{ name: 'SVG', extensions: ['svg'] }], 'image/svg+xml');
        if (res.saved) s.addToast('SVG Vectoriel exporté', 'success', res.filePath);
      } else if (format === 'png-zip') {
        const items = frames.map((img, i) => ({ name: `${safeBase}_${String(i).padStart(2, '0')}`, imageData: img }));
        const res = await saveBytesSmart(await exportFramesZip(items, 'png', scale, bgColor), `${safeBase}_frames.zip`, [{ name: 'ZIP', extensions: ['zip'] }], 'application/zip');
        if (res.saved) s.addToast(`${frames.length} PNG exportés (ZIP)`, 'success', res.filePath);
      } else if (format === 'sheet') {
        const resSheet = buildSpriteSheet(frames, {
          layout: sheetLayout, padding: 2, scale, prefix: safeBase,
          tags: s.tags, layers: s.layers, frameDurations: s.frames.map((f) => f.durationMs),
          frameIds: s.frames.map((f) => f.id), frameCollisions: s.frameCollisions,
          soundEvents: useV5Store.getState().soundMarkers,
        });
        const saved = await saveBytesSmart(await canvasToUint8Array(resSheet.canvas, 'image/png'), `${safeBase}_sheet.png`, [{ name: 'PNG Atlas', extensions: ['png'] }], 'image/png');
        if (saved.saved && sheetAtlas !== 'none') {
          const map: Record<string, { ext: string; data: string }> = {
            unity: { ext: 'json', data: resSheet.unityJson },
            godot: { ext: 'tres', data: resSheet.godotTres },
            phaser3: { ext: 'json', data: resSheet.phaser3Json },
            pixijs: { ext: 'json', data: resSheet.pixiJson },
            unreal: { ext: 'json', data: resSheet.unrealJson },
            aseprite: { ext: 'json', data: resSheet.asepriteJson },
            typescript: { ext: 'ts', data: resSheet.typescriptDef },
            generic: { ext: 'json', data: resSheet.genericJson },
            css: { ext: 'css', data: resSheet.css },
          };
          const a = map[sheetAtlas];
          await saveBytesSmart(a.data, `${safeBase}_sheet_${sheetAtlas}.${a.ext}`, [{ name: a.ext.toUpperCase(), extensions: [a.ext] }], 'text/plain');
        }
        if (saved.saved) s.addToast(`Atlas ${sheetAtlas.toUpperCase()} exporté`, 'success', saved.filePath);
      } else if (format === 'gif') {
        const bytes = encodeGif(frames, { scale, fps: gifFps, loop: true, pingPong, transparent, bgColor });
        const res = await saveBytesSmart(bytes, `${safeBase}.gif`, [{ name: 'GIF', extensions: ['gif'] }], 'image/gif');
        if (res.saved) s.addToast(`GIF exporté (${Math.round(bytes.length / 1024)} KB)`, 'success', res.filePath);
      } else if (format === 'mp4' || format === 'webm' || format === 'mov') {
        let targetPath: string | null = null;
        if (window.kromaAPI && s.ffmpegAvailable) {
          const dlg = await window.kromaAPI.saveFile({ defaultPath: `${safeBase}.${format}`, filters: [{ name: format.toUpperCase(), extensions: [format] }] });
          if (dlg.canceled || !dlg.filePath) return setBusy(false);
          targetPath = dlg.filePath;
        }
        const res = await exportVideo(
          (idx) => imageDataToCanvas(frames[idx % frames.length], scale, format !== 'mp4' && transparent ? null : bgColor),
          Math.max(1, frames.length * videoLoops), outW, outH, gifFps, format, videoQuality, targetPath,
          (pct, lbl) => { setProgress(pct); setStatusMsg(lbl); },
          { codec: format === 'webm' ? 'vp9' : format === 'mov' ? 'prores4444' : videoCodec }
        );
        if (!res.ok) s.addToast(`Erreur export : ${res.error}`, 'error');
        else if (res.bytes) {
          const saved = await saveBytesSmart(res.bytes, `${safeBase}.${format}`, [{ name: format.toUpperCase(), extensions: [format] }], `video/${format}`);
          if (saved.saved) s.addToast(`${format.toUpperCase()} exporté`, 'success', saved.filePath);
        } else {
          s.addToast(`${format.toUpperCase()} rendu (${Math.round((res.size || 0) / 1024)} KB)`, 'success', res.outputPath);
        }
      } else if (format in INTER) {
        const f = INTER[format as InterFormat], bytes = await exportInter(format as InterFormat, scale);
        const res = await saveBytesSmart(bytes, `${safeBase}${format === 'spine' ? '_spine' : format === 'apng' || format === 'awebp' ? '_anim' : ''}.${f.ext}`, [{ name: f.name, extensions: [f.ext] }], f.mime);
        if (res.saved) s.addToast(`${f.name} exporté (${Math.max(1, Math.round(bytes.length / 1024))} Ko)`, 'success', res.filePath);
      } else if (format === 'k2d') {
        const json = projectJson();
        const res = await saveBytesSmart(json, `${safeBase}.k2d`, [{ name: 'Projet Kroma2D', extensions: ['k2d'] }], 'application/json');
        if (res.saved) { s.markClean(); s.addToast('Projet .k2d enregistré', 'success', res.filePath); }
      }
    } catch (e) { s.addToast(`Export impossible : ${(e as Error).message}`, 'error'); } finally { setBusy(false); }
  };

  return (
    <div className="flex flex-1 min-h-0 bg-[#18181a]">
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[13px] font-semibold text-[#e4e4e7]">Exportation & Game Engine Atlas</h2>
            <p className="text-[11px] text-[#71717a]">Unity, Godot 4 (.tres), Unreal Paper2D, Phaser 3, PixiJS, Aseprite, TypeScript (.ts), Normal Map 2D, H.264/H.265, WebM, Seq. PNG & .k2d</p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[3px] bg-[#222225] border border-[#333338] text-[10px] text-[#a1a1aa]">
            <span className={`w-[6px] h-[6px] rounded-full ${s.ffmpegAvailable ? 'bg-[#4ade80]' : 'bg-[#71717a]'}`} />
            {s.ffmpegAvailable ? 'FFmpeg actif' : 'Mode WebCodecs'}
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
          {FORMAT_CARDS.map((card) => {
            const active = format === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setFormat(card.id)}
                className={`p-2.5 rounded-[3px] border text-left cursor-pointer transition-colors space-y-1 ${
                  active ? 'bg-[#34343a] border-[#a1a1aa] text-white' : 'bg-[#222225] border-[#333338] text-[#d4d4d8] hover:border-[#52525b]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={active ? 'text-white' : 'text-[#a1a1aa]'}>{card.icon}</span>
                  <span className="text-[9px] font-mono px-1 py-[1px] rounded-[2px] bg-[#18181a] border border-[#333338] text-[#a1a1aa]">{card.tag}</span>
                </div>
                <div className="text-[11px] font-semibold">{card.title}</div>
                <div className="text-[10px] text-[#71717a]">{card.desc}</div>
              </button>
            );
          })}
        </div>

        {/* v4.0 Live-Sync / Hot-Reload Panel + Dev Actions */}
        <div className="bg-[#222225] border border-[#333338] rounded-[3px] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-semibold text-[#e4e4e7]">Live-Sync / Hot-Reload (Auto-Export à chaque Ctrl+S)</div>
              <div className="text-[10px] text-[#71717a]">Met à jour automatiquement Sprite Sheet, Normal Map & Hitboxes JSON dans votre repo Unity/Godot/Unreal.</div>
            </div>
            <div className="flex items-center gap-1.5">
              <ProButton compact onClick={() => s.setModal('showCodeGenModal', true)}><Code2 size={11} /> Code d'Intégration</ProButton>
              <ProButton compact onClick={() => s.setModal('showBatchModal', true)}><Layers size={11} /> Traitement par Lots</ProButton>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ProToggle compact checked={s.liveSync.enabled} onChange={(v) => s.updateLiveSync({ enabled: v })} label="Actif" />
            <ProSelect
              compact className="w-36" value={s.liveSync.engine}
              options={[
                { value: 'unity', label: 'Unity JSON' },
                { value: 'godot', label: 'Godot 4 (.tres)' },
                { value: 'unreal', label: 'Unreal Paper2D' },
                { value: 'phaser3', label: 'Phaser 3 JSON' },
                { value: 'pixijs', label: 'PixiJS JSON' },
                { value: 'aseprite', label: 'Aseprite JSON' },
                { value: 'typescript', label: 'TypeScript (.ts)' },
              ]}
              onChange={(v) => s.updateLiveSync({ engine: v as LiveSyncEngine })}
            />
            <ProToggle compact checked={s.liveSync.includeNormalMap} onChange={(v) => s.updateLiveSync({ includeNormalMap: v })} label="Normal Map" />
            <ProToggle compact checked={s.liveSync.includeHitboxes} onChange={(v) => s.updateLiveSync({ includeHitboxes: v })} label="Hitboxes" />
            <ProButton compact onClick={async () => {
              const res = await window.kromaAPI?.selectFolder({ title: 'Dossier projet moteur de jeu (Live-Sync)' });
              if (res && !res.canceled && res.folderPath) s.updateLiveSync({ targetFolder: res.folderPath, enabled: true });
            }}>
              <FolderOpen size={11} /> {s.liveSync.targetFolder ? 'Changer dossier' : 'Lier dossier'}
            </ProButton>
            <ProButton compact variant="primary" disabled={!s.liveSync.targetFolder} onClick={async () => {
              const out = await runLiveSyncExport({
                config: s.liveSync, projectName: s.projectName, frames: s.getAllCompositeFrames(),
                frameIds: s.frames.map((f) => f.id), frameDurations: s.frames.map((f) => f.durationMs),
                tags: s.tags, layers: s.layers, frameCollisions: s.frameCollisions,
              });
              if (out.ok) { s.updateLiveSync({ lastSyncAt: Date.now() }); s.addToast(`Live-Sync OK (${out.count} fichiers)`, 'success', s.liveSync.targetFolder); }
              else s.addToast(out.error || 'Erreur Live-Sync', 'error');
            }}>
              <RefreshCw size={11} /> Sync
            </ProButton>
          </div>
          {s.liveSync.targetFolder && (
            <div className="text-[10px] font-mono text-[#71717a] truncate">Dossier lié : {s.liveSync.targetFolder}</div>
          )}
        </div>
      </div>

      <aside className="w-[290px] bg-[#1e1e21] border-l border-[#333338] p-3 flex flex-col gap-3 shrink-0 overflow-y-auto">
        <div className="h-40 rounded-[3px] checker-bg border border-[#333338] flex items-center justify-center relative">
          <img src={previewUrl} alt="preview" className="max-w-full max-h-28 object-contain pixelated" />
          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-[2px] bg-[#18181a]/90 border border-[#333338] text-[9px] font-mono text-[#a1a1aa]">{outW}×{outH}px</span>
        </div>

        <div className="space-y-1.5">
          <div className="text-[10px] uppercase tracking-wider text-[#71717a] font-semibold">Échelle</div>
          <div className="grid grid-cols-6 gap-1">
            {[1, 2, 4, 8, 12, 16].map((sc) => (
              <ProButton key={sc} compact active={scale === sc} onClick={() => setScale(sc)}>{sc}×</ProButton>
            ))}
          </div>
        </div>

        {format === 'normalmap' && (
          <div className="bg-[#222225] border border-[#333338] rounded-[3px] p-2">
            <BlenderSlider compact label="Relief" value={normalStrength} min={0.5} max={6} step={0.1} onChange={setNormalStrength} />
          </div>
        )}

        {!['svg-pixel', 'svg-anim', 'svg-vector', 'k2d', 'ico', 'normalmap'].includes(format) && (
          <div className="bg-[#222225] border border-[#333338] rounded-[3px] p-2 space-y-2">
            {format !== 'jpg' && format !== 'mp4' && <ProToggle compact checked={transparent} onChange={setTransparent} label="Fond transparent (Alpha)" />}
            {(!transparent || format === 'jpg' || format === 'mp4') && (
              <div className="flex items-center justify-between text-[11px] text-[#a1a1aa]">
                <span>Couleur fond</span><ProColorButton value={bgColor} onChange={setBgColor} size={20} />
              </div>
            )}
          </div>
        )}

        {(format === 'gif' || format === 'mp4' || format === 'webm' || format === 'mov') && (
          <div className="bg-[#222225] border border-[#333338] rounded-[3px] p-2 space-y-2">
            <BlenderSlider compact label="FPS" value={gifFps} min={1} max={60} onChange={setGifFps} />
            {format === 'gif' ? (
              <ProToggle compact checked={pingPong} onChange={setPingPong} label="Boucle Ping-Pong" />
            ) : (
              <>
                <BlenderSlider compact label="Boucles" value={videoLoops} min={1} max={20} onChange={setVideoLoops} />
                {format === 'mp4' && <ProSelect compact value={videoCodec} options={codecOptions(hwEncoders)} onChange={(v) => setVideoCodec(v)} />}
                <ProSelect compact value={videoQuality} options={[{ value: 'low', label: 'Légère' }, { value: 'medium', label: 'Moyenne' }, { value: 'high', label: 'Haute' }, { value: 'lossless', label: 'Ultra' }]} onChange={(v) => setVideoQuality(v)} />
              </>
            )}
          </div>
        )}

        {format === 'sheet' && (
          <div className="bg-[#222225] border border-[#333338] rounded-[3px] p-2 space-y-2">
            <ProSelect compact value={sheetLayout} options={[{ value: 'packed', label: 'Auto-Packed (Optimisé)' }, { value: 'horizontal', label: 'Horizontal' }, { value: 'vertical', label: 'Vertical' }, { value: 'grid', label: 'Grille' }]} onChange={(v) => setSheetLayout(v)} />
            <ProSelect
              compact value={sheetAtlas}
              options={[
                { value: 'aseprite', label: 'Aseprite JSON' },
                { value: 'unity', label: 'Unity JSON' },
                { value: 'godot', label: 'Godot 4 (.tres)' },
                { value: 'unreal', label: 'Unreal Paper2D' },
                { value: 'phaser3', label: 'Phaser 3 JSON' },
                { value: 'pixijs', label: 'PixiJS JSON' },
                { value: 'typescript', label: 'TypeScript (.ts)' },
                { value: 'generic', label: 'JSON Générique' },
                { value: 'css', label: 'CSS Sprites' },
                { value: 'none', label: 'PNG seul' },
              ]}
              onChange={(v) => setSheetAtlas(v)}
            />
          </div>
        )}

        <div className="mt-auto space-y-2 pt-2 border-t border-[#333338]">
          {busy && (
            <div className="space-y-1">
              <div className="h-1.5 bg-[#151517] rounded-[1px] overflow-hidden border border-[#333338]"><div className="h-full bg-[#e4e4e7]" style={{ width: `${progress}%` }} /></div>
              <div className="text-[10px] font-mono text-[#a1a1aa] text-center">{statusMsg}</div>
            </div>
          )}
          <ProButton variant="primary" className="w-full h-[28px]" disabled={busy} onClick={handleExport}>
            <Download size={13} /> Exporter {format.toUpperCase()}
          </ProButton>
          <ProButton compact className="w-full" onClick={() => s.setWorkspace('scene')}>
            Exporter une scène complète (MP4)
          </ProButton>
        </div>
      </aside>
    </div>
  );
};
