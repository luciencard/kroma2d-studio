import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useStudioStore } from '../../store/useStudioStore';
import { loadImageToImageData } from '../../engine/pixelOps';

export const Header: React.FC<{ icon: React.ReactNode; title: string; children?: React.ReactNode }> = ({ icon, title, children }) => (
  <div className="min-h-[34px] py-1 bg-[#222225] border-b border-[#333338] px-2.5 flex items-center gap-2 shrink-0">
    <span className="text-[#a1a1aa]">{icon}</span>
    <span className="text-[11px] font-semibold text-[#e4e4e7] whitespace-nowrap">{title}</span>
    <div className="flex items-center gap-1.5 flex-1 min-w-0 flex-wrap justify-end">{children}</div>
  </div>
);
export const Hint: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="text-[10px] leading-[1.45] text-[#8b8b94]">{children}</p>;
export const Progress: React.FC<{ value: number; label?: string }> = ({ value, label }) => (
  <div className="space-y-1">
    <div className="h-[5px] bg-[#141416] border border-[#333338] rounded-[2px] overflow-hidden"><div className="h-full bg-[#e4e4e7]" style={{ width: `${Math.round(value * 100)}%` }} /></div>
    {label && <div className="text-[10px] text-[#a1a1aa] font-mono">{label} {Math.round(value * 100)} %</div>}
  </div>
);
export const TextField: React.FC<{ value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean; className?: string }> = ({ value, onChange, placeholder, multiline, className = '' }) => {
  const c = `w-full bg-[#1b1b1e] border border-[#333338] focus:border-[#62626d] rounded-[3px] px-1.5 text-[11px] text-[#e4e4e7] outline-none placeholder:text-[#5c5c66] ${className}`;
  return multiline ? <textarea rows={2} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={`${c} py-1 resize-none`} /> : <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={`${c} h-[22px]`} />;
};

/** Exécute une tâche longue : une à la fois, progression, erreurs lisibles. */
export function useJob() {
  const [job, setJob] = useState<{ label: string; p: number } | null>(null), busy = useRef(false), live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const run = useCallback(async (label: string, fn: (prog: (p: number) => void) => Promise<void>) => {
    if (busy.current) return;
    busy.current = true; setJob({ label, p: 0 });
    try { await fn((p) => { if (live.current) setJob({ label, p }); }); } catch (e) { useStudioStore.getState().addToast(`${label} : ${(e as Error).message}`, 'error'); } finally { busy.current = false; if (live.current) setJob(null); }
  }, []);
  return { job, run };
}
export const CanvasView: React.FC<{ image: ImageData | null; className?: string; pixelated?: boolean }> = ({ image, className = '', pixelated }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current; if (!c || !image) return; c.width = image.width; c.height = image.height; c.getContext('2d')!.putImageData(image, 0, 0); }, [image]);
  return image ? <canvas ref={ref} className={`max-w-full max-h-full object-contain ${pixelated ?? image.width <= 256 ? 'pixelated' : ''} ${className}`} style={image.width <= 256 ? { width: '100%', height: '100%' } : undefined} /> : null;
};
export async function pickImage(): Promise<{ name: string; image: ImageData; url: string } | null> {
  const r = await window.kromaAPI?.openImage();
  if (!r || r.canceled || !r.base64) return null;
  const url = `data:${r.mimeType || 'image/png'};base64,${r.base64}`;
  return { name: (r.name || 'image').replace(/\.[^.]+$/, ''), image: await loadImageToImageData(url), url };
}
export const toCanvas = (im: ImageData) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d')!.putImageData(im, 0, 0); return c; };
export const canvasPng = async (c: HTMLCanvasElement) => new Uint8Array(await (await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('PNG impossible'))), 'image/png'))).arrayBuffer());
