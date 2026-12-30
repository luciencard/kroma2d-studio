import React, { useEffect, useRef } from 'react';
import { AudioWaveform, Clapperboard, Download, Play, Plus, Shuffle, Trash2, Volume2 } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { useV5Store } from '../store/useV5Store';
import {
  SFX_PRESETS,
  mutateSfxPatch,
  playSfxPatchLive,
  synthesizeSfxSamples,
  synthesizeSfxToWav,
} from '../engine/sfxLab';
import { extractPeaksFromSamples } from '../engine/audioEngine';
import { saveBytesSmart } from '../engine/exportEngine';
import { SfxPresetId, SfxWaveform } from '../types/v5';
import {
  BlenderSlider,
  ProButton,
  ProIconButton,
  ProSection,
  ProSelect,
} from './ui/ProControls';

export const SfxLabWorkspace: React.FC = () => {
  const s = useStudioStore();
  const v5 = useV5Store();
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);
  const active = v5.sfxPatches.find((p) => p.id === v5.activeSfxId) || v5.sfxPatches[0] || null;

  useEffect(() => {
    const c = waveCanvasRef.current;
    if (!c || !active) return;
    const ctx = c.getContext('2d')!;
    const samples = synthesizeSfxSamples(active, 22050);
    const peaks = extractPeaksFromSamples(samples, 220);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#141416';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#2e2e32';
    ctx.beginPath(); ctx.moveTo(0, c.height / 2); ctx.lineTo(c.width, c.height / 2); ctx.stroke();
    ctx.fillStyle = '#e4e4e7';
    const bw = c.width / peaks.length;
    peaks.forEach((p, i) => {
      const h = Math.max(2, p * (c.height - 16));
      ctx.fillRect(i * bw, (c.height - h) / 2, Math.max(1, bw - 1), h);
    });
  }, [active]);

  const handleExportWav = async () => {
    if (!active) return;
    const wav = synthesizeSfxToWav(active, 22050);
    const safe = active.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'sfx';
    const res = await saveBytesSmart(wav, `${safe}.wav`, [{ name: 'WAV Audio', extensions: ['wav'] }], 'audio/wav');
    if (res.saved) s.addToast(`WAV "${safe}.wav" exporté`, 'success', res.filePath);
  };

  const handleSendToCinema = () => {
    if (!active) return;
    const wav = synthesizeSfxToWav(active, 22050);
    let bin = '';
    for (let i = 0; i < wav.length; i++) bin += String.fromCharCode(wav[i]);
    const dataUrl = `data:audio/wav;base64,${btoa(bin)}`;
    const samples = synthesizeSfxSamples(active, 22050);
    s.addAudioTrack({
      name: `${active.name}.wav`,
      category: 'sfx',
      dataUrl,
      durationSec: active.durationSec,
      startSec: Number(s.sceneTime.toFixed(2)),
      trimStartSec: 0,
      trimEndSec: active.durationSec,
      volume: 1,
      fadeInSec: 0,
      fadeOutSec: 0.02,
      muted: false,
      waveformPeaks: extractPeaksFromSamples(samples, 120),
    });
    s.setWorkspace('scene');
    s.addToast(`SFX "${active.name}" ajouté à la timeline Cinéma`, 'success');
  };

  return (
    <div className="flex flex-1 min-h-0 bg-[#18181a]">
      {/* Left Preset & Library Sidebar */}
      <aside className="w-[240px] bg-[#1e1e21] border-r border-[#333338] flex flex-col shrink-0">
        <div className="h-[32px] px-2.5 bg-[#222225] border-b border-[#333338] flex items-center justify-between text-[11px] font-semibold text-[#e4e4e7]">
          <span className="flex items-center gap-1.5"><Volume2 size={12} /> Banque SFX ({v5.sfxPatches.length})</span>
        </div>

        <div className="p-2 border-b border-[#333338]">
          <div className="text-[9px] uppercase tracking-wider text-[#71717a] mb-1.5 font-semibold">Nouveau depuis Preset</div>
          <div className="grid grid-cols-2 gap-1">
            {(Object.keys(SFX_PRESETS) as SfxPresetId[]).map((pid) => (
              <ProButton
                key={pid}
                compact
                onClick={() => {
                  const p = v5.addSfxFromPreset(pid);
                  playSfxPatchLive(p);
                }}
              >
                <Plus size={9} /> {SFX_PRESETS[pid].name.split(' ')[0]}
              </ProButton>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          {v5.sfxPatches.map((p) => (
            <div
              key={p.id}
              onClick={() => { v5.setActiveSfxId(p.id); playSfxPatchLive(p); }}
              className={`h-[26px] px-2 rounded-[2px] flex items-center justify-between text-[11px] cursor-pointer ${
                active?.id === p.id ? 'bg-[#3a3a40] text-white font-medium' : 'text-[#a1a1aa] hover:bg-[#2a2a2e]'
              }`}
            >
              <span className="truncate">{p.name}</span>
              <div className="flex items-center gap-0.5 shrink-0">
                <ProIconButton size="sm" onClick={(e) => { e.stopPropagation(); playSfxPatchLive(p); }}><Play size={9} /></ProIconButton>
                <ProIconButton size="sm" onClick={(e) => { e.stopPropagation(); v5.deleteSfxPatch(p.id); }}><Trash2 size={9} /></ProIconButton>
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* Center Synth Controls & Waveform */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto p-4 space-y-3">
        {active && (
          <>
            <div className="bg-[#222225] border border-[#333338] rounded-[3px] p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AudioWaveform size={14} className="text-[#a1a1aa]" />
                <input
                  value={active.name}
                  onChange={(e) => v5.updateSfxPatch(active.id, { name: e.target.value })}
                  className="bg-[#151517] border border-[#333338] rounded-[2px] px-2 h-[24px] text-[12px] text-[#e4e4e7] outline-none w-56"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <ProButton compact variant="primary" onClick={() => playSfxPatchLive(active)}><Play size={11} /> Écouter</ProButton>
                <ProButton compact onClick={() => { const vars = mutateSfxPatch(active, 5); v5.addSfxPatches(vars); playSfxPatchLive(vars[0]); s.addToast('5 variations générées', 'success'); }}>
                  <Shuffle size={11} /> Mutate ×5
                </ProButton>
                <ProButton compact onClick={handleSendToCinema}><Clapperboard size={11} /> → Cinéma</ProButton>
                <ProButton compact onClick={handleExportWav}><Download size={11} /> WAV</ProButton>
              </div>
            </div>

            <div className="rounded-[3px] border border-[#333338] overflow-hidden">
              <canvas ref={waveCanvasRef} width={720} height={140} className="w-full h-[140px] block" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="bg-[#1e1e21] border border-[#333338] rounded-[3px] overflow-hidden">
                <ProSection title="Oscillateur & Pitch">
                  <ProSelect
                    compact value={active.waveform}
                    options={[
                      { value: 'sine', label: 'Sine (Pur)' },
                      { value: 'square', label: 'Square (8-Bit)' },
                      { value: 'sawtooth', label: 'Sawtooth (Agressif)' },
                      { value: 'triangle', label: 'Triangle (Doux)' },
                      { value: 'white', label: 'Bruit Blanc' },
                      { value: 'pink', label: 'Bruit Rose' },
                    ]}
                    onChange={(v) => v5.updateSfxPatch(active.id, { waveform: v as SfxWaveform })}
                  />
                  <BlenderSlider compact label="Fréq. Déb" value={active.frequency} min={40} max={2400} step={10} unit="Hz" onChange={(v) => v5.updateSfxPatch(active.id, { frequency: v })} />
                  <BlenderSlider compact label="Fréq. Fin" value={active.freqEnd} min={20} max={2400} step={10} unit="Hz" onChange={(v) => v5.updateSfxPatch(active.id, { freqEnd: v })} />
                  <BlenderSlider compact label="Mix Bruit" value={Number(active.noiseMix.toFixed(2))} min={0} max={1} step={0.02} onChange={(v) => v5.updateSfxPatch(active.id, { noiseMix: v })} />
                  <BlenderSlider compact label="Durée" value={Number(active.durationSec.toFixed(2))} min={0.04} max={2.5} step={0.02} unit="s" onChange={(v) => v5.updateSfxPatch(active.id, { durationSec: v })} />
                </ProSection>
              </div>

              <div className="bg-[#1e1e21] border border-[#333338] rounded-[3px] overflow-hidden">
                <ProSection title="Enveloppe ADSR, Filtre & FX">
                  <div className="grid grid-cols-2 gap-1.5">
                    <BlenderSlider compact label="Attack" value={Number(active.attackSec.toFixed(3))} min={0.001} max={0.4} step={0.005} unit="s" onChange={(v) => v5.updateSfxPatch(active.id, { attackSec: v })} />
                    <BlenderSlider compact label="Decay" value={Number(active.decaySec.toFixed(2))} min={0.01} max={0.8} step={0.01} unit="s" onChange={(v) => v5.updateSfxPatch(active.id, { decaySec: v })} />
                    <BlenderSlider compact label="Sustain" value={Number(active.sustainLevel.toFixed(2))} min={0} max={1} step={0.02} onChange={(v) => v5.updateSfxPatch(active.id, { sustainLevel: v })} />
                    <BlenderSlider compact label="Release" value={Number(active.releaseSec.toFixed(2))} min={0.01} max={0.8} step={0.01} unit="s" onChange={(v) => v5.updateSfxPatch(active.id, { releaseSec: v })} />
                  </div>
                  <ProSelect
                    compact value={active.filterType}
                    options={[{ value: 'none', label: 'Filtre : Aucun' }, { value: 'lowpass', label: 'Passe-Bas (LPF)' }, { value: 'highpass', label: 'Passe-Haut (HPF)' }]}
                    onChange={(v) => v5.updateSfxPatch(active.id, { filterType: v })}
                  />
                  <BlenderSlider compact label="Cutoff" value={active.filterCutoff} min={120} max={12000} step={40} unit="Hz" onChange={(v) => v5.updateSfxPatch(active.id, { filterCutoff: v })} />
                  <div className="grid grid-cols-2 gap-1.5">
                    <BlenderSlider compact label="Bitcrush" value={active.bitcrushBits} min={2} max={16} unit="bit" onChange={(v) => v5.updateSfxPatch(active.id, { bitcrushBits: v })} />
                    <BlenderSlider compact label="Reverb" value={Number(active.reverbMix.toFixed(2))} min={0} max={0.8} step={0.02} onChange={(v) => v5.updateSfxPatch(active.id, { reverbMix: v })} />
                  </div>
                </ProSection>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Right Frame Sound Markers Panel */}
      <aside className="w-[264px] bg-[#1e1e21] border-l border-[#333338] flex flex-col shrink-0">
        <div className="h-[32px] px-2.5 bg-[#222225] border-b border-[#333338] flex items-center justify-between text-[11px] font-semibold text-[#e4e4e7]">
          <span>Événements Audio (Frames)</span>
        </div>
        <div className="p-2.5 space-y-2 border-b border-[#333338]">
          <div className="text-[10px] text-[#a1a1aa]">
            Attacher <strong className="text-[#e4e4e7]">{active?.name || '—'}</strong> sur la frame active (#{s.activeFrameIndex + 1}) :
          </div>
          <ProButton
            compact variant="primary" className="w-full" disabled={!active}
            onClick={() => {
              if (!active) return;
              v5.addSoundMarker(s.activeFrameIndex, active.id, active.volume);
              s.addToast(`Son attaché sur Frame #${s.activeFrameIndex + 1}`, 'success');
            }}
          >
            <Plus size={10} /> Attacher à Frame #{s.activeFrameIndex + 1}
          </ProButton>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {v5.soundMarkers.map((m) => (
            <div key={m.id} className="px-2 py-1.5 rounded-[2px] bg-[#18181a] border border-[#2e2e32] flex items-center justify-between text-[10px]">
              <div className="min-w-0">
                <div className="font-mono text-[#e4e4e7]">Frame #{m.frameIndex + 1}</div>
                <div className="text-[#a1a1aa] truncate">{m.sfxName}</div>
              </div>
              <div className="flex items-center gap-0.5">
                <ProIconButton size="sm" onClick={() => { const p = v5.sfxPatches.find((x) => x.id === m.sfxId); if (p) playSfxPatchLive(p, m.volume); }}><Play size={9} /></ProIconButton>
                <ProIconButton size="sm" onClick={() => v5.deleteSoundMarker(m.id)}><Trash2 size={9} /></ProIconButton>
              </div>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
};
