import React, { useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { loadImageToImageData } from '../engine/pixelOps';
import { BlenderSlider, ProButton, ProColorButton, ProToggle } from './ui/ProControls';

export const NewProjectModal: React.FC = () => {
  const s = useStudioStore();
  const [name, setName] = useState('Nouveau Sprite');
  const [width, setWidth] = useState(32);
  const [height, setHeight] = useState(32);
  const [useBg, setUseBg] = useState(false);
  const [bgColor, setBgColor] = useState('#18181a');

  if (!s.showNewProjectModal) return null;

  const presets = [16, 24, 32, 48, 64, 96, 128, 256, 512];

  const handleCreate = () => {
    s.newProject(name.trim() || 'Nouveau Sprite', width, height, useBg ? bgColor : null);
    s.setShowNewProjectModal(false);
    s.setWorkspace('draw');
    s.addToast(`Nouveau projet ${width}×${height} créé`, 'success');
  };

  const handleImport = async () => {
    if (window.kromaAPI) {
      const res = await window.kromaAPI.openImage();
      if (res.canceled || !res.base64) return;
      const img = await loadImageToImageData(`data:${res.mimeType || 'image/png'};base64,${res.base64}`);
      s.loadFramesAsProject((res.name || 'Sprite').replace(/\.[^.]+$/, ''), [img], 8, 'draw');
      s.setShowNewProjectModal(false);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = async () => {
        const img = await loadImageToImageData(String(r.result));
        s.loadFramesAsProject(f.name.replace(/\.[^.]+$/, ''), [img], 8, 'draw');
        s.setShowNewProjectModal(false);
      };
      r.readAsDataURL(f);
    };
    input.click();
  };

  return (
    <div className="fixed inset-0 bg-black/65 flex items-center justify-center z-50">
      <div className="w-[420px] bg-[#222225] border border-[#424249] rounded-[4px] shadow-2xl overflow-hidden">
        <div className="h-[32px] px-3 border-b border-[#333338] flex items-center justify-between bg-[#26262a]">
          <span className="text-[12px] font-semibold text-[#e4e4e7]">Nouveau Projet 2D</span>
          <button type="button" onClick={() => s.setShowNewProjectModal(false)} className="text-[#a1a1aa] hover:text-white cursor-pointer">
            <X size={14} />
          </button>
        </div>

        <div className="p-3.5 space-y-3">
          <div>
            <label className="block text-[10px] uppercase tracking-wider text-[#a1a1aa] mb-1">Nom</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-[24px] px-2 rounded-[3px] bg-[#18181a] border border-[#333338] text-[11px] text-[#e4e4e7] outline-none focus:border-[#71717a]"
            />
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-wider text-[#a1a1aa] mb-1">Formats standards</label>
            <div className="grid grid-cols-5 gap-1">
              {presets.map((p) => (
                <ProButton
                  key={p}
                  compact
                  active={width === p && height === p}
                  onClick={() => { setWidth(p); setHeight(p); }}
                >
                  {p}×{p}
                </ProButton>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <BlenderSlider label="Largeur" value={width} min={4} max={1024} unit="px" onChange={setWidth} showArrows />
            <BlenderSlider label="Hauteur" value={height} min={4} max={1024} unit="px" onChange={setHeight} showArrows />
          </div>

          <div className="flex items-center justify-between bg-[#1b1b1e] px-2.5 py-2 rounded-[3px] border border-[#333338]">
            <ProToggle checked={useBg} onChange={setUseBg} label="Remplir avec une couleur de fond" />
            {useBg && <ProColorButton value={bgColor} onChange={setBgColor} size={20} />}
          </div>
        </div>

        <div className="px-3.5 py-2.5 bg-[#1e1e21] border-t border-[#333338] flex items-center justify-between">
          <ProButton onClick={handleImport}>
            <ImagePlus size={12} /> Importer image...
          </ProButton>
          <div className="flex items-center gap-1.5">
            <ProButton onClick={() => s.setShowNewProjectModal(false)}>Annuler</ProButton>
            <ProButton variant="primary" onClick={handleCreate}>Créer</ProButton>
          </div>
        </div>
      </div>
    </div>
  );
};
