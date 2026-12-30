import React, { useEffect, useRef, useState } from 'react';
import { Activity, Film, Pause, Play, Plus, RotateCcw, Wind } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { registerViewportCapture, useV5Store } from '../store/useV5Store';
import { bakePhysicsSimulation, stepPhysicsWorld } from '../engine/physics2d';
import { BlenderSlider, ProButton, ProSection, ProSelect } from './ui/ProControls';

export const PhysicsWorkspace: React.FC = () => {
  const s = useStudioStore();
  const v5 = useV5Store();
  const world = v5.physics;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef(world);
  const dragPinRef = useRef<{ chainId: string } | null>(null);
  const [bakeFrames, setBakeFrames] = useState(12);
  const [newChainKind, setNewChainKind] = useState<'cape' | 'scarf' | 'hair' | 'tail' | 'rope' | 'chain'>('cape');

  // Keep simulation ref synced when sliders / chains change
  useEffect(() => {
    simRef.current = {
      ...simRef.current,
      gravityY: world.gravityY,
      windX: world.windX,
      windTurbulence: world.windTurbulence,
      floorY: world.floorY,
      fields: world.fields,
      chains: world.chains.length !== simRef.current.chains.length ? structuredClone(world.chains) : simRef.current.chains,
    };
  }, [world]);

  useEffect(() => {
    const unreg = registerViewportCapture('physics', () => canvasRef.current?.toDataURL('image/png') || null);
    return unreg;
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      if (useV5Store.getState().physicsRunning) {
        simRef.current = stepPhysicsWorld(simRef.current, dt, now / 1000);
      }
      const c = canvasRef.current;
      if (c) {
        const ctx = c.getContext('2d')!;
        const w = c.width, h = c.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#141416';
        ctx.fillRect(0, 0, w, h);

        // Floor line
        const fy = h / 2 + simRef.current.floorY;
        ctx.strokeStyle = '#3a3a40';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0, fy); ctx.lineTo(w, fy); ctx.stroke();

        ctx.save();
        ctx.translate(w / 2, h / 2);

        // Draw active sprite at center behind cape/chains
        const comp = s.getCompositeFrame(s.activeFrameIndex);
        const tmp = document.createElement('canvas');
        tmp.width = comp.width; tmp.height = comp.height;
        tmp.getContext('2d')!.putImageData(comp, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.globalAlpha = 0.75;
        ctx.drawImage(tmp, -comp.width * 2, -comp.height * 2, comp.width * 4, comp.height * 4);
        ctx.globalAlpha = 1;

        // Draw Force Fields
        for (const f of simRef.current.fields) {
          if (Math.abs(f.strength) < 0.1) continue;
          ctx.strokeStyle = 'rgba(228,228,231,0.22)';
          ctx.setLineDash([4, 4]);
          ctx.beginPath(); ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
        }

        // Draw Verlet Chains (Capes, Hair, Scarves, Ropes)
        for (const ch of simRef.current.chains) {
          ctx.strokeStyle = ch.color;
          ctx.lineWidth = ch.thickness;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ch.nodes.forEach((n, i) => (i === 0 ? ctx.moveTo(n.x, n.y) : ctx.lineTo(n.x, n.y)));
          ctx.stroke();

          // Draw draggable pin anchor
          const root = ch.nodes[0];
          if (root) {
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.arc(root.x, root.y, 5, 0, Math.PI * 2); ctx.fill();
          }
        }

        // Draw Rigid Bodies
        for (const b of simRef.current.bodies) {
          ctx.fillStyle = b.color;
          ctx.strokeStyle = '#18181a';
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }

        // Draw Spring Bone indicators
        for (const sp of simRef.current.springs) {
          const rad = (sp.angle * Math.PI) / 180;
          ctx.strokeStyle = '#e4e4e7';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, -68);
          ctx.lineTo(Math.sin(rad) * 42, -68 - Math.cos(rad) * 42);
          ctx.stroke();
        }

        ctx.restore();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [s.canvasVersion, s.activeFrameIndex]);

  const handleBakeToTimeline = () => {
    const baked = bakePhysicsSimulation(simRef.current, { frames: bakeFrames, fps: 12, width: 64, height: 64 });
    s.openFramesInNewTab('Physics_Verlet_Baked', baked.frames, 12, 'animate');
    if (baked.boneKeyframes.length > 0) {
      s.updateRig({ keyframes: [...s.rig.keyframes, ...baked.boneKeyframes] });
    }
    s.addToast(`Physique bakée (${baked.frames.length} frames + ${baked.boneKeyframes.length} clés ressort)`, 'success');
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      <div className="h-[34px] bg-[#222225] border-b border-[#333338] px-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Activity size={13} className="text-[#a1a1aa]" />
          <span className="text-[11px] font-semibold text-[#e4e4e7]">Physique 2D Temps Réel (Verlet Cloth / Corps Rigides / Spring Bones)</span>
        </div>
        <div className="flex items-center gap-1.5">
          <ProButton compact active={v5.physicsRunning} onClick={() => v5.setPhysicsRunning(!v5.physicsRunning)}>
            {v5.physicsRunning ? <Pause size={10} /> : <Play size={10} />} {v5.physicsRunning ? 'Pause' : 'Simuler'}
          </ProButton>
          <ProButton compact onClick={() => { v5.resetPhysicsWorld(); simRef.current = useV5Store.getState().physics; }}>
            <RotateCcw size={10} /> Reset
          </ProButton>
          <ProButton compact variant="primary" onClick={handleBakeToTimeline}>
            <Film size={11} /> Bake Physics → Frames ({bakeFrames}f)
          </ProButton>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        <div className="flex-1 bg-[#141416] flex items-center justify-center relative p-4">
          <canvas
            ref={canvasRef}
            width={640}
            height={420}
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const wx = ((e.clientX - rect.left) / rect.width) * 640 - 320;
              const wy = ((e.clientY - rect.top) / rect.height) * 420 - 210;
              for (const ch of simRef.current.chains) {
                if (ch.nodes[0] && Math.hypot(wx - ch.nodes[0].x, wy - ch.nodes[0].y) < 18) {
                  dragPinRef.current = { chainId: ch.id };
                  e.currentTarget.setPointerCapture(e.pointerId);
                  return;
                }
              }
            }}
            onPointerMove={(e) => {
              if (!dragPinRef.current) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const wx = ((e.clientX - rect.left) / rect.width) * 640 - 320;
              const wy = ((e.clientY - rect.top) / rect.height) * 420 - 210;
              const ch = simRef.current.chains.find((x) => x.id === dragPinRef.current!.chainId);
              if (ch && ch.nodes[0]) { ch.nodes[0].x = wx; ch.nodes[0].y = wy; }
            }}
            onPointerUp={() => { dragPinRef.current = null; }}
            className="max-w-full max-h-full border border-[#333338] cursor-grab"
          />
          <div className="absolute top-3 left-3 px-2 py-0.5 rounded-[2px] bg-[#18181a]/90 border border-[#333338] text-[10px] text-[#a1a1aa]">
            Glissez les points blancs (ancres Verlet) pour agiter la cape / écharpe en direct
          </div>
        </div>

        <aside className="w-[274px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          <ProSection title="Environnement & Vent" rightSlot={<Wind size={11} className="text-[#71717a]" />}>
            <BlenderSlider compact label="Gravité" value={world.gravityY} min={-400} max={1600} step={20} onChange={(v) => v5.updatePhysicsSettings({ gravityY: v })} />
            <BlenderSlider compact label="Vent X" value={world.windX} min={-450} max={450} step={10} onChange={(v) => v5.updatePhysicsSettings({ windX: v })} />
            <BlenderSlider compact label="Turbul." value={world.windTurbulence} min={0} max={250} step={5} onChange={(v) => v5.updatePhysicsSettings({ windTurbulence: v })} />
            <BlenderSlider compact label="Sol Y" value={world.floorY} min={40} max={200} step={5} onChange={(v) => v5.updatePhysicsSettings({ floorY: v })} />
          </ProSection>

          <ProSection title={`Chaînes Verlet (${world.chains.length})`}>
            <div className="flex gap-1">
              <ProSelect
                compact className="flex-1" value={newChainKind}
                options={[
                  { value: 'cape', label: 'Cape' },
                  { value: 'scarf', label: 'Écharpe' },
                  { value: 'hair', label: 'Cheveux' },
                  { value: 'tail', label: 'Queue' },
                  { value: 'rope', label: 'Corde' },
                  { value: 'chain', label: 'Chaîne Métal' },
                ]}
                onChange={(v) => setNewChainKind(v)}
              />
              <ProButton compact onClick={() => v5.addPhysicsChain(newChainKind)}><Plus size={10} /> Ajouter</ProButton>
            </div>
            <div className="space-y-1 pt-1">
              {world.chains.map((c) => (
                <div key={c.id} className="px-2 py-1 rounded-[2px] bg-[#18181a] border border-[#2e2e32] text-[10px] flex justify-between">
                  <span className="text-[#e4e4e7]">{c.name}</span>
                  <span className="font-mono text-[#71717a]">{c.nodes.length} pts</span>
                </div>
              ))}
            </div>
          </ProSection>

          <ProSection title="Baking vers Animation">
            <BlenderSlider compact label="Frames" value={bakeFrames} min={4} max={32} onChange={setBakeFrames} />
            <ProButton variant="primary" className="w-full" onClick={handleBakeToTimeline}>
              <Film size={11} /> Enregistrer en Frames 2D
            </ProButton>
          </ProSection>
        </aside>
      </div>
    </div>
  );
};
