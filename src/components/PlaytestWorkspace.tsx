import { useApexStore } from '../store/useApexStore';
import { sharedRuntime } from '../engine/machineBridge';
import { tiledSheet } from '../engine/importers/tiled';
import { importAny } from '../engine/projectIO';
import { canvasPng, toCanvas } from './v6/shared';
import React, { useEffect, useRef, useState } from 'react';
import { Download, Gamepad2, Map as MapIcon, Pause, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { registerViewportCapture, useV5Store } from '../store/useV5Store';
import {
  computeAutoTileBitmask,
  createInitialPlayerState,
  exportLevelToLDtk,
  exportLevelToTiledTMJ,
  exportLevelUniversalJSON,
} from '../engine/levelPlaytest';
import { saveBytesSmart } from '../engine/exportEngine';
import { LevelEntity, LevelEntityKind } from '../types/v5';
import { useOmegaStore } from '../store/useOmegaStore';
import { addLevel, levelsNow, openLevel, removeLevel, setGame } from '../engine/gameProject';
import { drawShape } from '../engine/gameRuntime';
import type { GamePlayer } from '../engine/gamePlayer';
import { GameView } from './omega/GameView';
import { TextField } from './v6/shared';
import {
  BlenderSlider,
  ProButton,
  ProSection,
  ProIconButton,
  ProSegmented,
  ProSelect,
  ProToggle,
} from './ui/ProControls';

type BrushTool = 'select' | 'oneway' | 'grass' | 'wall' | 'erase' | 'decor' | LevelEntityKind;

const ENT_NAMES: Partial<Record<LevelEntityKind, string>> = { platform: 'Plateforme', coin: 'Pièce', light: 'Lumière', enemy: 'Ennemi', chest: 'Coffre', door: 'Porte', exit: 'Sortie', trigger: 'Zone', npc: 'Personnage', hazard: 'Piques', spawn: 'Départ' };
export const PlaytestWorkspace: React.FC = () => {
  const s = useStudioStore();
  const v5 = useV5Store();
  const level = v5.level;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [brush, setBrush] = useState<BrushTool>('wall');
  const [gamepadConnected, setGamepadConnected] = useState(false);
  const paintingRef = useRef(false);
  const playerRef = useRef(createInitialPlayerState(level));
  const game = useOmegaStore((q) => q.game);
  const [selEnt, setSelEnt] = useState<string | null>(null);
  const player = useRef<GamePlayer | null>(null);
  const levels = levelsNow();
  const ent = level.entities.find((e) => e.id === selEnt);
  const patchEnt = (p: Partial<LevelEntity>) => v5.updateLevel({ entities: level.entities.map((e) => (e.id === selEnt ? { ...e, ...p } : e)) });

  useEffect(() => {
    const unreg = registerViewportCapture('playtest', () => { const p = player.current; if (p) { p.frame(0); return p.canvas.toDataURL('image/png'); } return canvasRef.current?.toDataURL('image/png') || null; });
    return unreg;
  }, []);

  const machineOn = useApexStore((q) => q.machineInPlaytest);

  // 60 FPS Level Editor + Live Playable Game Loop (Keyboard + Gamepad API)
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const tSec = now / 1000;
      const lv = useV5Store.getState().level;
      const playing = useV5Store.getState().playtestActive;
      const st = useStudioStore.getState();

      if (playing) { raf = requestAnimationFrame(tick); return; } // le jeu tourne dans GameView

      const c = canvasRef.current;
      if (c) {
        const w = lv.cols * lv.tileSize;
        const h = lv.rows * lv.tileSize;
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = lv.bgColor;
        ctx.fillRect(0, 0, w, h);

        // Subtle Parallax background grid
        ctx.strokeStyle = 'rgba(255,255,255,0.03)';
        for (let x = 0; x < w; x += lv.tileSize) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
        for (let y = 0; y < h; y += lv.tileSize) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

        // Background decor tiles
        for (let ty = 0; ty < lv.rows; ty++) {
          for (let tx = 0; tx < lv.cols; tx++) {
            if (lv.decorTiles[ty * lv.cols + tx] === 4) { ctx.fillStyle = '#5c8a54'; for (let i = 0; i < 6; i++) ctx.fillRect(tx * lv.tileSize + 3 + i * (lv.tileSize / 6), (ty + 1) * lv.tileSize - 8 - ((tx * 7 + i * 5) % 9), 2, 8 + ((tx * 7 + i * 5) % 9)); }
            else if (lv.decorTiles[ty * lv.cols + tx] > 0) {
              ctx.fillStyle = '#202026';
              ctx.fillRect(tx * lv.tileSize + 2, ty * lv.tileSize, lv.tileSize - 4, lv.tileSize);
            }
          }
        }

        // Auto-Tile 47-Blob solid walls
        for (let ty = 0; ty < lv.rows; ty++) {
          for (let tx = 0; tx < lv.cols; tx++) {
            if (lv.tiles[ty * lv.cols + tx] === 2) { ctx.fillStyle = lv.tileTopColor; ctx.fillRect(tx * lv.tileSize, ty * lv.tileSize, lv.tileSize, 4); ctx.fillStyle = lv.tileColor; ctx.fillRect(tx * lv.tileSize, ty * lv.tileSize + 4, lv.tileSize, 5); }
            if (lv.tiles[ty * lv.cols + tx] !== 1) continue;
            const bm = computeAutoTileBitmask(lv.tiles, lv.cols, lv.rows, tx, ty, 1);
            const px = tx * lv.tileSize, py = ty * lv.tileSize, ts = lv.tileSize;
            ctx.fillStyle = lv.tileColor;
            ctx.fillRect(px, py, ts, ts);
            // Auto-beveled edges based on 8-neighbor bitmask!
            ctx.fillStyle = lv.tileTopColor;
            if (!bm.n) ctx.fillRect(px, py, ts, 4);
            ctx.fillStyle = '#18181c';
            if (!bm.s) ctx.fillRect(px, py + ts - 3, ts, 3);
            if (!bm.w) ctx.fillRect(px, py, 3, ts);
            if (!bm.e) ctx.fillRect(px + ts - 3, py, 3, ts);
          }
        }

        // Entities (Moving Platforms, Coins, Lights, Spawn)
        for (const ent of lv.entities) {
          if (ent.kind === 'platform') {
            const px = ent.x + (playing ? Math.sin(tSec * (ent.speed || 1.4)) * (ent.patrolDx || 0) : 0);
            const py = ent.y + (playing ? Math.sin(tSec * (ent.speed || 1.4)) * (ent.patrolDy || 0) : 0);
            ctx.fillStyle = '#52525b';
            ctx.fillRect(px, py, ent.w, ent.h);
            ctx.fillStyle = '#a1a1aa';
            ctx.fillRect(px, py, ent.w, 3);
          } else if (ent.kind === 'coin' && !playerRef.current.collectedIds.includes(ent.id)) {
            const bob = Math.sin(tSec * 4 + ent.x) * 3;
            ctx.fillStyle = '#e4e4e7';
            ctx.beginPath(); ctx.arc(ent.x + ent.w / 2, ent.y + ent.h / 2 + bob, 6, 0, Math.PI * 2); ctx.fill();
          } else if (ent.kind === 'light') {
            const grad = ctx.createRadialGradient(ent.x + 10, ent.y + 10, 2, ent.x + 10, ent.y + 10, 95);
            grad.addColorStop(0, 'rgba(228,228,231,0.32)');
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.beginPath(); ctx.arc(ent.x + 10, ent.y + 10, 95, 0, Math.PI * 2); ctx.fill();
          } else if (ent.kind === 'spawn' && !playing) {
            ctx.strokeStyle = '#4ade80';
            ctx.strokeRect(ent.x, ent.y, ent.w, ent.h);
          } else drawShape(ctx, ent, tSec, true);
          if (ent.id === selRef.current) { ctx.strokeStyle = '#fafafa'; ctx.setLineDash([4, 3]); ctx.strokeRect(ent.x - 2.5, ent.y - 2.5, ent.w + 5, ent.h + 5); ctx.setLineDash([]); }
        }

        // Render Kroma2D Hero Sprite mapped to animation state tags!
        const p = playerRef.current;
        const frames = st.getAllCompositeFrames();
        if (frames.length > 0) {
          const findTag = (names: string[]) => st.tags.find((t) => names.some((n) => t.name.toLowerCase().includes(n)));
          const chosenTag =
            p.state === 'attack' ? findTag(['attack', 'slash'])
            : p.state === 'jump' || p.state === 'fall' ? findTag(['jump', 'saut'])
            : p.state === 'run' ? findTag(['run', 'walk', 'marche'])
            : findTag(['idle']);
          const from = chosenTag ? Math.max(0, chosenTag.from) : 0;
          const to = chosenTag ? Math.min(frames.length - 1, chosenTag.to) : frames.length - 1;
          const span = Math.max(1, to - from + 1);
          const smView = useApexStore.getState().machineInPlaytest ? sharedRuntime() : null;
          const fIdx = smView ? Math.max(0, Math.min(frames.length - 1, smView.rt.pose().frame)) : from + (Math.floor(tSec * st.fps) % span);

          const img = frames[fIdx] || frames[0];
          const tmp = document.createElement('canvas');
          tmp.width = img.width; tmp.height = img.height;
          tmp.getContext('2d')!.putImageData(img, 0, 0);
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(p.x + p.w / 2, p.y + p.h);
          ctx.scale(p.facing, 1);
          const drawSz = Math.max(32, p.h * 1.15);
          ctx.drawImage(tmp, -drawSz / 2, -drawSz, drawSz, drawSz);
          ctx.restore();

          // Optional Game Feel Debug Overlay (Hitboxes / Velocity / Coyote)
          if (lv.showDebugOverlay) {
            ctx.strokeStyle = '#22c55e';
            ctx.strokeRect(p.x, p.y, p.w, p.h);
            if (p.attackTimerMs > 0) {
              ctx.fillStyle = 'rgba(239,68,68,0.28)';
              ctx.strokeStyle = '#ef4444';
              const ax = p.facing > 0 ? p.x + p.w : p.x - 24;
              ctx.fillRect(ax, p.y + 4, 24, 22);
              ctx.strokeRect(ax, p.y + 4, 24, 22);
            }
            ctx.fillStyle = '#e4e4e7';
            ctx.font = '10px monospace';
            ctx.fillText(`STATE:${p.state.toUpperCase()} V:(${Math.round(p.vx)},${Math.round(p.vy)}) GND:${p.grounded ? '1' : '0'} SCORE:${p.score}`, 10, 16);
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [gamepadConnected]);

  const selRef = useRef<string | null>(null); selRef.current = selEnt;
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const paintAtEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (v5.playtestActive || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvasRef.current.width;
    const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvasRef.current.height;
    const tx = Math.floor(px / level.tileSize);
    const ty = Math.floor(py / level.tileSize);
    if (brush === 'select') { if (drag.current && selRef.current) { const q = e.shiftKey ? 1 : 8, x = Math.round((px - drag.current.dx) / q) * q, y = Math.round((py - drag.current.dy) / q) * q; patchEnt({ x, y }); return; } const hit = [...level.entities].reverse().find((q) => px >= q.x - 3 && py >= q.y - 3 && px < q.x + q.w + 3 && py < q.y + q.h + 3); setSelEnt(hit?.id || null); drag.current = hit ? { dx: px - hit.x, dy: py - hit.y } : null; return; }
    if (brush === 'wall') v5.setLevelTile(tx, ty, 1, false);
    else if (brush === 'oneway') v5.setLevelTile(tx, ty, 2, false);
    else if (brush === 'grass') v5.setLevelTile(tx, ty, 4, true);
    else if (brush === 'erase') { v5.setLevelTile(tx, ty, 0, false); v5.setLevelTile(tx, ty, 0, true); }
    else if (brush === 'decor') v5.setLevelTile(tx, ty, 3, true);
    else {
      if (brush === 'spawn') { v5.updateLevel({ entities: level.entities.some((q) => q.kind === 'spawn') ? level.entities.map((q) => (q.kind === 'spawn' ? { ...q, x: tx * level.tileSize, y: ty * level.tileSize } : q)) : [...level.entities, { id: 'ent-spawn', kind: 'spawn', name: 'Départ', x: tx * level.tileSize, y: ty * level.tileSize, w: 32, h: 32 }] }); return; }
      v5.addLevelEntity({
        kind: brush,
        name: ENT_NAMES[brush] || brush,
        x: tx * level.tileSize,
        y: ty * level.tileSize,
        w: brush === 'platform' ? 72 : ['door', 'exit', 'trigger', 'hazard'].includes(brush) ? level.tileSize : 24,
        h: brush === 'platform' ? 14 : brush === 'hazard' ? 12 : ['door', 'exit', 'trigger'].includes(brush) ? level.tileSize * (brush === 'trigger' ? 2 : 1) : 24,
        patrolDx: brush === 'platform' ? 96 : 0,
        speed: brush === 'enemy' ? 60 : 1.4,
      });
    }
  };

  const handleExport = async (fmt: 'json' | 'tmj' | 'ldtk') => {
    const safe = s.projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'level';
    const content =
      fmt === 'tmj' ? exportLevelToTiledTMJ(level, safe)
      : fmt === 'ldtk' ? exportLevelToLDtk(level, safe)
      : exportLevelUniversalJSON(level, safe);
    const res = await saveBytesSmart(content, `${safe}_level.${fmt}`, [{ name: fmt.toUpperCase(), extensions: [fmt] }], 'application/json');
    if (res.saved && fmt === 'tmj') { // la carte cite sa planche de tuiles : elle est écrite à côté
      const png = await canvasPng(toCanvas(tiledSheet(level))), name = `${safe}_tuiles.png`;
      if (window.kromaAPI && res.filePath) await window.kromaAPI.writeFile({ filePath: res.filePath.replace(/[^\\/]+$/, name), data: png });
      else await saveBytesSmart(png, name, [{ name: 'PNG', extensions: ['png'] }], 'image/png');
    }
    if (res.saved) s.addToast(`Niveau exporté (.${fmt})`, 'success', res.filePath);
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      <div className="h-[34px] bg-[#222225] border-b border-[#333338] px-2.5 flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 shrink-0">
          <MapIcon size={13} className="text-[#a1a1aa]" />
          <span className="text-[11px] font-semibold text-[#e4e4e7]">Monde & Playtest (Auto-Tile 47-Blob)</span>
          <ProButton compact variant={v5.playtestActive ? 'primary' : 'default'} onClick={() => v5.setPlaytestActive(!v5.playtestActive)}>
            {v5.playtestActive ? <Pause size={11} /> : <Play size={11} />} {v5.playtestActive ? 'Stop Playtest (F5)' : 'JOUER EN DIRECT (F5)'}
          </ProButton>
          {gamepadConnected && <span className="text-[10px] text-[#4ade80] inline-flex items-center gap-1"><Gamepad2 size={11} /> Manette</span>}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <ProButton compact onClick={() => handleExport('json')}><Download size={10} /> JSON</ProButton>
          <ProButton compact onClick={async () => { const r = await window.kromaAPI?.openAny({ title: 'Importer une carte Tiled', name: 'Carte Tiled', extensions: ['tmj', 'json'] }); for (const f of r?.files || []) await importAny(f.name, f.data).catch((e) => s.addToast(e.message, 'error')); }}>Importer Tiled…</ProButton>
          <ProButton compact active={machineOn} onClick={() => { if (!useApexStore.getState().machine) { s.addToast('Créez d’abord une machine à états', 'warning'); s.setWorkspace('statemachine'); return; } useApexStore.getState().set({ machineInPlaytest: !machineOn }); }}>Machine à états</ProButton>
          <ProButton compact onClick={() => handleExport('tmj')}><Download size={10} /> Tiled .tmj</ProButton>
          <ProButton compact onClick={() => handleExport('ldtk')}><Download size={10} /> LDtk</ProButton>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        <div className="flex-1 bg-[#121215] flex items-center justify-center p-4 overflow-auto relative">
          <canvas
            ref={canvasRef}
            onPointerDown={(e) => { paintingRef.current = true; paintAtEvent(e); }}
            onPointerMove={(e) => { if (paintingRef.current && ['wall', 'erase', 'decor', 'oneway', 'grass', 'select'].includes(brush)) paintAtEvent(e); }}
            onPointerUp={() => { paintingRef.current = false; drag.current = null; }}
            className="max-w-full max-h-full border border-[#3a3a40] shadow-2xl cursor-crosshair"
          />
          {v5.playtestActive && <GameView onPlayer={(p) => { player.current = p; }} onPad={() => { if (!gamepadConnected) setGamepadConnected(true); }} />}
          <div className="absolute bottom-2.5 left-3 px-2 py-0.5 rounded-[2px] bg-[#18181a]/90 border border-[#333338] text-[10px] text-[#a1a1aa]">
            {v5.playtestActive
              ? 'ZQSD ou flèches : bouger. Espace : sauter. J : attaquer. E ou Entrée : parler. Manette acceptée. F5 : arrêter'
              : 'Mode Édition : Cliquez-glissez pour peindre les murs Auto-Tile 47-Blob · Appuyez sur F5 pour jouer'}
          </div>
        </div>

        <aside className="w-[268px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          <ProSection title="Pinceau Niveau & Entités">
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  ['select', 'Sélection'],
                  ['wall', 'Mur Auto-Tile'],
                  ['oneway', 'Traversante'],
                  ['erase', 'Gomme'],
                  ['decor', 'Pilier Décor'],
                  ['platform', '+ Plateforme'],
                  ['coin', '+ Pièce'],
                  ['light', '+ Lumière'],
                  ['grass', 'Herbe'],
                  ['spawn', '+ Départ'],
                  ['enemy', '+ Ennemi'],
                  ['npc', '+ Personnage'],
                  ['chest', '+ Coffre'],
                  ['door', '+ Porte'],
                  ['exit', '+ Sortie'],
                  ['trigger', '+ Zone'],
                  ['hazard', '+ Piques'],
                ] as [BrushTool, string][]
              ).map(([k, lbl]) => (
                <ProButton key={k} compact active={brush === k} onClick={() => setBrush(k)}>{lbl}</ProButton>
              ))}
            </div>
            <ProButton compact className="w-full" onClick={() => { v5.resetStarterLevel(); playerRef.current = createInitialPlayerState(useV5Store.getState().level); }}>
              <RotateCcw size={10} /> Réinitialiser le niveau
            </ProButton>
          </ProSection>

          {ent && <ProSection title={`${ENT_NAMES[ent.kind] || ent.kind} sélectionné`} rightSlot={<ProIconButton size="sm" title="Supprimer l’élément" onClick={() => { v5.updateLevel({ entities: level.entities.filter((e) => e.id !== ent.id) }); setSelEnt(null); }}><Trash2 size={10} /></ProIconButton>}>
            <TextField value={ent.name} onChange={(name) => patchEnt({ name })} />
            <BlenderSlider compact label="Largeur" value={ent.w} min={4} max={320} onChange={(w) => patchEnt({ w })} />
            <BlenderSlider compact label="Hauteur" value={ent.h} min={4} max={320} onChange={(h) => patchEnt({ h })} />
            {ent.kind === 'platform' && <><BlenderSlider compact label="Trajet horizontal" value={ent.patrolDx || 0} min={0} max={400} onChange={(patrolDx) => patchEnt({ patrolDx })} /><BlenderSlider compact label="Trajet vertical" value={ent.patrolDy || 0} min={0} max={400} onChange={(patrolDy) => patchEnt({ patrolDy })} /></>}
            {['platform', 'enemy'].includes(ent.kind) && <BlenderSlider compact label="Vitesse" value={ent.speed || 1} min={ent.kind === 'enemy' ? 10 : 0.2} max={ent.kind === 'enemy' ? 300 : 5} step={ent.kind === 'enemy' ? 5 : 0.1} onChange={(speed) => patchEnt({ speed })} />}
            {ent.kind === 'door' && <p className="text-[10px] text-[#8b8b94]">Une porte dont le nom contient « verrou » demande une clé.</p>}
            {ent.kind === 'npc' && <ProSelect compact className="w-full" value={ent.name} placeholder="Dialogue à lancer…" options={useOmegaStore.getState().dialogues.map((d) => ({ value: d.name, label: d.name }))} onChange={(name) => patchEnt({ name })} />}
          </ProSection>}
          <ProSection title="Niveaux" rightSlot={<ProIconButton size="sm" title="Nouveau niveau" onClick={() => addLevel({ ...level, tiles: level.tiles.map((_, i) => (i >= level.cols * (level.rows - 2) || i % level.cols === 0 || i % level.cols === level.cols - 1 ? 1 : 0)), decorTiles: level.decorTiles.map(() => 0), entities: level.entities.filter((e) => e.kind === 'spawn') })}><Plus size={11} /></ProIconButton>}>
            {levels.map((l) => <div key={l.id} className="flex items-center gap-1"><ProButton compact className="flex-1 justify-start" active={l.level === level} onClick={() => { setSelEnt(null); openLevel(l.id); }}>{l.name}</ProButton>{levels.length > 1 && <ProIconButton size="sm" title={`Supprimer ${l.name}`} onClick={() => removeLevel(l.id)}><Trash2 size={10} /></ProIconButton>}</div>)}
            <ProToggle compact checked={game.destructible} onChange={(destructible) => setGame({ destructible })} label="Décor 100 % destructible" />
            <ProToggle compact checked={game.follow} onChange={(follow) => setGame({ follow })} label="La caméra suit le joueur" />
          </ProSection>
          <ProSection title="Contrôleur & Game Feel">
            <ProSegmented
              compact
              value={level.playtestMode}
              options={[
                { value: 'platformer', label: 'Platformer 2D' },
                { value: 'topdown', label: 'Top-Down 8-Dir' },
              ]}
              onChange={(v) => v5.updateLevel({ playtestMode: v })}
            />
            <BlenderSlider compact label="Vitesse" value={level.moveSpeed} min={60} max={500} step={10} onChange={(v) => v5.updateLevel({ moveSpeed: v })} />
            {level.playtestMode === 'platformer' && (
              <>
                <BlenderSlider compact label="Gravité" value={level.gravity} min={300} max={2400} step={40} onChange={(v) => v5.updateLevel({ gravity: v })} />
                <BlenderSlider compact label="Saut" value={level.jumpForce} min={200} max={850} step={10} onChange={(v) => v5.updateLevel({ jumpForce: v })} />
                <BlenderSlider compact label="Coyote" value={level.coyoteTimeMs} min={0} max={260} step={10} unit="ms" onChange={(v) => v5.updateLevel({ coyoteTimeMs: v })} />
              </>
            )}
            <ProToggle compact checked={level.showDebugOverlay} onChange={(v) => v5.updateLevel({ showDebugOverlay: v })} label="Debug Overlay (Hitboxes/Vel)" />
          </ProSection>
        </aside>
      </div>
    </div>
  );
};
