import React, { useEffect, useRef, useState } from 'react';
import { Flame, Pause, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { useV6Store } from '../../store/useV6Store';
import { registerViewportCapture } from '../../store/useV5Store';
import { FLUID_PRESETS, FluidEngine, FluidLook } from '../../engine/v6/fluid';
import { sceneAssets } from '../../engine/v6/sceneComp';
import { renderSceneToCanvas } from '../../engine/sceneRenderer';
import { exportVideo } from '../../engine/exportEngine';
import { BlenderSlider, ProButton, ProColorButton, ProIconButton, ProSection, ProSegmented, ProSelect } from '../ui/ProControls';
import { Header, Hint, Progress, toCanvas, useJob } from './shared';

type Obs = 'none' | 'sprite' | 'scene';
const SIZES = ['256x256', '512x512', '640x360', '1280x720'].map((v) => ({ value: v, label: v.replace('x', ' × ') }));

export const FluidWorkspace: React.FC = () => {
  const s = useStudioStore(), { fluid: f, setFluid } = useV6Store(), { job, run } = useJob();
  const canvas = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null), eng = useRef<FluidEngine | null>(null), mouse = useRef<{ x: number; y: number; down: boolean; mode: 'fluid' | 'obs' | number } | null>(null);
  const [size, setSize] = useState('512x512'), [play, setPlay] = useState(true), [tool, setTool] = useState<'fluid' | 'obs'>('fluid');
  const [obs, setObs] = useState<Obs>('none'), [walk, setWalk] = useState(0), [oScale, setOScale] = useState(0.35), [frames, setFrames] = useState(24), [fps, setFps] = useState(12), [warm, setWarm] = useState(1), [fpsNow, setFpsNow] = useState(0);
  const oPos = useRef({ x: 0.5, y: 0.5 }), cfg = useRef({ obs, walk, oScale, f, play }); cfg.current = { obs, walk, oScale, f, play };
  const [w, h] = size.split('x').map(Number), last = useRef({ x: 0.5, y: 0.5, on: false });

  /** Place l'obstacle à l'instant t et pousse le fluide selon son déplacement réel. */
  const obstacle = (t: number, e: FluidEngine, sprites: HTMLCanvasElement[], show = true) => {
    const c = cfg.current, o = over.current; if (!o) return;
    const x = o.getContext('2d')!; x.clearRect(0, 0, w, h);
    if (c.obs === 'none') { if (last.current.on) { e.setObstacle(null); last.current.on = false; } return; }
    const px = c.walk ? 0.5 + Math.sin(t * c.walk * 1.6) * 0.34 : oPos.current.x, py = oPos.current.y;
    if (c.obs === 'sprite' && sprites.length) { const im = sprites[Math.floor(t * useStudioStore.getState().fps) % sprites.length], k = (c.oScale * h) / im.height; x.imageSmoothingEnabled = false; x.drawImage(im, px * w - (im.width * k) / 2, py * h - (im.height * k) / 2, im.width * k, im.height * k); }
    if (c.obs === 'scene') { const sc = useStudioStore.getState().sceneProject, sub = document.createElement('canvas'); sub.width = sc.width; sub.height = sc.height; renderSceneToCanvas(sub.getContext('2d')!, { ...sc, bgKind: 'transparent' as any, tracks: sc.tracks.filter((k) => k.isOccluder), lights: [], postFX: Object.fromEntries(Object.entries(sc.postFX).map(([k, v]) => [k, typeof v === 'number' ? 0 : typeof v === 'boolean' ? false : v])) as any, grading: undefined, gi: undefined, subtitles: [], shots: [] }, t % sc.duration, sceneAssets(), null); x.drawImage(sub, 0, 0, w, h); }
    e.setObstacle(o); const l = last.current, vx = (px - l.x) * 60, vy = -(py - l.y) * 60;
    if (l.on && c.obs === 'sprite' && Math.hypot(vx, vy) > 0.02 && Math.hypot(vx, vy) < 8) e.splat(px, 1 - py, vx * (w / h), vy, c.oScale * 0.6, 0, 0);
    last.current = { x: px, y: py, on: true }; if (!show) x.clearRect(0, 0, w, h);
  };
  const spritesNow = () => useStudioStore.getState().getAllCompositeFrames().map(toCanvas);

  useEffect(() => {
    const e = new FluidEngine(canvas.current!, 160); eng.current = e; last.current.on = false; let raf = 0, n = 0, t0 = performance.now(), sprites = spritesNow(), acc = 0, prev = t0;
    const tick = (now: number) => {
      if (cfg.current.play) { acc = Math.min(0.05, acc + (now - prev) / 1000); while (acc >= 1 / 60) { obstacle(e.time, e, sprites); const m = mouse.current; if (m?.down && m.mode === 'fluid') e.splat(m.x, 1 - m.y, 0, 0, 0.03, 0.25, 0.25); e.step(cfg.current.f); acc -= 1 / 60; } }
      prev = now; e.draw(cfg.current.f); n++; if (now - t0 > 1000) { setFpsNow(Math.round((n * 1000) / (now - t0))); n = 0; t0 = now; sprites = spritesNow(); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const un = registerViewportCapture('fluid', () => { e.draw(cfg.current.f); return toCanvas(e.kit.read()).toDataURL('image/png'); });
    return () => { un(); cancelAnimationFrame(raf); e.dispose(); eng.current = null; };
  }, [size]);

  const at = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  const down = (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); const p = at(e), hit = f.emitters.findIndex((q) => Math.hypot(q.x - p.x, 1 - q.y - p.y) < 0.035); mouse.current = { ...p, down: true, mode: hit >= 0 ? hit : tool }; };
  const move = (e: React.PointerEvent) => { const m = mouse.current; if (!m?.down) return; const p = at(e); if (m.mode === 'fluid') eng.current?.splat(p.x, 1 - p.y, (p.x - m.x) * 45, -(p.y - m.y) * 45, 0.035, 0.35, 0.35); else if (m.mode === 'obs') oPos.current = p; else setFluid({ emitters: f.emitters.map((q, i) => (i === m.mode ? { ...q, x: p.x, y: 1 - p.y } : q)) }); mouse.current = { ...m, ...p }; };
  const bake = (kind: 'sprite' | 'png' | 'mp4' | 'mov') => run('Bake du fluide', async (p) => {
    let path: string | null = null;
    if (kind === 'png') { const r = await window.kromaAPI!.selectFolder({ title: 'Dossier de la séquence PNG' }); if (r.canceled) return; path = r.folderPath!; }
    else if (kind !== 'sprite') { const r = await window.kromaAPI!.saveFile({ defaultPath: `fluide_${f.look}.${kind}`, filters: [{ name: kind.toUpperCase(), extensions: [kind] }] }); if (r.canceled) return; path = r.filePath!; }
    const c = document.createElement('canvas'); c.width = w; c.height = h; const e = new FluidEngine(c, 160), sprites = spritesNow(); setPlay(false); last.current.on = false;
    try {
      const out = await e.bake(f, frames, fps, warm, (x) => p(x * 0.6), (t) => obstacle(t, e, sprites));
      if (kind === 'sprite') { useStudioStore.getState().openFramesInNewTab(`Fluide_${f.look}`, out, fps, 'animate'); return; }
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d')!;
      const r = await exportVideo((i) => { x.putImageData(out[i], 0, 0); if (kind === 'mp4') { x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'source-over'; } return cv; }, out.length, w, h, fps, kind === 'png' ? 'png-seq' : kind, 'high', path, (q) => p(0.6 + q / 250), { codec: kind === 'mov' ? 'prores4444' : 'h264' });
      if (!r.ok) throw new Error(r.error); s.addToast('Fluide exporté', 'success', r.outputPath);
    } finally { e.dispose(); setPlay(true); }
  });

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      <Header icon={<Flame size={13} />} title="Fluides (Navier-Stokes, GPU)">
        <span className="text-[10px] font-mono text-[#71717a]">{fpsNow} FPS</span>
        <ProSelect compact className="w-28" value={size} options={SIZES} onChange={setSize} />
        <ProButton compact onClick={() => setPlay(!play)}>{play ? <Pause size={11} /> : <Play size={11} />} {play ? 'Pause' : 'Lecture'}</ProButton>
        <ProButton compact onClick={() => eng.current?.reset()}><RotateCcw size={11} /> Relancer</ProButton>
      </Header>
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 min-w-0 p-4 flex items-center justify-center bg-[#141416]">
          <div className="relative checker-bg border border-[#3a3a40] max-w-full max-h-full touch-none cursor-crosshair" style={{ aspectRatio: `${w}/${h}`, height: w > h ? undefined : '100%', width: w > h ? '100%' : undefined }} onPointerDown={down} onPointerMove={move} onPointerUp={() => { mouse.current = null; }}>
            <canvas key={size} ref={canvas} width={w} height={h} className="absolute inset-0 w-full h-full" />
            <canvas ref={over} width={w} height={h} className="absolute inset-0 w-full h-full pixelated" />
            {f.emitters.map((e, i) => <div key={i} className="absolute w-[14px] h-[14px] -ml-[7px] -mt-[7px] rounded-full border-2 border-[#e4e4e7] bg-[#18181a]/40 pointer-events-none" style={{ left: `${e.x * 100}%`, top: `${(1 - e.y) * 100}%` }} />)}
          </div>
        </div>
        <aside className="w-[270px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          <ProSection title="Matière">
            <div className="grid grid-cols-2 gap-1">{(Object.keys(FLUID_PRESETS) as FluidLook[]).map((k) => <ProButton key={k} compact active={f.look === k} onClick={() => { const { name: _n, ...p } = structuredClone(FLUID_PRESETS[k]); setFluid(p); eng.current?.reset(); }}>{FLUID_PRESETS[k].name}</ProButton>)}</div>
            <BlenderSlider label="Poussée" value={f.buoyancy} min={-3} max={4} step={0.05} onChange={(buoyancy) => setFluid({ buoyancy })} />
            <BlenderSlider label="Tourbillons" value={f.vorticity} min={0} max={1.5} step={0.01} onChange={(vorticity) => setFluid({ vorticity })} />
            <BlenderSlider label="Dissipation" value={f.dissipation} min={0} max={4} step={0.01} onChange={(dissipation) => setFluid({ dissipation })} />
            <BlenderSlider label="Viscosité" value={f.velocityDamping} min={0} max={4} step={0.01} onChange={(velocityDamping) => setFluid({ velocityDamping })} />
            <BlenderSlider label="Vent" value={f.windX} min={-2} max={2} step={0.01} onChange={(windX) => setFluid({ windX })} />
            <BlenderSlider label="Paliers pixel art" value={f.pixelSteps} min={0} max={12} onChange={(pixelSteps) => setFluid({ pixelSteps })} formatValue={(v) => (v < 2 ? 'Lisse' : String(v))} />
            <div className="flex items-center justify-between text-[11px] text-[#a1a1aa]"><span>Couleurs claire / sombre</span><span className="flex gap-1"><ProColorButton value={f.colorA} onChange={(colorA) => setFluid({ colorA })} /><ProColorButton value={f.colorB} onChange={(colorB) => setFluid({ colorB })} /></span></div>
          </ProSection>
          <ProSection title="Émetteurs" rightSlot={<ProIconButton size="sm" title="Ajouter" onClick={() => setFluid({ emitters: [...f.emitters, { x: 0.5, y: 0.5, radius: 0.04, vx: 0, vy: 0.4, density: 0.8, heat: 0.8 }] })}><Plus size={11} /></ProIconButton>}>
            {f.emitters.map((e, i) => { const up = (p: Partial<typeof e>) => setFluid({ emitters: f.emitters.map((q, j) => (j === i ? { ...q, ...p } : q)) }); return (
              <div key={i} className="space-y-1 pb-1.5 border-b border-[#2e2e32]">
                <div className="flex justify-between text-[10px] text-[#a1a1aa]"><span>Émetteur {i + 1}{e.burst ? ' (impulsion)' : ''}</span><ProIconButton size="sm" onClick={() => setFluid({ emitters: f.emitters.filter((_, j) => j !== i) })}><Trash2 size={10} /></ProIconButton></div>
                <BlenderSlider compact label="Rayon" value={e.radius} min={0.01} max={0.25} step={0.005} onChange={(radius) => up({ radius })} /><BlenderSlider compact label="Jet X" value={e.vx} min={-3} max={3} step={0.05} onChange={(vx) => up({ vx })} /><BlenderSlider compact label="Jet Y" value={e.vy} min={-3} max={3} step={0.05} onChange={(vy) => up({ vy })} />
                <BlenderSlider compact label="Densité" value={e.density} min={0} max={4} step={0.05} onChange={(density) => up({ density })} /><BlenderSlider compact label="Chaleur" value={e.heat} min={0} max={4} step={0.05} onChange={(heat) => up({ heat })} />
              </div>); })}
          </ProSection>
          <ProSection title="Obstacles et personnages">
            <ProSelect value={obs} options={[{ value: 'none', label: 'Aucun' }, { value: 'sprite', label: 'Sprite animé du projet' }, { value: 'scene', label: 'Occulteurs de la scène' }]} onChange={(o) => { setObs(o); setTool(o === 'sprite' ? 'obs' : 'fluid'); }} />
            {obs === 'sprite' && <>
              <ProSegmented compact className="w-full" value={tool} options={[{ value: 'fluid', label: 'Souris : fluide' }, { value: 'obs', label: 'Souris : personnage' }]} onChange={setTool} />
              <BlenderSlider label="Taille" value={oScale} min={0.05} max={1} step={0.01} onChange={setOScale} /><BlenderSlider label="Va-et-vient" value={walk} min={0} max={4} step={0.1} onChange={setWalk} formatValue={(v) => (v ? v.toFixed(1) : 'Immobile')} />
            </>}
            {obs === 'scene' && <Hint>Utilise les pistes cochées « Occulteur » dans Cinéma & GI, avec leurs animations.</Hint>}
          </ProSection>
          <ProSection title="Bake">
            <BlenderSlider label="Images" value={frames} min={4} max={240} onChange={setFrames} /><BlenderSlider label="Cadence" unit=" FPS" value={fps} min={6} max={60} onChange={setFps} /><BlenderSlider label="Pré-simulation" unit="s" value={warm} min={0} max={6} step={0.1} onChange={setWarm} />
            {job ? <Progress value={job.p} label={job.label} /> : <div className="grid grid-cols-2 gap-1"><ProButton compact variant="primary" onClick={() => bake('sprite')}>Sprite Sheet</ProButton><ProButton compact onClick={() => bake('png')}>Séquence PNG</ProButton><ProButton compact onClick={() => bake('mp4')}>MP4</ProButton><ProButton compact onClick={() => bake('mov')}>ProRes + alpha</ProButton></div>}
          </ProSection>
        </aside>
      </div>
    </div>
  );
};
