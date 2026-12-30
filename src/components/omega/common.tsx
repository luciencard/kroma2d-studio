import React, { useEffect, useRef, useState } from 'react';
import { BAKE_VIEWS, Bake3D, BakeView, Baked, DEFAULT_BAKE, openBaked } from '../../engine/bake3d';
import { OrbitView } from '../../engine/view3d';
import { saveBytesSmart } from '../../engine/exportEngine';
import { BlenderSlider, ProButton, ProSection, ProSegmented, ProSelect, ProToggle } from '../ui/ProControls';
import { toast, useRaf, useSize } from '../apex/ui';
import { registerViewportCapture } from '../../store/useV5Store';

/** Vue 3D : clic gauche pour l'outil, clic droit ou Alt pour tourner, molette enfoncée ou Maj+droit pour déplacer, molette pour zoomer. */
export const Viewport3D: React.FC<{ name: string; view: React.MutableRefObject<OrbitView | null>; onReady: (v: OrbitView) => void | (() => void); onTool: (kind: 'down' | 'move' | 'up' | 'hover', ray: ReturnType<OrbitView['pick']>, e: React.PointerEvent) => void; onFrame?: (dt: number) => void; children?: React.ReactNode }> = ({ name, view, onReady, onTool, onFrame, children }) => {
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), size = useSize(box), act = useRef<{ k: 'tool' | 'orbit' | 'pan'; x: number; y: number } | null>(null);
  useEffect(() => { const v = new OrbitView(cv.current!); view.current = v; const off = onReady(v), un = registerViewportCapture(name, () => { v.render(); return cv.current!.toDataURL(); }), el = cv.current!, w = (e: WheelEvent) => { e.preventDefault(); v.zoom(e.deltaY); }; el.addEventListener('wheel', w, { passive: false }); return () => { el.removeEventListener('wheel', w); un(); off?.(); view.current = null; v.dispose(); }; }, []);
  useEffect(() => { if (size.w) view.current?.resize(size.w, size.h); }, [size.w, size.h]);
  useRaf((dt) => { onFrame?.(dt); view.current?.render(); });
  const ray = (e: React.PointerEvent) => { const r = cv.current!.getBoundingClientRect(); return view.current!.pick(e.clientX - r.left, e.clientY - r.top, r.width, r.height); };
  return <div ref={box} className="relative flex-1 min-h-0 min-w-0 overflow-hidden bg-[#141416]"><canvas ref={cv} className="absolute inset-0 w-full h-full touch-none cursor-crosshair" onContextMenu={(e) => e.preventDefault()}
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const k = e.button === 1 || (e.button === 2 && e.shiftKey) ? 'pan' : e.button === 2 || e.altKey ? 'orbit' : 'tool'; act.current = { k, x: e.clientX, y: e.clientY }; if (k === 'tool') onTool('down', ray(e), e); }}
    onPointerMove={(e) => { const a = act.current; if (!a) { onTool('hover', ray(e), e); return; } if (a.k === 'tool') onTool('move', ray(e), e); else { view.current![a.k](e.clientX - a.x, e.clientY - a.y); a.x = e.clientX; a.y = e.clientY; } }}
    onPointerUp={(e) => { if (act.current?.k === 'tool') onTool('up', ray(e), e); act.current = null; }} onPointerCancel={() => { act.current = null; }} />{children}</div>;
};
export const BakePanel: React.FC<{ name: string; animated: boolean; bake: (b: Bake3D) => Baked }> = ({ name, animated, bake }) => {
  const [b, set] = useState<Bake3D>(DEFAULT_BAKE), up = (p: Partial<Bake3D>) => set({ ...b, ...p });
  return <ProSection title="Convertir en sprites">
    <ProSegmented compact value={String(b.dirs)} options={['1', '4', '8', '16'].map((v) => ({ value: v, label: v }))} onChange={(v) => up({ dirs: Number(v) as Bake3D['dirs'] })} />
    <ProSelect compact className="w-full" value={b.view} options={(Object.keys(BAKE_VIEWS) as BakeView[]).map((value) => ({ value, label: BAKE_VIEWS[value].label }))} onChange={(view) => up({ view })} />
    <BlenderSlider compact label="Taille du sprite" value={b.res} min={16} max={256} step={8} unit=" px" onChange={(res) => up({ res })} />
    {animated && <BlenderSlider compact label="Images par direction" value={b.frames} min={1} max={24} onChange={(frames) => up({ frames })} />}
    <BlenderSlider compact label="Paliers de lumière" value={b.bands} min={2} max={8} onChange={(bands) => up({ bands })} />
    <ProSelect compact className="w-full" value={b.quantize} options={[{ value: 'model', label: 'Couleurs du modèle' }, { value: 'project', label: 'Palette du projet' }, { value: 'none', label: 'Sans réduction de couleurs' }]} onChange={(quantize) => up({ quantize })} /><div><ProToggle compact checked={b.outline} label="Contour" onChange={(outline) => up({ outline })} /></div>
    <ProButton variant="primary" className="w-full" onClick={() => { try { const r = bake(b); openBaked(`${name}_${b.dirs}dir`, r, b); toast(`${r.albedo.length} images, avec normales, profondeur${useStudioLayers()}`); } catch (e) { toast((e as Error).message, 'error'); } }}>Créer la planche ({b.dirs} direction{b.dirs > 1 ? 's' : ''})</ProButton>
  </ProSection>;
};
import { useStudioStore } from '../../store/useStudioStore';
const useStudioLayers = () => (useStudioStore.getState().layers.some((l) => l.name === 'Émission') ? ' et émission' : '');
export async function saveFiles(files: { name: string; data: Uint8Array | string }[], base: string) {
  if (files.length === 1) { const ext = files[0].name.split('.').pop()!, r = await saveBytesSmart(files[0].data, files[0].name, [{ name: ext.toUpperCase(), extensions: [ext] }], 'application/octet-stream'); if (r.saved) toast(`${files[0].name} enregistré`, 'success', r.filePath); return; }
  const { saveFolder } = await import('../apex/ui'), p = await saveFolder(files, `${base}.zip`); if (p) toast(`${base}.zip enregistré`, 'success', p);
}
export async function pickFiles(title: string, name: string, extensions: string[]): Promise<{ name: string; data: Uint8Array }[]> {
  if (window.kromaAPI) return (await window.kromaAPI.openAny({ title, name, extensions })).files;
  return new Promise((ok) => { const i = document.createElement('input'); i.type = 'file'; i.accept = extensions.map((e) => `.${e}`).join(); i.onchange = async () => { const f = i.files?.[0]; ok(f ? [{ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }] : []); }; i.click(); });
}
