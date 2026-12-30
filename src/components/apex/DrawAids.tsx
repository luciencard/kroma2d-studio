import React, { useRef } from 'react';
import { Compass, Spline } from 'lucide-react';
import { useApexStore } from '../../store/useApexStore';
import { GuideKind, guideLines, makeSnapper, P, radialCopies, Stabilizer } from '../../engine/perspectiveTools';
import { BlenderSlider, ProIconButton, ProSelect, ProToggle } from '../ui/ProControls';
import { localPoint } from './ui';

export interface AidedStroke { stab: Stabilizer; snap: (p: P) => P; push: (p: P) => P[]; end: () => P[] }
/** Trait assisté : guides puis stabilisateur. `scale` convertit les pixels écran en pixels de la toile. */
export function aidedStroke(start: P, w: number, h: number, scale: number): AidedStroke { const a = useApexStore.getState(), stab = new Stabilizer(a.stab, scale), snap = makeSnapper(a.guides, start, w, h); stab.start(start); return { stab, snap, push: (p) => stab.move(snap(p)), end: () => stab.end() }; }
export const copiesOf = (p: P, w: number, h: number) => radialCopies(p, useApexStore.getState().guides, w, h);
export const aidsActive = () => { const { stab, guides } = useApexStore.getState(); return stab.mode !== 'off' || (guides.kind !== 'none' && (guides.snap || guides.kind === 'radial')); };

const KINDS: { value: GuideKind; label: string }[] = [{ value: 'none', label: 'Sans guide' }, { value: 'persp1', label: 'Perspective, 1 point' }, { value: 'persp2', label: 'Perspective, 2 points' }, { value: 'persp3', label: 'Perspective, 3 points' }, { value: 'fisheye', label: 'Grand angle' }, { value: 'iso', label: 'Isométrique' }, { value: 'radial', label: 'Mandala' }];
export const AidsBar: React.FC<{ guidesOnly?: boolean }> = ({ guidesOnly }) => {
  const { stab, guides: g, set } = useApexStore();
  return <div className="flex items-center gap-1.5 shrink-0"><Compass size={12} className="text-[#8b8b94]" /><ProSelect compact className="w-40" value={g.kind} options={KINDS} onChange={(kind) => set({ guides: { ...g, kind } })} />
    {g.kind === 'radial' ? <><BlenderSlider compact className="w-24" label="Axes" value={g.axes} min={2} max={32} onChange={(axes) => set({ guides: { ...g, axes } })} /><ProToggle compact checked={g.mirror} onChange={(mirror) => set({ guides: { ...g, mirror } })} label="Miroir" /></> : g.kind !== 'none' && <ProToggle compact checked={g.snap} onChange={(snap) => set({ guides: { ...g, snap } })} label="Aimanter" />}
    {!guidesOnly && <><Spline size={12} className="text-[#8b8b94]" /><ProSelect compact className="w-36" value={stab.mode} options={[{ value: 'off', label: 'Trait direct' }, { value: 'average', label: 'Trait lissé' }, { value: 'string', label: 'Corde tirée' }, { value: 'spring', label: 'Anti-tremblement' }]} onChange={(mode) => set({ stab: { ...stab, mode } })} />{stab.mode !== 'off' && <><BlenderSlider compact className="w-24" label="Force" value={stab.amount} min={1} max={100} onChange={(amount) => set({ stab: { ...stab, amount } })} /><ProToggle compact checked={stab.catchUp} onChange={(catchUp) => set({ stab: { ...stab, catchUp } })} label="Rattraper" /></>}</>}</div>;
};
/** Lignes de guide et poignées des points de fuite, par-dessus la toile (repère de la toile). */
export const GuideOverlay: React.FC<{ w: number; h: number; zoom: number }> = ({ w, h, zoom }) => {
  const { guides: g, set } = useApexStore(), svg = useRef<SVGSVGElement>(null), drag = useRef<number | null>(null); if (g.kind === 'none' || !g.visible) return null;
  const pts: { i: number; p: P }[] = g.kind === 'persp1' || g.kind === 'radial' ? [{ i: -1, p: g.center }] : g.kind === 'persp2' || g.kind === 'persp3' ? g.vps.slice(0, g.kind === 'persp2' ? 2 : 3).map((p, i) => ({ i, p })) : [];
  return <svg ref={svg} className="absolute inset-0 w-full h-full overflow-visible pointer-events-none z-20" viewBox={`0 0 ${w} ${h}`}><defs><clipPath id="kroma-guides"><rect width={w} height={h} /></clipPath></defs><g clipPath="url(#kroma-guides)">{guideLines(g, w, h).map((l, i) => <polyline key={i} points={l.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#e4e4e7" strokeOpacity="0.28" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}</g>
    {pts.map(({ i, p }) => <circle key={i} cx={p.x * w} cy={p.y * h} r={6 / zoom} fill="#fafafa" stroke="#18181a" strokeWidth={1.5 / zoom} className="pointer-events-auto cursor-move" onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = i; }} onPointerMove={(e) => { if (drag.current !== i) return; e.stopPropagation(); const q = localPoint(e, svg.current!, 1, 1); set({ guides: i < 0 ? { ...g, center: q } : { ...g, vps: g.vps.map((v, k) => (k === i ? q : v)) } }); }} onPointerUp={(e) => { e.stopPropagation(); drag.current = null; }} />)}</svg>;
};
/** Corde entre la pointe du trait et le curseur : on voit où l'encre se pose vraiment. */
export const StabIndicator: React.FC<{ stroke: React.RefObject<AidedStroke | null>; w: number; h: number; zoom: number; tick: number }> = ({ stroke, w, h, zoom }) => { const mode = useApexStore((s) => s.stab.mode), k = stroke.current; if (!k || mode === 'off') return null; const a = k.stab.anchor, b = k.stab.cursor; return <svg className="absolute inset-0 w-full h-full overflow-visible pointer-events-none z-20" viewBox={`0 0 ${w} ${h}`}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#fafafa" strokeWidth="1" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" /><circle cx={a.x} cy={a.y} r={3 / zoom} fill="#fafafa" stroke="#18181a" strokeWidth={1 / zoom} />{mode === 'string' && <circle cx={b.x} cy={b.y} r={k.stab.rope} fill="none" stroke="#fafafa" strokeOpacity="0.5" vectorEffect="non-scaling-stroke" />}</svg>; };
