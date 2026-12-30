import { create } from 'zustand';
import type { QueueState } from '../engine/renderQueue';
import { useStudioStore } from './useStudioStore';
/** État de la file, tenu à jour par le processus principal même quand l'atelier est fermé. */
export const useQueueStore = create<QueueState>(() => ({ jobs: [], workers: 1, active: 0 }));
const api = typeof window !== 'undefined' ? window.kromaAPI : undefined;
if (api?.onRqState) { api.onRqState((s) => useQueueStore.setState(s)); void api.rqState().then((s) => useQueueStore.setState(s)); api.onRqEnd((j) => useStudioStore.getState().addToast(`Rendu prêt : ${j.name}`, 'success', j.output)); }
