import { create } from 'zustand';
import { bindGit } from '../engine/v6/projectV6';
import { commit, emptyRepo, fromTree, GitRepo, head, readCommit, toTree } from '../engine/visualGit';
import { deserializeProject } from '../engine/exportEngine';
import { projectJson } from '../engine/projectIO';
import { compositeLayers } from '../engine/pixelOps';
import { applyLayerEffects } from '../engine/filters';
import { useStudioStore } from './useStudioStore';

/** Un historique par onglet ; il voyage dans le fichier .k2d. */
export const useGitStore = create<{ repos: Record<string, GitRepo>; busy: boolean }>(() => ({ repos: {}, busy: false }));
const tab = () => useStudioStore.getState().activeTabId;
// Le même objet vide est rendu à chaque appel : un nouvel objet relancerait sans fin l'affichage de l'espace Versions.
let blank: GitRepo | null = null;
export const repo = (): GitRepo => { const n = useStudioStore.getState().projectName; return useGitStore.getState().repos[tab()] || (blank?.name === n ? blank : (blank = emptyRepo(n))); };
export const setRepo = (r: GitRepo) => useGitStore.setState((s) => ({ repos: { ...s.repos, [tab()]: r } }));
bindGit(() => { const r = useGitStore.getState().repos[tab()]; return r && Object.keys(r.commits).length ? r : undefined; }, (r) => useGitStore.setState((s) => { const repos = { ...s.repos }; if (r?.v === 1) repos[tab()] = r; else delete repos[tab()]; return { repos }; }));

export const workTree = () => toTree(JSON.parse(projectJson()));
const strip = (t: Record<string, string>) => { const { 'doc/liveSync': _l, ...r } = t; return JSON.stringify(Object.entries(r).sort()); };
export const isDirty = (tree = workTree(), r = repo()) => { const h = head(r); return !h || strip(readCommit(r, h.id)) !== strip(tree); };
const thumb = () => { const s = useStudioStore.getState(), im = s.getAllCompositeFrames()[0], c = document.createElement('canvas'); if (!im) return undefined; const a = document.createElement('canvas'); a.width = im.width; a.height = im.height; a.getContext('2d')!.putImageData(im, 0, 0); const k = 48 / Math.max(im.width, im.height); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); const x = c.getContext('2d')!; x.imageSmoothingEnabled = k < 1; x.drawImage(a, 0, 0, c.width, c.height); return c.toDataURL('image/png'); };
export function save(name: string): string | null { const t = workTree(), r = repo(); if (!isDirty(t, r)) return null; const c = commit(r, name, t, Date.now(), thumb()); setRepo(c.repo); return c.id; }
/** Avant de changer d'état, le travail non enregistré devient une version : rien ne se perd. */
export const protect = () => save('Travail en cours');
export async function load(tree: Record<string, string>, r: GitRepo) { const d = fromTree(tree); d.v6.git = r; const doc = await deserializeProject(JSON.stringify(d)), s = useStudioStore.getState(); s.loadProjectData({ ...doc, snapshots: s.snapshots }); setRepo(r); }
export async function checkout(branchName: string) { protect(); const r = { ...repo(), current: branchName }, h = r.branches[branchName]; if (!h) throw new Error('Branche vide'); await load(readCommit(r, h), r); }
/** Ramène une ancienne version sans réécrire l'histoire : elle devient la version la plus récente de la branche. */
export async function revertTo(id: string) { protect(); const r = repo(), c = r.commits[id], t = readCommit(r, id), n = commit(r, `Retour à « ${c.name} »`, t, Date.now(), c.thumb); await load(t, n.repo); }
export async function treeFrames(t: Record<string, string>): Promise<ImageData[]> { const d = await deserializeProject(JSON.stringify(fromTree(Object.fromEntries(Object.entries(t).filter(([k]) => !k.startsWith('v6')))))); return d.frames.map((f) => compositeLayers(d.layers, (l) => d.cels[`${f.id}:${l}`], d.width, d.height, (l) => d.masks[l], (im, layer) => applyLayerEffects(im, layer.effects))); }
