import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Camera, Download, Layers, Pause, Play, Rotate3d, Upload } from 'lucide-react';
import { PALETTES } from '../assets/palettes';
import { celKey, useStudioStore } from '../store/useStudioStore';
import { registerViewportCapture, useV5Store } from '../store/useV5Store';
import { toBase64, vaultBytes } from '../engine/v6/vault';
import { useV6Store } from '../store/useV6Store';
import { Studio3DEngine, getCameraPresetAngles } from '../engine/renderer3d';
import { CameraPreset3D, MeshPreset3D, RenderStyle3D } from '../types/v5';
import {
  BlenderSlider,
  ProButton,
  ProColorButton,
  ProSection,
  ProSegmented,
  ProSelect,
  ProToggle,
} from './ui/ProControls';

export const Studio3DWorkspace: React.FC = () => {
  const s = useStudioStore();
  const v5 = useV5Store();
  const cfg = v5.studio3d;
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Studio3DEngine | null>(null);
  const dragRef = useRef<{ sx: number; sy: number; yaw: number; pitch: number } | null>(null);
  const [passView, setPassView] = useState<'albedo' | 'normal' | 'depth' | 'specular'>('albedo');
  const [turntable, setTurntable] = useState(false);
  const vaultModel = useV6Store((x) => x.model3d?.vault);
  const [clips, setClips] = useState<string[]>([]);
  const [clip, setClip] = useState(0);

  const activePalette = useMemo(
    () => PALETTES.find((p) => p.id === s.activePaletteId)?.colors || PALETTES[0].colors,
    [s.activePaletteId]
  );

  useEffect(() => {
    const eng = new Studio3DEngine(cfg.targetResolution, cfg.targetResolution);
    engineRef.current = eng;
    eng.loadPreset(cfg.meshPreset);
    const unreg = registerViewportCapture('studio3d', () => previewCanvasRef.current?.toDataURL('image/png') || null);
    return () => {
      unreg();
      eng.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!cfg.customModelName) {
      engineRef.current?.loadPreset(cfg.meshPreset);
    }
  }, [cfg.meshPreset, cfg.customModelName]);

  // Modèle choisi dans le coffre (ou restauré depuis un projet .k2d)
  useEffect(() => {
    const m = useV6Store.getState().model3d;
    if (!m?.vault) return;
    let alive = true;
    (async () => {
      const b64 = toBase64(await vaultBytes(m.vault!));
      const out = alive && engineRef.current ? await engineRef.current.loadFromBase64(m.name, b64) : null;
      if (!out || !alive) return;
      if (out.ok) { v5.updateStudio3D({ customModelName: m.name }); setClips(engineRef.current!.clipNames()); setClip(0); s.addToast(`« ${m.name} » chargé (${out.clipCount} animation(s))`, 'success'); } else s.addToast(`Erreur 3D : ${out.error}`, 'error');
    })().catch((e) => s.addToast(`Coffre : ${e.message}`, 'error'));
    return () => { alive = false; };
  }, [vaultModel]);

  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const loop = (now: number) => {
      const eng = engineRef.current;
      const c = previewCanvasRef.current;
      if (eng && c) {
        const st3d = useV5Store.getState().studio3d;
        const t = (now - t0) / 1000;
        const yaw = turntable ? (st3d.yawDeg + t * 55) % 360 : st3d.yawDeg;
        const img = eng.renderStylizedPreview(st3d, t, activePalette, passView, yaw);
        if (c.width !== img.width || c.height !== img.height) {
          c.width = img.width;
          c.height = img.height;
        }
        c.getContext('2d')!.putImageData(img, 0, 0);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [activePalette, passView, turntable]);

  const handleImportModel = async () => {
    let name = '', base64 = '';
    if (window.kromaAPI) {
      const res = await window.kromaAPI.openModel3D();
      if (res.canceled || !res.base64 || !res.name) return;
      name = res.name;
      base64 = res.base64;
    } else {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.glb,.gltf,.obj';
      const f = await new Promise<File | null>((r) => { inp.onchange = () => r(inp.files?.[0] || null); inp.click(); });
      if (!f) return;
      name = f.name;
      const ab = await f.arrayBuffer();
      const u8 = new Uint8Array(ab);
      let bin = '';
      for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      base64 = btoa(bin);
    }
    if (!engineRef.current) return;
    const out = await engineRef.current.loadFromBase64(name, base64);
    if (out.ok) {
      useV6Store.getState().setModel3d(null);
      v5.updateStudio3D({ customModelName: name });
      setClips(engineRef.current.clipNames());
      setClip(0);
      s.addToast(`Modèle 3D "${name}" chargé (${out.clipCount} anim)`, 'success');
    } else {
      s.addToast(`Erreur 3D : ${out.error}`, 'error');
    }
  };

  const handleMultiPassBake = () => {
    const eng = engineRef.current;
    if (!eng) return;
    const baked = eng.bakeMultiPass(cfg, activePalette);
    if (baked.albedo.length === 0) return;

    const baseName = `${cfg.customModelName ? cfg.customModelName.replace(/\.[^.]+$/, '') : cfg.meshPreset}_${cfg.bakeDirections}dir`;
    s.openFramesInNewTab(baseName, baked.albedo, 8, 'animate');

    // Attach baked Normal / Depth / Specular passes as dedicated layers across all frames!
    const st = useStudioStore.getState();
    const addPassLayer = (passName: string, imgs: ImageData[], visible: boolean) => {
      if (imgs.length === 0) return;
      st.addLayer(passName);
      const latest = useStudioStore.getState();
      const lid = latest.activeLayerId;
      const nextCels = { ...latest.cels };
      latest.frames.forEach((f, idx) => {
        if (imgs[idx]) nextCels[celKey(f.id, lid)] = imgs[idx];
      });
      useStudioStore.setState({ cels: nextCels, canvasVersion: latest.canvasVersion + 1 });
      latest.updateLayer(lid, { visible });
    };

    if (cfg.includeNormalPass) addPassLayer('Normal Map 2D', baked.normal, false);
    if (cfg.includeDepthPass) addPassLayer('Depth Map (Z)', baked.depth, false);
    if (cfg.includeSpecularPass) addPassLayer('Specular / Emission', baked.specular, false);

    // Reselect primary Albedo layer
    const finalSt = useStudioStore.getState();
    if (finalSt.layers[0]) finalSt.setActiveLayerId(finalSt.layers[0].id);

    s.addToast(
      `Baking Multi-Pass terminé (${baked.albedo.length} frames · Albedo${cfg.includeNormalPass ? '+Normal' : ''}${cfg.includeDepthPass ? '+Depth' : ''}${cfg.includeSpecularPass ? '+Spec' : ''})`,
      'success'
    );
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      {/* Top Bar */}
      <div className="h-[34px] bg-[#222225] border-b border-[#333338] px-2.5 flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 shrink-0">
          <Box size={13} className="text-[#a1a1aa]" />
          <span className="text-[11px] font-semibold text-[#e4e4e7]">Pont 3D → 2D (Pixel & Cel-Shading)</span>
          <ProButton compact onClick={handleImportModel}><Upload size={11} /> Importer GLB/GLTF/OBJ</ProButton>
          <ProSegmented
            compact
            value={passView}
            options={[
              { value: 'albedo', label: 'Albedo' },
              { value: 'normal', label: 'Normal' },
              { value: 'depth', label: 'Depth' },
              { value: 'specular', label: 'Specular' },
            ]}
            onChange={(v) => setPassView(v)}
          />
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {clips.length > 1 && <ProSelect compact className="w-40" value={clip} options={clips.map((c, i) => ({ value: i, label: c }))} onChange={(i) => { setClip(i); engineRef.current?.playClip(i); }} />}
          <ProButton compact onClick={() => s.setWorkspace('vault')}>Coffre 3D</ProButton>
          <ProButton compact active={turntable} onClick={() => setTurntable((t) => !t)}>
            <Rotate3d size={11} /> Turntable
          </ProButton>
          <ProButton compact active={cfg.animateMesh} onClick={() => v5.updateStudio3D({ animateMesh: !cfg.animateMesh })}>
            {cfg.animateMesh ? <Pause size={10} /> : <Play size={10} />} Anim 3D
          </ProButton>
          <ProButton compact variant="primary" onClick={handleMultiPassBake}>
            <Download size={11} /> Baker Multi-Pass → Timeline ({cfg.bakeDirections} dir)
          </ProButton>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* Live Stylized 3D Viewport */}
        <div
          className="flex-1 bg-[#141416] flex items-center justify-center relative overflow-hidden cursor-grab active:cursor-grabbing"
          onPointerDown={(e) => {
            dragRef.current = { sx: e.clientX, sy: e.clientY, yaw: cfg.yawDeg, pitch: cfg.pitchDeg };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!dragRef.current) return;
            v5.updateStudio3D({
              yawDeg: Math.round((dragRef.current.yaw + (e.clientX - dragRef.current.sx) * 0.7 + 360) % 360),
              pitchDeg: Math.max(-80, Math.min(80, Math.round(dragRef.current.pitch + (e.clientY - dragRef.current.sy) * 0.5))),
            });
          }}
          onPointerUp={() => { dragRef.current = null; }}
        >
          <div className="p-3 rounded-[4px] checker-bg border border-[#3a3a40] shadow-2xl">
            <canvas
              ref={previewCanvasRef}
              className="w-[384px] h-[384px] pixelated"
            />
          </div>
          <div className="absolute top-2.5 left-3 px-2 py-0.5 rounded-[2px] bg-[#18181a]/90 border border-[#333338] text-[10px] font-mono text-[#a1a1aa]">
            {cfg.customModelName || `Mesh: ${cfg.meshPreset}`} · {cfg.targetResolution}×{cfg.targetResolution}px · Pass: {passView.toUpperCase()} · Yaw {cfg.yawDeg}° / Pitch {cfg.pitchDeg}°
          </div>
          <div className="absolute bottom-2.5 left-3 px-2 py-0.5 rounded-[2px] bg-[#18181a]/85 border border-[#333338] text-[10px] text-[#71717a]">
            Glisser dans la vue pour orbiter la caméra 3D
          </div>
        </div>

        {/* Right Controls Dock */}
        <aside className="w-[286px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          <ProSection title="Modèle 3D & Primitives">
            <ProSelect
              compact
              value={cfg.meshPreset}
              options={[
                { value: 'mannequin', label: 'Mannequin Articulé (Animé)' },
                { value: 'sword', label: 'Épée Fantasy / Sci-Fi' },
                { value: 'crate', label: 'Caisse Stylisée' },
                { value: 'crystal', label: 'Cristal Magique' },
                { value: 'spaceship', label: 'Vaisseau Spatial' },
                { value: 'pillar', label: 'Pilier / Décor Ruine' },
              ]}
              onChange={(v) => v5.updateStudio3D({ meshPreset: v as MeshPreset3D, customModelName: null })}
            />
            {cfg.customModelName && (
              <div className="text-[10px] font-mono text-[#a1a1aa] truncate">Importé : {cfg.customModelName}</div>
            )}
          </ProSection>

          <ProSection title="Caméra & Presets d’Angle" rightSlot={<Camera size={11} className="text-[#71717a]" />}>
            <ProSegmented
              compact
              value={cfg.cameraMode}
              options={[
                { value: 'ortho', label: 'Orthographique' },
                { value: 'perspective', label: 'Perspective' },
              ]}
              onChange={(v) => v5.updateStudio3D({ cameraMode: v })}
            />
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['side', 'Côté'],
                  ['threeQuarter', '3/4'],
                  ['isometric', 'Iso 2:1'],
                  ['topDown', 'Top-Down'],
                  ['front', 'Face'],
                ] as [CameraPreset3D, string][]
              ).map(([id, lbl]) => (
                <ProButton
                  key={id}
                  compact
                  active={cfg.cameraPreset === id}
                  onClick={() => {
                    const a = getCameraPresetAngles(id);
                    v5.updateStudio3D({ cameraPreset: id, yawDeg: a.yawDeg, pitchDeg: a.pitchDeg, cameraMode: a.ortho ? 'ortho' : 'perspective' });
                  }}
                >
                  {lbl}
                </ProButton>
              ))}
            </div>
            <BlenderSlider compact label="Yaw" value={cfg.yawDeg} min={0} max={360} unit="°" onChange={(v) => v5.updateStudio3D({ yawDeg: v })} />
            <BlenderSlider compact label="Pitch" value={cfg.pitchDeg} min={-80} max={80} unit="°" onChange={(v) => v5.updateStudio3D({ pitchDeg: v })} />
            <BlenderSlider compact label="Zoom" value={Number(cfg.zoom.toFixed(2))} min={0.4} max={2.5} step={0.05} unit="×" onChange={(v) => v5.updateStudio3D({ zoom: v })} />
            <BlenderSlider compact label="Lumière" value={cfg.lightAngleDeg} min={0} max={360} unit="°" onChange={(v) => v5.updateStudio3D({ lightAngleDeg: v })} />
          </ProSection>

          <ProSection title="Stylisation Pixel & Cel-Shading">
            <ProSegmented
              compact
              value={cfg.renderStyle}
              options={[
                { value: 'pixel', label: 'Pixel Art' },
                { value: 'cel', label: 'Cel-Shading' },
                { value: 'flat', label: 'Brut' },
              ]}
              onChange={(v) => v5.updateStudio3D({ renderStyle: v as RenderStyle3D })}
            />
            <BlenderSlider compact label="Résol." value={cfg.targetResolution} min={24} max={160} step={8} unit="px" onChange={(v) => v5.updateStudio3D({ targetResolution: v })} />
            <BlenderSlider compact label="Bandes" value={cfg.celBands} min={2} max={6} onChange={(v) => v5.updateStudio3D({ celBands: v })} />
            <ProToggle compact checked={cfg.quantizePalette} onChange={(v) => v5.updateStudio3D({ quantizePalette: v })} label="Quantifier sur Palette Active" />
            <ProToggle compact checked={cfg.dithering} onChange={(v) => v5.updateStudio3D({ dithering: v })} label="Tramage Bayer (Dithering)" />
            <div className="flex items-center justify-between gap-2">
              <ProToggle compact checked={cfg.outlineEnabled} onChange={(v) => v5.updateStudio3D({ outlineEnabled: v })} label="Contour Auto (Outline)" />
              <ProColorButton value={cfg.outlineColor} onChange={(c) => v5.updateStudio3D({ outlineColor: c })} size={18} />
            </div>
          </ProSection>

          <ProSection title="Multi-Pass Baking → 2D" rightSlot={<Layers size={11} className="text-[#71717a]" />}>
            <ProSegmented
              compact
              value={String(cfg.bakeDirections)}
              options={[
                { value: '1', label: '1 Dir' },
                { value: '4', label: '4 Dir' },
                { value: '8', label: '8 Dir' },
                { value: '16', label: '16 Dir' },
              ]}
              onChange={(v) => v5.updateStudio3D({ bakeDirections: Number(v) as 1 | 4 | 8 | 16 })}
            />
            <BlenderSlider compact label="Frames/Dir" value={cfg.bakeFramesPerDir} min={1} max={8} onChange={(v) => v5.updateStudio3D({ bakeFramesPerDir: v })} />
            <ProToggle compact checked={cfg.includeNormalPass} onChange={(v) => v5.updateStudio3D({ includeNormalPass: v })} label="Pass Normal Map 2D" />
            <ProToggle compact checked={cfg.includeDepthPass} onChange={(v) => v5.updateStudio3D({ includeDepthPass: v })} label="Pass Depth Map (Z)" />
            <ProToggle compact checked={cfg.includeSpecularPass} onChange={(v) => v5.updateStudio3D({ includeSpecularPass: v })} label="Pass Specular / Emission" />
            <ProButton variant="primary" className="w-full" onClick={handleMultiPassBake}>
              <Download size={11} /> Capturer vers Kroma2D
            </ProButton>
          </ProSection>
        </aside>
      </div>
    </div>
  );
};
