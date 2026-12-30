import React from 'react';
import { CVD_MATRIX, fitGuide, GUIDES } from '../../engine/screenQa';
import { useQaStore } from '../../store/useQaStore';

/** Filtre CSS à poser sur la toile : calculé par le navigateur, sans ralentir le dessin. */
export const useQaFilter = () => { const q = useQaStore(); return q.silhouette ? 'brightness(0)' : q.cvd !== 'none' ? 'url(#kroma-vision)' : undefined; };
export const GuideBoxes: React.FC<{ guide: string; w: number; h: number }> = ({ guide, w, h }) => { const g = GUIDES[guide]; if (!g) return null; const f = fitGuide(g, w, h), u = Math.max(w, h) / 100; return <svg viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 w-full h-full pointer-events-none"><rect x={f.x} y={f.y} width={f.w} height={f.h} fill="none" stroke="#e4e4e7" strokeWidth="1" vectorEffect="non-scaling-stroke" />{g.boxes.map((b) => <g key={b.label}><rect x={f.x + b.x * f.w} y={f.y + b.y * f.h} width={b.w * f.w} height={b.h * f.h} fill={b.hide ? 'rgba(200,80,70,0.32)' : 'none'} stroke={b.hide ? '#d0685c' : '#e4e4e7'} strokeWidth="1" strokeDasharray={b.hide ? undefined : '5 4'} vectorEffect="non-scaling-stroke" /><text x={f.x + b.x * f.w + u * 0.5} y={f.y + b.y * f.h + u * 1.8} fontSize={u * 1.5} fill="#f4f4f5" stroke="#18181a" strokeWidth={u * 0.25} paintOrder="stroke">{b.label}</text></g>)}</svg>; };
export const QaOverlay: React.FC<{ w: number; h: number }> = ({ w, h }) => {
  const q = useQaStore(), m = CVD_MATRIX[q.cvd];
  return <>{q.cvd !== 'none' && <svg width="0" height="0" className="absolute"><filter id="kroma-vision" colorInterpolationFilters="linearRGB"><feColorMatrix type="matrix" values={`${m.slice(0, 3).join(' ')} 0 0 ${m.slice(3, 6).join(' ')} 0 0 ${m.slice(6, 9).join(' ')} 0 0 0 0 0 1 0`} /></filter></svg>}<GuideBoxes guide={q.guide} w={w} h={h} />{q.screen === 'crt' && <div className="absolute inset-0 pointer-events-none mix-blend-multiply" style={{ backgroundImage: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.42) 0 1px, transparent 1px 3px), repeating-linear-gradient(90deg, #ff8080 0 1px, #80ff80 1px 2px, #8080ff 2px 3px)' }} />}</>;
};
