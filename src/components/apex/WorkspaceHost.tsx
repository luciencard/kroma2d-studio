import React, { Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppWindow, Columns2, Save, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { GroupId, Pane, useLayoutStore } from '../../store/useApexStore';
import type { WorkspaceMode } from '../../types/studio';
import { ProButton, ProIconButton, ProSelect, SplitHandle } from '../ui/ProControls';
import { GROUPS, groupOf, MODULES } from './modules';

export function openGroup(id: GroupId) { const l = useLayoutStore.getState(), g = GROUPS.find((q) => q.id === id)!; l.setLayout({ group: id }); useStudioStore.getState().setWorkspace(l.panes[id]?.main || g.mods[0]); }
const setPane = (group: GroupId, p: Partial<Pane>, main: WorkspaceMode) => { const l = useLayoutStore.getState(); l.setLayout({ panes: { ...l.panes, [group]: { side: null, ratio: 0.5, main, ...l.panes[group], ...p } } }); };

class PaneBoundary extends React.Component<{ name: string; children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() { return this.state.error ? <div data-erreur-module className="flex-1 flex flex-col items-center justify-center gap-2 text-[11px] text-[#a1a1aa] p-6"><p>Le module « {this.props.name} » s’est arrêté : {this.state.error.message}</p><ProButton onClick={() => this.setState({ error: null })}>Relancer le module</ProButton></div> : this.props.children; }
}
const View: React.FC<{ id: WorkspaceMode }> = ({ id }) => { const V = MODULES[id].view; return <PaneBoundary key={id} name={MODULES[id].label}><Suspense fallback={<div data-chargement className="flex-1 bg-[#18181a]" />}><V /></Suspense></PaneBoundary>; };

/** Panneau rendu dans une vraie fenêtre du système, avec les mêmes données en direct. */
const Detached: React.FC<{ id: WorkspaceMode }> = ({ id }) => {
  const [root, setRoot] = useState<HTMLElement | null>(null), close = () => { const l = useLayoutStore.getState(); l.setLayout({ detached: l.detached.filter((q) => q !== id) }); };
  useEffect(() => {
    const w = window.open('about:blank', `kroma-${id}`, 'popup,width=1080,height=760'); if (!w) { useStudioStore.getState().addToast('La fenêtre n’a pas pu s’ouvrir', 'error'); close(); return; }
    const d = w.document, sync = () => { d.head.querySelectorAll('[data-k]').forEach((n) => n.remove()); document.head.querySelectorAll<HTMLElement>('style,link[rel=stylesheet]').forEach((n) => { const c = d.importNode(n, true) as HTMLElement; if (n instanceof HTMLLinkElement) (c as HTMLLinkElement).href = n.href; c.dataset.k = '1'; d.head.append(c); }); };
    d.title = `${MODULES[id].label} — Kroma2D Studio`; d.documentElement.className = document.documentElement.className; d.body.className = `${document.body.className} bg-[#18181a] text-[#e4e4e7]`; d.body.style.margin = '0'; sync(); const mo = new MutationObserver(sync); mo.observe(document.head, { childList: true }); const r = d.createElement('div'); r.className = 'w-screen h-screen flex overflow-hidden [&>*]:min-w-0'; d.body.replaceChildren(r); setRoot(r);
    const key = (e: KeyboardEvent) => { if (!/INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName)) window.dispatchEvent(new KeyboardEvent(e.type, { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, bubbles: true })); }; w.addEventListener('keydown', key); w.addEventListener('keyup', key);
    let live = true; const t = window.setInterval(() => { if (w.closed && live) { live = false; close(); } }, 400), bye = () => w.close(); window.addEventListener('beforeunload', bye);
    return () => { live = false; clearInterval(t); mo.disconnect(); window.removeEventListener('beforeunload', bye); w.close(); };
  }, [id]);
  return root ? createPortal(<View id={id} />, root) : null;
};
const Slot: React.FC<{ id: WorkspaceMode }> = ({ id }) => {
  const l = useLayoutStore(); if (!l.detached.includes(id)) return <View id={id} />;
  return <div className="flex-1 flex flex-col items-center justify-center gap-2 bg-[#18181a] text-[11px] text-[#a1a1aa]"><AppWindow size={18} /><p>« {MODULES[id].label} » est ouvert dans sa propre fenêtre.</p><ProButton onClick={() => l.setLayout({ detached: l.detached.filter((q) => q !== id) })}>Le ramener ici</ProButton></div>;
};

export const WorkspaceHost: React.FC = () => {
  const ws = useStudioStore((s) => s.workspace), l = useLayoutStore(), box = useRef<HTMLDivElement>(null), group = groupOf(ws, l.group), g = GROUPS.find((q) => q.id === group)!, pane = l.panes[group], side = pane?.side && pane.side !== ws ? pane.side : null, ratio = pane?.ratio ?? 0.5, [naming, setNaming] = useState<string | null>(null);
  useEffect(() => { if (l.group !== group) l.setLayout({ group }); setPane(group, { main: ws }, ws); }, [ws, group]);
  const go = useStudioStore((s) => s.setWorkspace), saved = l.saved.filter((q) => q.group === group);
  return (
    <div className="flex flex-col flex-1 min-h-0 min-w-0">
      <div className="h-[27px] bg-[#1e1e21] border-b border-[#2e2e32] px-2 flex items-center gap-1 shrink-0">
        <nav className="flex items-center gap-[1px] flex-1 min-w-0 overflow-x-auto no-scrollbar">{g.mods.map((m) => <button key={m} type="button" title={MODULES[m].hint} onClick={() => go(m)} className={`h-[21px] px-2 rounded-[3px] text-[11px] whitespace-nowrap cursor-pointer ${ws === m ? 'bg-[#2e2e32] text-white' : 'text-[#8b8b94] hover:text-[#e4e4e7]'}`}>{MODULES[m].label}</button>)}</nav>
        {naming !== null ? <input autoFocus value={naming} placeholder="Nom de la disposition" onChange={(e) => setNaming(e.target.value)} onBlur={() => setNaming(null)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); if (e.key === 'Enter' && naming.trim()) { l.setLayout({ saved: [...l.saved.filter((q) => q.name !== naming.trim() || q.group !== group), { name: naming.trim(), group, pane: { main: ws, side, ratio } }] }); setNaming(null); } }} className="h-[20px] w-36 bg-[#1b1b1e] border border-[#52525b] rounded-[3px] px-1.5 text-[10px] outline-none" />
          : saved.length > 0 && <ProSelect compact className="w-32" value="" placeholder="Dispositions" options={saved.flatMap((q) => [{ value: q.name, label: q.name }, { value: `-${q.name}`, label: `Supprimer « ${q.name} »` }])} onChange={(v) => { if (v.startsWith('-')) { l.setLayout({ saved: l.saved.filter((q) => q.group !== group || q.name !== v.slice(1)) }); return; } const q = saved.find((z) => z.name === v)!; l.setLayout({ panes: { ...l.panes, [group]: q.pane } }); go(q.pane.main); }} />}
        <ProSelect compact className="w-32" value={side || ''} placeholder="Second panneau" options={[{ value: '', label: 'Un seul panneau' }, ...GROUPS.flatMap((q) => q.mods).filter((m, i, a) => a.indexOf(m) === i && m !== ws).sort((a, b) => Number(g.mods.includes(b)) - Number(g.mods.includes(a))).map((m) => ({ value: m as string, label: MODULES[m].label }))]} onChange={(v) => setPane(group, { side: (v || null) as WorkspaceMode | null }, ws)} />
        {side ? <ProIconButton size="sm" title="Fermer le second panneau" onClick={() => setPane(group, { side: null }, ws)}><X size={11} /></ProIconButton> : <ProIconButton size="sm" title="Partager l’écran avec la planche de références" onClick={() => setPane(group, { side: ws === 'references' ? 'draw' : 'references' }, ws)}><Columns2 size={11} /></ProIconButton>}
        <ProIconButton size="sm" title="Enregistrer cette disposition" onClick={() => setNaming('')}><Save size={11} /></ProIconButton>
        <ProIconButton size="sm" title="Détacher dans une fenêtre" active={l.detached.includes(ws)} onClick={() => l.setLayout({ detached: l.detached.includes(ws) ? l.detached.filter((q) => q !== ws) : [...l.detached, ws] })}><AppWindow size={11} /></ProIconButton>
      </div>
      <div ref={box} className="flex-1 flex min-h-0 min-w-0 overflow-hidden [&>*]:min-w-0">
        <div className="flex min-h-0 min-w-0 overflow-hidden [&>*]:min-w-0" style={{ flex: side ? `${ratio} 1 0` : '1 1 0' }}><Slot id={ws} /></div>
        {side && <><SplitHandle orientation="vertical" onDelta={(d) => { const p = useLayoutStore.getState().panes[group]; setPane(group, { ratio: Math.max(0.2, Math.min(0.8, (p?.ratio ?? 0.5) + d / Math.max(1, box.current!.clientWidth))) }, ws); }} /><div className="flex min-h-0 min-w-0 overflow-hidden [&>*]:min-w-0" style={{ flex: `${1 - ratio} 1 0` }}><Slot id={side} /></div></>}
      </div>
      {l.detached.map((id) => <Detached key={id} id={id} />)}
    </div>
  );
};
