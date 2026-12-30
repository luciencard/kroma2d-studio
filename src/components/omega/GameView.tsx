import React, { useEffect, useRef } from 'react';
import { GamePlayer } from '../../engine/gamePlayer';
import type { GameDoc } from '../../engine/gameRuntime';
import { buildGameDoc, captureSprite, withMusic } from '../../engine/gameProject';
import { useStudioStore } from '../../store/useStudioStore';
import { useV5Store } from '../../store/useV5Store';
import { toast } from '../apex/ui';

/** Le jeu en direct, avec le même moteur que les jeux exportés. Réglages du niveau et dessin du héros suivent les modifications. */
export const GameView: React.FC<{ doc?: () => GameDoc; aspect?: number; onPlayer?: (p: GamePlayer | null) => void; onPad?: () => void; onTick?: (p: GamePlayer) => void }> = ({ doc, aspect, onPlayer, onPad, onTick }) => {
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), cb = useRef({ onPlayer, onPad, onTick }); cb.current = { onPlayer, onPad, onTick };
  useEffect(() => {
    const el = box.current!, c = cv.current!; let p: GamePlayer | null = null, dead = false, tm = 0; const fit = () => { let w = el.clientWidth, h = el.clientHeight; if (aspect) { if (w / h > aspect) w = h * aspect; else h = w / aspect; } w = Math.max(160, Math.round(w)); h = Math.max(90, Math.round(h)); c.style.width = `${w}px`; c.style.height = `${h}px`; if (p) p.resize(w, h); else { c.width = w; c.height = h; } };
    const warn = (m: string) => toast(m, 'error'); fit(); try { const d = doc ? doc() : buildGameDoc(); p = new GamePlayer(c, d, { onError: warn, onPad: () => cb.current.onPad?.() }); p.game.debug = useV5Store.getState().level.showDebugOverlay; p.start(); cb.current.onPlayer?.(p); c.focus(); if (!doc) withMusic(d).then((q) => { if (!dead && p && q.music) { p.doc.music = q.music; void p.audio.startMusic(true); } }).catch((e) => warn(`Musique : ${(e as Error).message}`)); } catch (e) { warn(`Le jeu ne démarre pas : ${(e as Error).message}`); }
    const W = el.ownerDocument.defaultView as Window & typeof globalThis, o = new W.ResizeObserver(fit); o.observe(el); const iv = W.setInterval(() => { if (p) cb.current.onTick?.(p); }, 250);
    const a = useV5Store.subscribe((s, q) => { if (!p || s.level === q.level) return; const l = s.level; Object.assign(p.game.level, { gravity: l.gravity, moveSpeed: l.moveSpeed, jumpForce: l.jumpForce, coyoteTimeMs: l.coyoteTimeMs }); p.game.debug = l.showDebugOverlay; });
    const b = useStudioStore.subscribe((s, q) => { if (doc || !p || (s.frames === q.frames && s.layers === q.layers && s.tags === q.tags)) return; clearTimeout(tm); tm = window.setTimeout(() => { const n = captureSprite(); if (p && n) p.doc.sprites.Projet = n; }, 350); });
    return () => { dead = true; clearTimeout(tm); W.clearInterval(iv); o.disconnect(); a(); b(); p?.stop(); cb.current.onPlayer?.(null); };
  }, [aspect, doc]);
  return <div ref={box} className="absolute inset-0 flex items-center justify-center bg-[#101012] overflow-hidden"><canvas ref={cv} tabIndex={0} className="outline-none touch-none" /></div>;
};
