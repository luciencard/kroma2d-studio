import React, { useEffect, useRef, useState } from 'react';
import { Brush, Droplets, Eye, EyeOff, Hand, ImagePlus, Layers, MessageCircle, Palette, Plus, Redo2, Save, Square, Trash2, Undo2, Zap } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { getPaint, newPaint, touchPaint, useV6Store } from '../../store/useV6Store';
import { registerViewportCapture } from '../../store/useV5Store';
import { BrushDef, BRUSHES, PenSample } from '../../engine/v6/paint';
import { Row } from '../apex/ui';
import { readAbr, squareTip } from '../../engine/importers/abr';
import { pickFiles } from '../omega/common';
import { loadBrushes, saveBrushes } from '../../engine/brushShelf';
import { Bubble, BubbleKind, drawBubble, drawPanels, drawTone, layoutPanels, speedLines, ToneKind, tracePoly } from '../../engine/v6/manga';
import { pretty, vaultFont, vaultList, vaultText, vaultUrl } from '../../engine/v6/vault';
import { saveBytesSmart } from '../../engine/exportEngine';
import { BlenderSlider, ProButton, ProColorButton, ProIconButton, ProSection, ProSegmented, ProSelect, ProToggle } from '../ui/ProControls';
import { WET_PRESETS } from '../../engine/wetPaint';
import { AidedStroke, aidedStroke, AidsBar, copiesOf, GuideOverlay } from '../apex/DrawAids';
import { canvasPng, Header, Hint, pickImage, TextField, toCanvas } from './shared';

type Tool = 'wet' | 'brush' | 'pan' | 'tone' | 'bubble' | 'lines' | 'pick';
const BLENDS: [GlobalCompositeOperation, string][] = [['source-over', 'Normal'], ['multiply', 'Produit'], ['screen', 'Écran'], ['overlay', 'Incrustation'], ['soft-light', 'Lumière douce'], ['color', 'Couleur'], ['luminosity', 'Luminosité']];
const FORMATS = [{ value: '1600x1200', label: 'Illustration 1600×1200' }, { value: '1920x1080', label: 'Écran 1920×1080' }, { value: '1800x2700', label: 'Planche manga 1800×2700' }, { value: '2480x3508', label: 'A4 300 ppp' }, { value: '3840x2160', label: '4K UHD' }];
const SWATCHES = ['#111113', '#f6f3ec', '#7a1f1f', '#d8452e', '#e8a33d', '#f4dc6a', '#4f7a3a', '#2f5e4e', '#2a4b7c', '#6ea3c7', '#5a3b6e', '#8a5a3c', '#c99a74', '#e9c8ab', '#8c8c92', '#3b3b42'];
const ROWS = [{ value: '3', label: '1 bande de 3' }, { value: '2,2', label: '2 bandes : 2 / 2' }, { value: '1,2,3', label: '3 bandes : 1 / 2 / 3' }, { value: '2,1,2', label: '3 bandes : 2 / 1 / 2' }, { value: '2,3,2,1', label: '4 bandes : 2 / 3 / 2 / 1' }, { value: '2,2,2', label: '3 bandes : 2 / 2 / 2' }];

export const PaintWorkspace: React.FC = () => {
  const s = useStudioStore(), ver = useV6Store((x) => x.paintVersion), sb = useV6Store((x) => x.storyboard), doc = getPaint();
  const cv = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), cur = useRef<HTMLDivElement>(null), act = useRef<{ x: number; y: number; px: number; py: number; kind: Tool } | null>(null), aid = useRef<AidedStroke | null>(null), press = useRef<PenSample | null>(null), space = useRef(false), dirty = useRef(true);
  const [brushes, setBrushes] = useState<BrushDef[]>(BRUSHES), [bid, setBid] = useState('ink'), [size, setSize] = useState(18), [flow, setFlow] = useState(1), [color, setColor] = useState('#111113'), [tool, setTool] = useState<Tool>('brush'), [view, setView] = useState({ x: 0, y: 0, z: 0 }), [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null), [pen, setPen] = useState('');
  const [tone, setTone] = useState({ kind: 'dots' as ToneKind, pitch: 9, angle: 45, density: 0.3, gradient: 0 }), [bub, setBub] = useState({ kind: 'speech' as BubbleKind, text: 'On y va !', fontSize: 42, font: '' }), [fonts, setFonts] = useState<string[]>([]), [sl, setSl] = useState({ mode: 'radial' as 'radial' | 'parallel', count: 120, inner: 300, angle: 0 }), [pan, setPan] = useState({ rows: '1,2,3', gutter: 24, margin: 60, slant: 0 }), [target, setTarget] = useState('');
  const [wet, setWet] = useState({ kind: 'aquarelle', water: 0.55, pigment: 0.35, slow: 1, clean: false }), wr = useRef({ last: 0, lx: 0, ly: 0, on: false }), wo = { ...WET_PRESETS[wet.kind].o, evaporate: WET_PRESETS[wet.kind].o.evaporate / wet.slow }, wc = useRef({ wet, color }); wc.current = { wet, color };
  const brush = brushes.find((b) => b.id === bid) || BRUSHES[0], redraw = () => { dirty.current = true; }, bump = () => { touchPaint(); redraw(); };

  const fit = () => { const b = box.current; if (!b) return; const z = Math.min((b.clientWidth - 40) / doc.w, (b.clientHeight - 40) / doc.h); setView({ z, x: (b.clientWidth - doc.w * z) / 2, y: (b.clientHeight - doc.h * z) / 2 }); };
  useEffect(() => { fit(); }, [doc]);
  useEffect(() => {
    let raf = 0; const loop = () => { const q = getPaint(), v = wc.current; if (q.wet) { const e = q.wet.s; e.pour(v.color, v.wet.clean ? 0 : v.wet.pigment, v.wet.water); if (wr.current.on) wr.current.last = e.steps; e.step(3); e.show(); dirty.current = true; if (!wr.current.on && e.steps - wr.current.last > 40 && e.wet === 0) { q.settle(); touchPaint(); } } if (dirty.current && cv.current) { dirty.current = false; getPaint().composite(cv.current); } raf = requestAnimationFrame(loop); }; loop();
    const un = registerViewportCapture('paint', () => { const c = document.createElement('canvas'); getPaint().composite(c); return c.toDataURL('image/png'); });
    vaultList('studio-vault/brushes').then(async (l) => {
      const out: BrushDef[] = [];
      for (const j of l.filter((x) => x.path.endsWith('.json'))) { const dir = j.path.replace(/[^/]+$/, ''); for (const b of JSON.parse(await vaultText(j.path)).brushes) out.push({ ...b, tipUrl: `${dir}${b.tip}` }); }
      setBrushes((l) => [...BRUSHES, ...l.filter((b) => b.id.startsWith('mien-')), ...out]);
    }).catch(() => {});
    loadBrushes().then((m) => m.length && setBrushes((l) => [...l.filter((b) => !b.id.startsWith('mien-')), ...m])).catch(() => {});
    vaultList('studio-vault/fonts').then((l) => setFonts(l.map((x) => x.path).filter((p) => /\.(ttf|otf)$/i.test(p)))).catch(() => {});
    const kd = (e: KeyboardEvent) => { if (/INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName)) return; if (e.code === 'Space') { space.current = true; e.preventDefault(); } if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); const d = getPaint(); if (e.key.toLowerCase() === 'y' || e.shiftKey) d.redo(); else d.undo(); touchPaint(); dirty.current = true; } if (e.key === '[') setSize((z) => Math.max(1, z * 0.85)); if (e.key === ']') setSize((z) => Math.min(400, z * 1.18)); };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') space.current = false; };
    window.addEventListener('keydown', kd, true); window.addEventListener('keyup', ku); return () => { cancelAnimationFrame(raf); un(); window.removeEventListener('keydown', kd, true); window.removeEventListener('keyup', ku); };
  }, []);
  useEffect(redraw, [ver]);
  const choose = async (b: BrushDef) => { let q = b; if (b.tipUrl && !/^(blob|data):/.test(b.tipUrl)) { q = { ...b, tipUrl: await vaultUrl(b.tipUrl) }; setBrushes((l) => l.map((x) => (x.id === b.id ? q : x))); } await doc.loadTip(q); setBid(b.id); setTool('brush'); };

  /** Les pinceaux importés ou réglés restent disponibles d'un projet à l'autre. */
  const keep = (l: BrushDef[]) => { setBrushes(l); saveBrushes(l.filter((b) => b.id.startsWith('mien-'))).catch((e) => useStudioStore.getState().addToast(`Pinceaux non gardés : ${(e as Error).message}`, 'warning')); };
  const tune = (p: Partial<BrushDef>) => { if (bid.startsWith('mien-')) keep(brushes.map((b) => (b.id === bid ? { ...b, ...p } : b))); else { const n = { ...brush, ...p, id: `mien-${Date.now().toString(36)}`, name: `${brush.name} (réglé)` }; keep([...brushes, n]); void doc.loadTip(n).then(() => setBid(n.id)); } };
  const importAbr = async () => { const add: BrushDef[] = []; let lost = 0; for (const f of await pickFiles('Importer des pinceaux Photoshop', 'Pinceaux', ['abr'])) try { const r = readAbr(f.data); lost += r.skipped; for (const b of r.brushes) { const c = document.createElement('canvas'); c.width = c.height = 256; c.getContext('2d')!.putImageData(new ImageData(squareTip(b) as never, 256, 256), 0, 0); add.push({ id: `mien-${Date.now().toString(36)}${add.length}`, name: b.name, kind: BRUSHES[0].kind, spacing: Math.max(0.03, Math.min(2, b.spacing)), flow: 1, opacity: 1, sizePressure: 1, flowPressure: 0.3, jitter: 0, mix: 0, grain: 0, tipUrl: c.toDataURL() }); } } catch (e) { useStudioStore.getState().addToast(`${f.name} : ${(e as Error).message}`, 'error'); } if (!add.length) return; keep([...brushes, ...add]); await choose(add[0]); setBid(add[0].id); useStudioStore.getState().addToast(`${add.length} pinceaux importés${lost ? `, ${lost} non pris en charge` : ''}`, 'success'); };

  const loc = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.z, y: (e.clientY - r.top - view.y) / view.z }; };
  const sample = (e: PointerEvent): PenSample => ({ ...loc(e), pressure: e.pointerType === 'pen' ? e.pressure : 0.6, tiltX: e.tiltX || 0, tiltY: e.tiltY || 0 });
  const down = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId); const ev0 = e.nativeEvent, p = loc(e), k: Tool = space.current || e.button === 1 ? 'pan' : e.altKey ? 'pick' : tool; act.current = { ...p, px: e.clientX - view.x, py: e.clientY - view.y, kind: k };
    if (k === 'wet') { if (!doc.layers[doc.active].visible) { s.addToast('Ce calque est masqué', 'warning'); act.current = null; return; } const e = doc.wetStart(wo); e.mark(); wr.current = { last: e.steps, lx: p.x, ly: p.y, on: true }; e.dab(p.x, p.y, (size / 2) * (0.4 + sample(ev0).pressure), 0.5); touchPaint(); }
    if (k === 'brush') { if (!doc.layers[doc.active].visible) { s.addToast('Ce calque est masqué', 'warning'); act.current = null; return; } aid.current = aidedStroke(p, doc.w, doc.h, 1 / view.z); doc.copies = (q) => copiesOf(q, doc.w, doc.h).map((c) => ({ ...q, ...c })); press.current = sample(e.nativeEvent); doc.begin({ ...brush, flow: brush.flow * flow }, size, color, sample(e.nativeEvent)); redraw(); }
    if (k === 'pick') { const d = cv.current!.getContext('2d')!.getImageData(Math.max(0, Math.min(doc.w - 1, Math.floor(p.x))), Math.max(0, Math.min(doc.h - 1, Math.floor(p.y))), 1, 1).data; setColor(`#${[d[0], d[1], d[2]].map((q) => q.toString(16).padStart(2, '0')).join('')}`); }
  };
  const move = (e: React.PointerEvent) => {
    if (cur.current) { const r = box.current!.getBoundingClientRect(), d = Math.max(4, size * view.z); cur.current.style.cssText += `;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px;width:${d}px;height:${d}px`; }
    const a = act.current; if (!a) return; const n = e.nativeEvent;
    if (a.kind === 'pan') setView({ ...view, x: e.clientX - a.px, y: e.clientY - a.py });
    else if (a.kind === 'wet') { const z = doc.wet?.s; if (z) for (const q of n.getCoalescedEvents?.().length ? n.getCoalescedEvents() : [n]) { const f = sample(q), R = (size / 2) * (0.4 + f.pressure), t = wr.current, d = Math.hypot(f.x - t.lx, f.y - t.ly), st = Math.max(1, R * 0.35), m = Math.floor(d / st); for (let i = 1; i <= m; i++) z.dab(t.lx + ((f.x - t.lx) * i * st) / d, t.ly + ((f.y - t.ly) * i * st) / d, R, 0.35); if (m) { t.lx += ((f.x - t.lx) * m * st) / d; t.ly += ((f.y - t.ly) * m * st) / d; } } }
    else if (a.kind === 'brush') { const ev = n.getCoalescedEvents?.() || []; for (const q of ev.length ? ev : [n]) { const f = sample(q); press.current = f; for (const m of aid.current!.push(f)) doc.move({ ...f, x: m.x, y: m.y }); } redraw(); if (n.pointerType === 'pen') setPen(`${Math.round(n.pressure * 100)} % · ${n.tiltX}°/${n.tiltY}°`); }
    else if (a.kind !== 'pick') { const p = loc(e); setRect({ x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y) }); }
  };
  const up = async (e: React.PointerEvent) => {
    const a = act.current; act.current = null; if (!a) return; if (a.kind === 'wet') { wr.current.on = false; bump(); return; } if (a.kind === 'brush') { for (const m of aid.current?.end() || []) doc.move({ ...press.current!, x: m.x, y: m.y }); aid.current = null; doc.end(); bump(); return; }
    const r = rect; setRect(null);
    if (a.kind === 'lines') { const p = loc(e); doc.edit((c) => { c.fillStyle = color; for (const l of speedLines(doc.w, doc.h, { ...sl, cx: p.x, cy: p.y, seed: Date.now() % 9999 })) { tracePoly(c, l); c.fill(); } }); bump(); return; }
    if (!r || r.w < 8 || r.h < 8) return;
    if (a.kind === 'tone') { doc.edit((c) => drawTone(c, r, { ...tone, color })); bump(); }
    if (a.kind === 'bubble') { const font = bub.font ? `"${await vaultFont(bub.font)}"` : 'system-ui'; const b: Bubble = { ...bub, ...r, tailX: r.x + r.w * 0.25, tailY: r.y + r.h * 1.35, font }; doc.edit((c) => drawBubble(c, b)); bump(); }
  };
  const wheel = (e: React.WheelEvent) => { const r = box.current!.getBoundingClientRect(), k = Math.exp(-e.deltaY * 0.0012), z = Math.max(0.05, Math.min(12, view.z * k)), mx = e.clientX - r.left, my = e.clientY - r.top; setView({ z, x: mx - ((mx - view.x) * z) / view.z, y: my - ((my - view.y) * z) / view.z }); };
  const flat = () => { const c = document.createElement('canvas'); doc.composite(c); return c; };
  const toolBtn = (id: Tool, icon: React.ReactNode, title: string) => <ProIconButton active={tool === id} title={title} onClick={() => setTool(id)}>{icon}</ProIconButton>;

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      <Header icon={<Palette size={13} />} title="Peinture HD et manga">
        <span className="text-[10px] font-mono text-[#71717a]">{doc.w}×{doc.h} · {Math.round(view.z * 100)} %{pen && ` · stylet ${pen}`}</span>
        <ProIconButton title="Annuler (Ctrl+Z)" onClick={() => { doc.undo(); bump(); }}><Undo2 size={12} /></ProIconButton><ProIconButton title="Rétablir (Ctrl+Y)" onClick={() => { doc.redo(); bump(); }}><Redo2 size={12} /></ProIconButton>
        <ProButton compact onClick={fit}>Ajuster</ProButton>
        <ProSelect compact className="w-36" value="" placeholder="Nouvelle toile…" options={FORMATS} onChange={(f) => { const [w, h] = f.split('x').map(Number); if (ver > 0 && !window.confirm('Remplacer la toile actuelle ? Les calques non enregistrés seront perdus.')) return; newPaint(w, h); }} />
        <ProButton compact onClick={async () => { const p = await pickImage(); if (!p) return; doc.addLayer(p.name); doc.edit((c) => { const k = Math.min(1, doc.w / p.image.width, doc.h / p.image.height); c.drawImage(toCanvas(p.image), 0, 0, p.image.width * k, p.image.height * k); }); bump(); }}><ImagePlus size={11} /> Image</ProButton>
        <ProButton compact onClick={() => { const c = flat(); s.openFramesInNewTab('Peinture', [c.getContext('2d')!.getImageData(0, 0, c.width, c.height)], 8, 'draw'); }}>Vers le projet</ProButton>
        <ProButton compact variant="primary" onClick={async () => { const r = await saveBytesSmart(await canvasPng(flat()), 'peinture.png', [{ name: 'PNG', extensions: ['png'] }], 'image/png'); if (r.saved) s.addToast('PNG enregistré', 'success', r.filePath); }}><Save size={11} /> PNG</ProButton>
      </Header>
      <div className="h-[28px] px-2 flex items-center bg-[#222225] border-b border-[#333338] overflow-x-auto no-scrollbar shrink-0"><AidsBar /></div>
      <div className="flex flex-1 min-h-0">
        <aside className="w-[222px] bg-[#1e1e21] border-r border-[#333338] overflow-y-auto shrink-0">
          <div className="p-1.5 flex gap-1 border-b border-[#333338]">{toolBtn('brush', <Brush size={12} />, 'Pinceau')}{toolBtn('wet', <Droplets size={12} />, 'Peinture humide')}{toolBtn('pan', <Hand size={12} />, 'Déplacer (Espace)')}{toolBtn('tone', <Square size={12} />, 'Trame')}{toolBtn('bubble', <MessageCircle size={12} />, 'Bulle')}{toolBtn('lines', <Zap size={12} />, 'Lignes de vitesse')}</div>
          <ProSection title="Pinceau">
            <BlenderSlider label="Taille" unit=" px" value={Math.round(size)} min={1} max={400} onChange={setSize} /><BlenderSlider label="Débit" value={flow} min={0.05} max={1} step={0.01} onChange={setFlow} />
            <div className="max-h-[230px] overflow-y-auto border border-[#333338] rounded-[2px] bg-[#1b1b1e]">{brushes.map((b) => <button key={b.id} type="button" onClick={() => choose(b)} className={`w-full h-[21px] px-2 text-left text-[11px] truncate cursor-pointer ${bid === b.id ? 'bg-[#3a3a40] text-white' : 'text-[#a1a1aa] hover:bg-[#28282c]'}`}>{b.name}</button>)}</div>
            <Row><ProButton compact className="flex-1" onClick={importAbr}>Importer .abr…</ProButton><ProButton compact variant="danger" disabled={!bid.startsWith('mien-')} onClick={() => { keep(brushes.filter((b) => b.id !== bid)); setBid('ink'); }}>Retirer</ProButton></Row>
          </ProSection>
          <ProSection title="Réglages du pinceau" defaultOpen={false}><BlenderSlider compact label="Espacement" value={brush.spacing} min={0.02} max={2} step={0.01} onChange={(spacing) => tune({ spacing })} /><BlenderSlider compact label="Opacité" value={brush.opacity} min={0.05} max={1} step={0.01} onChange={(opacity) => tune({ opacity })} /><BlenderSlider compact label="Pression : taille" value={brush.sizePressure} min={0} max={1} step={0.01} onChange={(sizePressure) => tune({ sizePressure })} /><BlenderSlider compact label="Pression : débit" value={brush.flowPressure} min={0} max={1} step={0.01} onChange={(flowPressure) => tune({ flowPressure })} /><BlenderSlider compact label="Dispersion" value={brush.jitter} min={0} max={1} step={0.01} onChange={(jitter) => tune({ jitter })} /><BlenderSlider compact label="Mélange" value={brush.mix} min={0} max={1} step={0.01} onChange={(mix) => tune({ mix })} /><BlenderSlider compact label="Grain" value={brush.grain} min={0} max={1} step={0.01} onChange={(grain) => tune({ grain })} /></ProSection>
          <ProSection title="Peinture humide"><ProSelect compact className="w-full" value={wet.kind} options={Object.entries(WET_PRESETS).map(([value, q]) => ({ value, label: q.label }))} onChange={(kind) => { const q = WET_PRESETS[kind]; setWet({ ...wet, kind, water: q.water, pigment: q.pigment }); setTool('wet'); }} /><BlenderSlider compact label="Eau" value={wet.water} min={0.05} max={1.2} step={0.01} onChange={(water) => setWet({ ...wet, water })} /><BlenderSlider compact label="Pigment" value={wet.pigment} min={0.02} max={1} step={0.01} onChange={(pigment) => setWet({ ...wet, pigment })} /><BlenderSlider compact label="Temps de séchage" value={wet.slow} min={0.3} max={6} step={0.1} onChange={(slow) => setWet({ ...wet, slow })} /><ProToggle compact checked={wet.clean} onChange={(clean) => { setWet({ ...wet, clean }); setTool('wet'); }} label="Eau claire : auréoles et choux-fleurs" /><ProButton compact className="w-full" disabled={!doc.wet} onClick={() => { doc.settle(); bump(); }}>Sécher maintenant</ProButton></ProSection>
          <ProSection title="Couleur">
            <div className="flex items-center gap-2"><ProColorButton value={color} onChange={setColor} size={34} /><Hint>Alt + clic : pipette. Les pigments se mélangent vraiment (huile, gouache, aquarelle).</Hint></div>
            <div className="grid grid-cols-8 gap-1">{SWATCHES.map((c) => <button key={c} type="button" title={c} onClick={() => setColor(c)} className="h-[18px] rounded-[2px] border border-[#46464e] cursor-pointer" style={{ backgroundColor: c }} />)}</div>
          </ProSection>
          <ProSection title="Calques" rightSlot={<ProIconButton size="sm" title="Ajouter un calque" onClick={() => { doc.addLayer(`Calque ${doc.layers.length + 1}`); bump(); }}><Plus size={11} /></ProIconButton>}>
            {[...doc.layers].reverse().map((l) => { const i = doc.layers.indexOf(l); return <div key={l.id} onClick={() => { doc.active = i; bump(); }} className={`h-[24px] px-1 rounded-[2px] flex items-center gap-1 cursor-pointer ${doc.active === i ? 'bg-[#3a3a40]' : 'hover:bg-[#28282c]'}`}><ProIconButton size="sm" onClick={(e) => { e.stopPropagation(); l.visible = !l.visible; bump(); }}>{l.visible ? <Eye size={11} /> : <EyeOff size={11} />}</ProIconButton><Layers size={10} className="text-[#71717a]" /><span className="text-[11px] flex-1 truncate">{l.name}</span><ProIconButton size="sm" title="Supprimer" disabled={doc.layers.length < 2} onClick={(e) => { e.stopPropagation(); doc.removeLayer(i); bump(); }}><Trash2 size={10} /></ProIconButton></div>; })}
            <BlenderSlider compact label="Opacité" value={doc.layers[doc.active].opacity} min={0} max={1} step={0.01} onChange={(o) => { doc.layers[doc.active].opacity = o; bump(); }} />
            <ProSelect compact value={doc.layers[doc.active].blend} options={BLENDS.map(([value, label]) => ({ value, label }))} onChange={(b) => { doc.layers[doc.active].blend = b; bump(); }} />
          </ProSection>
        </aside>
        <div ref={box} className="relative flex-1 min-w-0 overflow-hidden bg-[#141416] touch-none" style={{ cursor: tool === 'brush' || tool === 'wet' ? 'none' : tool === 'pan' ? 'grab' : 'crosshair' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onWheel={wheel} onContextMenu={(e) => e.preventDefault()}>
          <canvas ref={cv} className="absolute checker-bg" style={{ left: view.x, top: view.y, width: doc.w * view.z, height: doc.h * view.z, imageRendering: view.z > 2 ? 'pixelated' : 'auto' }} />
          <div className="absolute pointer-events-none" style={{ left: view.x, top: view.y, width: doc.w * view.z, height: doc.h * view.z }}><GuideOverlay w={doc.w} h={doc.h} zoom={view.z || 1} /></div>
          {rect && <div className="absolute border border-[#e4e4e7] bg-[#e4e4e7]/10 pointer-events-none" style={{ left: view.x + rect.x * view.z, top: view.y + rect.y * view.z, width: rect.w * view.z, height: rect.h * view.z }} />}
          {(tool === 'brush' || tool === 'wet') && <div ref={cur} className="absolute rounded-full border border-[#8b8b94] mix-blend-difference pointer-events-none" style={{ left: -99, top: -99, width: 10, height: 10 }} />}
        </div>
        <aside className="w-[236px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          <ProSection title="Cases et gouttières">
            <ProSelect value={pan.rows} options={ROWS} onChange={(rows) => setPan({ ...pan, rows })} /><BlenderSlider compact label="Gouttière" value={pan.gutter} min={0} max={120} onChange={(gutter) => setPan({ ...pan, gutter })} /><BlenderSlider compact label="Marge" value={pan.margin} min={0} max={240} onChange={(margin) => setPan({ ...pan, margin })} /><BlenderSlider compact label="Inclinaison" value={pan.slant} min={-160} max={160} onChange={(slant) => setPan({ ...pan, slant })} />
            <ProButton className="w-full" onClick={() => { doc.addLayer('Cases'); doc.edit((c) => drawPanels(c, doc.w, doc.h, layoutPanels(doc.w, doc.h, pan.rows.split(',').map(Number), pan.gutter, pan.margin, pan.slant), Math.max(3, doc.w / 350))); doc.active = Math.max(0, doc.layers.length - 2); bump(); }}>Créer les cases (nouveau calque)</ProButton>
          </ProSection>
          <ProSection title="Trames">
            <ProSegmented compact className="w-full" value={tone.kind} options={[{ value: 'dots', label: 'Points' }, { value: 'lines', label: 'Lignes' }, { value: 'cross', label: 'Croisées' }]} onChange={(kind) => { setTone({ ...tone, kind }); setTool('tone'); }} />
            <BlenderSlider compact label="Pas" unit=" px" value={tone.pitch} min={4} max={40} onChange={(pitch) => setTone({ ...tone, pitch })} /><BlenderSlider compact label="Densité" value={tone.density} min={0.03} max={0.95} step={0.01} onChange={(density) => setTone({ ...tone, density })} /><BlenderSlider compact label="Angle" unit="°" value={tone.angle} min={0} max={90} onChange={(angle) => setTone({ ...tone, angle })} /><BlenderSlider compact label="Dégradé" value={tone.gradient} min={0} max={1} step={0.01} onChange={(gradient) => setTone({ ...tone, gradient })} />
          </ProSection>
          <ProSection title="Bulles">
            <ProSelect value={bub.kind} options={[{ value: 'speech', label: 'Parole' }, { value: 'shout', label: 'Cri' }, { value: 'thought', label: 'Pensée' }, { value: 'box', label: 'Récitatif' }]} onChange={(kind) => { setBub({ ...bub, kind }); setTool('bubble'); }} />
            <TextField multiline value={bub.text} onChange={(text) => setBub({ ...bub, text })} /><BlenderSlider compact label="Corps" unit=" px" value={bub.fontSize} min={10} max={160} onChange={(fontSize) => setBub({ ...bub, fontSize })} />
            <ProSelect compact value={bub.font} options={[{ value: '', label: 'Police système' }, ...fonts.map((f) => ({ value: f, label: pretty(f) }))]} onChange={(font) => setBub({ ...bub, font })} />
          </ProSection>
          <ProSection title="Lignes de vitesse">
            <ProSegmented compact className="w-full" value={sl.mode} options={[{ value: 'radial', label: 'Radiales' }, { value: 'parallel', label: 'Parallèles' }]} onChange={(mode) => { setSl({ ...sl, mode }); setTool('lines'); }} />
            <BlenderSlider compact label="Nombre" value={sl.count} min={10} max={400} onChange={(count) => setSl({ ...sl, count })} />{sl.mode === 'radial' ? <BlenderSlider compact label="Centre vide" value={sl.inner} min={20} max={1200} onChange={(inner) => setSl({ ...sl, inner })} /> : <BlenderSlider compact label="Angle" unit="°" value={sl.angle} min={0} max={180} onChange={(angle) => setSl({ ...sl, angle })} />}
          </ProSection>
          <ProSection title="Vers le storyboard">
            <ProSelect value={target} placeholder="Choisir une case" options={sb.panels.map((p, i) => ({ value: p.id, label: `${i + 1}. ${p.shot}` }))} onChange={setTarget} />
            <ProButton className="w-full" disabled={!target} onClick={() => { const c = flat(), k = Math.min(1, 1280 / c.width), o = document.createElement('canvas'); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k); const x = o.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, o.width, o.height); x.drawImage(c, 0, 0, o.width, o.height); useV6Store.getState().setStoryboard({ panels: sb.panels.map((p) => (p.id === target ? { ...p, image: o.toDataURL('image/jpeg', 0.9) } : p)) }); s.addToast('Dessin placé dans la case', 'success'); }}>Placer le dessin</ProButton>
          </ProSection>
        </aside>
      </div>
    </div>
  );
};
