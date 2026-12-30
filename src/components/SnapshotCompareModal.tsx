import React, { useMemo, useState } from 'react';
import { GitCompare, X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { imageDataToDataURL } from '../engine/pixelOps';
import { BlenderSlider, ProSelect } from './ui/ProControls';

export const SnapshotCompareModal: React.FC = () => {
  const s = useStudioStore();
  const [split, setSplit] = useState(50);
  const [leftId, setLeftId] = useState(s.compareSnapshotIds?.[0] || s.snapshots[0]?.id || '');

  const currentUrl = useMemo(() => {
    try { return imageDataToDataURL(s.getCompositeFrame(s.activeFrameIndex), 8); } catch { return ''; }
  }, [s.canvasVersion, s.activeFrameIndex]);

  if (!s.showCompareModal) return null;

  const snap = s.snapshots.find((x) => x.id === leftId) || s.snapshots[0];

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[70]">
      <div className="w-[620px] bg-[#222225] border border-[#424249] rounded-[4px] shadow-2xl overflow-hidden">
        <div className="h-[32px] px-3 bg-[#26262a] border-b border-[#333338] flex items-center justify-between">
          <span className="text-[12px] font-semibold text-[#e4e4e7] flex items-center gap-1.5">
            <GitCompare size={13} /> Comparateur Avant / Après
          </span>
          <button type="button" onClick={() => s.setModal('showCompareModal', false)} className="text-[#a1a1aa] hover:text-white cursor-pointer">
            <X size={14} />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[#a1a1aa]">Avant :</span>
            <ProSelect
              compact
              className="flex-1"
              value={snap?.id || ''}
              options={s.snapshots.map((sn) => ({ value: sn.id, label: `${sn.name} (${new Date(sn.timestamp).toLocaleTimeString('fr-FR')})` }))}
              onChange={(v) => setLeftId(v)}
            />
            <span className="text-[11px] text-[#a1a1aa]">→ Après : Canvas actuel</span>
          </div>

          <div className="h-[320px] relative checker-bg border border-[#333338] rounded-[3px] overflow-hidden select-none">
            {currentUrl && (
              <img src={currentUrl} alt="Après" className="absolute inset-0 w-full h-full object-contain pixelated" />
            )}
            {snap?.previewDataUrl && (
              <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
                <img src={snap.previewDataUrl} alt="Avant" className="w-full h-full object-contain pixelated" />
              </div>
            )}
            <div className="absolute top-0 bottom-0 w-[2px] bg-[#e4e4e7] pointer-events-none" style={{ left: `${split}%` }} />
            <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-[2px] bg-[#18181a]/90 text-[10px] font-mono text-[#e4e4e7]">AVANT ({snap?.name || '—'})</div>
            <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded-[2px] bg-[#18181a]/90 text-[10px] font-mono text-[#e4e4e7]">APRÈS (Actuel)</div>
          </div>

          <BlenderSlider compact label="Rideau" value={split} min={0} max={100} unit="%" onChange={setSplit} />
        </div>
      </div>
    </div>
  );
};
