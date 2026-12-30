import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bone,
  Boxes,
  Camera,
  Clapperboard,
  Diamond,
  Eye,
  EyeOff,
  Film,
  Music,
  Pause,
  Play,
  Plus,
  Sparkles,
  Subtitles,
  Sun,
  Trash2,
  Type,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getMitAssetById, getMitAssets } from '../assets/mitAssetsData';
import { celKey, useStudioStore } from '../store/useStudioStore';
import { registerViewportCapture, useV5Store } from '../store/useV5Store';
import {
  AudioCategory,
  CameraProperty,
  ColorGradingLut,
  DEFAULT_COLOR_GRADING,
  DEFAULT_GI_SETTINGS,
  EasingType,
  ParticlePreset,
  SceneBgKind,
  SceneProperty,
  ShotTransition,
} from '../types/studio';
import {
  RenderSceneAssets,
  evaluateCamera,
  evaluateTrackTransform,
  generateParticleSpriteFrames,
  renderSceneToCanvas,
} from '../engine/sceneRenderer';
import {
  AudioTimelinePlayer,
  analyzeLipSync,
  decodeAudioBufferData,
} from '../engine/audioEngine';
import { VideoAudioTrackInput, encodeGif, exportVideo, saveBytesSmart } from '../engine/exportEngine';
import { finalSceneRenderer, SceneCompositor } from '../engine/v6/sceneComp';
import { codecOptions } from '../engine/v6/codecs';
import { useV6Store } from '../store/useV6Store';
import {
  BlenderSlider,
  ProButton,
  ProColorButton,
  ProIconButton,
  ProSection,
  ProSelect,
  ProToggle,
} from './ui/ProControls';

const RES_OPTIONS = [
  { value: '1280x720', label: '1280×720 (HD)' },
  { value: '1920x1080', label: '1920×1080 (Full HD)' },
  { value: '3840x2160', label: '3840×2160 (4K UHD)' },
  { value: '1080x1080', label: '1080×1080 (Carré)' },
  { value: '1080x1920', label: '1080×1920 (Vertical)' },
  { value: '640x360', label: '640×360 (Léger)' },
];

const WaveformMiniCanvas: React.FC<{ peaks: number[]; muted?: boolean }> = ({ peaks, muted }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    const n = peaks.length || 1;
    const w = c.width / n;
    ctx.fillStyle = muted ? 'rgba(113,113,122,0.4)' : 'rgba(228,228,231,0.65)';
    peaks.forEach((p, i) => {
      const h = Math.max(1, p * (c.height - 2));
      ctx.fillRect(i * w, (c.height - h) / 2, Math.max(1, w - 0.5), h);
    });
  }, [peaks, muted]);
  return <canvas ref={ref} width={320} height={18} className="w-full h-[18px] pointer-events-none" />;
};

export const SceneVideoWorkspace: React.FC = () => {
  const s = useStudioStore();
  const scene = s.sceneProject;
  const grading = scene.grading || DEFAULT_COLOR_GRADING;
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const audioPlayerRef = useRef<AudioTimelinePlayer | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [renderPct, setRenderPct] = useState(0);
  const [renderLabel, setRenderLabel] = useState('');
  const [easingChoice, setEasingChoice] = useState<EasingType>('easeInOut');
  const [codecChoice, setCodecChoice] = useState('h264');
  const [hwEncoders, setHwEncoders] = useState<string[]>([]);
  const compRef = useRef<SceneCompositor | null>(null);
  const [compReady, setCompReady] = useState(0);
  const { compEnabled, compGraph, compPlate, compDepth, setComp } = useV6Store();
  const [selectedShotId, setSelectedShotId] = useState<string | null>(scene.shots?.[0]?.id || null);
  const draggingRef = useRef<{ trackId: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const mitAssets = useMemo(() => getMitAssets(), []);

  useEffect(() => {
    audioPlayerRef.current = new AudioTimelinePlayer();
    const unreg = registerViewportCapture('scene', () => previewCanvasRef.current?.toDataURL('image/png') || null);
    return () => { unreg(); audioPlayerRef.current?.stop(); };
  }, []);

  useEffect(() => { window.kromaAPI?.videoEncoders().then(setHwEncoders).catch(() => {}); return () => { compRef.current?.dispose(); compRef.current = null; }; }, []);
  const lutKey = compGraph.nodes.map((n) => n.params.lut || '').join('|');
  useEffect(() => {
    if (!compEnabled) { compRef.current?.dispose(); compRef.current = null; setCompReady((n) => n + 1); return; }
    compRef.current ??= new SceneCompositor();
    compRef.current.prepare(compGraph, compPlate, compDepth).then(() => setCompReady((n) => n + 1)).catch((e) => s.addToast(`Compositeur : ${e.message}`, 'error'));
  }, [compEnabled, lutKey, compPlate, compDepth]);

  const getRenderAssets = (): RenderSceneAssets => {
    const st = useStudioStore.getState();
    const activeFrame = st.frames[st.activeFrameIndex];
    return {
      projectFrames: st.getAllCompositeFrames(),
      projectFps: st.fps,
      projectTags: st.tags,
      getMitAssetFrames: (assetId) => {
        const a = getMitAssetById(assetId);
        return a ? { frames: a.frames, fps: a.fps } : null;
      },
      getSymbolFrames: (symId) => {
        const sym = st.symbols.find((x) => x.id === symId);
        return sym ? { frames: sym.frames, fps: sym.fps } : null;
      },
      rig: st.rig,
      getRigLayerImage: (lid) => (activeFrame ? st.cels[celKey(activeFrame.id, lid)] || null : null),
      getCachedImage: (dataUrl) => {
        let im = imgCacheRef.current.get(dataUrl);
        if (!im) { im = new Image(); im.src = dataUrl; imgCacheRef.current.set(dataUrl, im); }
        return im;
      },
    };
  };

  useEffect(() => {
    const c = previewCanvasRef.current;
    if (!c) return;
    if (c.width !== scene.width || c.height !== scene.height) { c.width = scene.width; c.height = scene.height; }
    const ctx = c.getContext('2d')!;
    renderSceneToCanvas(ctx, scene, s.sceneTime, getRenderAssets(), compEnabled ? null : s.selectedTrackId);
    if (compEnabled && compRef.current) { const o = compRef.current.render(compGraph, c, s.sceneTime); ctx.clearRect(0, 0, c.width, c.height); ctx.drawImage(o, 0, 0); }
  }, [scene, s.sceneTime, s.selectedTrackId, s.canvasVersion, s.symbols, s.rig, compEnabled, compGraph, compReady]);

  useEffect(() => {
    if (!s.scenePlaying) {
      audioPlayerRef.current?.stop();
      return;
    }
    audioPlayerRef.current?.playFrom(scene.audioTracks || [], s.sceneTime).catch(() => {});
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const st = useStudioStore.getState();
      const next = st.sceneTime + dt;
      if (next > st.sceneProject.duration) {
        st.setSceneTime(0);
        audioPlayerRef.current?.playFrom(st.sceneProject.audioTracks || [], 0).catch(() => {});
      } else {
        st.setSceneTime(next);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [s.scenePlaying]);

  const selectedTrack = scene.tracks.find((t) => t.id === s.selectedTrackId) || null;
  const evalSelected = selectedTrack ? evaluateTrackTransform(selectedTrack, s.sceneTime) : null;
  const evalCam = evaluateCamera(scene.camera, s.sceneTime);
  const selectedShot = (scene.shots || []).find((sh) => sh.id === selectedShotId) || scene.shots?.[0] || null;

  const handleImportAudio = async (category: AudioCategory = 'voice') => {
    let base64 = '', name = 'audio.wav', filePath: string | undefined, mime = 'audio/wav';
    if (window.kromaAPI) {
      const res = await window.kromaAPI.openAudio();
      if (res.canceled || !res.base64) return;
      base64 = res.base64;
      name = res.name || 'audio.wav';
      filePath = res.filePath;
      mime = res.mimeType || 'audio/wav';
    } else {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'audio/*';
      const picked = await new Promise<File | null>((r) => {
        input.onchange = () => r(input.files?.[0] || null);
        input.click();
      });
      if (!picked) return;
      name = picked.name;
      mime = picked.type || 'audio/wav';
      const ab = await picked.arrayBuffer();
      const bin = new Uint8Array(ab);
      let str = '';
      for (let i = 0; i < bin.length; i++) str += String.fromCharCode(bin[i]);
      base64 = btoa(str);
    }

    const binStr = atob(base64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    const decoded = await decodeAudioBufferData(bytes.buffer, 140);

    s.addAudioTrack({
      name,
      category,
      filePath,
      dataUrl: `data:${mime};base64,${base64}`,
      durationSec: Number(decoded.durationSec.toFixed(2)),
      startSec: 0,
      trimStartSec: 0,
      trimEndSec: Number(decoded.durationSec.toFixed(2)),
      volume: 1,
      fadeInSec: 0.05,
      fadeOutSec: 0.15,
      muted: false,
      waveformPeaks: decoded.peaks,
    });
    s.addToast(`Audio "${name}" importé (${decoded.durationSec.toFixed(1)}s)`, 'success');
  };

  const runLipSyncForTrack = (trackId: string) => {
    const tr = (scene.audioTracks || []).find((a) => a.id === trackId);
    if (!tr) return;
    const states = analyzeLipSync(tr.waveformPeaks, tr.durationSec, s.fps);
    s.applyLipSyncToProject(states, { closed: 0, half: 1, open: 2, o: 3 });
  };

  const handleRenderVideo = async (format: 'mp4' | 'webm' | 'mov' | 'gif' | 'png-seq') => {
    if (rendering) return;
    s.setScenePlaying(false);
    const totalFrames = Math.max(1, Math.round(scene.duration * scene.fps));
    let targetPath: string | null = null;
    if (format === 'png-seq' && window.kromaAPI) {
      const dlg = await window.kromaAPI.selectFolder({ title: 'Choisir le dossier pour la Séquence PNG' });
      if (dlg.canceled || !dlg.folderPath) return;
      targetPath = dlg.folderPath;
    } else if (format !== 'gif' && window.kromaAPI && s.ffmpegAvailable) {
      const dlg = await window.kromaAPI.saveFile({
        title: `Exporter ${format.toUpperCase()}`,
        defaultPath: `${s.projectName.replace(/[^a-zA-Z0-9_-]/g, '_')}_cinema.${format}`,
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      });
      if (dlg.canceled || !dlg.filePath) return;
      targetPath = dlg.filePath;
    }

    setRendering(true); setRenderPct(0); setRenderLabel(`Préparation (${totalFrames}f)...`);

    const audioInputs: VideoAudioTrackInput[] = (scene.audioTracks || [])
      .filter((a) => !a.muted)
      .map((a) => ({
        filePath: a.filePath,
        base64: a.dataUrl?.includes(',') ? a.dataUrl.split(',')[1] : undefined,
        ext: a.name.toLowerCase().endsWith('.mp3') ? '.mp3' : a.name.toLowerCase().endsWith('.ogg') ? '.ogg' : '.wav',
        startSec: a.startSec,
        trimStartSec: a.trimStartSec,
        trimEndSec: a.trimEndSec,
        volume: a.volume,
        fadeInSec: a.fadeInSec,
        fadeOutSec: a.fadeOutSec,
        muted: a.muted,
      }));

    let renderer: Awaited<ReturnType<typeof finalSceneRenderer>> | null = null;
    try {
      const final = renderer = await finalSceneRenderer(scene);
      if (format === 'gif') {
        const gifFps = Math.min(20, scene.fps);
        const gifTotal = Math.max(1, Math.round(scene.duration * gifFps));
        const sc = Math.min(1, 560 / Math.max(scene.width, scene.height));
        const gw = Math.max(16, Math.round(scene.width * sc));
        const gh = Math.max(16, Math.round(scene.height * sc));
        const gc = document.createElement('canvas');
        gc.width = gw; gc.height = gh;
        const gCtx = gc.getContext('2d')!;
        const framesData: ImageData[] = [];
        for (let i = 0; i < gifTotal; i++) {
          gCtx.clearRect(0, 0, gw, gh);
          gCtx.drawImage(final.render(i / gifFps), 0, 0, gw, gh);
          framesData.push(gCtx.getImageData(0, 0, gw, gh));
          setRenderPct(Math.round(((i + 1) / gifTotal) * 80));
        }
        const bytes = encodeGif(framesData, { scale: 1, fps: gifFps, loop: true, pingPong: false, transparent: false, bgColor: scene.bgColor1 });
        const saved = await saveBytesSmart(bytes, `${s.projectName}_cinema.gif`, [{ name: 'GIF', extensions: ['gif'] }], 'image/gif');
        if (saved.saved) s.addToast('GIF animé exporté', 'success', saved.filePath);
      } else {
        const res = await exportVideo(
          (idx) => final.render(idx / scene.fps),
          totalFrames, scene.width, scene.height, scene.fps, format, 'high', targetPath,
          (pct, lbl) => { setRenderPct(pct); setRenderLabel(lbl); },
          { codec: format === 'webm' ? 'vp9' : format === 'mov' ? 'prores4444' : codecChoice, audioTracks: audioInputs, durationSec: scene.duration }
        );
        if (!res.ok) s.addToast(`Erreur rendu : ${res.error}`, 'error');
        else if (res.bytes) {
          const saved = await saveBytesSmart(res.bytes, `${s.projectName}_cinema.${format}`, [{ name: format.toUpperCase(), extensions: [format] }], `video/${format}`);
          if (saved.saved) s.addToast(`Vidéo ${format.toUpperCase()} exportée`, 'success', saved.filePath);
        } else {
          s.addToast(`Export ${format.toUpperCase()} terminé (${Math.round((res.size || 0) / 1024)} KB)`, 'success', res.outputPath);
        }
      }
    } catch (e: any) {
      s.addToast(`Erreur rendu : ${e.message || e}`, 'error');
    } finally { renderer?.dispose(); setRendering(false); }
  };

  const exportParticlesToSpriteTab = () => {
    if (!selectedTrack || selectedTrack.kind !== 'particles') return;
    const seq = generateParticleSpriteFrames({
      preset: selectedTrack.particlePreset || 'sparks',
      width: 48, height: 48, frames: 8,
      color: selectedTrack.particleColor || '#e4e4e7',
      colorEnd: selectedTrack.particleColorEnd || '#71717a',
      count: Math.min(60, selectedTrack.particleCount || 28),
      speed: selectedTrack.particleSpeed ?? 1,
      gravity: selectedTrack.particleGravity ?? 0.2,
    });
    s.openFramesInNewTab(`FX_${selectedTrack.particlePreset || 'particles'}`, seq, 10, 'animate');
    s.addToast(`Particules exportées (${seq.length}f)`, 'success');
  };

  const camRows: { prop: CameraProperty; label: string; min: number; max: number; step: number; val: number; unit?: string }[] = [
    { prop: 'x', label: 'Pan X', min: -800, max: 800, step: 5, val: Math.round(evalCam.x) },
    { prop: 'y', label: 'Pan Y', min: -500, max: 500, step: 5, val: Math.round(evalCam.y) },
    { prop: 'zoom', label: 'Zoom', min: 0.4, max: 3, step: 0.05, val: Number(evalCam.zoom.toFixed(2)), unit: '×' },
    { prop: 'rotation', label: 'Rot.', min: -45, max: 45, step: 1, val: Math.round(evalCam.rotation), unit: '°' },
    { prop: 'shake', label: 'Shake', min: 0, max: 1, step: 0.05, val: Number(evalCam.shake.toFixed(2)) },
  ];

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      {/* Cinema Top Bar */}
      <div className="h-[34px] bg-[#222225] border-b border-[#333338] px-2.5 flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 shrink-0">
          <Clapperboard size={13} className="text-[#a1a1aa]" />
          <ProSelect compact className="w-36" value={`${scene.width}x${scene.height}`} options={RES_OPTIONS} onChange={(v) => { const [w, h] = v.split('x').map(Number); s.updateScene({ width: w, height: h }); }} />
          <ProSelect compact className="w-24" value={scene.fps} options={[{ value: 24, label: '24 FPS Ciné' }, { value: 30, label: '30 FPS' }, { value: 60, label: '60 FPS' }]} onChange={(v) => s.updateScene({ fps: Number(v) })} />
          <ProSelect compact className="w-20" value={codecChoice} options={codecOptions(hwEncoders)} onChange={(v) => setCodecChoice(v)} />
          <div className="w-20"><BlenderSlider compact label="Dur." value={scene.duration} min={1} max={30} step={0.5} unit="s" onChange={(v) => s.updateScene({ duration: v })} /></div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <ProToggle compact checked={compEnabled} onChange={(v) => setComp({ compEnabled: v })} label="Compositeur" />
          <ProButton compact onClick={() => s.setModal('showBatchModal', true)}>Batch</ProButton>
          {rendering ? (
            <div className="flex items-center gap-2 px-2.5 h-[22px] rounded-[3px] bg-[#1b1b1e] border border-[#4a4a52] text-[10px] text-[#e4e4e7]">
              <div className="w-24 h-1.5 bg-[#2e2e32] rounded-[1px] overflow-hidden"><div className="h-full bg-[#e4e4e7]" style={{ width: `${renderPct}%` }} /></div>
              <span className="font-mono">{renderPct}% {renderLabel}</span>
            </div>
          ) : (
            <>
              <ProButton compact onClick={() => handleRenderVideo('png-seq')}>Seq. PNG</ProButton>
              <ProButton compact onClick={() => handleRenderVideo('gif')}><Film size={11} /> GIF</ProButton>
              <ProButton compact onClick={() => handleRenderVideo('webm')}><Video size={11} /> WebM</ProButton>
              <ProButton compact onClick={() => handleRenderVideo('mov')}><Video size={11} /> ProRes</ProButton>
              <ProButton compact variant="primary" onClick={() => handleRenderVideo('mp4')}><Video size={11} /> Rendre MP4</ProButton>
            </>
          )}
        </div>
      </div>

      {/* Main Viewport + Cinema Inspector */}
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 bg-[#141416] flex items-center justify-center p-4 overflow-hidden relative">
          <canvas
            ref={previewCanvasRef}
            onPointerDown={(e) => {
              if (!selectedTrack || selectedTrack.locked) return;
              const tr = evaluateTrackTransform(selectedTrack, s.sceneTime);
              draggingRef.current = { trackId: selectedTrack.id, startX: e.clientX, startY: e.clientY, origX: tr.x, origY: tr.y };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current || !previewCanvasRef.current) return;
              const rect = previewCanvasRef.current.getBoundingClientRect();
              const ratio = scene.width / Math.max(1, rect.width);
              s.updateSceneTrack(draggingRef.current.trackId, {
                x: Math.round(draggingRef.current.origX + (e.clientX - draggingRef.current.startX) * ratio),
                y: Math.round(draggingRef.current.origY + (e.clientY - draggingRef.current.startY) * ratio),
              });
            }}
            onPointerUp={() => { draggingRef.current = null; }}
            className="max-w-full max-h-full border border-[#3a3a40] shadow-2xl cursor-grab active:cursor-grabbing"
          />
          <div className="absolute top-2 left-2.5 px-1.5 py-0.5 rounded-[2px] bg-[#18181a]/90 border border-[#333338] text-[10px] font-mono text-[#a1a1aa]">
            {scene.width}×{scene.height} · {scene.fps}fps · Z:{evalCam.zoom.toFixed(2)}× · {s.sceneTime.toFixed(2)}s{grading.cinemascope219 ? ' · 21:9' : ''}
          </div>
        </div>

        <aside className="w-[282px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          {selectedTrack && evalSelected && (
            <>
              <div className="h-[28px] px-2 border-b border-[#333338] bg-[#222225] flex items-center justify-between gap-1">
                <input value={selectedTrack.name} onChange={(e) => s.updateSceneTrack(selectedTrack.id, { name: e.target.value })} className="bg-transparent font-semibold text-[#e4e4e7] text-[11px] outline-none flex-1 min-w-0" />
                <ProIconButton size="sm" onClick={() => s.deleteSceneTrack(selectedTrack.id)} className="hover:text-[#f87171]"><Trash2 size={11} /></ProIconButton>
              </div>

              <ProSection
                title="Transformations & Parallaxe 2.5D"
                rightSlot={
                  <ProSelect
                    compact className="w-20" value={easingChoice}
                    options={[{ value: 'linear', label: 'Linear' }, { value: 'easeIn', label: 'Ease In' }, { value: 'easeOut', label: 'Ease Out' }, { value: 'easeInOut', label: 'Ease I/O' }, { value: 'bounce', label: 'Bounce' }, { value: 'step', label: 'Step' }]}
                    onChange={(v) => setEasingChoice(v)}
                  />
                }
              >
                <BlenderSlider compact label="Prof. Z" value={selectedTrack.zDepth ?? 0} min={-5} max={5} step={0.25} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { zDepth: v })} />
                {(
                  [
                    { prop: 'x', label: 'Pos X', min: -1200, max: 1200, step: 1, val: Math.round(evalSelected.x) },
                    { prop: 'y', label: 'Pos Y', min: -800, max: 800, step: 1, val: Math.round(evalSelected.y) },
                    { prop: 'scaleX', label: 'Éch. X', min: 0.1, max: 20, step: 0.1, val: Number(evalSelected.scaleX.toFixed(2)) },
                    { prop: 'scaleY', label: 'Éch. Y', min: 0.1, max: 20, step: 0.1, val: Number(evalSelected.scaleY.toFixed(2)) },
                    { prop: 'rotation', label: 'Rot.', min: -360, max: 360, step: 1, val: Math.round(evalSelected.rotation), unit: '°' },
                    { prop: 'opacity', label: 'Opacité', min: 0, max: 1, step: 0.05, val: Number(evalSelected.opacity.toFixed(2)) },
                  ] as { prop: SceneProperty; label: string; min: number; max: number; step: number; val: number; unit?: string }[]
                ).map((row) => (
                  <div key={row.prop} className="flex items-center gap-1">
                    <div className="flex-1"><BlenderSlider compact label={row.label} value={row.val} min={row.min} max={row.max} step={row.step} unit={row.unit || ''} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { [row.prop]: v })} /></div>
                    <ProIconButton size="sm" onClick={() => s.addSceneKeyframe(selectedTrack.id, row.prop, row.val, s.sceneTime, easingChoice)} title={`Insérer clé ${row.label}`}><Diamond size={10} /></ProIconButton>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <ProToggle compact checked={selectedTrack.flipX} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { flipX: v })} label="Flip X" />
                  <ProToggle compact checked={selectedTrack.pixelated} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { pixelated: v })} label="Pixel" />
                  <ProToggle compact checked={selectedTrack.receiveLighting !== false} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { receiveLighting: v })} label="Lumières" />
                  <ProToggle compact checked={Boolean(selectedTrack.isOccluder)} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { isOccluder: v })} label="Occluder (Ombre)" />
                  <ProToggle compact checked={Boolean(selectedTrack.isEmissive)} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { isEmissive: v })} label="Émissif (GI)" />
                </div>
              </ProSection>

              {selectedTrack.kind === 'text' && (
                <ProSection title="Texte">
                  <input value={selectedTrack.text || ''} onChange={(e) => s.updateSceneTrack(selectedTrack.id, { text: e.target.value })} className="w-full h-[22px] px-2 rounded-[3px] bg-[#151517] border border-[#333338] text-[11px] outline-none" />
                  <div className="flex items-center gap-1.5">
                    <ProColorButton value={selectedTrack.textColor || '#e4e4e7'} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { textColor: v })} size={20} />
                    <ProColorButton value={selectedTrack.textOutline || '#18181a'} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { textOutline: v })} size={20} />
                    <div className="flex-1"><BlenderSlider compact label="Taille" value={selectedTrack.fontSize || 48} min={12} max={200} unit="px" onChange={(v) => s.updateSceneTrack(selectedTrack.id, { fontSize: v })} /></div>
                  </div>
                </ProSection>
              )}

              {selectedTrack.kind === 'particles' && (
                <ProSection title="Particules 2D" defaultOpen={false}>
                  <ProSelect
                    compact value={selectedTrack.particlePreset || 'sparks'}
                    options={[{ value: 'sparks', label: 'Étincelles' }, { value: 'dust', label: 'Poussière' }, { value: 'smoke', label: 'Fumée' }, { value: 'fire', label: 'Feu' }, { value: 'rain', label: 'Pluie' }, { value: 'snow', label: 'Neige' }, { value: 'aura', label: 'Aura' }, { value: 'stars', label: 'Étoiles' }]}
                    onChange={(v) => s.updateSceneTrack(selectedTrack.id, { particlePreset: v as ParticlePreset })}
                  />
                  <div className="flex items-center gap-1.5">
                    <ProColorButton value={selectedTrack.particleColor || '#e4e4e7'} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { particleColor: v })} size={20} />
                    <ProColorButton value={selectedTrack.particleColorEnd || '#71717a'} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { particleColorEnd: v })} size={20} />
                    <div className="flex-1"><BlenderSlider compact label="Nb" value={selectedTrack.particleCount || 45} min={10} max={200} onChange={(v) => s.updateSceneTrack(selectedTrack.id, { particleCount: v })} /></div>
                  </div>
                  <ProButton compact className="w-full" onClick={exportParticlesToSpriteTab}><Sparkles size={10} /> Exporter → Sprites</ProButton>
                </ProSection>
              )}
            </>
          )}

          {/* v5.0 2D Global Illumination, Raycast Shadows, God Rays & Day/Night Cycle */}
          <ProSection title="GI 2D, Ombres Raycast & Jour/Nuit" defaultOpen={false}>
            {(() => {
              const gi = scene.gi || DEFAULT_GI_SETTINGS;
              const setGi = (p: Partial<typeof gi>) => {
                const next = { ...gi, ...p };
                s.updateScene({ gi: next });
                useV5Store.getState().updateGI(next);
              };
              return (
                <>
                  <div className="grid grid-cols-2 gap-1.5">
                    <ProToggle compact checked={gi.enabled} onChange={(v) => setGi({ enabled: v })} label="Activer GI 2D" />
                    <ProToggle compact checked={gi.raycastShadows} onChange={(v) => setGi({ raycastShadows: v })} label="Ombres Raycast" />
                    <ProToggle compact checked={gi.giBounceEnabled} onChange={(v) => setGi({ giBounceEnabled: v })} label="Bounce Émissif" />
                    <ProToggle compact checked={gi.godRaysEnabled} onChange={(v) => setGi({ godRaysEnabled: v })} label="God Rays 2D" />
                  </div>
                  <BlenderSlider compact label="Heure" value={Number(gi.timeOfDay.toFixed(1))} min={0} max={24} step={0.5} unit="h" onChange={(v) => setGi({ timeOfDay: v })} />
                  <BlenderSlider compact label="Cycle" value={Number(gi.dayNightCycleSpeed.toFixed(1))} min={0} max={4} step={0.2} unit="h/s" onChange={(v) => setGi({ dayNightCycleSpeed: v })} />
                  <BlenderSlider compact label="GI Int." value={Number(gi.giIntensity.toFixed(2))} min={0} max={2} step={0.05} onChange={(v) => setGi({ giIntensity: v })} />
                  <BlenderSlider compact label="Ombre" value={Number(gi.shadowSoftness.toFixed(2))} min={0} max={1} step={0.05} onChange={(v) => setGi({ shadowSoftness: v })} />
                  <BlenderSlider compact label="Brouil." value={Number(gi.fogDensity.toFixed(2))} min={0} max={0.8} step={0.04} onChange={(v) => setGi({ fogDensity: v })} />
                  <ProToggle compact checked={gi.dustMotes} onChange={(v) => setGi({ dustMotes: v })} label="Poussière Volumétrique" />
                </>
              );
            })()}
          </ProSection>

          {/* 2D Dynamic Lighting (Normal Maps) */}
          <ProSection title={`Lumières 2D (${(scene.lights || []).length})`} defaultOpen={false} rightSlot={<Sun size={11} className="text-[#71717a]" />}>
            <div className="flex gap-1">
              <ProButton compact className="flex-1" onClick={() => s.addLight2D({ name: 'Point Light', kind: 'point', x: 80, y: -40, z: 90, radius: 520, angle: 0, spread: 180, color: '#ffffff', intensity: 1.6, enabled: true })}>+ Point</ProButton>
              <ProButton compact className="flex-1" onClick={() => s.addLight2D({ name: 'Projecteur', kind: 'spot', x: -160, y: -120, z: 110, radius: 680, angle: 35, spread: 32, color: '#e4e4e7', intensity: 2.0, enabled: true })}>+ Spot</ProButton>
            </div>
            {(scene.lights || []).map((l) => (
              <div key={l.id} className="bg-[#18181a] border border-[#2e2e32] rounded-[2px] p-1.5 space-y-1">
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <ProToggle compact checked={l.enabled} onChange={(v) => s.updateLight2D(l.id, { enabled: v })} label={l.name} />
                  <div className="flex items-center gap-1">
                    <ProColorButton value={l.color} onChange={(v) => s.updateLight2D(l.id, { color: v })} size={14} />
                    {l.kind !== 'ambient' && <ProIconButton size="sm" onClick={() => s.deleteLight2D(l.id)}><Trash2 size={9} /></ProIconButton>}
                  </div>
                </div>
                <BlenderSlider compact label="Int." value={Number(l.intensity.toFixed(1))} min={0} max={3} step={0.1} onChange={(v) => s.updateLight2D(l.id, { intensity: v })} />
                {l.kind !== 'ambient' && (
                  <div className="grid grid-cols-2 gap-1">
                    <BlenderSlider compact label="X" value={l.x} min={-600} max={600} step={10} onChange={(v) => s.updateLight2D(l.id, { x: v })} />
                    <BlenderSlider compact label="Y" value={l.y} min={-400} max={400} step={10} onChange={(v) => s.updateLight2D(l.id, { y: v })} />
                  </div>
                )}
              </div>
            ))}
          </ProSection>

          {/* Cinema Color Grading, LUTs & 21:9 */}
          <ProSection title="Étalonnage Cinéma & LUTs" defaultOpen={false}>
            <ProSelect
              compact value={grading.lut}
              options={[
                { value: 'none', label: 'LUT : Neutre' },
                { value: 'tealOrange', label: 'Teal & Orange' },
                { value: 'noir', label: 'Film Noir' },
                { value: 'vintage', label: 'Vintage Warm' },
                { value: 'cyberCold', label: 'Cyber Cold' },
                { value: 'bleachBypass', label: 'Bleach Bypass' },
              ]}
              onChange={(v) => s.updateColorGrading({ lut: v as ColorGradingLut })}
            />
            <BlenderSlider compact label="Expo." value={Number(grading.exposure.toFixed(2))} min={-1} max={1} step={0.05} onChange={(v) => s.updateColorGrading({ exposure: v })} />
            <BlenderSlider compact label="Contr." value={Number(grading.contrast.toFixed(2))} min={0.5} max={1.8} step={0.05} onChange={(v) => s.updateColorGrading({ contrast: v })} />
            <BlenderSlider compact label="Temp." value={Number(grading.temperature.toFixed(2))} min={-1} max={1} step={0.05} onChange={(v) => s.updateColorGrading({ temperature: v })} />
            <BlenderSlider compact label="Grain" value={Number(grading.filmGrain.toFixed(2))} min={0} max={0.35} step={0.02} onChange={(v) => s.updateColorGrading({ filmGrain: v })} />
            <BlenderSlider compact label="M.Blur" value={grading.motionBlurFrames} min={0} max={4} step={1} onChange={(v) => s.updateColorGrading({ motionBlurFrames: v })} />
            <ProToggle compact checked={grading.cinemascope219} onChange={(v) => s.updateColorGrading({ cinemascope219: v })} label="Bandes Cinémascope 21:9" />
          </ProSection>

          {/* Animated Subtitles */}
          <ProSection title={`Sous-titres (${(scene.subtitles || []).length})`} defaultOpen={false} rightSlot={<Subtitles size={11} className="text-[#71717a]" />}>
            <ProButton compact className="w-full" onClick={() => s.addSubtitleCue({ text: 'Nouveau sous-titre', startSec: Number(s.sceneTime.toFixed(1)), endSec: Number(Math.min(scene.duration, s.sceneTime + 2).toFixed(1)), yPos: 0.86, fontSize: 38, style: 'outline' })}>
              <Plus size={10} /> Ajouter Sous-titre
            </ProButton>
            {(scene.subtitles || []).map((sb) => (
              <div key={sb.id} className="bg-[#18181a] border border-[#2e2e32] rounded-[2px] p-1.5 space-y-1">
                <div className="flex gap-1">
                  <input value={sb.text} onChange={(e) => s.updateSubtitleCue(sb.id, { text: e.target.value })} className="flex-1 h-[20px] px-1.5 bg-[#151517] border border-[#333338] rounded-[2px] text-[10px] outline-none" />
                  <ProIconButton size="sm" onClick={() => s.deleteSubtitleCue(sb.id)}><Trash2 size={9} /></ProIconButton>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <BlenderSlider compact label="In" value={sb.startSec} min={0} max={scene.duration} step={0.1} unit="s" onChange={(v) => s.updateSubtitleCue(sb.id, { startSec: v })} />
                  <BlenderSlider compact label="Out" value={sb.endSec} min={0} max={scene.duration} step={0.1} unit="s" onChange={(v) => s.updateSubtitleCue(sb.id, { endSec: v })} />
                </div>
              </div>
            ))}
          </ProSection>

          <ProSection title="Caméra 2D" defaultOpen={false} rightSlot={<Camera size={11} className="text-[#71717a]" />}>
            {camRows.map((row) => (
              <div key={row.prop} className="flex items-center gap-1">
                <div className="flex-1"><BlenderSlider compact label={row.label} value={row.val} min={row.min} max={row.max} step={row.step} unit={row.unit || ''} onChange={(v) => s.updateScene({ camera: { ...scene.camera, [row.prop]: v } })} /></div>
                <ProIconButton size="sm" onClick={() => s.addCameraKeyframe(row.prop, row.val, s.sceneTime, easingChoice)}><Diamond size={10} /></ProIconButton>
              </div>
            ))}
          </ProSection>

          <ProSection title="Arrière-Plan & Post-FX" defaultOpen={false}>
            <ProSelect
              compact value={scene.bgKind}
              options={[{ value: 'parallax-cyber', label: 'Parallax Horizon' }, { value: 'parallax-stars', label: 'Espace Étoilé' }, { value: 'gradient', label: 'Dégradé' }, { value: 'solid', label: 'Uni' }, { value: 'grid', label: 'Grille' }, { value: 'checker', label: 'Damier' }]}
              onChange={(v) => s.updateScene({ bgKind: v as SceneBgKind })}
            />
            <div className="grid grid-cols-2 gap-1.5">
              <ProToggle compact checked={scene.postFX.vignette} onChange={(v) => s.updateScene({ postFX: { ...scene.postFX, vignette: v } })} label="Vignette" />
              <ProToggle compact checked={scene.postFX.crtScanlines} onChange={(v) => s.updateScene({ postFX: { ...scene.postFX, crtScanlines: v } })} label="CRT" />
              <ProToggle compact checked={scene.postFX.glow} onChange={(v) => s.updateScene({ postFX: { ...scene.postFX, glow: v } })} label="Glow" />
              <ProToggle compact checked={Boolean(scene.postFX.chromaticAberration)} onChange={(v) => s.updateScene({ postFX: { ...scene.postFX, chromaticAberration: v } })} label="RGB" />
            </div>
          </ProSection>
        </aside>
      </div>

      {/* Multi-Shot Strip */}
      <div className="h-[30px] bg-[#1b1b1e] border-t border-[#333338] px-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
        <span className="text-[9px] uppercase tracking-wider text-[#71717a] font-semibold mr-1">Plans</span>
        {(scene.shots || []).map((sh) => (
          <button
            key={sh.id}
            type="button"
            onClick={() => setSelectedShotId(sh.id)}
            className={`h-[20px] px-2 rounded-[2px] text-[10px] flex items-center gap-1 border cursor-pointer shrink-0 ${selectedShot?.id === sh.id ? 'bg-[#3a3a40] border-[#71717a] text-white' : 'bg-[#222225] border-[#333338] text-[#a1a1aa]'}`}
          >
            <span>{sh.name}</span>
            <span className="font-mono text-[9px] text-[#71717a]">{sh.durationSec}s</span>
          </button>
        ))}
        <ProButton compact onClick={() => s.addCinemaShot()}><Plus size={10} /> Plan</ProButton>
        {selectedShot && (
          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            <ProSelect
              compact className="w-28" value={selectedShot.transition}
              options={[{ value: 'cut', label: 'Cut' }, { value: 'fadeBlack', label: 'Fondu Noir' }, { value: 'crossfade', label: 'Enchaîné' }, { value: 'wipeLeft', label: 'Wipe G' }, { value: 'wipeRight', label: 'Wipe D' }]}
              onChange={(v) => s.updateCinemaShot(selectedShot.id, { transition: v as ShotTransition })}
            />
            <div className="w-20"><BlenderSlider compact label="Dur" value={selectedShot.durationSec} min={0.5} max={15} step={0.5} unit="s" onChange={(v) => s.updateCinemaShot(selectedShot.id, { durationSec: v })} /></div>
            {(scene.shots || []).length > 1 && <ProIconButton size="sm" onClick={() => s.deleteCinemaShot(selectedShot.id)}><Trash2 size={10} /></ProIconButton>}
          </div>
        )}
      </div>

      {/* Dope Sheet + Audio Multi-Track Timeline */}
      <div className="h-[196px] bg-[#1e1e21] border-t border-[#333338] flex flex-col shrink-0 select-none">
        <div className="h-[28px] px-2.5 border-b border-[#333338] bg-[#222225] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 relative">
            <ProButton compact variant={s.scenePlaying ? 'primary' : 'default'} onClick={() => s.setScenePlaying(!s.scenePlaying)}>
              {s.scenePlaying ? <Pause size={10} /> : <Play size={10} />}
              {s.scenePlaying ? 'Pause' : 'Lire Film'}
            </ProButton>
            <ProButton compact onClick={() => setShowAddMenu((v) => !v)}><Plus size={11} /> Piste</ProButton>
            <ProButton compact onClick={() => handleImportAudio('voice')}><Music size={11} /> + Audio</ProButton>
            {showAddMenu && (
              <div className="absolute left-20 bottom-[26px] w-52 bg-[#222225] border border-[#424249] rounded-[3px] shadow-2xl py-1 z-40">
                <button type="button" onClick={() => { s.addSceneTrack({ name: s.projectName, kind: 'projectSprite', visible: true, locked: false, zDepth: 0, x: 0, y: 0, scaleX: 7, scaleY: 7, rotation: 0, opacity: 1, flipX: false, flipY: false, animSpeed: 1, pixelated: true, keyframes: [] }); setShowAddMenu(false); }} className="w-full px-2.5 py-1 text-left text-[11px] hover:bg-[#3a3a40] flex items-center gap-2 cursor-pointer"><Film size={11} /> Mon Sprite Animé</button>
                <button type="button" onClick={() => { s.addSceneTrack({ name: 'Rig 2D', kind: 'rig', visible: true, locked: false, zDepth: 0, x: 0, y: 0, scaleX: 2.5, scaleY: 2.5, rotation: 0, opacity: 1, flipX: false, flipY: false, animSpeed: 1, pixelated: true, keyframes: [] }); setShowAddMenu(false); }} className="w-full px-2.5 py-1 text-left text-[11px] hover:bg-[#3a3a40] flex items-center gap-2 cursor-pointer"><Bone size={11} /> Rig / Squelette 2D</button>
                <button type="button" onClick={() => { s.addSceneTrack({ name: 'Titre', kind: 'text', visible: true, locked: false, zDepth: -1, x: 0, y: -150, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, flipX: false, flipY: false, animSpeed: 1, pixelated: false, text: 'TITRE', textColor: '#e4e4e7', textOutline: '#18181a', fontSize: 56, keyframes: [] }); setShowAddMenu(false); }} className="w-full px-2.5 py-1 text-left text-[11px] hover:bg-[#3a3a40] flex items-center gap-2 cursor-pointer"><Type size={11} /> Texte</button>
                <button type="button" onClick={() => { s.addSceneTrack({ name: 'Particules', kind: 'particles', visible: true, locked: false, zDepth: 1, x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, flipX: false, flipY: false, animSpeed: 1, pixelated: true, particlePreset: 'sparks', particleColor: '#e4e4e7', particleColorEnd: '#71717a', particleCount: 45, particleSpeed: 1, particleGravity: 0.2, particleLifetime: 1.2, particleSize: 4, keyframes: [] }); setShowAddMenu(false); }} className="w-full px-2.5 py-1 text-left text-[11px] hover:bg-[#3a3a40] flex items-center gap-2 cursor-pointer"><Sparkles size={11} /> Particules 2D</button>
                {s.symbols.length > 0 && (
                  <>
                    <div className="h-px bg-[#333338] my-1" />
                    {s.symbols.map((sym) => (
                      <button key={sym.id} type="button" onClick={() => { s.insertSymbolToScene(sym.id); setShowAddMenu(false); }} className="w-full px-2.5 py-1 text-left text-[11px] hover:bg-[#3a3a40] flex items-center gap-2 cursor-pointer"><Boxes size={11} /> {sym.name}</button>
                    ))}
                  </>
                )}
                <div className="h-px bg-[#333338] my-1" />
                {mitAssets.slice(0, 3).map((a) => (
                  <button key={a.id} type="button" onClick={() => { s.addSceneTrack({ name: a.name, kind: 'mitAsset', mitAssetId: a.id, visible: true, locked: false, zDepth: 0, x: 80, y: 40, scaleX: 6, scaleY: 6, rotation: 0, opacity: 1, flipX: false, flipY: false, animSpeed: 1, pixelated: true, keyframes: [] }); setShowAddMenu(false); }} className="w-full px-2.5 py-1 text-left text-[11px] hover:bg-[#3a3a40] truncate cursor-pointer">+ {a.name}</button>
                ))}
              </div>
            )}
          </div>
          <div className="w-64">
            <BlenderSlider compact label="Temps" value={Number(s.sceneTime.toFixed(2))} min={0} max={scene.duration} step={0.02} unit="s" onChange={(v) => s.setSceneTime(v)} />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#2a2a2e]">
          {/* Audio Multi-Tracks with Waveform & Lip-Sync */}
          {(scene.audioTracks || []).map((aud) => (
            <div key={aud.id} className="h-[28px] flex items-center bg-[#202026]">
              <div className="w-48 px-2 flex items-center justify-between gap-1 border-r border-[#333338] shrink-0">
                <div className="flex items-center gap-1 min-w-0">
                  <button type="button" onClick={() => s.updateAudioTrack(aud.id, { muted: !aud.muted })} className="text-[#a1a1aa] hover:text-white cursor-pointer">
                    {aud.muted ? <VolumeX size={11} className="opacity-40" /> : <Volume2 size={11} />}
                  </button>
                  <span className="text-[10px] truncate text-[#e4e4e7]">{aud.name}</span>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <ProButton compact onClick={() => runLipSyncForTrack(aud.id)} title="Générer Lip-Sync automatique">Lip</ProButton>
                  <ProIconButton size="sm" onClick={() => s.deleteAudioTrack(aud.id)}><Trash2 size={9} /></ProIconButton>
                </div>
              </div>
              <div className="flex-1 h-full relative bg-[#18181a] mx-2 flex items-center">
                <div className="absolute top-0 bottom-0 w-px bg-[#e4e4e7]/80 pointer-events-none z-10" style={{ left: `${(s.sceneTime / Math.max(0.1, scene.duration)) * 100}%` }} />
                <div className="h-[20px] bg-[#2a2a32] border border-[#4a4a52] rounded-[2px] flex items-center overflow-hidden" style={{ marginLeft: `${(aud.startSec / Math.max(0.1, scene.duration)) * 100}%`, width: `${Math.min(100, (aud.durationSec / Math.max(0.1, scene.duration)) * 100)}%` }}>
                  <WaveformMiniCanvas peaks={aud.waveformPeaks} muted={aud.muted} />
                </div>
              </div>
            </div>
          ))}

          {/* Camera Keyframes Lane */}
          <div className="h-[24px] flex items-center bg-[#232327]">
            <div className="w-48 px-2 flex items-center gap-1.5 border-r border-[#333338] shrink-0 text-[10px] font-semibold text-[#d4d4d8]">
              <Camera size={11} className="text-[#a1a1aa]" /> Caméra 2D
            </div>
            <div className="flex-1 h-full relative bg-[#18181a] mx-2">
              <div className="absolute top-0 bottom-0 w-px bg-[#e4e4e7]/80 pointer-events-none z-10" style={{ left: `${(s.sceneTime / Math.max(0.1, scene.duration)) * 100}%` }} />
              {(scene.camera.keyframes || []).map((kf) => (
                <button key={kf.id} type="button" onClick={() => s.setSceneTime(kf.time)} onContextMenu={(e) => { e.preventDefault(); s.deleteCameraKeyframe(kf.id); }} className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 text-[#e4e4e7] cursor-pointer" style={{ left: `${(kf.time / Math.max(0.1, scene.duration)) * 100}%` }}>
                  <Diamond size={10} fill="#a1a1aa" />
                </button>
              ))}
            </div>
          </div>

          {scene.tracks.map((tr) => {
            const selected = tr.id === s.selectedTrackId;
            return (
              <div key={tr.id} onClick={() => s.setSelectedTrackId(tr.id)} className={`h-[26px] flex items-center cursor-pointer ${selected ? 'bg-[#303036]' : 'hover:bg-[#252529]'}`}>
                <div className="w-48 px-2 flex items-center gap-1.5 border-r border-[#333338] shrink-0">
                  <button type="button" onClick={(e) => { e.stopPropagation(); s.updateSceneTrack(tr.id, { visible: !tr.visible }); }} className="text-[#a1a1aa] hover:text-white cursor-pointer">
                    {tr.visible ? <Eye size={11} /> : <EyeOff size={11} className="opacity-35" />}
                  </button>
                  <span className={`text-[11px] truncate flex-1 ${selected ? 'text-white font-medium' : 'text-[#a1a1aa]'}`}>{tr.name}</span>
                  {(tr.zDepth ?? 0) !== 0 && <span className="text-[9px] font-mono text-[#71717a]">Z{tr.zDepth}</span>}
                </div>
                <div className="flex-1 h-full relative bg-[#18181a] mx-2">
                  <div className="absolute top-0 bottom-0 w-px bg-[#e4e4e7]/80 pointer-events-none z-10" style={{ left: `${(s.sceneTime / Math.max(0.1, scene.duration)) * 100}%` }} />
                  {tr.keyframes.map((kf) => (
                    <button key={kf.id} type="button" onClick={(e) => { e.stopPropagation(); s.setSceneTime(kf.time); }} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); s.deleteSceneKeyframe(tr.id, kf.id); }} className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 text-[#d4d4d8] cursor-pointer" style={{ left: `${(kf.time / Math.max(0.1, scene.duration)) * 100}%` }}>
                      <Diamond size={10} fill="#e4e4e7" />
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
