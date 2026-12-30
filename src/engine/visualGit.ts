/** Versions visuelles : commits nommés, branches, comparaison et fusion calque par calque. Tout est pur et sérialisable. */
export interface GitCommit { id: string; parents: string[]; name: string; at: number; tree: Record<string, string>; thumb?: string }
export interface GitRepo { v: 1; branches: Record<string, string>; current: string; commits: Record<string, GitCommit>; blobs: Record<string, string>; /** Projet (onglet) auquel appartient l'historique. */ name: string }
type Doc = Record<string, any>;
/** Empreinte 106 bits : deux FNV-1a et une longueur, suffisante pour dédoublonner sans crypto asynchrone. */
export function hashText(s: string): string { let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 13; } return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}-${s.length.toString(36)}`; }
export const emptyRepo = (name: string): GitRepo => ({ v: 1, branches: { principale: '' }, current: 'principale', commits: {}, blobs: {}, name });
const SKIP = new Set(['snapshots', 'version', 'format', 'layers', 'cels', 'masks', 'v6', 'frameCollisions', 'vectorShapes']);
/** Découpe un projet .k2d en morceaux indépendants : ce qui n'a pas changé n'est stocké qu'une fois. */
export function toTree(doc: Doc): Record<string, string> {
  const t: Record<string, string> = {}; for (const k of Object.keys(doc)) if (!SKIP.has(k) && doc[k] !== undefined) t[`doc/${k}`] = JSON.stringify(doc[k]);
  t.order = JSON.stringify((doc.layers || []).map((l: Doc) => l.id)); for (const l of doc.layers || []) t[`layer/${l.id}`] = JSON.stringify(l);
  for (const [g, p] of [['cels', 'cel'], ['masks', 'mask'], ['vectorShapes', 'vec'], ['frameCollisions', 'col']] as const) for (const [k, v] of Object.entries(doc[g] || {})) t[`${p}/${k}`] = typeof v === 'string' ? v : JSON.stringify(v);
  for (const [k, v] of Object.entries(doc.v6 || {})) if (k === 'omega' || k === 'apex') { for (const [q, w] of Object.entries((v as Doc) || {})) if (w !== undefined) t[`v6.${k}/${q}`] = JSON.stringify(w); } else if (k !== 'git' && v !== undefined) t[`v6/${k}`] = JSON.stringify(v);
  return t;
}
export function fromTree(t: Record<string, string>): Doc {
  const d: Doc = { format: 'kroma2d', version: 6, cels: {}, masks: {}, vectorShapes: {}, frameCollisions: {}, v6: {} }, L: Doc = {};
  for (const [k, v] of Object.entries(t)) { const i = k.indexOf('/'), p = i < 0 ? k : k.slice(0, i), q = k.slice(i + 1); if (p === 'doc') d[q] = JSON.parse(v); else if (p === 'layer') L[q] = JSON.parse(v); else if (p === 'cel') d.cels[q] = v; else if (p === 'mask') d.masks[q] = v; else if (p === 'vec') d.vectorShapes[q] = JSON.parse(v); else if (p === 'col') d.frameCollisions[q] = JSON.parse(v); else if (p === 'v6') d.v6[q] = JSON.parse(v); else if (p.startsWith('v6.')) (d.v6[p.slice(3)] ||= {})[q] = JSON.parse(v); }
  d.layers = JSON.parse(t.order || '[]').map((id: string) => L[id]).filter(Boolean); return d;
}
export const head = (r: GitRepo, b = r.current): GitCommit | undefined => r.commits[r.branches[b]];
export const readCommit = (r: GitRepo, id: string): Record<string, string> => { const c = r.commits[id]; if (!c) throw new Error('Version introuvable'); return Object.fromEntries(Object.entries(c.tree).map(([k, h]) => { const b = r.blobs[h]; if (b === undefined) throw new Error('Contenu de version manquant'); return [k, b]; })); };
export function commit(r: GitRepo, name: string, tree: Record<string, string>, at = Date.now(), thumb?: string, extraParent?: string): { repo: GitRepo; id: string } {
  const blobs = { ...r.blobs }, t: Record<string, string> = {}; for (const [k, v] of Object.entries(tree)) { let h = hashText(v); while (blobs[h] !== undefined && blobs[h] !== v) h += '+'; blobs[h] = v; t[k] = h; }
  const parents = [r.branches[r.current], extraParent].filter(Boolean) as string[]; let id = hashText(`${name}|${at}|${parents}|${JSON.stringify(t)}`).slice(0, 13); while (r.commits[id]) id += 'x';
  return { id, repo: { ...r, blobs, branches: { ...r.branches, [r.current]: id }, commits: { ...r.commits, [id]: { id, parents, name: name.trim() || 'Version', at, tree: t, thumb } } } };
}
const okName = (r: GitRepo, n: string) => { const s = n.trim(); if (!s || s.length > 40) throw new Error('Nom de branche entre 1 et 40 caractères'); if (r.branches[s] !== undefined) throw new Error(`La branche « ${s} » existe déjà`); return s; };
export const branch = (r: GitRepo, name: string, from = r.branches[r.current]): GitRepo => { if (!from) throw new Error('Enregistrez une première version avant de créer une branche'); const n = okName(r, name); return { ...r, branches: { ...r.branches, [n]: from }, current: n }; };
export const ancestors = (r: GitRepo, id: string): Set<string> => { const s = new Set<string>(), q = [id]; while (q.length) { const c = q.pop()!; if (!c || s.has(c)) continue; s.add(c); q.push(...(r.commits[c]?.parents || [])); } return s; };
/** Ancêtre commun le plus proche. */
export function mergeBase(r: GitRepo, a: string, b: string): string | null { const A = ancestors(r, a), seen = new Set<string>(); let q = [b]; while (q.length) { const n: string[] = []; for (const c of q.sort((x, y) => (r.commits[y]?.at || 0) - (r.commits[x]?.at || 0))) { if (A.has(c)) return c; if (seen.has(c)) continue; seen.add(c); n.push(...(r.commits[c]?.parents || [])); } q = n; } return null; }
/** Supprime une branche et les versions que plus rien n'atteint. */
export function removeBranch(r: GitRepo, name: string): GitRepo { if (name === r.current) throw new Error('Quittez cette branche avant de la supprimer'); const branches = { ...r.branches }; delete branches[name]; return prune({ ...r, branches }); }
export function prune(r: GitRepo): GitRepo { const keep = new Set<string>(); Object.values(r.branches).forEach((h) => ancestors(r, h).forEach((c) => keep.add(c))); const commits = Object.fromEntries(Object.entries(r.commits).filter(([k]) => keep.has(k))), used = new Set(Object.values(commits).flatMap((c) => Object.values(c.tree))); return { ...r, commits, blobs: Object.fromEntries(Object.entries(r.blobs).filter(([k]) => used.has(k))) }; }

export type LayerState = 'same' | 'ours' | 'theirs' | 'both' | 'added' | 'removed' | 'gone';
export interface LayerDiff { id: string; name: string; state: LayerState; conflict: boolean; take: boolean }
const layerKeys = (t: Record<string, string>, id: string) => Object.keys(t).filter((k) => k === `layer/${id}` || k === `mask/${id}` || ((k.startsWith('cel/') || k.startsWith('vec/')) && k.endsWith(`:${id}`))).sort();
const sig = (t: Record<string, string>, id: string) => !t[`layer/${id}`] ? '' : layerKeys(t, id).map((k) => `${k}=${hashText(t[k])}`).join('|');
const ids = (t: Record<string, string>): string[] => JSON.parse(t.order || '[]'), nameOf = (t: Record<string, string>, id: string) => (t[`layer/${id}`] ? JSON.parse(t[`layer/${id}`]).name : id);
/** Compare calque par calque trois états : l'ancêtre, le nôtre et celui de l'autre branche. */
export function compareLayers(base: Record<string, string>, ours: Record<string, string>, theirs: Record<string, string>): LayerDiff[] {
  const all = [...new Set([...ids(ours), ...ids(theirs)])]; return all.map((id) => { const b = sig(base, id), o = sig(ours, id), t = sig(theirs, id); let state: LayerState = 'same'; if (o === t) state = 'same'; else if (!o) state = b ? 'gone' : 'added'; else if (!t) state = b ? 'removed' : 'ours'; else if (o === b) state = 'theirs'; else if (t === b) state = 'ours'; else state = 'both'; const conflict = state === 'both' || (state === 'gone' && t !== b) || (state === 'removed' && o !== b); return { id, name: nameOf(ours[`layer/${id}`] ? ours : theirs, id), state, conflict, take: state === 'theirs' || state === 'added' || (state === 'removed' && o === b) }; });
}
/** Fusion sélective : `take` liste les calques à reprendre de l'autre branche, les autres restent les nôtres. */
export function mergeLayers(base: Record<string, string>, ours: Record<string, string>, theirs: Record<string, string>, take: string[], rest = true): Record<string, string> {
  const out = { ...ours }, T = new Set(take); for (const id of T) { for (const k of layerKeys(out, id)) delete out[k]; for (const k of layerKeys(theirs, id)) out[k] = theirs[k]; }
  let order = ids(ours).filter((id) => !T.has(id) || ids(theirs).includes(id)); const to = ids(theirs); for (const id of to) if (T.has(id) && !order.includes(id)) { const below = to.slice(0, to.indexOf(id)).reverse().find((x) => order.includes(x)); order.splice(below ? order.indexOf(below) + 1 : 0, 0, id); } order = [...new Set(order)];
  // Un calque repris garde son groupe seulement si ce groupe existe ici.
  for (const id of order) { const l = JSON.parse(out[`layer/${id}`]); if (l.parentId && !order.includes(l.parentId)) out[`layer/${id}`] = JSON.stringify({ ...l, parentId: null }); } out.order = JSON.stringify(order);
  const fo = JSON.parse(ours['doc/frames'] || '[]') as { id: string }[], ft = JSON.parse(theirs['doc/frames'] || '[]') as { id: string }[], used = new Set(Object.keys(out).filter((k) => k.startsWith('cel/')).map((k) => k.slice(4).split(':')[0])); const frames = [...fo]; ft.forEach((f, i) => { if (!frames.some((q) => q.id === f.id) && used.has(f.id)) { const prev = ft.slice(0, i).reverse().find((q) => frames.some((z) => z.id === q.id)); frames.splice(prev ? frames.findIndex((z) => z.id === prev.id) + 1 : 0, 0, f); } }); out['doc/frames'] = JSON.stringify(frames);
  // Le reste (scène, niveau, dialogues…) : on reprend ce que seule l'autre branche a modifié.
  if (rest) for (const k of new Set([...Object.keys(theirs), ...Object.keys(base)])) { if (/^(layer|cel|mask|vec)\//.test(k) || k === 'order' || k === 'doc/frames' || k === 'doc/width' || k === 'doc/height') continue; if (ours[k] === base[k] && theirs[k] !== base[k]) { if (theirs[k] === undefined) delete out[k]; else out[k] = theirs[k]; } }
  return out;
}
export interface DiffStats { added: number; removed: number; changed: number; total: number }
/** Carte des différences : vert = ajouté, rouge = effacé, jaune = recoloré ; le reste en gris pâle. */
export function heatmap(a: { width: number; height: number; data: Uint8ClampedArray }, b: { width: number; height: number; data: Uint8ClampedArray }, tol = 6): { width: number; height: number; data: Uint8ClampedArray; stats: DiffStats } {
  const w = Math.max(a.width, b.width), h = Math.max(a.height, b.height), o = new Uint8ClampedArray(w * h * 4), stats = { added: 0, removed: 0, changed: 0, total: w * h };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = x < a.width && y < a.height ? (y * a.width + x) * 4 : -1, q = x < b.width && y < b.height ? (y * b.width + x) * 4 : -1, A = p < 0 ? 0 : a.data[p + 3], B = q < 0 ? 0 : b.data[q + 3], i = (y * w + x) * 4; if (A < 8 && B < 8) continue; const d = A < 8 || B < 8 ? 255 : Math.max(Math.abs(a.data[p] - b.data[q]), Math.abs(a.data[p + 1] - b.data[q + 1]), Math.abs(a.data[p + 2] - b.data[q + 2]), Math.abs(A - B)); let c: number[]; if (d <= tol) { const l = b.data[q] * 0.3 + b.data[q + 1] * 0.59 + b.data[q + 2] * 0.11; c = [90 + l * 0.3, 90 + l * 0.3, 94 + l * 0.3, 90]; } else if (A < 8) { stats.added++; c = [70, 200, 95, 255]; } else if (B < 8) { stats.removed++; c = [225, 65, 55, 255]; } else { stats.changed++; const k = 110 + d * 0.57; c = [k, k * 0.82, 40, 255]; } o.set(c, i); }
  return { width: w, height: h, data: o, stats };
}
/** Place les versions en colonnes, la plus récente en haut, pour dessiner l'arbre. */
export function graphLayout(r: GitRepo): { rows: { c: GitCommit; lane: number; heads: string[] }[]; lanes: number } {
  const lane: Record<string, number> = {}, names = Object.keys(r.branches); let n = 0; const order = [r.current, ...names.filter((b) => b !== r.current)].sort((a, b) => (a === 'principale' ? -1 : b === 'principale' ? 1 : 0)); for (const b of order) { let c = r.branches[b]; if (!c || lane[c] !== undefined) continue; const l = n++; while (c && lane[c] === undefined) { lane[c] = l; c = r.commits[c].parents[0]; } }
  for (const c of Object.keys(r.commits)) if (lane[c] === undefined) lane[c] = n++; const seq = Object.keys(r.commits), depth = (id: string, m: Record<string, number>): number => (m[id] ??= 1 + Math.max(0, ...r.commits[id].parents.map((p) => depth(p, m)))), m: Record<string, number> = {};
  return { lanes: Math.max(1, n), rows: seq.sort((a, b) => r.commits[b].at - r.commits[a].at || depth(b, m) - depth(a, m)).map((id) => ({ c: r.commits[id], lane: lane[id], heads: names.filter((b) => r.branches[b] === id) })) };
}
