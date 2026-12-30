import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, BookOpen, Box, Brush, Copy, Cpu, FileBadge, FolderOpen, Grid3x3, ImageIcon, Palette, Play, Plus, Save, Square, Type, Volume2 } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { useV6Store } from '../../store/useV6Store';
import { audioCtx } from '../../engine/v6/dawClient';
import { applyLut, parseCube } from '../../engine/v6/lut';
import { deserializeProject, saveBytesSmart } from '../../engine/exportEngine';
import { loadImageToImageData } from '../../engine/pixelOps';
import { fmtBytes, pretty, toBase64, vaultBytes, vaultFont, vaultList, vaultText, vaultUrl } from '../../engine/v6/vault';
import { ProButton, ProSegmented } from '../ui/ProControls';
import { ModelsPanel } from './ModelsPanel';
import { Header, Hint, Progress, TextField, useJob } from './shared';

type Tab = 'demos' | 'ai' | 'models' | 'sounds' | 'luts' | 'textures' | 'overlays' | 'tilesets' | 'brushes' | 'fonts' | 'docs' | 'credits';
const TABS: { id: Tab; label: string; icon: React.ReactNode; dir: string; ext: RegExp }[] = [
  { id: 'demos', label: 'Projets démo', icon: <FolderOpen size={12} />, dir: 'studio-vault/demos', ext: /\.k2d$/ }, { id: 'ai', label: 'Modèles IA', icon: <Cpu size={12} />, dir: 'ai-models', ext: /\.onnx$/ }, { id: 'models', label: 'Modèles 3D', icon: <Box size={12} />, dir: 'studio-vault/models', ext: /\.glb$/i },
  { id: 'sounds', label: 'Sons', icon: <Volume2 size={12} />, dir: 'audio-vault/foley', ext: /\.wav$/ }, { id: 'luts', label: 'LUT cinéma', icon: <Palette size={12} />, dir: 'studio-vault/luts', ext: /\.cube$/ },
  { id: 'textures', label: 'Textures HD', icon: <ImageIcon size={12} />, dir: 'studio-vault/textures', ext: /\.(png|jpg|webp)$/i }, { id: 'overlays', label: 'Grain et overlays', icon: <ImageIcon size={12} />, dir: 'studio-vault/overlays', ext: /\.(png|jpg)$/i },
  { id: 'tilesets', label: 'Tilesets', icon: <Grid3x3 size={12} />, dir: 'studio-vault/tilesets', ext: /\.png$/i }, { id: 'brushes', label: 'Pinceaux HD', icon: <Brush size={12} />, dir: 'studio-vault/brushes', ext: /\.png$/i },
  { id: 'fonts', label: 'Polices', icon: <Type size={12} />, dir: 'studio-vault/fonts', ext: /\.(ttf|otf)$/i }, { id: 'docs', label: 'Manuel et moteurs', icon: <BookOpen size={12} />, dir: 'sdk-docs', ext: /./ }, { id: 'credits', label: 'Crédits et licences', icon: <FileBadge size={12} />, dir: '', ext: /./ },
];
const useSeen = () => { const ref = useRef<HTMLDivElement>(null), [seen, set] = useState(false); useEffect(() => { const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { set(true); o.disconnect(); } }, { rootMargin: '150px' }); if (ref.current) o.observe(ref.current); return () => o.disconnect(); }, []); return { ref, seen }; };

const Thumb: React.FC<{ path: string }> = ({ path }) => {
  const { ref, seen } = useSeen(), [url, setUrl] = useState('');
  useEffect(() => { if (!seen) return; let u = '', dead = false; (async () => { const full = await vaultUrl(path), im = await createImageBitmap(await (await fetch(full)).blob(), { resizeWidth: 260, resizeQuality: 'medium' }); URL.revokeObjectURL(full); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d')!.drawImage(im, 0, 0); im.close(); const b = await new Promise<Blob | null>((r) => c.toBlob(r)); if (b && !dead) { u = URL.createObjectURL(b); setUrl(u); } })().catch(() => {}); return () => { dead = true; if (u) URL.revokeObjectURL(u); }; }, [seen, path]);
  return <div ref={ref} className="h-[110px] checker-bg flex items-center justify-center overflow-hidden">{url && <img src={url} alt="" className="w-full h-full object-cover" />}</div>;
};
const LutThumb: React.FC<{ path: string }> = ({ path }) => {
  const { ref, seen } = useSeen(), cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (!seen) return; vaultText(path).then((t) => { const c = cv.current; if (!c) return; const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, 0, 70); g.addColorStop(0, '#3f6fa8'); g.addColorStop(0.6, '#e7b98c'); g.addColorStop(1, '#f3dcb8'); x.fillStyle = g; x.fillRect(0, 0, 200, 70); x.fillStyle = '#33452c'; x.beginPath(); x.moveTo(0, 74); x.lineTo(60, 46); x.lineTo(120, 70); x.lineTo(200, 52); x.lineTo(200, 90); x.lineTo(0, 90); x.fill(); x.fillStyle = '#c98f6b'; x.beginPath(); x.arc(150, 58, 17, 0, 7); x.fill(); ['#111', '#555', '#999', '#eee', '#a33', '#3a3', '#33a', '#aa3'].forEach((q, i) => { x.fillStyle = q; x.fillRect(i * 25, 88, 25, 22); }); const im = x.getImageData(0, 0, 200, 110); applyLut(im, parseCube(t)); x.putImageData(im, 0, 0); }).catch(() => {}); }, [seen, path]);
  return <div ref={ref} className="h-[110px]"><canvas ref={cv} width={200} height={110} className="w-full h-full" /></div>;
};
const FontThumb: React.FC<{ path: string }> = ({ path }) => { const { ref, seen } = useSeen(), [fam, setFam] = useState(''); useEffect(() => { if (seen) vaultFont(path).then(setFam).catch(() => {}); }, [seen]); return <div ref={ref} className="h-[72px] px-3 flex items-center bg-[#1b1b1e] text-[22px] text-[#e4e4e7] overflow-hidden whitespace-nowrap" style={{ fontFamily: fam ? `"${fam}"` : undefined }}>Kroma2D, Été 123</div>; };

/** Rendu minimal de Markdown pour le manuel embarqué (contenu de confiance, sans HTML). */
const Markdown: React.FC<{ text: string }> = ({ text }) => {
  const inline = (t: string) => t.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((p, i) => (p.startsWith('`') ? <code key={i} className="px-1 bg-[#2e2e32] rounded-[2px] text-[#e4e4e7]">{p.slice(1, -1)}</code> : p.startsWith('**') ? <strong key={i} className="text-white">{p.slice(2, -2)}</strong> : p));
  return <div className="max-w-[72ch] space-y-2 text-[13px] leading-[1.6] text-[#c4c4cc]">{text.split(/\n(?=```)|(?<=```)\n(?!```)/).flatMap((b, i) => b.startsWith('```') ? [<pre key={i} className="p-3 bg-[#141416] border border-[#333338] rounded-[3px] overflow-x-auto text-[11px] leading-[1.5] text-[#d4d4d8]">{b.replace(/^```\w*\n?|```$/g, '')}</pre>] : b.split(/\n+/).filter(Boolean).map((l, j) => { const k = `${i}-${j}`, h = /^(#{1,3}) (.*)/.exec(l); return h ? <div key={k} className={h[1].length === 1 ? 'text-[20px] font-semibold text-white pb-1' : h[1].length === 2 ? 'text-[15px] font-semibold text-white pt-3' : 'text-[13px] font-semibold text-[#e4e4e7] pt-1'}>{h[2]}</div> : /^[-*] /.test(l) ? <div key={k} className="pl-4 relative before:content-['•'] before:absolute before:left-1">{inline(l.slice(2))}</div> : /^\d+\. /.test(l) ? <div key={k} className="pl-4">{inline(l)}</div> : <p key={k}>{inline(l)}</p>; }))}</div>;
};

export const VaultWorkspace: React.FC = () => {
  const s = useStudioStore(), { job, run } = useJob();
  const [tab, setTab] = useState<Tab>('demos'), [items, setItems] = useState<{ path: string; bytes: number }[] | null>(null), [cat, setCat] = useState('Tout'), [q, setQ] = useState(''), [sum, setSum] = useState<{ folders: Record<string, { files: number; bytes: number }>; total: number } | null>(null), [doc, setDoc] = useState<{ path: string; text: string } | null>(null), [credits, setCredits] = useState<{ file: string; license: string; author: string; source: string }[]>([]), [playing, setPlaying] = useState(''), [err, setErr] = useState('');
  const src = useRef<AudioBufferSourceNode | null>(null), T = TABS.find((t) => t.id === tab)!;
  useEffect(() => { window.kromaAPI?.vaultSummary().then(setSum).catch(() => {}); return () => { try { src.current?.stop(); } catch { /* terminé */ } }; }, []);
  useEffect(() => { setItems(null); setCat('Tout'); setQ(''); setDoc(null); setErr(''); if (tab === 'credits') { window.kromaAPI?.vaultCredits().then(setCredits); setItems([]); return; } vaultList(T.dir).then((l) => { const r = l.filter((x) => T.ext.test(x.path)); setItems(r); if (tab === 'docs') { const m = r.find((x) => x.path.endsWith('.md')); if (m) open(m.path); } }).catch((e) => { setItems([]); setErr(e.message); }); }, [tab]);
  const catOf = (p: string) => { const r = p.slice(T.dir.length + 1).split('/'); return r.length > 1 ? r[0] : 'Tout'; };
  const cats = useMemo(() => ['Tout', ...new Set((items || []).map((i) => catOf(i.path)).filter((c) => c !== 'Tout'))], [items]);
  const shown = useMemo(() => (items || []).filter((i) => (cat === 'Tout' || catOf(i.path) === cat) && (!q || i.path.toLowerCase().includes(q.toLowerCase()))), [items, cat, q]);
  const open = (p: string) => vaultText(p).then((text) => setDoc({ path: p, text })).catch((e) => s.addToast(e.message, 'error'));

  const stop = () => { try { src.current?.stop(); } catch { /* terminé */ } src.current = null; setPlaying(''); };
  const listen = async (p: string) => { const was = playing; stop(); if (was === p) return; try { const b = await audioCtx().decodeAudioData((await vaultBytes(p)).buffer as ArrayBuffer), n = audioCtx().createBufferSource(); n.buffer = b; n.connect(audioCtx().destination); n.onended = () => setPlaying((x) => (x === p ? '' : x)); n.start(); src.current = n; setPlaying(p); } catch (e) { s.addToast((e as Error).message, 'error'); } };
  const toFilm = (p: string) => run('Ajout au film', async () => { const by = await vaultBytes(p), b = await audioCtx().decodeAudioData(by.slice().buffer as ArrayBuffer), d = b.getChannelData(0), k = d.length / 140; s.addAudioTrack({ name: p.split('/').pop()!, category: p.includes('Musique') ? 'music' : 'sfx', dataUrl: `data:audio/wav;base64,${toBase64(by)}`, durationSec: b.duration, startSec: Number(s.sceneTime.toFixed(2)), trimStartSec: 0, trimEndSec: b.duration, volume: 1, fadeInSec: 0, fadeOutSec: 0, muted: false, waveformPeaks: Array.from({ length: 140 }, (_, i) => { let m = 0; for (let j = Math.floor(i * k); j < (i + 1) * k; j += 8) m = Math.max(m, Math.abs(d[j] || 0)); return m; }) }); s.addToast('Son ajouté à la timeline Cinéma', 'success'); });
  const asImage = (p: string, where: 'project' | 'plate' | 'scene' | 'slicer') => run('Chargement', async () => { const u = await vaultUrl(p), im = await loadImageToImageData(u); URL.revokeObjectURL(u); if (where === 'project') s.openFramesInNewTab(pretty(p), [im], 8, 'draw'); else if (where === 'slicer') { s.setSlicerSourceImage(im); s.setWorkspace('slicer'); } else { const ext = p.endsWith('.png') ? 'png' : 'jpeg', data = `data:image/${ext};base64,${toBase64(await vaultBytes(p))}`; if (where === 'plate') { useV6Store.getState().setComp({ compPlate: data }); s.addToast('Image envoyée au nœud « Image de fond » du compositeur', 'success'); } else { s.addSceneTrack({ name: pretty(p), kind: 'image', visible: true, locked: false, x: s.sceneProject.width / 2, y: s.sceneProject.height / 2, scaleX: s.sceneProject.width / im.width, scaleY: s.sceneProject.height / im.height, rotation: 0, opacity: tab === 'overlays' ? 0.35 : 1, flipX: false, flipY: false, animSpeed: 1, pixelated: false, imageDataUrl: data, keyframes: [] }); s.addToast('Calque ajouté à la scène', 'success'); } } });
  const model = (p: string) => { useV6Store.getState().setModel3d({ name: p.split('/').pop()!, vault: p }); s.setWorkspace('studio3d'); };
  const lut = (p: string) => { const v = useV6Store.getState(), g = v.compGraph, n = g.nodes.find((x) => x.kind === 'lut'); if (!n) { s.addToast('Ajoutez d’abord un nœud LUT dans le compositeur', 'warning'); return; } v.setComp({ compGraph: { ...g, nodes: g.nodes.map((x) => (x === n ? { ...x, params: { ...x.params, lut: p } } : x)) }, compEnabled: true }); s.setWorkspace('compositor'); };
  const demo = (p: string) => run('Ouverture du projet', async () => { const d = await deserializeProject(await vaultText(p)); s.loadProjectData(d); s.addToast(`« ${d.projectName} » ouvert`, 'success'); });
  const save = async (p: string) => { const n = p.split('/').pop()!, ext = n.split('.').pop()!, r = await saveBytesSmart(await vaultBytes(p), n, [{ name: ext.toUpperCase(), extensions: [ext] }]); if (r.saved) s.addToast('Copie enregistrée', 'success', r.filePath); };

  return (
    <div className="flex flex-1 min-h-0 bg-[#18181a]">
      <aside className="w-[210px] bg-[#1e1e21] border-r border-[#333338] flex flex-col shrink-0">
        <div className="p-1.5 space-y-0.5 flex-1">{TABS.map((t) => <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`w-full h-[26px] px-2 rounded-[3px] flex items-center gap-2 text-[11px] cursor-pointer border ${tab === t.id ? 'bg-[#3a3a40] text-white border-[#52525b]' : 'text-[#a1a1aa] hover:bg-[#2a2a2e] border-transparent'}`}>{t.icon}{t.label}</button>)}</div>
        <div className="p-2.5 border-t border-[#333338] font-mono text-[10px] text-[#8b8b94] space-y-0.5">{sum ? <>{Object.entries(sum.folders).map(([k, f]) => <div key={k} className="flex justify-between"><span>{k}</span><span className="text-[#d4d4d8]">{fmtBytes(f.bytes)}</span></div>)}<div className="flex justify-between pt-1 text-[#e4e4e7]"><span>Total embarqué</span><span>{fmtBytes(sum.total)}</span></div></> : 'Mesure du coffre…'}</div>
      </aside>
      <main className="flex-1 min-w-0 flex flex-col">
        <Header icon={<Archive size={13} />} title={T.label}>{!['docs', 'credits', 'ai'].includes(tab) && <><span className="text-[10px] text-[#8b8b94] whitespace-nowrap">{shown.length} éléments</span><div className="w-44"><TextField value={q} placeholder="Rechercher" onChange={setQ} /></div></>}</Header>
        {job && <div className="px-3 py-1"><Progress value={job.p} label={job.label} /></div>}
        {cats.length > 1 && tab !== 'docs' && <div className="px-3 pt-2 overflow-x-auto no-scrollbar"><ProSegmented compact value={cat} options={cats.map((c) => ({ value: c, label: c }))} onChange={setCat} /></div>}
        {tab === 'ai' ? <ModelsPanel onDone={() => { void vaultList('ai-models').then(setItems); void window.kromaAPI?.vaultSummary().then(setSum); }} items={items || []} /> : tab === 'docs' ? <div className="flex-1 min-h-0 flex">
          <div className="w-[250px] border-r border-[#333338] overflow-y-auto p-1.5">{(items || []).map((i) => <button key={i.path} type="button" onClick={() => open(i.path)} className={`w-full text-left px-2 py-1 rounded-[2px] text-[11px] truncate cursor-pointer ${doc?.path === i.path ? 'bg-[#3a3a40] text-white' : 'text-[#a1a1aa] hover:bg-[#28282c]'}`}>{i.path.slice(9)}</button>)}</div>
          <div className="flex-1 min-w-0 overflow-auto p-5">{doc && (doc.path.endsWith('.md') ? <Markdown text={doc.text} /> : <><div className="flex gap-1.5 mb-3"><ProButton compact onClick={() => { void navigator.clipboard.writeText(doc.text); s.addToast('Code copié', 'success'); }}><Copy size={11} /> Copier</ProButton><ProButton compact onClick={() => void save(doc.path)}><Save size={11} /> Enregistrer…</ProButton></div><pre className="text-[11px] leading-[1.55] text-[#d4d4d8] whitespace-pre-wrap">{doc.text}</pre></>)}</div>
        </div> : tab === 'credits' ? <div className="flex-1 overflow-auto p-3"><table className="w-full text-[11px] text-left"><thead className="text-[#8b8b94]"><tr><th className="py-1">Fichier</th><th>Auteur</th><th>Licence</th><th>Source</th></tr></thead><tbody>{credits.map((c, i) => <tr key={i} className="border-t border-[#2a2a2e] text-[#c4c4cc]"><td className="py-1 pr-3">{c.file}</td><td className="pr-3">{c.author}</td><td className="pr-3 whitespace-nowrap">{c.license}</td><td className="text-[#8b8b94] break-all">{c.source}</td></tr>)}</tbody></table></div>
        : <div className="flex-1 min-h-0 overflow-y-auto p-3 grid gap-2 content-start" style={{ gridTemplateColumns: `repeat(auto-fill,minmax(${tab === 'sounds' || tab === 'models' ? 250 : tab === 'demos' ? 300 : 190}px,1fr))` }}>
          {items === null ? <Hint>Lecture…</Hint> : !items.length && <Hint>{err || 'Aucun élément.'}</Hint>}
          {shown.slice(0, 600).map(({ path: p, bytes }) => <div key={p} className="bg-[#222225] border border-[#333338] rounded-[3px] overflow-hidden">
            {['textures', 'overlays', 'tilesets', 'brushes'].includes(tab) && <Thumb path={p} />}{tab === 'luts' && <LutThumb path={p} />}{tab === 'fonts' && <FontThumb path={p} />}{tab === 'demos' && <Thumb path={p.replace(/\.k2d$/, '.jpg')} />}
            <div className="p-1.5"><div className="flex justify-between gap-2 text-[11px]"><span className="truncate text-[#e4e4e7]" title={p}>{pretty(p)}</span><span className="font-mono text-[10px] text-[#71717a] shrink-0">{fmtBytes(bytes)}</span></div>
              <div className="flex flex-wrap gap-1 mt-1.5">
                {tab === 'demos' && <ProButton compact variant="primary" onClick={() => demo(p)}><FolderOpen size={10} /> Ouvrir</ProButton>}{tab === 'models' && <ProButton compact variant="primary" onClick={() => model(p)}><Box size={10} /> Ouvrir en 3D → 2D</ProButton>}
                {tab === 'sounds' && <><ProButton compact onClick={() => void listen(p)}>{playing === p ? <Square size={9} /> : <Play size={10} />} Écouter</ProButton><ProButton compact onClick={() => toFilm(p)}><Plus size={10} /> Film</ProButton></>}
                {tab === 'luts' && <ProButton compact variant="primary" onClick={() => lut(p)}>Appliquer</ProButton>}{(tab === 'textures' || tab === 'overlays') && <><ProButton compact onClick={() => asImage(p, 'scene')}><Plus size={10} /> Scène</ProButton><ProButton compact onClick={() => asImage(p, 'plate')}>Fond</ProButton></>}
                {tab === 'tilesets' && <><ProButton compact onClick={() => asImage(p, 'project')}>Dessin</ProButton><ProButton compact onClick={() => asImage(p, 'slicer')}>Découper</ProButton></>}{tab === 'brushes' && <ProButton compact onClick={() => s.setWorkspace('paint')}>Peinture HD</ProButton>}
                <ProButton compact title="Enregistrer une copie" onClick={() => void save(p)}><Save size={10} /></ProButton>
              </div></div>
          </div>)}
        </div>}
      </main>
    </div>
  );
};
