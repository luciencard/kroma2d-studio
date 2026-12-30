/** Passerelle projet → jeu : rassemble niveaux, sprites, sons, musique, shader et documents OMEGA en un GameDoc autonome. */
import { useStudioStore } from '../store/useStudioStore';
import { useV5Store } from '../store/useV5Store';
import { useV6Store } from '../store/useV6Store';
import { useApexStore } from '../store/useApexStore';
import { useOmegaStore } from '../store/useOmegaStore';
import { emptyGame, GameDoc, GameLevel, GameSprite } from './gameRuntime';
import { generateNormalMap } from './filters';
import { SFX_PRESETS, createSfxPatchFromPreset, synthesizeSfxToWav } from './sfxLab';
import { b64 } from './meshExport';
import { compileShaderGraphToGLSL } from './shaderGraph';
import { encodeWav24 } from './v6/daw';
import { renderSongAsync } from './v6/dawClient';
import type { SfxPatch, SfxPresetId } from '../types/v5';

export const levelsNow = (): GameLevel[] => { const g = useOmegaStore.getState().game, cur = useV5Store.getState().level, L = g.levels.length ? g.levels : [{ id: 'n1', name: 'Niveau 1', level: cur }]; return L.map((l) => (l.id === g.active ? { ...l, level: cur } : l)); };
export const setGame = (p: Partial<ReturnType<typeof useOmegaStore.getState>['game']>) => { const s = useOmegaStore.getState(); s.set({ game: { ...s.game, ...p } }); };
export function openLevel(id: string) { const L = levelsNow(), l = L.find((q) => q.id === id); if (!l) return; useV5Store.setState({ level: l.level, playtestActive: false }); setGame({ levels: L, active: id }); }
export function addLevel(level: GameLevel['level'], name?: string): string { const L = levelsNow(), id = `n${Date.now().toString(36)}${L.length}`; setGame({ levels: [...L, { id, name: name || `Niveau ${L.length + 1}`, level }], active: id }); useV5Store.setState({ level, playtestActive: false }); return id; }
export function removeLevel(id: string) { const L = levelsNow().filter((l) => l.id !== id); if (!L.length) return; const g = useOmegaStore.getState().game, active = g.active === id ? L[0].id : g.active; setGame({ levels: L, active, start: g.start === id ? '' : g.start }); useV5Store.setState({ level: L.find((l) => l.id === active)!.level }); }
/** Planche PNG de toutes les images ouvertes, avec sa carte de normales pour l'orage. */
export function captureSprite(normals = true): GameSprite | null {
  const s = useStudioStore.getState(), F = s.getAllCompositeFrames(); if (!F.length) return null; const w = F[0].width, h = F[0].height, cols = Math.min(F.length, Math.max(1, Math.floor(4096 / w))), sheet = (f: (im: ImageData) => ImageData) => { const c = document.createElement('canvas'); c.width = cols * w; c.height = Math.ceil(F.length / cols) * h; const g = c.getContext('2d')!; F.forEach((im, i) => g.putImageData(f(im), (i % cols) * w, Math.floor(i / cols) * h)); return c.toDataURL('image/png'); };
  return { w, h, cols, count: F.length, fps: s.fps, src: sheet((i) => i), normal: normals && w * h * F.length < 6e6 ? sheet((i) => generateNormalMap(i)) : undefined, clips: Object.fromEntries(s.tags.map((t) => [t.name, { from: Math.max(0, t.from), to: Math.min(F.length - 1, t.to) }])), markers: useV5Store.getState().soundMarkers.map((m) => ({ frame: m.frameIndex, sound: useV5Store.getState().sfxPatches.find((p) => p.id === m.sfxId)?.name || '', volume: m.volume })).filter((m) => m.sound) };
}
const wavs = new WeakMap<SfxPatch, string>(), wav = (p: SfxPatch) => { let s = wavs.get(p); if (!s) wavs.set(p, (s = `data:audio/wav;base64,${b64(synthesizeSfxToWav(p))}`)); return s; }, defaults = new Map<string, SfxPatch>(), CORE = ['jump', 'sword', 'coin', 'hurt', 'explosion', 'shoot', 'powerup'];
export const soundNames = () => [...new Set([...CORE.filter((k) => k in SFX_PRESETS), ...useV5Store.getState().sfxPatches.map((p) => p.name)])];
function sounds(used: Set<string>): Record<string, string> { const L = useV5Store.getState().sfxPatches, o: Record<string, string> = {}; for (const k of CORE) { let p = L.find((q) => q.preset === k); if (!p && k in SFX_PRESETS) { p = defaults.get(k); if (!p) defaults.set(k, (p = createSfxPatchFromPreset(k as SfxPresetId))); } if (p) o[k] = wav(p); } for (const p of L) if (used.has(p.name)) o[p.name] = wav(p); return o; }
/** Document synchrone, pour l'aperçu et F5. La musique, plus longue à calculer, s'ajoute avec `withMusic`. */
export function buildGameDoc(): GameDoc {
  const o = useOmegaStore.getState(), g = o.game, st = useStudioStore.getState(), levels = levelsNow(), sp = captureSprite(), sprites = { ...g.sprites, ...(sp ? { Projet: sp } : {}) }, lv = levels.find((l) => l.id === g.active) || levels[0], used = new Set<string>([...g.blueprints.flatMap((b) => b.nodes.filter((n) => n.type === 'sound').map((n) => String(n.p.sound))), ...Object.values(sprites).flatMap((s) => (s.markers || []).map((m) => m.sound))]);
  let shader = ''; if (g.shader) shader = compileShaderGraphToGLSL(useV5Store.getState().shaderGraph).fragmentShader;
  return { ...emptyGame(lv.level, g.name || st.projectName || 'Jeu'), levels, start: g.start || levels[0].id, view: g.follow ? { w: 640, h: 360 } : { w: lv.level.cols * lv.level.tileSize, h: lv.level.rows * lv.level.tileSize }, sprites, cast: { player: sp ? 'Projet' : '', ...g.cast }, portraits: g.portraits, vars: g.vars, blueprints: g.blueprints, machine: useApexStore.getState().machineInPlaytest ? useApexStore.getState().machine : null, dialogues: o.dialogues, ui: g.hud || g.titleScreen ? { ...o.ui, hud: g.hud ? o.ui.hud : '' } : null, weather: o.weather.enabled ? o.weather : null, destructible: g.destructible, cell: g.cell, rules: g.rules, cape: g.cape, backdrop: g.backdrop || '', sounds: sounds(used), shader, titleScreen: g.titleScreen };
}
let song: { of: unknown; font: string; src: string } | null = null;
export async function withMusic(d: GameDoc, prog?: (p: number) => void): Promise<GameDoc> { if (!useOmegaStore.getState().game.music) return d; const v = useV6Store.getState(); if (song?.of !== v.song || song.font !== v.soundFont) { const r = await renderSongAsync(v.song, v.soundFont, prog), w = encodeWav24(r.mix), ogg = window.kromaAPI ? await window.kromaAPI.audioEncode({ wav: w, format: 'mp3' }).catch(() => null) : null; song = { of: v.song, font: v.soundFont, src: ogg ? `data:audio/mpeg;base64,${b64(new Uint8Array(ogg))}` : `data:audio/wav;base64,${b64(w)}` }; } return { ...d, music: song.src }; }
/** Vignette du héros pour l'icône du jeu. */
export const gameArt = () => { const s = useStudioStore.getState(); return s.getAllCompositeFrames()[0] || null; };
