/** Palette propre au projet : visible partout où une palette se choisit, enregistrée dans le .k2d. */
import { PALETTES } from '../assets/palettes';
import { useOmegaStore } from './useOmegaStore';
import { useStudioStore } from './useStudioStore';
export const PROJECT = 'projet';
function publish(colors: string[]) { const i = PALETTES.findIndex((p) => p.id === PROJECT); if (i >= 0) PALETTES.splice(i, 1); if (colors.length) PALETTES.unshift({ ...PALETTES[0], id: PROJECT, name: 'Palette du projet', author: '', license: '', colors }); }
let last: string[] | null = null; const sync = () => { const c = useOmegaStore.getState().colors; if (c === last) return; last = c; publish(c); const s = useStudioStore.getState(); if (!c.length && s.activePaletteId === PROJECT) s.setActivePaletteId(PALETTES[0].id); }; useOmegaStore.subscribe(sync); sync();
export function setProjectPalette(colors: string[]) { useOmegaStore.getState().set({ colors: [...new Set(colors.map((c) => c.toLowerCase()))].slice(0, 256) }); if (colors.length) useStudioStore.getState().setActivePaletteId(PROJECT); }
