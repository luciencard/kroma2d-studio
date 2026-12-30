import { create } from 'zustand';
import type { Cvd } from '../engine/screenQa';
/** Aides de contrôle affichées par-dessus les vues. Elles ne touchent jamais au dessin ni aux exports. */
export const useQaStore = create<{ silhouette: boolean; cvd: Cvd; guide: string; screen: string; set: (p: Partial<{ silhouette: boolean; cvd: Cvd; guide: string; screen: string }>) => void }>((set) => ({ silhouette: false, cvd: 'none', guide: '', screen: '', set: (p) => set(p) }));
