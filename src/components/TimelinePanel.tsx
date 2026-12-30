import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { celKey, useStudioStore } from '../store/useStudioStore';
import { useV5Store } from '../store/useV5Store';
import { playSfxPatchLive } from '../engine/sfxLab';
import { AutoAnimKind, generateAutoAnimation } from '../engine/animGenerators';
import { aiInterpolate } from '../engine/v6/ai';
import { getOpaqueBounds } from '../engine/pixelOps';
import { BlenderSlider, ProButton, ProIconButton, ProSelect, ProToggle } from './ui/ProControls';

export const TimelinePanel: React.FC<{ height?: number }> = ({ height = 176 }) => {
  const s = useStudioStore();
  const [rifeBusy, setRifeBusy] = useState('');
  const smooth = async (fps: number) => {
    if (rifeBusy || !fps) return;
    setRifeBusy('Calcul…');
    try {
      const out = await aiInterpolate(s.getAllCompositeFrames(), s.fps, fps, false, (p) => setRifeBusy(`${Math.round(p * 100)} %`));
      s.openFramesInNewTab(`${s.projectName}_${fps}fps`, out, fps, 'animate');
      s.addToast(`Animation fluidifiée : ${out.length} images à ${fps} FPS`, 'success');
    } catch (e: any) { s.addToast(`Interpolation : ${e.message}`, 'error'); } finally { setRifeBusy(''); }
  };
  const [showAutoMenu, setShowAutoMenu] = useState(false);
  const [showOnionMenu, setShowOnionMenu] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [newTagName, setNewTagName] = useState('Idle');
  const [autoFrames, setAutoFrames] = useState(6);
  const [autoIntensity, setAutoIntensity] = useState(1.0);
  const pingDirRef = useRef(1);

  const activeTag = s.tags.find((t) => t.id === s.activeTagId) || null;

  useEffect(() => {
    if (!s.isPlaying || s.frames.length <= 1) return;
    const f = s.frames[s.activeFrameIndex];
    const ms = Math.max(25, f?.durationMs || Math.round(1000 / Math.max(1, s.fps)));
    const timer = window.setTimeout(() => {
      const st = useStudioStore.getState();
      const tag = st.tags.find((t) => t.id === st.activeTagId);
      const minIdx = tag ? Math.max(0, tag.from) : 0;
      const maxIdx = tag ? Math.min(st.frames.length - 1, tag.to) : st.frames.length - 1;
      if (maxIdx <= minIdx) return;

      let next = st.activeFrameIndex;
      if (st.playbackMode === 'forward') {
        next = next >= maxIdx ? minIdx : next + 1;
      } else if (st.playbackMode === 'reverse') {
        next = next <= minIdx ? maxIdx : next - 1;
      } else {
        next += pingDirRef.current;
        if (next >= maxIdx) {
          next = maxIdx;
          pingDirRef.current = -1;
        } else if (next <= minIdx) {
          next = minIdx;
          pingDirRef.current = 1;
        }
      }
      st.setActiveFrameIndex(next);
      // v5.0 Frame Sound Markers playback during timeline preview
      const v5St = useV5Store.getState();
      const markers = v5St.soundMarkers.filter((m) => m.frameIndex === next);
      for (const mk of markers) {
        const patch = v5St.sfxPatches.find((p) => p.id === mk.sfxId);
        if (patch) playSfxPatchLive(patch, mk.volume);
      }
    }, ms);
    return () => window.clearTimeout(timer);
  }, [s.isPlaying, s.activeFrameIndex, s.fps, s.frames, s.playbackMode, s.activeTagId, s.tags]);

  const handleAutoAnim = (kind: AutoAnimKind, label: string) => {
    setShowAutoMenu(false);
    const comp = s.getCompositeFrame(s.activeFrameIndex);
    const generated = generateAutoAnimation(comp, kind, { framesCount: autoFrames, intensity: autoIntensity, glowHex: '#e4e4e7', flashHex: '#ffffff' });
    s.replaceFramesWithSequence(generated, label);
    s.addToast(`Animation "${label}" générée (${generated.length} frames)`, 'success');
  };

  const drawableLayers = [...s.layers].reverse().filter((l) => !l.isGroup);
  const currentFrame = s.frames[s.activeFrameIndex];

  return (
    <div
      className="bg-[#1e1e21] border-t border-[#333338] flex flex-col shrink-0 select-none"
      style={{ height }}
    >
      {/* Controls bar */}
      <div className="h-[28px] px-2 border-b border-[#333338] bg-[#222225] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <ProIconButton size="sm" onClick={() => s.setActiveFrameIndex(activeTag ? activeTag.from : 0)} title="Début">
            <SkipBack size={11} />
          </ProIconButton>
          <ProButton
            compact
            variant={s.isPlaying ? 'primary' : 'default'}
            onClick={() => s.setIsPlaying(!s.isPlaying)}
          >
            {s.isPlaying ? <Pause size={10} /> : <Play size={10} />}
            {s.isPlaying ? 'Pause' : 'Lire'}
          </ProButton>
          <ProIconButton size="sm" onClick={() => s.setActiveFrameIndex(activeTag ? activeTag.to : s.frames.length - 1)} title="Fin">
            <SkipForward size={11} />
          </ProIconButton>

          <div className="h-3.5 w-px bg-[#333338] mx-0.5" />

          <div className="w-20">
            <BlenderSlider compact label="FPS" value={s.fps} min={1} max={60} onChange={s.setFps} />
          </div>

          {currentFrame && (
            <div className="w-24">
              <BlenderSlider
                compact
                label="Dur."
                value={currentFrame.durationMs}
                min={20}
                max={2000}
                step={10}
                unit="ms"
                onChange={(v) => s.setFrameDuration(s.activeFrameIndex, v)}
              />
            </div>
          )}

          <ProSelect
            compact
            className="w-24"
            value={s.playbackMode}
            options={[
              { value: 'forward', label: '→ Boucle' },
              { value: 'reverse', label: '← Inverse' },
              { value: 'pingpong', label: '⇄ Ping-Pong' },
            ]}
            onChange={(v) => s.setPlaybackMode(v)}
          />

          {/* Onion Skin Popover */}
          <div className="relative">
            <ProButton
              compact
              active={s.onionSkin.enabled}
              onClick={() => setShowOnionMenu((v) => !v)}
              title="Onion Skinning"
            >
              <Layers size={10} /> Onion
            </ProButton>
            {showOnionMenu && (
              <div className="absolute left-0 bottom-[26px] w-52 bg-[#222225] border border-[#424249] rounded-[3px] shadow-2xl p-2 space-y-2 z-50">
                <div className="flex items-center justify-between">
                  <ProToggle
                    compact
                    checked={s.onionSkin.enabled}
                    onChange={(v) => s.setOnionSkin({ enabled: v })}
                    label="Activer Onion Skin"
                  />
                  <button type="button" onClick={() => setShowOnionMenu(false)} className="text-[#71717a] hover:text-white cursor-pointer">
                    <X size={11} />
                  </button>
                </div>
                <BlenderSlider
                  compact
                  label="Opacité"
                  value={Math.round(s.onionSkin.opacity * 100)}
                  min={5}
                  max={90}
                  unit="%"
                  onChange={(v) => s.setOnionSkin({ opacity: v / 100 })}
                />
                <BlenderSlider
                  compact
                  label="Avant"
                  value={s.onionSkin.prevFrames}
                  min={0}
                  max={5}
                  onChange={(v) => s.setOnionSkin({ prevFrames: v })}
                />
                <BlenderSlider
                  compact
                  label="Après"
                  value={s.onionSkin.nextFrames}
                  min={0}
                  max={5}
                  onChange={(v) => s.setOnionSkin({ nextFrames: v })}
                />
              </div>
            )}
          </div>
        </div>

        {/* Right Timeline Actions */}
        <div className="flex items-center gap-1 relative">
          {addingTag ? (
            <div className="flex items-center gap-1">
              <input
                autoFocus
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newTagName.trim()) {
                    s.addTag({
                      name: newTagName.trim(),
                      from: s.activeFrameIndex,
                      to: Math.min(s.frames.length - 1, s.activeFrameIndex + 1),
                      color: '#71717a',
                      direction: 'forward',
                    });
                    setAddingTag(false);
                  } else if (e.key === 'Escape') {
                    setAddingTag(false);
                  }
                }}
                placeholder="Idle / Run..."
                className="w-24 h-[20px] px-1.5 bg-[#151517] border border-[#52525b] rounded-[2px] text-[10px] outline-none"
              />
              <ProButton compact onClick={() => setAddingTag(false)}>OK</ProButton>
            </div>
          ) : (
            <ProButton compact onClick={() => { setNewTagName('Idle'); setAddingTag(true); }}>
              <Tag size={10} /> + Tag
            </ProButton>
          )}

          <div className="relative flex items-center gap-1">
            {window.kromaAPI && <ProSelect compact className="w-28" value={0} placeholder={rifeBusy || 'Fluidifier…'} options={[24, 30, 60].filter((f) => f > s.fps).map((f) => ({ value: f, label: `Vers ${f} FPS (RIFE)` }))} onChange={(f) => void smooth(f)} />}
            <ProButton compact onClick={() => setShowAutoMenu((v) => !v)}>
              <Sparkles size={10} /> Auto-Anim
            </ProButton>
            {showAutoMenu && (
              <div className="absolute right-0 bottom-[26px] w-56 bg-[#222225] border border-[#424249] rounded-[3px] shadow-2xl p-2 z-50 space-y-1.5">
                <div className="grid grid-cols-2 gap-1 pb-1 border-b border-[#333338]">
                  <BlenderSlider compact label="Fr." value={autoFrames} min={2} max={16} onChange={setAutoFrames} />
                  <BlenderSlider compact label="Int." value={autoIntensity} min={0.3} max={2} step={0.1} onChange={setAutoIntensity} />
                </div>
                {[
                  ['idleBreathe', 'Respiration Idle'],
                  ['squishStretch', 'Squish & Stretch'],
                  ['walkBob', 'Marche / Rebond'],
                  ['float', 'Lévitation'],
                  ['hitFlash', 'Flash d’impact'],
                  ['spin', 'Rotation RotSprite'],
                  ['pulseGlow', 'Aura Pulsante'],
                  ['pixelShift', 'Décalage de Pixels'],
                ].map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleAutoAnim(k as AutoAnimKind, lbl)}
                    className="w-full px-2 py-1 text-left text-[11px] rounded-[2px] text-[#d4d4d8] hover:bg-[#3a3a40] hover:text-white cursor-pointer"
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
          </div>

          <ProIconButton size="sm" onClick={() => s.addFrame(false)} title="Nouvelle frame vide">
            <Plus size={12} />
          </ProIconButton>
          <ProIconButton size="sm" onClick={() => s.duplicateFrame(s.activeFrameIndex)} title="Dupliquer frame">
            <Copy size={11} />
          </ProIconButton>
          <ProIconButton
            size="sm"
            disabled={s.frames.length <= 1}
            onClick={() => s.deleteFrame(s.activeFrameIndex)}
            title="Supprimer frame"
            className="hover:text-[#f87171]"
          >
            <Trash2 size={11} />
          </ProIconButton>
        </div>
      </div>

      {/* Aseprite-style Layer × Frame Cel Matrix */}
      <div className="flex-1 overflow-auto">
        <table className="border-collapse w-full text-[10px]">
          <thead className="sticky top-0 z-10 bg-[#222225]">
            {/* Animation Tags Bar */}
            {s.tags.length > 0 && (
              <tr>
                <th className="w-[152px] sticky left-0 bg-[#222225] border-r border-b border-[#333338] px-2 py-0.5 text-left font-normal text-[#71717a]">
                  Tags
                </th>
                <th colSpan={s.frames.length} className="border-b border-[#333338] p-0 text-left">
                  <div className="flex items-center gap-1 px-1 py-0.5">
                    {s.tags.map((tag) => {
                      const active = s.activeTagId === tag.id;
                      return (
                        <div
                          key={tag.id}
                          onClick={() => s.setActiveTagId(active ? null : tag.id)}
                          className={`inline-flex items-center gap-1 px-1.5 py-[1px] rounded-[2px] border cursor-pointer text-[9px] ${
                            active
                              ? 'bg-[#e4e4e7] text-[#18181a] border-[#e4e4e7] font-semibold'
                              : 'bg-[#2e2e32] text-[#d4d4d8] border-[#3f3f46] hover:bg-[#3a3a40]'
                          }`}
                          title={`Jouer ${tag.name} (F${tag.from + 1}→F${tag.to + 1})`}
                        >
                          <span>{tag.name}</span>
                          <span className="opacity-60 font-mono">
                            {tag.from + 1}-{tag.to + 1}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              s.deleteTag(tag.id);
                            }}
                            className="opacity-60 hover:opacity-100 cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </th>
              </tr>
            )}

            {/* Frame Numbers Row */}
            <tr>
              <th className="w-[152px] sticky left-0 bg-[#222225] border-r border-b border-[#333338] px-2 py-1 text-left font-semibold uppercase tracking-wider text-[#71717a]">
                Calque / Frame
              </th>
              {s.frames.map((f, idx) => {
                const active = idx === s.activeFrameIndex;
                return (
                  <th
                    key={f.id}
                    onClick={() => s.setActiveFrameIndex(idx)}
                    className={`w-[34px] min-w-[34px] border-r border-b border-[#333338] py-1 font-mono cursor-pointer ${
                      active
                        ? 'bg-[#3a3a40] text-[#ffffff]'
                        : 'text-[#a1a1aa] hover:bg-[#2a2a2e]'
                    }`}
                  >
                    {idx + 1}
                  </th>
                );
              })}
              <th className="border-b border-[#333338] bg-[#222225]" />
            </tr>
          </thead>

          <tbody>
            {drawableLayers.map((layer) => {
              const isActiveLayer = layer.id === s.activeLayerId;
              return (
                <tr key={layer.id} className="h-[26px]">
                  <td
                    onClick={() => s.setActiveLayerId(layer.id)}
                    className={`sticky left-0 z-10 border-r border-b border-[#333338] px-1.5 cursor-pointer ${
                      isActiveLayer ? 'bg-[#303036] text-white' : 'bg-[#202024] text-[#a1a1aa] hover:bg-[#2a2a2e]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          s.updateLayer(layer.id, { visible: !layer.visible });
                        }}
                        className="text-[#a1a1aa] hover:text-white cursor-pointer"
                      >
                        {layer.visible ? <Eye size={10} /> : <EyeOff size={10} className="opacity-35" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          s.updateLayer(layer.id, { locked: !layer.locked });
                        }}
                        className="text-[#71717a] hover:text-white cursor-pointer"
                      >
                        <Lock size={9} className={layer.locked ? 'text-[#e4e4e7]' : 'opacity-30'} />
                      </button>
                      <span className="truncate flex-1 text-[11px]">{layer.name}</span>
                    </div>
                  </td>

                  {s.frames.map((frame, fIdx) => {
                    const cel = s.cels[celKey(frame.id, layer.id)];
                    const hasContent = cel ? getOpaqueBounds(cel, 10) !== null : false;
                    const activeCell = isActiveLayer && fIdx === s.activeFrameIndex;
                    return (
                      <td
                        key={`${layer.id}-${frame.id}`}
                        onClick={() => {
                          s.setActiveLayerId(layer.id);
                          s.setActiveFrameIndex(fIdx);
                        }}
                        className={`border-r border-b border-[#333338] text-center cursor-pointer transition-colors ${
                          activeCell
                            ? 'bg-[#46464d] ring-1 ring-inset ring-[#e4e4e7]'
                            : fIdx === s.activeFrameIndex
                            ? 'bg-[#2a2a2e]'
                            : 'bg-[#1a1a1d] hover:bg-[#252529]'
                        }`}
                      >
                        <span
                          className={`inline-block w-[8px] h-[8px] rounded-full ${
                            hasContent
                              ? activeCell
                                ? 'bg-[#ffffff]'
                                : 'bg-[#a1a1aa]'
                              : 'border border-[#3f3f46]'
                          }`}
                        />
                      </td>
                    );
                  })}
                  <td className="border-b border-[#333338] bg-[#18181a]" />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
