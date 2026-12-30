import React, { useState } from 'react';
import { PALETTES } from '../assets/palettes';
import {
  applyAutoOutline,
  applyColorReplace,
  applyDropShadow,
  applyHslAdjust,
  applyOuterGlow,
  applyPaletteQuantize,
  applyPixelateDownscale,
  cleanStrayPixels,
  generateNormalMap,
} from '../engine/filters';
import { hexToRgba, imageDataToDataURL } from '../engine/pixelOps';
import { saveBytesSmart } from '../engine/exportEngine';
import { useStudioStore } from '../store/useStudioStore';
import {
  BlenderSlider,
  ProButton,
  ProColorButton,
  ProSection,
  ProSelect,
  ProToggle,
} from './ui/ProControls';

export const FiltersPanel: React.FC = () => {
  const s = useStudioStore();
  const [applyAll, setApplyAll] = useState(false);
  const [outlineColor, setOutlineColor] = useState('#0a0a0c');
  const [outlineAuto, setOutlineAuto] = useState(false);
  const [glowColor, setGlowColor] = useState('#e4e4e7');
  const [hueDelta, setHueDelta] = useState(0);
  const [satDelta, setSatDelta] = useState(0);
  const [lightDelta, setLightDelta] = useState(0);
  const [replaceTol, setReplaceTol] = useState(14);
  const [quantDither, setQuantDither] = useState<'none' | 'bayer' | 'floyd'>('bayer');

  const activePalette = PALETTES.find((p) => p.id === s.activePaletteId) || PALETTES[0];

  const handleExportNormalMap = async () => {
    const nmap = generateNormalMap(s.getCompositeFrame(s.activeFrameIndex), 2.5);
    const url = imageDataToDataURL(nmap, 1);
    const bin = atob(url.split(',')[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const res = await saveBytesSmart(bytes, `${s.projectName}_normal.png`, [{ name: 'PNG', extensions: ['png'] }], 'image/png');
    if (res.saved) s.addToast('Normal Map 2D exportée', 'success', res.filePath);
  };

  return (
    <div className="overflow-y-auto h-full bg-[#1e1e21]">
      <div className="px-2 py-1.5 border-b border-[#333338] flex items-center justify-between bg-[#222225]">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
          Effets & FX
        </span>
        <ProToggle compact checked={applyAll} onChange={setApplyAll} label="Toutes frames" />
      </div>

      <ProSection title="Contour Auto">
        <div className="flex items-center gap-1.5">
          <ProColorButton value={outlineColor} onChange={setOutlineColor} size={20} />
          <ProToggle compact checked={outlineAuto} onChange={setOutlineAuto} label="Auto-sombre" className="flex-1" />
        </div>
        <div className="grid grid-cols-2 gap-1">
          <ProButton compact onClick={() => s.applyFilterToActiveCel((im) => applyAutoOutline(im, hexToRgba(outlineColor), 1, 4, outlineAuto), applyAll, 'Contour 1px')}>
            Contour 1px
          </ProButton>
          <ProButton compact onClick={() => s.applyFilterToActiveCel((im) => applyAutoOutline(im, hexToRgba(outlineColor), 2, 8, outlineAuto), applyAll, 'Contour 2px')}>
            Contour 2px
          </ProButton>
        </div>
      </ProSection>

      <ProSection title="Lueur & Ombre">
        <div className="flex items-center gap-1.5">
          <ProColorButton value={glowColor} onChange={setGlowColor} size={20} />
          <ProButton compact className="flex-1" onClick={() => s.applyFilterToActiveCel((im) => applyOuterGlow(im, hexToRgba(glowColor, 200), 2), applyAll, 'Lueur')}>
            Lueur externe
          </ProButton>
          <ProButton compact className="flex-1" onClick={() => s.applyFilterToActiveCel((im) => applyDropShadow(im, 1, 2, { r: 0, g: 0, b: 0, a: 150 }), applyAll, 'Ombre')}>
            Ombre
          </ProButton>
        </div>
      </ProSection>

      <ProSection title="Couleur / HSL">
        <BlenderSlider compact label="Teinte" value={hueDelta} min={-180} max={180} unit="°" onChange={setHueDelta} />
        <BlenderSlider compact label="Saturation" value={satDelta} min={-100} max={100} onChange={setSatDelta} />
        <BlenderSlider compact label="Lumière" value={lightDelta} min={-100} max={100} onChange={setLightDelta} />
        <ProButton
          compact
          className="w-full"
          onClick={() => {
            s.applyFilterToActiveCel((im) => applyHslAdjust(im, hueDelta, satDelta, lightDelta), applyAll, 'Ajustement HSL');
            setHueDelta(0); setSatDelta(0); setLightDelta(0);
          }}
        >
          Appliquer HSL
        </ProButton>
      </ProSection>

      <ProSection title="Remplacer Couleur" defaultOpen={false}>
        <div className="flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-[2px] border border-[#4a4a52]" style={{ backgroundColor: s.secondaryColor }} />
          <span className="text-[#71717a] text-[10px]">→</span>
          <span className="w-4 h-4 rounded-[2px] border border-[#4a4a52]" style={{ backgroundColor: s.primaryColor }} />
          <div className="flex-1">
            <BlenderSlider compact label="Tol." value={replaceTol} min={0} max={60} onChange={setReplaceTol} />
          </div>
          <ProButton compact onClick={() => s.applyFilterToActiveCel((im) => applyColorReplace(im, hexToRgba(s.secondaryColor), hexToRgba(s.primaryColor), replaceTol), applyAll, 'Remplacer couleur')}>
            OK
          </ProButton>
        </div>
      </ProSection>

      <ProSection title={`Quantifier (${activePalette.name})`} defaultOpen={false}>
        <div className="flex items-center gap-1">
          <ProSelect
            compact
            className="flex-1"
            value={quantDither}
            options={[
              { value: 'none', label: 'Sans tramage' },
              { value: 'bayer', label: 'Tramage Bayer' },
              { value: 'floyd', label: 'Floyd-Steinberg' },
            ]}
            onChange={(v) => setQuantDither(v)}
          />
          <ProButton compact onClick={() => s.applyFilterToActiveCel((im) => applyPaletteQuantize(im, activePalette.colors, quantDither), applyAll, 'Quantifier palette')}>
            OK
          </ProButton>
        </div>
      </ProSection>

      <ProSection title="Utilitaires 2D" defaultOpen={false}>
        <div className="grid grid-cols-2 gap-1">
          <ProButton compact onClick={() => s.applyFilterToActiveCel((im) => applyPixelateDownscale(im, Math.max(8, Math.floor(s.width / 2)), Math.max(8, Math.floor(s.height / 2))), applyAll, 'Pixelate')}>
            Pixelate ×2
          </ProButton>
          <ProButton compact onClick={() => s.applyFilterToActiveCel((im) => cleanStrayPixels(im), applyAll, 'Nettoyer bruit')}>
            Nettoyer bruit
          </ProButton>
        </div>
        <ProButton compact className="w-full" onClick={handleExportNormalMap}>
          Exporter Normal Map 2D (PNG)
        </ProButton>
      </ProSection>
    </div>
  );
};
