import React from 'react';
import { ArrowLeftRight, Sparkles } from 'lucide-react';
import { PALETTES } from '../assets/palettes';
import { useStudioStore } from '../store/useStudioStore';
import { applyPaletteRemapByLuminance, applyPaletteSwap } from '../engine/filters';
import { extractUniqueColors, hexToRgba, hsvToRgba, rgbaToHex, rgbaToHsv } from '../engine/pixelOps';
import { BlenderSlider, ProButton, ProColorButton, ProIconButton, ProSection, ProSelect } from './ui/ProControls';

export const ColorPalettePanel: React.FC = () => {
  const s = useStudioStore();
  const palette = PALETTES.find((p) => p.id === s.activePaletteId) || PALETTES[0];
  const rgb = hexToRgba(s.primaryColor);
  const hsv = rgbaToHsv(rgb.r, rgb.g, rgb.b);

  const setHsv = (h: number, sat: number, val: number) => {
    const c = hsvToRgba(h, sat, val, 255);
    s.setPrimaryColor(rgbaToHex(c.r, c.g, c.b));
  };

  const handleExtract = () => {
    const colors = extractUniqueColors(s.getCompositeFrame(s.activeFrameIndex), 16);
    if (colors.length > 0) {
      s.setPrimaryColor(colors[0]);
      s.addToast(`${colors.length} couleurs extraites`, 'info');
    }
  };

  return (
    <div className="overflow-y-auto h-full bg-[#1e1e21]">
      <div className="p-2 space-y-2 border-b border-[#333338]">
        <div className="flex items-center gap-2">
          <div className="relative w-11 h-10 shrink-0">
            <ProColorButton value={s.secondaryColor} onChange={s.setSecondaryColor} size={24} title={`Secondaire: ${s.secondaryColor}`} className="absolute right-0 bottom-0" />
            <ProColorButton value={s.primaryColor} onChange={s.setPrimaryColor} size={26} title={`Principale: ${s.primaryColor}`} className="absolute left-0 top-0 border-[#e4e4e7]" />
          </div>
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center gap-1">
              <input
                value={s.primaryColor}
                onChange={(e) => { if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) s.setPrimaryColor(e.target.value); }}
                className="flex-1 min-w-0 h-[20px] px-1.5 bg-[#151517] border border-[#333338] rounded-[2px] text-[10px] font-mono uppercase text-[#e4e4e7] outline-none"
              />
              <ProIconButton size="sm" onClick={s.swapColors} title="Inverser (X)"><ArrowLeftRight size={11} /></ProIconButton>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <ProButton compact onClick={() => setHsv(hsv.h, Math.max(0, hsv.s - 0.05), Math.min(1, hsv.v + 0.14))}>+ Clair</ProButton>
              <ProButton compact onClick={() => setHsv(hsv.h, Math.min(1, hsv.s + 0.06), Math.max(0, hsv.v - 0.14))}>− Ombre</ProButton>
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <BlenderSlider compact label="Teinte" value={Math.round(hsv.h)} min={0} max={359} unit="°" onChange={(v) => setHsv(v, hsv.s, hsv.v)} />
          <BlenderSlider compact label="Sat." value={Math.round(hsv.s * 100)} min={0} max={100} unit="%" onChange={(v) => setHsv(hsv.h, v / 100, hsv.v)} />
          <BlenderSlider compact label="Lum." value={Math.round(hsv.v * 100)} min={0} max={100} unit="%" onChange={(v) => setHsv(hsv.h, hsv.s, v / 100)} />
        </div>
      </div>

      <ProSection
        title="Palettes"
        rightSlot={
          <button type="button" onClick={handleExtract} className="text-[10px] text-[#a1a1aa] hover:text-white inline-flex items-center gap-0.5 cursor-pointer">
            <Sparkles size={9} /> Extraire
          </button>
        }
      >
        <ProSelect
          compact
          value={s.activePaletteId}
          options={PALETTES.map((p) => ({ value: p.id, label: `${p.name} (${p.colors.length})` }))}
          onChange={(v) => s.setActivePaletteId(v)}
        />
        <div className="grid grid-cols-8 gap-[2px]">
          {palette.colors.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => s.setPrimaryColor(hex)}
              onContextMenu={(e) => { e.preventDefault(); s.setSecondaryColor(hex); }}
              className={`aspect-square rounded-[2px] border cursor-pointer ${
                s.primaryColor.toLowerCase() === hex.toLowerCase() ? 'border-white ring-1 ring-[#18181a]' : 'border-[#18181a]/80 hover:border-[#a1a1aa]'
              }`}
              style={{ backgroundColor: hex }}
              title={hex}
            />
          ))}
        </div>
      </ProSection>

      {/* 1-Click Palette Swap / Skin Variants */}
      <ProSection title="Palette Swap (Skins 1-clic)">
        <div className="flex items-center justify-between gap-1 text-[10px] text-[#a1a1aa]">
          <span className="inline-flex items-center gap-1">
            <span className="w-3.5 h-3.5 rounded-[2px] border border-[#4a4a52]" style={{ backgroundColor: s.secondaryColor }} />
            →
            <span className="w-3.5 h-3.5 rounded-[2px] border border-[#4a4a52]" style={{ backgroundColor: s.primaryColor }} />
          </span>
          <ProButton
            compact
            onClick={() => {
              s.applyFilterToActiveCel((im) => applyPaletteSwap(im, [{ from: s.secondaryColor, to: s.primaryColor }], 14), true, 'Swap couleur (toutes f.)');
              s.addToast('Couleur remplacée sur toutes les frames', 'success');
            }}
          >
            Swap (toutes f.)
          </ProButton>
        </div>
        <ProButton
          compact
          variant="primary"
          className="w-full"
          onClick={() => {
            s.applyFilterToActiveCel((im) => applyPaletteRemapByLuminance(im, palette.colors), true, `Skin: ${palette.name}`);
            s.addToast(`Skin "${palette.name}" appliqué à toutes les frames`, 'success');
          }}
        >
          Appliquer « {palette.name} » (Skin)
        </ProButton>
      </ProSection>

      {s.recentColors.length > 0 && (
        <ProSection title="Récentes" defaultOpen={false}>
          <div className="flex flex-wrap gap-[2px]">
            {s.recentColors.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => s.setPrimaryColor(hex)}
                onContextMenu={(e) => { e.preventDefault(); s.setSecondaryColor(hex); }}
                className="w-[14px] h-[14px] rounded-[2px] border border-[#333338] cursor-pointer"
                style={{ backgroundColor: hex }}
                title={hex}
              />
            ))}
          </div>
        </ProSection>
      )}
    </div>
  );
};
