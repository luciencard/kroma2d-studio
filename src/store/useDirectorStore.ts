import { create } from 'zustand';
import type { McpToolCallResult } from '../types/studio';
import { load, repo, workTree } from './useGitStore';
import { useStudioStore } from './useStudioStore';
import { previewOf } from '../engine/mcp/preview';

/** Tout ce que fait un agent est une étape : aperçu avant et après, et de quoi l'annuler. */
export interface Step { id: string; tool: string; label: string; at: number; ms: number; state: 'run' | 'ok' | 'error' | 'undone'; text: string; before?: string; after?: string; /** Morceaux du projet tels qu'ils étaient avant. */ undo: Record<string, string | undefined>; tabBefore: string; tabAfter: string; task: number }
interface DirectorState { title: string; tasks: { text: string; state: 'todo' | 'run' | 'done' }[]; steps: Step[]; paused: boolean; waiting: number }
export const useDirectorStore = create<DirectorState>(() => ({ title: '', tasks: [], steps: [], paused: false, waiting: 0 }));
const D = useDirectorStore, KEEP = 60, WAIT_MS = 150000;
export const setPaused = (paused: boolean) => D.setState({ paused });
const edit = (id: string, p: Partial<Step>) => D.setState((s) => ({ steps: s.steps.map((q) => (q.id === id ? { ...q, ...p } : q)) }));
const READ = /^(get|list|status|log|nodes|templates|materials|voices|check|simulate|preview|presets|confusions|diff|compare_layers|mesh_stats|scopes|values_at|targets|list_\w+|get_\w+|export|export_\w+)$/, READ_TOOL = /^(get_|list_|capture_|read_|studio_qa_audit|director_queue|render_queue|build_game|export_)/;
export const changesProject = (tool: string, a: Record<string, any>) => !READ_TOOL.test(tool) && !(typeof a.action === 'string' && READ.test(a.action) && !(tool === 'manage_falling_sand' && a.action === 'simulate'));
const label = (tool: string, a: Record<string, any>) => [a.action, a.kind || a.preset || a.shape || a.name || a.text || ''].filter((v) => typeof v === 'string' && v).join(' ') || tool;
const diff = (a: Record<string, string>, b: Record<string, string>) => { const o: Record<string, string | undefined> = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k]) o[k] = a[k]; return o; };
let chain: Promise<unknown> = Promise.resolve();
/** Exécute un appel d'agent en respectant la pause et en gardant de quoi revenir en arrière. Un appel à la fois : deux agents ne se marchent pas dessus. */
export function directed(tool: string, a: Record<string, any>, run: () => Promise<McpToolCallResult>): Promise<McpToolCallResult> { const p = chain.then(() => once(tool, a, run)); chain = p.catch(() => {}); return p; }
async function once(tool: string, a: Record<string, any>, run: () => Promise<McpToolCallResult>): Promise<McpToolCallResult> {
  if (!changesProject(tool, a)) return run();
  if (D.getState().paused) { D.setState((s) => ({ waiting: s.waiting + 1 })); const t = Date.now(); while (D.getState().paused && Date.now() - t < WAIT_MS) await new Promise((r) => setTimeout(r, 120)); D.setState((s) => ({ waiting: s.waiting - 1 })); if (D.getState().paused) return { isError: true, content: [{ type: 'text', text: 'L’utilisateur a mis les actions en pause. Rien n’a été fait ; réessayez plus tard.' }] }; }
  const s = useStudioStore.getState(), id = `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, tabBefore = s.activeTabId, tree = workTree(), before = await previewOf(tool), at = Date.now();
  D.setState((q) => ({ steps: [...q.steps.slice(-(KEEP - 1)), { id, tool, label: label(tool, a), at, ms: 0, state: 'run', text: '', before, undo: {}, tabBefore, tabAfter: tabBefore, task: q.tasks.findIndex((t) => t.state === 'run') }] }));
  const r = await run(); await new Promise((q) => setTimeout(q, 60)); const tabAfter = useStudioStore.getState().activeTabId, now = workTree();
  // Un nouvel onglet a son propre dessin : seuls les réglages communs (scène, niveau, dialogues…) se comparent.
  const u = diff(tree, now), undo = tabAfter === tabBefore ? u : Object.fromEntries(Object.entries(u).filter(([k]) => k.startsWith('v6')));
  edit(id, { state: r.isError ? 'error' : 'ok', ms: Date.now() - at, text: r.content.map((c) => ('text' in c ? c.text : '')).filter(Boolean).join(' ').slice(0, 300), after: await previewOf(tool), undo, tabAfter }); return r;
}
/** Étapes à annuler avec `id` : les suivantes qui ont retouché les mêmes morceaux ne peuvent pas survivre seules. */
export function affected(steps: Step[], id: string): Step[] { const i = steps.findIndex((q) => q.id === id); if (i < 0) return []; const keys = new Set(Object.keys(steps[i].undo)), out = [steps[i]]; for (const q of steps.slice(i + 1)) if (q.state !== 'undone' && (q.tabBefore === steps[i].tabAfter || Object.keys(q.undo).some((k) => k.startsWith('v6'))) && Object.keys(q.undo).some((k) => keys.has(k))) { out.push(q); Object.keys(q.undo).forEach((k) => keys.add(k)); } return out; }
export async function rollback(id: string): Promise<string> {
  const st = D.getState().steps, S = affected(st, id).filter((q) => q.state === 'ok' || q.state === 'error'); if (!S.length) throw new Error('Cette action est déjà annulée ou introuvable'); const s = useStudioStore.getState();
  const opened = S.filter((q) => q.tabAfter !== q.tabBefore); for (const q of opened) { const n = useStudioStore.getState(); if (n.tabs.some((t) => t.id === q.tabAfter)) { if (n.activeTabId === q.tabAfter && n.tabs.some((t) => t.id === q.tabBefore)) n.switchTab(q.tabBefore); useStudioStore.getState().closeTab(q.tabAfter); } }
  const home = S[0].tabBefore, now = useStudioStore.getState(); if (now.activeTabId !== home && now.tabs.some((t) => t.id === home)) now.switchTab(home); const t = workTree(); let n = 0; for (const q of [...S].reverse()) for (const [k, v] of Object.entries(q.undo)) { if (v === undefined) delete t[k]; else t[k] = v; n++; }
  if (n) { const w = s.workspace, f = useStudioStore.getState().activeFrameIndex; await load(t, repo()); useStudioStore.setState((q) => ({ workspace: w, activeFrameIndex: Math.min(f, q.frames.length - 1) })); } S.forEach((q) => edit(q.id, { state: 'undone', undo: {} })); return S.length > 1 ? `${S.length} actions annulées : les suivantes dépendaient de celle-ci` : `« ${S[0].label} » annulée`;
}
