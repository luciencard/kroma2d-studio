import { RigTools } from './pro/RigTools';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bone,
  Clapperboard,
  Diamond,
  Film,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { celKey, useStudioStore } from '../store/useStudioStore';
import { evaluateCubicBezier, evaluateRigAtTime, renderRigToCanvas } from '../engine/rigEngine';
import { EasingType } from '../types/studio';
import {
  BlenderSlider,
  ProButton,
  ProIconButton,
  ProSection,
  ProSelect,
  ProToggle,
} from './ui/ProControls';

export const RigWorkspace: React.FC = () => {
  const s = useStudioStore();
  const rig = s.rig;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragBoneRef = useRef<{ mode: 'ik' | 'rotate'; boneId: string; startX: number; startY: number; origAngle: number } | null>(null);
  const dragHandleRef = useRef<{ kfId: string; handle: 'cp1' | 'cp2' } | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [easingPreset, setEasingPreset] = useState<EasingType | 'bezier'>('bezier');

  const evaluated = useMemo(() => evaluateRigAtTime(rig, s.rigTime), [rig, s.rigTime]);
  const selectedBone = rig.bones.find((b) => b.id === s.selectedBoneId) || rig.bones[0] || null;
  const activeBoneKfs = useMemo(
    () => (selectedBone ? rig.keyframes.filter((k) => k.boneId === selectedBone.id).sort((a, b) => a.time - b.time) : []),
    [rig.keyframes, selectedBone]
  );
  const graphKf = activeBoneKfs[0] || null;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);

    // Subtle studio grid
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x < c.width; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, c.height); ctx.stroke(); }
    for (let y = 0; y < c.height; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(c.width, y); ctx.stroke(); }

    // Crosshair center
    ctx.strokeStyle = 'rgba(228,228,231,0.12)';
    ctx.beginPath();
    ctx.moveTo(c.width / 2, 0); ctx.lineTo(c.width / 2, c.height);
    ctx.moveTo(0, c.height / 2); ctx.lineTo(c.width, c.height / 2);
    ctx.stroke();

    const frame = s.frames[s.activeFrameIndex];
    const layerGetter = (lid: string) => (frame ? s.cels[celKey(frame.id, lid)] || null : null);
    renderRigToCanvas(ctx, rig, s.rigTime, layerGetter, c.width, c.height, showOverlay, s.selectedBoneId);
  }, [rig, s.rigTime, s.selectedBoneId, s.frames, s.activeFrameIndex, s.cels, showOverlay]);

  useEffect(() => {
    if (!s.rigPlaying) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const st = useStudioStore.getState();
      const next = st.rigTime + dt;
      st.setRigTime(next > st.rig.duration ? 0 : next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [s.rigPlaying]);

  const toRigCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    const sx = c.width / Math.max(1, rect.width);
    const sy = c.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * sx - c.width / 2,
      y: (e.clientY - rect.top) * sy - c.height / 2,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = toRigCoords(e);
    // Hit test IK handles first
    for (let i = evaluated.length - 1; i >= 0; i--) {
      const b = evaluated[i];
      if (b.ikEnabled && Math.hypot(p.x - b.worldEndX, p.y - b.worldEndY) < 14) {
        s.setSelectedBoneId(b.id);
        dragBoneRef.current = { mode: 'ik', boneId: b.id, startX: p.x, startY: p.y, origAngle: b.angle };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
    // Hit test bone pivots/segments
    for (let i = evaluated.length - 1; i >= 0; i--) {
      const b = evaluated[i];
      const mx = (b.worldStartX + b.worldEndX) / 2;
      const my = (b.worldStartY + b.worldEndY) / 2;
      if (Math.hypot(p.x - b.worldStartX, p.y - b.worldStartY) < 14 || Math.hypot(p.x - mx, p.y - my) < 18) {
        s.setSelectedBoneId(b.id);
        dragBoneRef.current = { mode: 'rotate', boneId: b.id, startX: p.x, startY: p.y, origAngle: b.angle };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragBoneRef.current;
    if (!drag) return;
    const p = toRigCoords(e);
    if (drag.mode === 'ik') {
      s.setBoneIkTarget(drag.boneId, p.x, p.y);
    } else {
      const deltaAngle = (p.x - drag.startX) * 0.8;
      const b = rig.bones.find((x) => x.id === drag.boneId);
      if (b) {
        const clamped = Math.max(b.minAngle, Math.min(b.maxAngle, drag.origAngle + deltaAngle));
        s.updateBone(drag.boneId, { angle: Math.round(clamped) });
      }
    }
  };

  const sendRigToScene = () => {
    s.addSceneTrack({
      name: `Rig — ${s.projectName}`,
      kind: 'rig',
      visible: true,
      locked: false,
      zDepth: 0,
      x: 0,
      y: 0,
      scaleX: 2.5,
      scaleY: 2.5,
      rotation: 0,
      opacity: 1,
      flipX: false,
      flipY: false,
      animSpeed: 1,
      pixelated: true,
      keyframes: [],
    });
    s.setWorkspace('scene');
    s.addToast('Rig 2D ajouté dans Cinéma & Vidéo', 'success');
  };

  // Build SVG path for Graph Editor curve
  const graphPath = useMemo(() => {
    if (!graphKf) return 'M 0 100 L 100 0';
    const pts: string[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const yVal = graphKf.easing === 'bezier'
        ? evaluateCubicBezier(t, graphKf.cp1x, graphKf.cp1y, graphKf.cp2x, graphKf.cp2y)
        : graphKf.easing === 'easeIn' ? t * t
        : graphKf.easing === 'easeOut' ? 1 - (1 - t) * (1 - t)
        : graphKf.easing === 'easeInOut' ? (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)
        : graphKf.easing === 'step' ? 0 : t;
      pts.push(`${i === 0 ? 'M' : 'L'} ${(t * 100).toFixed(1)} ${((1 - yVal) * 100).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [graphKf]);

  const handleGraphMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragHandleRef.current;
    if (!d) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0.01, Math.min(0.99, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 1.2 - 0.1));
    const ny = Math.max(-0.2, Math.min(1.2, 1.15 - ((e.clientY - rect.top) / Math.max(1, rect.height)) * 1.3));
    if (d.handle === 'cp1') s.updateBoneKeyframe(d.kfId, { easing: 'bezier', cp1x: Number(nx.toFixed(2)), cp1y: Number(ny.toFixed(2)) });
    else s.updateBoneKeyframe(d.kfId, { easing: 'bezier', cp2x: Number(nx.toFixed(2)), cp2y: Number(ny.toFixed(2)) });
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      {/* Toolbar */}
      <div className="h-[32px] bg-[#222225] border-b border-[#333338] px-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Bone size={13} className="text-[#a1a1aa]" />
          <span className="text-[11px] font-semibold text-[#e4e4e7]">Rigging 2D & Squelette (Bones + IK)</span>
          <ProToggle compact checked={showOverlay} onChange={setShowOverlay} label="Afficher Os" />
          <ProButton compact onClick={() => s.addBone({ name: `Os ${rig.bones.length + 1}`, parentId: s.selectedBoneId, length: 32, angle: 15 })}>
            <Plus size={11} /> Ajouter Os
          </ProButton>
        </div>
        <div className="flex items-center gap-1.5">
          <ProButton compact onClick={() => s.bakeRigToFrames(8)}><Film size={11} /> Baker → Frames</ProButton>
          <ProButton compact variant="primary" onClick={sendRigToScene}><Clapperboard size={11} /> Envoyer en Scène</ProButton>
        </div>
      </div>

      {/* Main Viewport + Inspector */}
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 bg-[#141416] flex items-center justify-center relative p-4 overflow-hidden">
          <canvas
            ref={canvasRef}
            width={640}
            height={420}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={() => { dragBoneRef.current = null; }}
            className="max-w-full max-h-full border border-[#333338] bg-[#18181a] cursor-crosshair"
          />
          <div className="absolute top-2 left-2.5 px-2 py-0.5 rounded-[2px] bg-[#18181a]/90 border border-[#333338] text-[10px] font-mono text-[#a1a1aa]">
            Glisser articulation = Rotation · Glisser losange = Cible IK
          </div>
        </div>

        <aside className="w-[274px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          <ProSection title={`Hiérarchie (${rig.bones.length} os)`}>
            <div className="space-y-0.5 max-h-40 overflow-y-auto">
              {rig.bones.map((b) => {
                const active = b.id === s.selectedBoneId;
                return (
                  <div
                    key={b.id}
                    onClick={() => s.setSelectedBoneId(b.id)}
                    className={`h-[24px] px-2 rounded-[2px] flex items-center justify-between text-[11px] cursor-pointer ${
                      active ? 'bg-[#3a3a40] text-white font-medium' : 'text-[#a1a1aa] hover:bg-[#2a2a2e]'
                    }`}
                  >
                    <span className="truncate flex items-center gap-1.5">
                      <span className="text-[9px] text-[#71717a]">{b.parentId ? '└' : '●'}</span>
                      {b.name}
                      {b.ikEnabled && <span className="text-[8px] font-mono px-1 rounded-[2px] bg-[#18181a] border border-[#4a4a52]">IK</span>}
                    </span>
                    <ProIconButton size="sm" onClick={(e) => { e.stopPropagation(); s.deleteBone(b.id); }} className="hover:text-[#f87171]">
                      <Trash2 size={10} />
                    </ProIconButton>
                  </div>
                );
              })}
            </div>
          </ProSection>

          {selectedBone && (
            <ProSection title={`Propriétés — ${selectedBone.name}`}>
              <input
                value={selectedBone.name}
                onChange={(e) => s.updateBone(selectedBone.id, { name: e.target.value })}
                className="w-full h-[22px] px-2 rounded-[3px] bg-[#151517] border border-[#333338] text-[11px] outline-none"
              />
              <BlenderSlider compact label="Angle" value={Math.round(selectedBone.angle)} min={-180} max={180} unit="°" onChange={(v) => s.updateBone(selectedBone.id, { angle: v })} />
              <BlenderSlider compact label="Long." value={Math.round(selectedBone.length)} min={8} max={160} unit="px" onChange={(v) => s.updateBone(selectedBone.id, { length: v })} />
              <div className="grid grid-cols-2 gap-1">
                <BlenderSlider compact label="Min" value={selectedBone.minAngle} min={-180} max={0} unit="°" onChange={(v) => s.updateBone(selectedBone.id, { minAngle: v })} />
                <BlenderSlider compact label="Max" value={selectedBone.maxAngle} min={0} max={180} unit="°" onChange={(v) => s.updateBone(selectedBone.id, { maxAngle: v })} />
              </div>
              <ProToggle compact checked={selectedBone.ikEnabled} onChange={(v) => s.updateBone(selectedBone.id, { ikEnabled: v })} label="Activer Cinématique Inverse (IK)" />

              <div className="space-y-1 pt-1">
                <div className="text-[10px] text-[#71717a]">Calque attaché</div>
                <ProSelect
                  compact
                  value={selectedBone.attachedLayerId || ''}
                  options={[
                    { value: '', label: 'Aucun calque' },
                    ...s.layers.filter((l) => !l.isGroup).map((l) => ({ value: l.id, label: l.name })),
                  ]}
                  onChange={(v) => s.updateBone(selectedBone.id, { attachedLayerId: v || null })}
                />
              </div>

              <div className="flex items-center gap-1.5 pt-1">
                <ProSelect
                  compact
                  className="flex-1"
                  value={easingPreset}
                  options={[
                    { value: 'bezier', label: 'Bézier (Graph)' },
                    { value: 'easeInOut', label: 'Ease I/O' },
                    { value: 'easeIn', label: 'Ease In' },
                    { value: 'easeOut', label: 'Ease Out' },
                    { value: 'bounce', label: 'Bounce' },
                    { value: 'step', label: 'Step' },
                    { value: 'linear', label: 'Linear' },
                  ]}
                  onChange={(v) => setEasingPreset(v)}
                />
                <ProButton compact variant="primary" onClick={() => s.addBoneKeyframe(selectedBone.id, selectedBone.angle, s.rigTime, easingPreset)}>
                  <Diamond size={10} /> Clé
                </ProButton>
              </div>
            </ProSection>
          )}
          <RigTools />
        </aside>
      </div>

      {/* Bottom Rig Timeline + Interactive Cubic Bézier Graph Editor */}
      <div className="h-[172px] bg-[#1e1e21] border-t border-[#333338] flex shrink-0">
        {/* Bone Keyframe Lanes */}
        <div className="flex-1 flex flex-col min-w-0 border-r border-[#333338]">
          <div className="h-[26px] px-2.5 bg-[#222225] border-b border-[#333338] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <ProButton compact variant={s.rigPlaying ? 'primary' : 'default'} onClick={() => s.setRigPlaying(!s.rigPlaying)}>
                {s.rigPlaying ? <Pause size={10} /> : <Play size={10} />}
                {s.rigPlaying ? 'Pause' : 'Lire Rig'}
              </ProButton>
              <span className="text-[10px] font-mono text-[#a1a1aa]">{s.rigTime.toFixed(2)}s / {rig.duration}s</span>
            </div>
            <div className="w-48">
              <BlenderSlider compact label="T" value={Number(s.rigTime.toFixed(2))} min={0} max={rig.duration} step={0.02} unit="s" onChange={(v) => s.setRigTime(v)} />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#2a2a2e]">
            {rig.bones.map((b) => {
              const kfs = rig.keyframes.filter((k) => k.boneId === b.id);
              return (
                <div
                  key={b.id}
                  onClick={() => s.setSelectedBoneId(b.id)}
                  className={`h-[24px] flex items-center cursor-pointer ${b.id === s.selectedBoneId ? 'bg-[#303036]' : 'hover:bg-[#252529]'}`}
                >
                  <div className="w-32 px-2 text-[10px] truncate border-r border-[#333338] text-[#d4d4d8]">{b.name}</div>
                  <div className="flex-1 h-full relative bg-[#18181a] mx-2">
                    <div className="absolute top-0 bottom-0 w-px bg-[#e4e4e7]/80 pointer-events-none" style={{ left: `${(s.rigTime / Math.max(0.1, rig.duration)) * 100}%` }} />
                    {kfs.map((kf) => (
                      <button
                        key={kf.id}
                        type="button"
                        onClick={(e) => { e.stopPropagation(); s.setRigTime(kf.time); }}
                        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); s.deleteBoneKeyframe(kf.id); }}
                        title={`${kf.angle}° @ ${kf.time}s (${kf.easing}) — Clic D: suppr`}
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 text-[#e4e4e7] hover:scale-125 cursor-pointer"
                        style={{ left: `${(kf.time / Math.max(0.1, rig.duration)) * 100}%` }}
                      >
                        <Diamond size={10} fill="#e4e4e7" />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Interactive Graph Editor (Cubic Bézier) */}
        <div className="w-[240px] flex flex-col bg-[#1b1b1e] shrink-0">
          <div className="h-[26px] px-2 bg-[#222225] border-b border-[#333338] flex items-center justify-between text-[10px] text-[#d4d4d8] font-semibold">
            <span>Graph Editor (Bézier)</span>
            <span className="font-mono text-[9px] text-[#71717a]">{graphKf ? graphKf.easing : '—'}</span>
          </div>
          <div className="flex-1 min-h-0 p-2 flex items-center justify-center">
            <svg
              viewBox="-10 -15 120 130"
              onPointerMove={handleGraphMove}
              onPointerUp={() => { dragHandleRef.current = null; }}
              className="h-full aspect-[12/13] bg-[#141416] border border-[#333338] rounded-[2px] select-none"
            >
              <line x1="0" y1="100" x2="100" y2="100" stroke="#2e2e32" strokeWidth="1" />
              <line x1="0" y1="50" x2="100" y2="50" stroke="#2e2e32" strokeWidth="0.6" strokeDasharray="2 2" />
              <line x1="0" y1="0" x2="100" y2="0" stroke="#2e2e32" strokeWidth="1" />
              <line x1="0" y1="100" x2="100" y2="0" stroke="#2e2e32" strokeWidth="0.7" />
              <path d={graphPath} fill="none" stroke="#e4e4e7" strokeWidth="2" />
              {graphKf && (
                <>
                  <line x1="0" y1="100" x2={graphKf.cp1x * 100} y2={(1 - graphKf.cp1y) * 100} stroke="#71717a" strokeWidth="1" strokeDasharray="2 2" />
                  <line x1="100" y1="0" x2={graphKf.cp2x * 100} y2={(1 - graphKf.cp2y) * 100} stroke="#71717a" strokeWidth="1" strokeDasharray="2 2" />
                  <circle
                    cx={graphKf.cp1x * 100}
                    cy={(1 - graphKf.cp1y) * 100}
                    r="4.5"
                    fill="#e4e4e7"
                    className="cursor-grab"
                    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); dragHandleRef.current = { kfId: graphKf.id, handle: 'cp1' }; }}
                  />
                  <circle
                    cx={graphKf.cp2x * 100}
                    cy={(1 - graphKf.cp2y) * 100}
                    r="4.5"
                    fill="#a1a1aa"
                    stroke="#18181a"
                    strokeWidth="1"
                    className="cursor-grab"
                    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); dragHandleRef.current = { kfId: graphKf.id, handle: 'cp2' }; }}
                  />
                </>
              )}
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
};
