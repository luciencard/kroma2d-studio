import React, { useEffect, useRef, useState } from 'react';
import { BrainCircuit, Diamond, ImagePlus, Pause, Play, Plus, Trash2, Waypoints } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { useV6Store } from '../../store/useV6Store';
import { registerViewportCapture } from '../../store/useV5Store';
import { COMP_DEFS, COMP_PRESETS, CompKind, CompNode, connectNodes, makeCompNode, maskAt, MaskPoint } from '../../engine/v6/compositor';
import { addImportedLut, sceneAssets, SceneCompositor } from '../../engine/v6/sceneComp';
import { renderSceneToCanvas } from '../../engine/sceneRenderer';
import { aiDepth } from '../../engine/v6/ai';
import { pretty, vaultList } from '../../engine/v6/vault';
import { BlenderSlider, ProButton, ProColorButton, ProIconButton, ProSection, ProSelect, ProToggle } from '../ui/ProControls';
import { Header, Hint, pickImage, Progress, toCanvas, useJob } from './shared';

const NW = 158, PORT0 = 34, PORTH = 17, KINDS = (Object.keys(COMP_DEFS) as CompKind[]).filter((k) => k !== 'output');

export const CompositorWorkspace: React.FC = () => {
  const s = useStudioStore(), v = useV6Store(), g = v.compGraph, scene = s.sceneProject, { job, run } = useJob();
  const preview = useRef<HTMLCanvasElement>(null), graph = useRef<HTMLDivElement>(null), comp = useRef<SceneCompositor | null>(null), drag = useRef<{ id: string; dx: number; dy: number } | null>(null), pan = useRef<{ x: number; y: number } | null>(null), pt = useRef<number | null>(null);
  const [sel, setSel] = useState<string | null>(null), [wire, setWire] = useState<{ from: string; x: number; y: number } | null>(null), [off, setOff] = useState({ x: 0, y: 0 }), [luts, setLuts] = useState<string[]>([]), [ready, setReady] = useState(0), [ms, setMs] = useState(0);
  const node = g.nodes.find((n) => n.id === sel) || null, setG = (graph2: typeof g) => v.setComp({ compGraph: graph2 });
  const patch = (id: string, p: Partial<CompNode>) => setG({ ...useV6Store.getState().compGraph, nodes: useV6Store.getState().compGraph.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)) });
  const setParam = (k: string, val: number | string) => node && patch(node.id, { params: { ...node.params, [k]: val } });

  useEffect(() => {
    comp.current = new SceneCompositor(); setReady((n) => n + 1);
    vaultList('studio-vault/luts').then((l) => setLuts(l.map((x) => x.path).filter((p) => p.endsWith('.cube')))).catch(() => {});
    const un = registerViewportCapture('compositor', () => preview.current?.toDataURL('image/png') || null);
    return () => { un(); comp.current?.dispose(); comp.current = null; };
  }, []);
  const lutKey = g.nodes.filter((n) => n.kind === 'lut').map((n) => n.params.lut).join('|');
  useEffect(() => { comp.current?.prepare(g, v.compPlate, v.compDepth).then(() => setReady((n) => n + 1)).catch((e) => s.addToast(`Compositeur : ${e.message}`, 'error')); }, [lutKey, v.compPlate, v.compDepth]);
  useEffect(() => {
    const c = preview.current, eng = comp.current; if (!c || !eng) return;
    const t0 = performance.now(), src = document.createElement('canvas'); src.width = scene.width; src.height = scene.height; renderSceneToCanvas(src.getContext('2d')!, scene, s.sceneTime, sceneAssets(), null);
    const out = eng.render(g, src, s.sceneTime); if (c.width !== out.width || c.height !== out.height) { c.width = out.width; c.height = out.height; }
    const x = c.getContext('2d')!; x.clearRect(0, 0, c.width, c.height); x.drawImage(out, 0, 0); if (!s.scenePlaying) setMs(performance.now() - t0);
  }, [g, scene, s.sceneTime, ready, s.canvasVersion]);
  useEffect(() => {
    if (!s.scenePlaying) return; let raf = 0, last = performance.now(); comp.current?.engine.resetMotion();
    const tick = (now: number) => { const st = useStudioStore.getState(), t = st.sceneTime + (now - last) / 1000; last = now; st.setSceneTime(t > st.sceneProject.duration ? 0 : t); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [s.scenePlaying]);

  const pos = (e: { clientX: number; clientY: number }) => { const r = graph.current!.getBoundingClientRect(); return { x: e.clientX - r.left - off.x, y: e.clientY - r.top - off.y }; };
  const add = (kind: CompKind) => { const n = makeCompNode(kind, 60 - off.x, 40 - off.y); setG({ ...g, nodes: [...g.nodes, n] }); setSel(n.id); };
  const remove = (id: string) => { setG({ nodes: g.nodes.filter((n) => n.id !== id), edges: g.edges.filter((e) => e.from !== id && e.to !== id) }); setSel(null); };
  const drop = (to: string, port: string) => { if (!wire) return; try { setG(connectNodes(g, wire.from, to, port)); } catch (e) { s.addToast((e as Error).message, 'warning'); } setWire(null); };
  const inY = (n: CompNode, port: string) => n.y + PORT0 + COMP_DEFS[n.kind].inputs.findIndex((i) => i.id === port) * PORTH + 8, curve = (x1: number, y1: number, x2: number, y2: number) => `M${x1},${y1} C${x1 + 50},${y1} ${x2 - 50},${y2} ${x2},${y2}`;
  const depthFromScene = () => run('Depth Map IA', async () => { const c = document.createElement('canvas'); c.width = scene.width; c.height = scene.height; const x = c.getContext('2d')!; renderSceneToCanvas(x, scene, s.sceneTime, sceneAssets(), null); const d = await aiDepth(x.getImageData(0, 0, c.width, c.height)); v.setComp({ compDepth: toCanvas(d.depthImage).toDataURL('image/png') }); });
  const importLut = async () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.cube'; const f = await new Promise<File | null>((r) => { i.onchange = () => r(i.files?.[0] || null); i.click(); }); if (!f) return; try { const id = addImportedLut(f.name.replace(/\.cube$/i, ''), await f.text()); setLuts((l) => [...new Set([id, ...l])]); setParam('lut', id); } catch (e) { s.addToast(`LUT illisible : ${(e as Error).message}`, 'error'); } };

  // Masque : édition directe sur l'image, une clé par instant.
  const maskPts = node?.kind === 'mask' ? maskAt(node.mask || [], s.sceneTime) : null;
  const setMask = (points: MaskPoint[]) => { if (!node) return; const t = Math.round(s.sceneTime * 100) / 100, keys = node.mask || [], hit = keys.find((k) => Math.abs(k.time - t) < 0.02); patch(node.id, { mask: hit ? keys.map((k) => (k === hit ? { ...k, points } : k)) : keys.length === 1 && t === 0 ? [{ time: 0, points }] : [...keys, { time: t, points }].sort((a, b) => a.time - b.time) }); };
  const norm = (e: React.PointerEvent | React.MouseEvent) => { const r = preview.current!.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      <Header icon={<Waypoints size={13} />} title="Compositeur nodal">
        <span className="text-[10px] font-mono text-[#71717a]">{scene.width}×{scene.height} · {ms.toFixed(0)} ms</span>
        <ProToggle compact checked={v.compEnabled} onChange={(b) => v.setComp({ compEnabled: b })} label="Appliquer aux rendus de films" />
        <ProSelect compact className="w-36" value="" placeholder="Modèles…" options={Object.entries(COMP_PRESETS).map(([k, p]) => ({ value: k, label: p.name }))} onChange={(k) => { setG(COMP_PRESETS[k].build()); setSel(null); setOff({ x: 0, y: 0 }); }} />
      </Header>
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex-1 min-h-0 flex items-center justify-center p-3 bg-[#141416]">
            <div className="relative max-w-full max-h-full checker-bg border border-[#3a3a40]" style={{ aspectRatio: `${scene.width}/${scene.height}`, height: '100%' }}>
              <canvas ref={preview} className="w-full h-full block" />
              {maskPts && <svg className="absolute inset-0 w-full h-full" viewBox="0 0 1 1" preserveAspectRatio="none"
                onPointerMove={(e) => { if (pt.current !== null) setMask(maskPts.map((p, i) => (i === pt.current ? norm(e) : p))); }} onPointerUp={() => { pt.current = null; }}
                onDoubleClick={(e) => { const q = norm(e); let bi = 0, bd = 1e9; maskPts.forEach((a, i) => { const b = maskPts[(i + 1) % maskPts.length], d = Math.hypot((a.x + b.x) / 2 - q.x, (a.y + b.y) / 2 - q.y); if (d < bd) { bd = d; bi = i; } }); const n = [...maskPts]; n.splice(bi + 1, 0, q); setMask(n); }}>
                <polygon points={maskPts.map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(228,228,231,.07)" stroke="#e4e4e7" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
              </svg>}
              {maskPts?.map((p, i) => <div key={i} className="absolute w-[10px] h-[10px] -ml-[5px] -mt-[5px] bg-[#e4e4e7] border border-[#18181a] cursor-move" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pt.current = i; }} onPointerMove={(e) => { if (pt.current === i) setMask(maskPts.map((q, j) => (j === i ? norm(e) : q))); }} onPointerUp={() => { pt.current = null; }}
                onContextMenu={(e) => { e.preventDefault(); if (maskPts.length > 3) setMask(maskPts.filter((_, j) => j !== i)); }} />)}
            </div>
          </div>
          <div className="h-[28px] bg-[#222225] border-y border-[#333338] px-2 flex items-center gap-2 shrink-0">
            <ProIconButton onClick={() => s.setScenePlaying(!s.scenePlaying)} title="Lecture">{s.scenePlaying ? <Pause size={12} /> : <Play size={12} />}</ProIconButton>
            <BlenderSlider compact className="flex-1" label="Temps" unit="s" value={Number(s.sceneTime.toFixed(2))} min={0} max={scene.duration} step={0.01} onChange={(t) => s.setSceneTime(t)} />
          </div>
          <div ref={graph} className="relative h-[280px] shrink-0 overflow-hidden bg-[#1b1b1e] select-none" style={{ backgroundImage: 'radial-gradient(#2e2e32 1px, transparent 1px)', backgroundSize: '18px 18px', backgroundPosition: `${off.x}px ${off.y}px` }}
            onPointerDown={(e) => { if (e.target === e.currentTarget || (e.target as Element).tagName === 'svg') { pan.current = { x: e.clientX - off.x, y: e.clientY - off.y }; setSel(null); } }}
            onPointerMove={(e) => { if (drag.current) { const p = pos(e); patch(drag.current.id, { x: Math.round(p.x - drag.current.dx), y: Math.round(p.y - drag.current.dy) }); } else if (wire) { const p = pos(e); setWire({ ...wire, ...p }); } else if (pan.current) setOff({ x: e.clientX - pan.current.x, y: e.clientY - pan.current.y }); }}
            onPointerUp={() => { drag.current = null; pan.current = null; setWire(null); }} onPointerLeave={() => { drag.current = null; pan.current = null; setWire(null); }}>
            <div className="absolute" style={{ transform: `translate(${off.x}px,${off.y}px)` }}>
              <svg className="absolute overflow-visible pointer-events-none" width={1} height={1}>
                {g.edges.map((e) => { const a = g.nodes.find((n) => n.id === e.from), b = g.nodes.find((n) => n.id === e.to); return a && b ? <path key={`${e.to}-${e.port}`} d={curve(a.x + NW, a.y + 14, b.x, inY(b, e.port))} fill="none" stroke="#8b8b94" strokeWidth={1.6} className="pointer-events-auto cursor-pointer" onDoubleClick={() => setG({ ...g, edges: g.edges.filter((x) => x !== e) })} /> : null; })}
                {wire && <path d={curve(g.nodes.find((n) => n.id === wire.from)!.x + NW, g.nodes.find((n) => n.id === wire.from)!.y + 14, wire.x, wire.y)} fill="none" stroke="#e4e4e7" strokeWidth={1.6} strokeDasharray="4 3" />}
              </svg>
              {g.nodes.map((n) => { const d = COMP_DEFS[n.kind]; return (
                <div key={n.id} className={`absolute rounded-[3px] bg-[#252528] border text-[10px] ${sel === n.id ? 'border-[#e4e4e7]' : 'border-[#3f3f46]'}`} style={{ left: n.x, top: n.y, width: NW, minHeight: PORT0 + Math.max(1, d.inputs.length) * PORTH }}
                  onPointerDown={(e) => { if (wire) return; e.stopPropagation(); setSel(n.id); const p = pos(e); drag.current = { id: n.id, dx: p.x - n.x, dy: p.y - n.y }; }}>
                  <div className="h-[27px] px-2 flex items-center bg-[#2e2e32] rounded-t-[2px] text-[#e4e4e7] font-medium cursor-move truncate">{d.label}</div>
                  {n.kind !== 'output' && <div className="absolute -right-[6px] top-[8px] w-[12px] h-[12px] rounded-full bg-[#d4d4d8] border-2 border-[#1b1b1e] cursor-crosshair" onPointerDown={(e) => { e.stopPropagation(); const p = pos(e); setWire({ from: n.id, ...p }); }} />}
                  {d.inputs.map((i, k) => <div key={i.id} className="absolute left-0 flex items-center text-[#a1a1aa]" style={{ top: PORT0 + k * PORTH, height: PORTH }} onPointerUp={(e) => { if (wire) { e.stopPropagation(); drop(n.id, i.id); } }}><span className="w-[12px] h-[12px] -ml-[6px] mr-1.5 rounded-full bg-[#71717a] border-2 border-[#1b1b1e]" />{i.label}</div>)}
                </div>); })}
            </div>
          </div>
        </div>
        <aside className="w-[270px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          {node ? <ProSection title={COMP_DEFS[node.kind].label} rightSlot={node.kind !== 'output' && <ProIconButton size="sm" title="Supprimer le nœud" onClick={() => remove(node.id)}><Trash2 size={11} /></ProIconButton>}>
            {COMP_DEFS[node.kind].params.map((p) => 'min' in p ? <BlenderSlider key={p.key} label={p.label} value={Number(node.params[p.key])} min={p.min} max={p.max} step={p.step} onChange={(x) => setParam(p.key, x)} />
              : 'options' in p ? <ProSelect key={p.key} value={String(node.params[p.key])} options={p.options.map(([value, label]) => ({ value, label }))} onChange={(x) => setParam(p.key, x)} />
              : 'color' in p ? <div key={p.key} className="flex items-center justify-between text-[11px] text-[#a1a1aa]"><span>{p.label}</span><ProColorButton value={String(node.params[p.key])} onChange={(x) => setParam(p.key, x)} /></div>
              : <React.Fragment key={p.key}><ProSelect value={String(node.params.lut)} placeholder="Choisir une LUT" options={[{ value: '', label: 'Aucune' }, ...luts.map((l) => ({ value: l, label: pretty(l.replace(/^import:/, '')) }))]} onChange={(x) => setParam('lut', x)} /><ProButton compact className="w-full" onClick={importLut}>Importer un fichier .cube…</ProButton></React.Fragment>)}
            {node.kind === 'mask' && <>
              <Hint>Déplacez les points sur l’image. Double-clic : ajouter. Clic droit : retirer. Bouger un point crée une clé à l’instant affiché.</Hint>
              {(node.mask || []).map((k) => <div key={k.time} className="flex items-center gap-1.5 text-[10px] text-[#a1a1aa] font-mono"><Diamond size={9} fill="currentColor" /><button type="button" className="flex-1 text-left cursor-pointer hover:text-white" onClick={() => s.setSceneTime(k.time)}>{k.time.toFixed(2)} s</button>{node.mask!.length > 1 && <ProIconButton size="sm" onClick={() => patch(node.id, { mask: node.mask!.filter((x) => x !== k) })}><Trash2 size={10} /></ProIconButton>}</div>)}
            </>}
            {node.kind === 'plate' && <ProButton className="w-full" onClick={async () => { const p = await pickImage(); if (p) v.setComp({ compPlate: p.url }); }}><ImagePlus size={11} /> {v.compPlate ? 'Changer l’image' : 'Choisir une image'}</ProButton>}
            {node.kind === 'depth' && <>
              <ProButton className="w-full" onClick={depthFromScene} disabled={Boolean(job)}><BrainCircuit size={11} /> Calculer depuis la scène</ProButton>
              <ProButton className="w-full" onClick={async () => { const p = await pickImage(); if (p) v.setComp({ compDepth: p.url }); }}><ImagePlus size={11} /> Importer une Depth Map</ProButton>
              <Hint>{v.compDepth ? 'Depth Map chargée (clair = proche).' : 'Sans Depth Map, le flou suit une bande horizontale.'}</Hint>
            </>}
            {node.kind === 'source' && <Hint>Image de la scène à l’instant affiché (onglet Cinéma).</Hint>}
            {job && <Progress value={job.p} label={job.label} />}
          </ProSection> : <div className="p-2.5"><Hint>Sélectionnez un nœud pour le régler. Tirez un câble de la pastille droite vers une entrée. Double-clic sur un câble : le retirer.</Hint></div>}
          <ProSection title="Ajouter un nœud">
            <div className="grid grid-cols-2 gap-1">{KINDS.map((k) => <ProButton key={k} compact className="!justify-start" onClick={() => add(k)}><Plus size={9} /><span className="truncate">{COMP_DEFS[k].label}</span></ProButton>)}</div>
          </ProSection>
        </aside>
      </div>
    </div>
  );
};
