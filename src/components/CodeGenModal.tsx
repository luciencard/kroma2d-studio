import React, { useMemo, useState } from 'react';
import { Check, Code2, Copy, X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { CodeGenTarget, generateIntegrationCode } from '../engine/codeGenEngine';
import { ProButton, ProSegmented } from './ui/ProControls';

export const CodeGenModal: React.FC = () => {
  const s = useStudioStore();
  const [target, setTarget] = useState<CodeGenTarget>('unity');
  const [copied, setCopied] = useState(false);

  const code = useMemo(
    () =>
      generateIntegrationCode(target, {
        projectName: s.projectName,
        width: s.width,
        height: s.height,
        fps: s.fps,
        frameCount: s.frames.length,
        frameIds: s.frames.map((f) => f.id),
        tags: s.tags,
        frameCollisions: s.frameCollisions,
      }),
    [target, s.projectName, s.width, s.height, s.fps, s.frames, s.tags, s.frameCollisions]
  );

  if (!s.showCodeGenModal) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      s.addToast(`Code ${target.toUpperCase()} copié`, 'success');
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="fixed inset-0 bg-black/65 flex items-center justify-center z-[70]">
      <div className="w-[680px] max-h-[84vh] bg-[#222225] border border-[#424249] rounded-[4px] shadow-2xl flex flex-col overflow-hidden">
        <div className="h-[32px] px-3 bg-[#26262a] border-b border-[#333338] flex items-center justify-between shrink-0">
          <span className="text-[12px] font-semibold text-[#e4e4e7] flex items-center gap-1.5">
            <Code2 size={13} /> Code d'Intégration Moteur de Jeu — {s.projectName}
          </span>
          <button type="button" onClick={() => s.setModal('showCodeGenModal', false)} className="text-[#a1a1aa] hover:text-white cursor-pointer"><X size={14} /></button>
        </div>

        <div className="p-3 border-b border-[#333338] flex items-center justify-between gap-2 shrink-0">
          <ProSegmented
            compact
            value={target}
            options={[
              { value: 'unity', label: 'Unity (C#)' },
              { value: 'godot', label: 'Godot 4 (GDScript)' },
              { value: 'phaser', label: 'Phaser 3 / TS' },
              { value: 'pygame', label: 'Pygame (Python)' },
            ]}
            onChange={(v) => setTarget(v)}
          />
          <ProButton compact variant="primary" onClick={handleCopy}>
            {copied ? <Check size={11} /> : <Copy size={11} />}
            {copied ? 'Copié' : 'Copier le code'}
          </ProButton>
        </div>

        <pre className="flex-1 overflow-auto p-3.5 bg-[#151517] font-mono text-[11px] leading-relaxed text-[#e4e4e7]">
          {code}
        </pre>
      </div>
    </div>
  );
};
