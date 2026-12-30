/** Pinceaux personnels, gardés entre les projets dans la base locale de l'application. */
import type { BrushDef } from './v6/paint';
const open = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('kroma-pinceaux', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function loadBrushes(): Promise<BrushDef[]> { const db = await open(); try { return await new Promise((ok, no) => { const q = db.transaction('p').objectStore('p').get('tous'); q.onsuccess = () => ok(Array.isArray(q.result) ? q.result : []); q.onerror = () => no(q.error); }); } finally { db.close(); } }
export async function saveBrushes(l: BrushDef[]): Promise<void> { const db = await open(); try { await new Promise<void>((ok, no) => { const t = db.transaction('p', 'readwrite'); t.objectStore('p').put(l, 'tous'); t.oncomplete = () => ok(); t.onerror = () => no(t.error); }); } finally { db.close(); } }
