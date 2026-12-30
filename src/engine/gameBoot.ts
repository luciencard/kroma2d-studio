/** Point d'entrée des jeux exportés. */
import { GamePlayer } from './gamePlayer';
import type { GameDoc } from './gameRuntime';
const w = window as unknown as { KROMA_GAME?: GameDoc; kromaPlayer?: GamePlayer };
const go = () => { const doc = w.KROMA_GAME, c = document.getElementById('jeu') as HTMLCanvasElement; if (!doc || !c) { document.body.textContent = 'Les données du jeu sont absentes.'; return; } document.title = doc.name; const fit = () => { const r = Math.min(2, devicePixelRatio || 1), W = Math.max(320, Math.round(innerWidth * r)), H = Math.max(180, Math.round(innerHeight * r)); if (!w.kromaPlayer) { c.width = W; c.height = H; } else w.kromaPlayer.resize(W, H); }; fit(); w.kromaPlayer = new GamePlayer(c, doc, { onError: (m) => console.error(m), touch: matchMedia('(pointer: coarse)').matches }).start(); addEventListener('resize', fit); c.focus(); if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {}); };
if (document.readyState === 'loading') addEventListener('DOMContentLoaded', go); else go();
