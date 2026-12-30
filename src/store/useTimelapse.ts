import { create } from 'zustand';
import { TimelapseRecorder } from '../engine/timelapse';
import { useStudioStore } from './useStudioStore';
/** Le film de la création : une étape à chaque action de dessin, en mémoire et compressée. */
export const recorder = new TimelapseRecorder();
const MAX = 400e6;
export const useTimelapse = create<{ on: boolean; count: number; bytes: number; tab: string; setOn: (on: boolean) => void; clear: () => void }>((set) => ({ on: true, count: 0, bytes: 0, tab: '', setOn: (on) => set({ on }), clear: () => { recorder.clear(); set({ count: 0, bytes: 0, tab: '' }); } }));
export function capture() { const t = useTimelapse.getState(), s = useStudioStore.getState(); if (!t.on || t.bytes > MAX || s.width * s.height > 4096 * 4096) return; if (t.tab && t.tab !== s.activeTabId) recorder.clear(); if (recorder.push(s.getCompositeFrame(s.activeFrameIndex)) || t.tab !== s.activeTabId) useTimelapse.setState({ count: recorder.count, bytes: recorder.bytes, tab: s.activeTabId }); }
export function startTimelapse() { let timer = 0; const un = useStudioStore.subscribe((s, p) => { if (s.history === p.history && s.historyIndex === p.historyIndex) return; clearTimeout(timer); timer = window.setTimeout(capture, 60); }); return () => { clearTimeout(timer); un(); }; }
