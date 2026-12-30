import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Brush, Clapperboard, FileText, ImagePlus, LayoutGrid, Mic, Pause, Play, Plus, Trash2, Video } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { getPaint, newPaint, touchPaint, useV6Store } from '../../store/useV6Store';
import { registerViewportCapture } from '../../store/useV5Store';
import { buildStoryboardPdf, makePanel, panelAtTime, Storyboard, storyDuration, StoryPanel, timecode } from '../../engine/v6/storyboard';
import { audioCtx } from '../../engine/v6/dawClient';
import { exportVideo, saveBytesSmart } from '../../engine/exportEngine';
import { wrapText } from '../../engine/v6/manga';
import { BlenderSlider, ProButton, ProIconButton, ProSelect } from '../ui/ProControls';
import { Header, pickImage, Progress, TextField, useJob } from './shared';

const CAMERAS = ['Plan large, fixe', 'Plan moyen, fixe', 'Gros plan', 'Très gros plan', 'Plongée', 'Contre-plongée', 'Travelling avant', 'Travelling arrière', 'Panoramique gauche', 'Panoramique droite', 'Caméra à l’épaule'].map((v) => ({ value: v, label: v }));
const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const loadImg = async (u: string) => { const im = new Image(); im.src = u; await im.decode(); return im; };

/** Vignettes JPEG pour le PDF (une image manquante reste une case vide). */
export async function storyboardPdf(sb: Storyboard): Promise<Uint8Array> {
  const jpegs = await Promise.all(sb.panels.map(async (p) => {
    if (!p.image) return null; const im = await loadImg(p.image), c = document.createElement('canvas'), k = Math.min(1, 1200 / im.width); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    return { bytes: bytesOf(c.toDataURL('image/jpeg', 0.9).split(',')[1]), w: c.width, h: c.height };
  }));
  return buildStoryboardPdf(sb, jpegs);
}
/** Dessine une image de l'animatic : vignette, mouvement de caméra annoncé, sous-titre et timecode. */
export function drawAnimatic(c: HTMLCanvasElement, sb: Storyboard, imgs: Map<string, HTMLImageElement>, t: number) {
  const x = c.getContext('2d')!, { index, local } = panelAtTime(sb, t), p = sb.panels[index], W = c.width, H = c.height; x.fillStyle = '#0c0c0d'; x.fillRect(0, 0, W, H); if (!p) return;
  const im = imgs.get(p.id), f = local / Math.max(0.1, p.durationSec), cam = p.camera.toLowerCase(), z = cam.includes('avant') ? 1 + f * 0.18 : cam.includes('arrière') ? 1.18 - f * 0.18 : cam.includes('panoramique') ? 1.15 : 1, dx = cam.includes('gauche') ? (f - 0.5) * 0.13 * W : cam.includes('droite') ? (0.5 - f) * 0.13 * W : 0;
  if (im) { const k = Math.min(W / im.width, H / im.height) * z; x.save(); x.translate(W / 2 + dx, H / 2); x.drawImage(im, (-im.width * k) / 2, (-im.height * k) / 2, im.width * k, im.height * k); x.restore(); }
  else { x.fillStyle = '#71717a'; x.font = `500 ${H / 16}px system-ui`; x.textAlign = 'center'; x.fillText(p.shot, W / 2, H / 2); }
  if (p.dialogue) { x.font = `600 ${H / 22}px system-ui`; x.textAlign = 'center'; const l = wrapText((q) => x.measureText(q).width, p.dialogue, W * 0.8); l.forEach((q, i) => { const y = H - H / 14 - (l.length - 1 - i) * (H / 17); x.lineWidth = H / 110; x.strokeStyle = '#000'; x.strokeText(q, W / 2, y); x.fillStyle = '#fff'; x.fillText(q, W / 2, y); }); }
  x.font = `500 ${H / 34}px ui-monospace, monospace`; x.textAlign = 'left'; x.fillStyle = '#d4d4d8'; x.fillText(`${index + 1}. ${p.shot}   ${timecode(t, sb.fps)}`, W / 60, H / 22);
}
export const storyAudio = (sb: Storyboard) => { let at = 0; return sb.panels.flatMap((p) => { const s = at; at += Math.max(0.1, p.durationSec); return p.voice ? [{ base64: p.voice.base64, ext: p.voice.ext, startSec: s, trimStartSec: 0, trimEndSec: p.voice.durationSec, volume: 1, fadeInSec: 0, fadeOutSec: 0, muted: false }] : []; }); };

export const StoryboardWorkspace: React.FC = () => {
  const s = useStudioStore(), v = useV6Store(), sb = v.storyboard, { job, run } = useJob();
  const [view, setView] = useState<'grid' | 'play'>('grid'), [playing, setPlaying] = useState(false), [t, setT] = useState(0);
  const cv = useRef<HTMLCanvasElement>(null), imgs = useRef(new Map<string, HTMLImageElement>()), nodes = useRef<AudioBufferSourceNode[]>([]), total = storyDuration(sb);
  const patch = (id: string, p: Partial<StoryPanel>) => v.setStoryboard({ panels: useV6Store.getState().storyboard.panels.map((q) => (q.id === id ? { ...q, ...p } : q)) });
  const moveP = (i: number, d: number) => { const l = [...sb.panels], [q] = l.splice(i, 1); l.splice(i + d, 0, q); v.setStoryboard({ panels: l }); };
  const loadAll = async () => { const m = new Map<string, HTMLImageElement>(); await Promise.all(useV6Store.getState().storyboard.panels.map(async (p) => { if (p.image) m.set(p.id, await loadImg(p.image)); })); imgs.current = m; };
  useEffect(() => { loadAll().then(() => { if (cv.current) drawAnimatic(cv.current, sb, imgs.current, t); }); }, [sb, view]);
  useEffect(() => { if (cv.current) drawAnimatic(cv.current, sb, imgs.current, t); }, [t]);
  const stop = () => { nodes.current.forEach((n) => { try { n.stop(); } catch { /* terminé */ } }); nodes.current = []; setPlaying(false); };
  useEffect(() => { const un = registerViewportCapture('storyboard', () => { const st = useV6Store.getState().storyboard, c = document.createElement('canvas'); c.width = 960; c.height = 540; drawAnimatic(c, st, imgs.current, 0); return c.toDataURL('image/png'); }); return () => { un(); stop(); }; }, []);
  const play = async () => {
    const c = audioCtx(), from = t >= total - 0.05 ? 0 : t, bufs = await Promise.all(storyAudio(sb).map(async (a) => ({ a, b: await c.decodeAudioData(bytesOf(a.base64).buffer) }))), t0 = c.currentTime + 0.05;
    for (const { a, b } of bufs) { const off = from - a.startSec; if (off >= b.duration) continue; const n = c.createBufferSource(); n.buffer = b; n.connect(c.destination); n.start(t0 + Math.max(0, -off), Math.max(0, off)); nodes.current.push(n); }
    setPlaying(true); const tick = () => { if (!nodesAlive.current) return; const q = from + Math.max(0, c.currentTime - t0); if (q >= total) { setT(total); stop(); nodesAlive.current = false; return; } setT(q); requestAnimationFrame(tick); }; nodesAlive.current = true; tick();
  };
  const nodesAlive = useRef(false); useEffect(() => { if (!playing) nodesAlive.current = false; return () => { nodesAlive.current = false; }; }, [playing]);
  const voice = async (p: StoryPanel) => { const r = await window.kromaAPI!.openAudio(); if (r.canceled || !r.base64) return; const b = await audioCtx().decodeAudioData(bytesOf(r.base64).buffer), ext = `.${(r.name || 'voix.wav').split('.').pop()!.toLowerCase()}`; patch(p.id, { voice: { name: r.name || 'voix', base64: r.base64, ext, durationSec: b.duration }, durationSec: Math.max(p.durationSec, Math.ceil(b.duration * 10) / 10) }); };
  const draw = async (p: StoryPanel) => { if (v.paintVersion > 0 && !window.confirm('Ouvrir cette case dans la peinture remplace la toile actuelle. Continuer ?')) return; const d = newPaint(1920, 1080); if (p.image) { const im = await loadImg(p.image); d.edit((c) => c.drawImage(im, 0, 0, 1920, 1080)); } getPaint(); touchPaint(); s.setWorkspace('paint'); s.addToast('Dessinez, puis « Vers le storyboard » replace le dessin dans la case', 'info'); };
  const safe = sb.title.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'storyboard';
  const pdf = () => run('Export PDF', async () => { const r = await saveBytesSmart(await storyboardPdf(sb), `${safe}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }], 'application/pdf'); if (r.saved) s.addToast('Storyboard PDF enregistré', 'success', r.filePath); });
  const mp4 = () => run('Animatic MP4', async (p) => { const d = await window.kromaAPI!.saveFile({ defaultPath: `${safe}_animatic.mp4`, filters: [{ name: 'MP4', extensions: ['mp4'] }] }); if (d.canceled) return; await loadAll(); const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const n = Math.max(1, Math.round(total * sb.fps)); const r = await exportVideo((i) => { drawAnimatic(c, sb, imgs.current, i / sb.fps); return c; }, n, 1920, 1080, sb.fps, 'mp4', 'high', d.filePath!, (q) => p(q / 100), { codec: 'h264', audioTracks: storyAudio(sb), durationSec: total }); if (!r.ok) throw new Error(r.error); s.addToast('Animatic exporté', 'success', r.outputPath); });

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      <Header icon={<Clapperboard size={13} />} title="Storyboard">
        <div className="w-44"><TextField value={sb.title} onChange={(title) => v.setStoryboard({ title })} /></div><div className="w-32"><TextField value={sb.author} placeholder="Auteur" onChange={(author) => v.setStoryboard({ author })} /></div>
        <span className="text-[10px] font-mono text-[#a1a1aa] whitespace-nowrap">{sb.panels.length} cases · {timecode(total, sb.fps)}</span>
        <ProSelect compact className="w-20" value={sb.fps} options={[24, 25, 30].map((x) => ({ value: x, label: `${x} FPS` }))} onChange={(fps) => v.setStoryboard({ fps })} />
        <ProButton compact active={view === 'play'} onClick={() => { stop(); setView(view === 'grid' ? 'play' : 'grid'); }}>{view === 'grid' ? <Play size={11} /> : <LayoutGrid size={11} />} {view === 'grid' ? 'Animatic' : 'Grille'}</ProButton>
        <ProButton compact disabled={Boolean(job)} onClick={mp4}><Video size={11} /> MP4</ProButton><ProButton compact variant="primary" disabled={Boolean(job)} onClick={pdf}><FileText size={11} /> PDF</ProButton>
      </Header>
      {job && <div className="px-3 py-1 bg-[#1e1e21] border-b border-[#333338]"><Progress value={job.p} label={job.label} /></div>}
      {view === 'play' ? <div className="flex-1 min-h-0 flex flex-col">
        <div className="flex-1 min-h-0 p-4 flex items-center justify-center bg-[#141416]"><canvas ref={cv} width={1280} height={720} className="max-w-full max-h-full border border-[#3a3a40]" /></div>
        <div className="h-[30px] px-2 bg-[#222225] border-t border-[#333338] flex items-center gap-2 shrink-0"><ProIconButton title="Lecture" onClick={() => (playing ? stop() : void play())}>{playing ? <Pause size={12} /> : <Play size={12} />}</ProIconButton><BlenderSlider compact className="flex-1" label="Temps" unit="s" value={Number(t.toFixed(2))} min={0} max={Math.max(0.1, Number(total.toFixed(2)))} step={0.01} onChange={(q) => { stop(); setT(q); }} /></div>
      </div> : <div className="flex-1 min-h-0 overflow-y-auto p-3 grid gap-3 content-start" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(270px,1fr))' }}>
        {sb.panels.map((p, i) => (
          <div key={p.id} className="bg-[#222225] border border-[#333338] rounded-[3px] overflow-hidden">
            <div className="h-[26px] px-1.5 flex items-center gap-1 border-b border-[#333338]"><span className="text-[10px] font-mono text-[#71717a] w-5">{i + 1}</span><input value={p.shot} onChange={(e) => patch(p.id, { shot: e.target.value })} className="flex-1 min-w-0 bg-transparent text-[11px] font-medium outline-none" />
              <ProIconButton size="sm" title="Avancer" disabled={!i} onClick={() => moveP(i, -1)}><ArrowLeft size={10} /></ProIconButton><ProIconButton size="sm" title="Reculer" disabled={i === sb.panels.length - 1} onClick={() => moveP(i, 1)}><ArrowRight size={10} /></ProIconButton><ProIconButton size="sm" title="Supprimer" onClick={() => v.setStoryboard({ panels: sb.panels.filter((q) => q.id !== p.id) })}><Trash2 size={10} /></ProIconButton></div>
            <div className="aspect-video bg-[#141416] flex items-center justify-center overflow-hidden">{p.image ? <img src={p.image} alt={p.shot} className="w-full h-full object-contain" /> : <span className="text-[10px] text-[#5c5c66]">Case vide</span>}</div>
            <div className="p-1.5 space-y-1">
              <div className="grid grid-cols-4 gap-1">
                <ProButton compact title="Dessiner dans la peinture HD" onClick={() => void draw(p)}><Brush size={10} /></ProButton><ProButton compact title="Importer une image" onClick={async () => { const r = await pickImage(); if (r) patch(p.id, { image: r.url }); }}><ImagePlus size={10} /></ProButton>
                <ProButton compact title="Capturer la scène Cinéma à l’instant affiché" onClick={async () => { const { finalSceneRenderer } = await import('../../engine/v6/sceneComp'), r = await finalSceneRenderer(s.sceneProject); try { patch(p.id, { image: r.render(s.sceneTime).toDataURL('image/jpeg', 0.9) }); } finally { r.dispose(); } }}><Clapperboard size={10} /></ProButton>
                <ProButton compact active={Boolean(p.voice)} title={p.voice ? `Voix : ${p.voice.name} (cliquer pour retirer)` : 'Ajouter une voix'} onClick={() => (p.voice ? patch(p.id, { voice: null }) : void voice(p))}><Mic size={10} /></ProButton></div>
              <ProSelect compact value={p.camera} placeholder={p.camera} options={CAMERAS} onChange={(camera) => patch(p.id, { camera })} />
              <TextField multiline value={p.action} placeholder="Action et notes de caméra" onChange={(action) => patch(p.id, { action })} /><TextField multiline value={p.dialogue} placeholder="Dialogue" onChange={(dialogue) => patch(p.id, { dialogue })} />
              <BlenderSlider compact label="Durée" unit="s" value={p.durationSec} min={0.2} max={20} step={0.1} onChange={(durationSec) => patch(p.id, { durationSec })} />
            </div>
          </div>))}
        <button type="button" onClick={() => v.setStoryboard({ panels: [...sb.panels, makePanel(sb.panels.length + 1)] })} className="min-h-[220px] border border-dashed border-[#46464e] rounded-[3px] text-[11px] text-[#8b8b94] hover:text-white hover:border-[#8b8b94] flex flex-col items-center justify-center gap-2 cursor-pointer"><Plus size={16} /> Ajouter une case</button>
      </div>}
    </div>
  );
};
