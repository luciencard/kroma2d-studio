import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BrainCircuit, Cpu, Eraser, Film, ImagePlus, Layers, Maximize2, Mountain, Play, Square, Timer, Grid3x3 } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { useV6Store } from '../../store/useV6Store';
import { registerViewportCapture } from '../../store/useV5Store';
import { AiStatus, aiDepth, aiInterpolate, aiRemoveBackground, aiRun, aiStatus, aiUpscale, MatteModel, toImageData } from '../../engine/v6/ai';
import { encodePng16, normalFromDepth, smartDownscale } from '../../engine/v6/imaging';
import { saveBytesSmart } from '../../engine/exportEngine';
import { cleanStrayPixels } from '../../engine/filters';
import { fmtBytes } from '../../engine/v6/vault';
import { BlenderSlider, ProButton, ProSection, ProSegmented, ProSelect, ProToggle } from '../ui/ProControls';
import { CanvasView, canvasPng, Header, Hint, pickImage, Progress, toCanvas, useJob } from './shared';

type Tool = 'matte' | 'upscale' | 'pixel' | 'depth' | 'rife';
const TOOLS: { id: Tool; label: string; icon: React.ReactNode; hint: string }[] = [
  { id: 'matte', label: 'Détourage / Rotoscopie', icon: <Eraser size={12} />, hint: 'Isole le sujet sur une image, un sprite ou toute une vidéo, sans fond vert.' },
  { id: 'upscale', label: 'Super-résolution', icon: <Maximize2 size={12} />, hint: 'Agrandit ×2 ou ×4 en recréant les détails (Real-ESRGAN).' },
  { id: 'pixel', label: 'Pixel-Art Smart Clean', icon: <Grid3x3 size={12} />, hint: 'Retrouve la vraie grille d’un faux pixel art, le ramène à 1 pixel = 1 case et nettoie la palette.' },
  { id: 'depth', label: 'Depth + Normal Map', icon: <Mountain size={12} />, hint: 'Relief 16 bits et normal map depuis un dessin plat, prêts pour l’éclairage 2.5D.' },
  { id: 'rife', label: 'Interpolation RIFE', icon: <Timer size={12} />, hint: 'Fluidifie une animation vers 24, 30 ou 60 images par seconde.' },
];

export const AiWorkspace: React.FC = () => {
  const st = useStudioStore(), { job, run } = useJob();
  const [tool, setTool] = useState<Tool>('matte');
  const [src, setSrc] = useState<{ name: string; fps: number; frames: ImageData[] }>(() => ({ name: st.projectName, fps: st.fps, frames: st.getAllCompositeFrames() }));
  const [out, setOut] = useState<{ name: string; fps: number; frames: ImageData[] } | null>(null);
  const [depth, setDepth] = useState<Uint16Array | null>(null), [normal, setNormal] = useState<ImageData | null>(null);
  const [idx, setIdx] = useState(0), [playing, setPlaying] = useState(false), [view, setView] = useState<'after' | 'before' | 'split' | 'normal'>('split');
  const [model, setModel] = useState<MatteModel>('isnet'), [hard, setHard] = useState(false), [temporal, setTemporal] = useState(true);
  const [scale, setScale] = useState<'2' | '4'>('4'), [colors, setColors] = useState(24), [step, setStep] = useState(0), [stray, setStray] = useState(true), [grid, setGrid] = useState('');
  const [strength, setStrength] = useState(4), [detail, setDetail] = useState(0.15), [target, setTarget] = useState(24), [loop, setLoop] = useState(false), [ms, setMs] = useState(0);
  const [status, setStatus] = useState<AiStatus | null>(null), [gpus, setGpus] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);

  const refresh = () => aiStatus().then(setStatus).catch(() => {});
  useEffect(() => { refresh(); window.kromaAPI?.aiGpus().then((g) => setGpus(g.devices.map((d) => d.name))); return registerViewportCapture('ai', () => box.current?.querySelector('canvas')?.toDataURL('image/png') || null); }, []);
  const shown = view === 'before' || !out ? src : out, n = shown.frames.length;
  useEffect(() => { if (!playing || n < 2) return; const t = window.setInterval(() => setIdx((i) => (i + 1) % n), 1000 / shown.fps); return () => window.clearInterval(t); }, [playing, n, shown.fps]);

  const load = (name: string, fps: number, frames: ImageData[]) => { setSrc({ name, fps, frames }); setOut(null); setDepth(null); setNormal(null); setIdx(0); setPlaying(false); };
  const video = () => run('Lecture de la vidéo', async () => {
    const r = await window.kromaAPI!.videoPickFrames({ maxSize: 640, maxFrames: 240 });
    if (r.canceled || !r.frames?.length) return;
    load(r.name!.replace(/\.[^.]+$/, ''), r.fps!, r.frames.map((f) => toImageData({ data: new Uint8ClampedArray(f), width: r.width!, height: r.height! })));
    if (r.truncated) st.addToast('Vidéo longue : seules les 240 premières images sont chargées', 'info');
  });
  const go = () => run(TOOLS.find((t) => t.id === tool)!.label, async (p) => {
    const t0 = performance.now(), f = src.frames; let r = f, fps = src.fps, suffix = '';
    if (tool === 'matte') { r = await aiRemoveBackground(f, { model, threshold: hard ? 0.5 : 0, temporal }, p); suffix = 'détouré'; }
    if (tool === 'upscale') { if (f[0].width * f[0].height * +scale * +scale > 34e6) throw new Error('image trop grande pour cette échelle (max. 34 mégapixels en sortie)'); r = await aiUpscale(f, +scale as 2 | 4, p); suffix = `x${scale}`; }
    if (tool === 'pixel') {
      const a = f.map((im) => smartDownscale(im, { step: step || undefined, colors })); setGrid(`Grille ${a[0].step.toFixed(1)} px → ${a[0].image.width}×${a[0].image.height}, ${a[0].palette.length} couleurs`);
      r = a.map((x) => { const im = toImageData(x.image); return stray ? cleanStrayPixels(im) : im; }); suffix = 'pixel';
    }
    if (tool === 'depth') { const d = await aiDepth(f[Math.min(idx, f.length - 1)], strength, detail); setDepth(d.depth); setNormal(d.normalImage); r = [d.depthImage]; suffix = 'depth'; }
    if (tool === 'rife') { r = await aiInterpolate(f, src.fps, target, loop, p); fps = target; suffix = `${target}fps`; }
    setOut({ name: `${src.name}_${suffix}`, fps, frames: r }); if (tool !== 'depth') setIdx(0); setView(tool === 'rife' || tool === 'pixel' ? 'after' : tool === 'depth' ? 'after' : 'split'); setMs(performance.now() - t0); await refresh();
  });
  useEffect(() => { if (depth && out) { const f = src.frames[Math.min(idx, src.frames.length - 1)]; if (f.width * f.height === depth.length) setNormal(toImageData({ data: normalFromDepth(depth, f.width, f.height, strength, detail, f), width: f.width, height: f.height })); } }, [strength, detail]);

  const cur = shown.frames[Math.min(idx, n - 1)], before = src.frames[Math.min(idx, src.frames.length - 1)];
  const savePng = async (im: ImageData, name: string) => { const r = await saveBytesSmart(await canvasPng(toCanvas(im)), `${name}.png`, [{ name: 'PNG', extensions: ['png'] }], 'image/png'); if (r.saved) st.addToast('PNG enregistré', 'success', r.filePath); };
  const total = useMemo(() => status?.models.reduce((a, m) => a + m.bytes, 0) || 0, [status]);

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      <Header icon={<BrainCircuit size={13} />} title="IA locale, 100 % hors-ligne">
        <ProButton compact onClick={() => load(st.projectName, st.fps, st.getAllCompositeFrames())}><Layers size={11} /> Projet courant</ProButton>
        <ProButton compact onClick={async () => { const p = await pickImage(); if (p) load(p.name, 8, [p.image]); }}><ImagePlus size={11} /> Image…</ProButton>
        <ProButton compact onClick={video}><Film size={11} /> Vidéo…</ProButton>
      </Header>
      <div className="flex flex-1 min-h-0">
        <aside className="w-[250px] bg-[#1e1e21] border-r border-[#333338] overflow-y-auto shrink-0">
          <div className="p-1.5 space-y-0.5 border-b border-[#333338]">
            {TOOLS.map((t) => <button key={t.id} type="button" onClick={() => setTool(t.id)} className={`w-full h-[26px] px-2 rounded-[3px] flex items-center gap-2 text-[11px] cursor-pointer border ${tool === t.id ? 'bg-[#3a3a40] text-white border-[#52525b]' : 'text-[#a1a1aa] hover:bg-[#2a2a2e] border-transparent'}`}>{t.icon}{t.label}</button>)}
          </div>
          <div className="p-2.5 space-y-2">
            <Hint>{TOOLS.find((t) => t.id === tool)!.hint}</Hint>
            {tool === 'matte' && <>
              <ProSelect value={model} options={[{ value: 'isnet', label: 'IS-Net : rapide, polyvalent' }, { value: 'birefnet', label: 'BiRefNet : cheveux, détails fins' }, { value: 'isnetAnime', label: 'IS-Net Anime : dessins, sprites' }]} onChange={setModel} />
              <ProToggle checked={hard} onChange={setHard} label="Bords nets (pixel art)" />
              <ProToggle checked={temporal} onChange={setTemporal} label="Stabiliser entre les images" />
            </>}
            {tool === 'upscale' && <ProSegmented value={scale} options={[{ value: '2', label: '×2' }, { value: '4', label: '×4' }]} onChange={setScale} className="w-full" />}
            {tool === 'pixel' && <>
              <BlenderSlider label="Taille de grille" value={step} min={0} max={48} step={0.5} onChange={setStep} formatValue={(v) => (v ? `${v} px` : 'Auto')} />
              <BlenderSlider label="Couleurs" value={colors} min={2} max={64} onChange={setColors} />
              <ProToggle checked={stray} onChange={setStray} label="Retirer les pixels isolés" />
              {grid && <Hint>{grid}</Hint>}
            </>}
            {tool === 'depth' && <>
              <BlenderSlider label="Relief" value={strength} min={0.5} max={12} step={0.1} onChange={setStrength} />
              <BlenderSlider label="Micro-détail" value={detail} min={0} max={1} step={0.01} onChange={setDetail} />
            </>}
            {tool === 'rife' && <>
              <ProSegmented value={String(target)} options={['24', '30', '60'].map((v) => ({ value: v, label: `${v} FPS` }))} onChange={(v) => setTarget(+v)} className="w-full" />
              <ProToggle checked={loop} onChange={setLoop} label="Animation en boucle" />
              <Hint>Source : {src.frames.length} images à {src.fps.toFixed(0)} FPS.</Hint>
            </>}
            {job ? <><Progress value={job.p} label={job.label} />{tool === 'upscale' || tool === 'rife' ? <ProButton compact className="w-full" onClick={() => window.kromaAPI?.aiCancel()}><Square size={10} /> Arrêter</ProButton> : null}</> : <ProButton variant="primary" className="w-full" onClick={go}><Play size={11} /> Lancer</ProButton>}
            {out && !job && <Hint>Terminé en {(ms / 1000).toFixed(1)} s, {out.frames.length} image(s) de {out.frames[0].width}×{out.frames[0].height}.</Hint>}
          </div>
          {out && <ProSection title="Résultat">
            <ProButton className="w-full" onClick={() => { st.openFramesInNewTab(out.name, out.frames, Math.round(out.fps), out.frames.length > 1 ? 'animate' : 'draw'); }}>Ouvrir dans un nouvel onglet</ProButton>
            <ProButton className="w-full" onClick={() => savePng(cur, out.name)}>Enregistrer cette image (PNG)</ProButton>
            {depth && <>
              <ProButton className="w-full" onClick={async () => { const r = await saveBytesSmart(await encodePng16(depth, before.width, before.height), `${out.name}_16bit.png`, [{ name: 'PNG 16 bits', extensions: ['png'] }], 'image/png'); if (r.saved) st.addToast('Depth Map 16 bits enregistrée', 'success', r.filePath); }}>Depth Map 16 bits (PNG)</ProButton>
              {normal && <ProButton className="w-full" onClick={() => savePng(normal, `${src.name}_normal`)}>Normal Map (PNG)</ProButton>}
              <ProButton className="w-full" onClick={() => { useV6Store.getState().setComp({ compDepth: toCanvas(out.frames[0]).toDataURL('image/png') }); st.addToast('Depth Map envoyée au compositeur', 'success'); }}>Utiliser dans le compositeur</ProButton>
            </>}
          </ProSection>}
        </aside>
        <main className="flex-1 flex flex-col min-w-0">
          <div ref={box} className="flex-1 min-h-0 p-4 flex items-center justify-center bg-[#141416]">
            {view === 'split' && out ? <div className="flex gap-3 w-full h-full">{[['Avant', before], ['Après', cur]].map(([l, im]) => <div key={l as string} className="flex-1 min-w-0 flex flex-col gap-1"><span className="text-[10px] text-[#71717a]">{l as string}</span><div className="flex-1 min-h-0 checker-bg border border-[#333338] flex items-center justify-center overflow-hidden"><CanvasView image={im as ImageData} /></div></div>)}</div>
              : <div className="w-full h-full checker-bg border border-[#333338] flex items-center justify-center overflow-hidden"><CanvasView image={view === 'normal' && normal ? normal : cur} /></div>}
          </div>
          <div className="h-[30px] bg-[#222225] border-t border-[#333338] px-2 flex items-center gap-2 shrink-0">
            <ProButton compact disabled={n < 2} onClick={() => setPlaying(!playing)}>{playing ? <Square size={10} /> : <Play size={10} />}</ProButton>
            <BlenderSlider compact className="flex-1" label="Image" value={Math.min(idx, n - 1) + 1} min={1} max={Math.max(2, n)} onChange={(v) => setIdx(Math.min(v, n) - 1)} />
            <ProSegmented compact value={view} options={[{ value: 'before', label: 'Avant' }, { value: 'split', label: 'Côte à côte' }, { value: 'after', label: 'Après' }, ...(normal ? [{ value: 'normal' as const, label: 'Normal' }] : [])]} onChange={setView} />
          </div>
        </main>
        <aside className="w-[290px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          <ProSection title="Gestionnaire IA locale" rightSlot={<ProToggle compact checked={status?.gpuEnabled ?? true} onChange={(v) => run('Changement de moteur', async () => setStatus(await aiRun('setGpu', { enabled: v })))} label="GPU" />}>
            <div className="text-[10px] text-[#a1a1aa] space-y-0.5 font-mono">
              <div>{status ? `${status.models.filter((m) => m.installed).length}/${status.models.length} modèles, ${fmtBytes(total)} sur le disque` : 'Lecture…'}</div>
              <div>ONNX Runtime {status?.runtime}</div>
              {status?.devices.map((d) => <div key={d.id} className={d.id === status.device ? 'text-[#e4e4e7]' : ''}>GPU n°{d.id} : {d.ms} ms{d.id === status.device ? ' (utilisé)' : ''}</div>)}
              {gpus.length > 0 && <div className="truncate" title={gpus.join(', ')}>Cartes : {gpus.join(', ')}</div>}
            </div>
          </ProSection>
          {status?.models.map((m) => (
            <div key={m.id} className="px-2.5 py-1.5 border-b border-[#2a2a2e]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#e4e4e7] truncate">{m.label}</span>
                <ProButton compact disabled={!m.installed || Boolean(job)} title="Mesurer une inférence" onClick={() => run(`Test ${m.label}`, async () => setStatus(await aiRun('benchmark', { id: m.id })))}><Cpu size={10} /> Test</ProButton>
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-[#8b8b94]">
                <span>{m.installed ? fmtBytes(m.bytes) : 'Absent'} · {m.license}</span>
                <span className="text-[#d4d4d8]">{m.lastMs !== null ? `${m.backend} ${m.lastMs} ms` : m.task}</span>
              </div>
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
};
