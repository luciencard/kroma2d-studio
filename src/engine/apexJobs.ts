import W from '../workers/apexWorker?worker&inline';
import type { ApexJobs } from '../workers/apexWorker';
let seq = 0; const jobs = new Map<number, { ok: (v: any) => void; no: (e: Error) => void; p?: (v: number) => void }>(), pool: Worker[] = [];
function spawn() { const w = new W(); w.onmessage = ({ data }) => { const j = jobs.get(data.id); if (!j) return; if (data.progress !== undefined) { j.p?.(data.progress); return; } jobs.delete(data.id); if (data.error) j.no(new Error(data.error)); else j.ok(data.out); }; w.onerror = (e) => { jobs.forEach((j) => j.no(new Error(e.message || 'Calcul interrompu'))); jobs.clear(); pool.length = 0; }; return w; }
/** Deux fils au plus : le reste du processeur reste libre pour l'interface et l'IA. */
export const apexJob = <K extends keyof ApexJobs>(fn: K, args: ApexJobs[K]['args'], p?: (v: number) => void) => new Promise<ApexJobs[K]['out']>((ok, no) => { const id = ++seq, i = id % 2; pool[i] ??= spawn(); jobs.set(id, { ok, no, p }); pool[i].postMessage({ id, fn, args }); });
