import React from 'react';
import { Layers, Sparkles } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { DEFAULT_LAYER_EFFECTS } from '../types/studio';
import { BlenderSlider, ProButton, ProColorButton, ProSection, ProToggle } from './ui/ProControls';

export const LayerEffectsPanel: React.FC = () => {
  const s = useStudioStore();
  const layer = s.layers.find((l) => l.id === s.activeLayerId);

  if (!layer || layer.isGroup) {
    return (
      <div className="p-3 text-[11px] text-[#71717a] text-center">
        Sélectionnez un calque pixel pour appliquer des effets non-destructifs.
      </div>
    );
  }

  const fx = layer.effects || DEFAULT_LAYER_EFFECTS;
  const upd = (patch: Partial<typeof fx>) => s.updateLayerEffects(layer.id, patch);

  return (
    <div className="overflow-y-auto h-full bg-[#1e1e21]">
      <div className="px-2 py-1.5 border-b border-[#333338] bg-[#222225] flex items-center justify-between gap-2">
        <ProToggle
          compact
          checked={Boolean(layer.effects?.enabled)}
          onChange={(v) => upd({ enabled: v })}
          label={
            <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider text-[10px]">
              <Sparkles size={10} /> FX: {layer.name}
            </span>
          }
        />
        {layer.effects && (
          <ProButton
            compact
            onClick={() => {
              s.bakeLayerEffects(layer.id);
              s.addToast('Effets pixellisés sur le calque', 'info');
            }}
            title="Appliquer définitivement les effets aux pixels"
          >
            <Layers size={10} /> Bake
          </ProButton>
        )}
      </div>

      {/* Outline */}
      <ProSection
        title="Contour (Outline)"
        rightSlot={
          <ProToggle
            compact
            checked={fx.outline.enabled}
            onChange={(v) => upd({ enabled: true, outline: { ...fx.outline, enabled: v } })}
          />
        }
      >
        <div className="flex items-center gap-1.5">
          <ProColorButton
            value={fx.outline.color}
            onChange={(c) => upd({ enabled: true, outline: { ...fx.outline, color: c, enabled: true } })}
            size={20}
          />
          <ProToggle
            compact
            checked={Boolean(fx.outline.autoDarken)}
            onChange={(v) => upd({ enabled: true, outline: { ...fx.outline, autoDarken: v } })}
            label="Auto-sombre"
            className="flex-1"
          />
          <ProButton compact active={fx.outline.thickness === 1} onClick={() => upd({ enabled: true, outline: { ...fx.outline, thickness: 1, enabled: true } })}>1px</ProButton>
          <ProButton compact active={fx.outline.thickness === 2} onClick={() => upd({ enabled: true, outline: { ...fx.outline, thickness: 2, enabled: true } })}>2px</ProButton>
        </div>
      </ProSection>

      {/* Drop Shadow */}
      <ProSection
        title="Ombre Portée"
        rightSlot={
          <ProToggle
            compact
            checked={fx.dropShadow.enabled}
            onChange={(v) => upd({ enabled: true, dropShadow: { ...fx.dropShadow, enabled: v } })}
          />
        }
      >
        <div className="flex items-center gap-1.5">
          <ProColorButton
            value={fx.dropShadow.color}
            onChange={(c) => upd({ enabled: true, dropShadow: { ...fx.dropShadow, color: c } })}
            size={20}
          />
          <div className="flex-1">
            <BlenderSlider
              compact
              label="Op."
              value={Math.round(fx.dropShadow.opacity * 100)}
              min={5}
              max={100}
              unit="%"
              onChange={(v) => upd({ enabled: true, dropShadow: { ...fx.dropShadow, opacity: v / 100 } })}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1">
          <BlenderSlider compact label="X" value={fx.dropShadow.offsetX} min={-8} max={8} unit="px" onChange={(v) => upd({ enabled: true, dropShadow: { ...fx.dropShadow, offsetX: v } })} />
          <BlenderSlider compact label="Y" value={fx.dropShadow.offsetY} min={-8} max={8} unit="px" onChange={(v) => upd({ enabled: true, dropShadow: { ...fx.dropShadow, offsetY: v } })} />
        </div>
      </ProSection>

      {/* Glow / Bloom */}
      <ProSection
        title="Lueur / Bloom"
        rightSlot={
          <ProToggle
            compact
            checked={fx.glow.enabled}
            onChange={(v) => upd({ enabled: true, glow: { ...fx.glow, enabled: v } })}
          />
        }
      >
        <div className="flex items-center gap-1.5">
          <ProColorButton
            value={fx.glow.color}
            onChange={(c) => upd({ enabled: true, glow: { ...fx.glow, color: c } })}
            size={20}
          />
          <div className="flex-1">
            <BlenderSlider
              compact
              label="Rayon"
              value={fx.glow.radius}
              min={1}
              max={6}
              unit="px"
              onChange={(v) => upd({ enabled: true, glow: { ...fx.glow, radius: v } })}
            />
          </div>
        </div>
        <BlenderSlider
          compact
          label="Intensité"
          value={Math.round(fx.glow.opacity * 100)}
          min={10}
          max={100}
          unit="%"
          onChange={(v) => upd({ enabled: true, glow: { ...fx.glow, opacity: v / 100 } })}
        />
      </ProSection>

      {/* Hit Flash */}
      <ProSection
        title="Flash Dégâts (Hit Flash)"
        defaultOpen={false}
        rightSlot={
          <ProToggle
            compact
            checked={fx.hitFlash.enabled}
            onChange={(v) => upd({ enabled: true, hitFlash: { ...fx.hitFlash, enabled: v } })}
          />
        }
      >
        <div className="flex items-center gap-1.5">
          <ProColorButton
            value={fx.hitFlash.color}
            onChange={(c) => upd({ enabled: true, hitFlash: { ...fx.hitFlash, color: c, enabled: true } })}
            size={20}
          />
          <ProButton compact onClick={() => upd({ enabled: true, hitFlash: { ...fx.hitFlash, color: '#ffffff', enabled: true } })}>Blanc</ProButton>
          <ProButton compact onClick={() => upd({ enabled: true, hitFlash: { ...fx.hitFlash, color: '#ef4444', enabled: true } })}>Rouge</ProButton>
        </div>
        <BlenderSlider
          compact
          label="Intensité"
          value={Math.round(fx.hitFlash.intensity * 100)}
          min={10}
          max={100}
          unit="%"
          onChange={(v) => upd({ enabled: true, hitFlash: { ...fx.hitFlash, intensity: v / 100 } })}
        />
      </ProSection>

      {/* Directional Motion Blur */}
      <ProSection
        title="Flou Directionnel"
        defaultOpen={false}
        rightSlot={
          <ProToggle
            compact
            checked={fx.motionBlur.enabled}
            onChange={(v) => upd({ enabled: true, motionBlur: { ...fx.motionBlur, enabled: v } })}
          />
        }
      >
        <BlenderSlider compact label="Angle" value={fx.motionBlur.angle} min={0} max={360} unit="°" onChange={(v) => upd({ enabled: true, motionBlur: { ...fx.motionBlur, angle: v } })} />
        <BlenderSlider compact label="Distance" value={fx.motionBlur.distance} min={1} max={10} unit="px" onChange={(v) => upd({ enabled: true, motionBlur: { ...fx.motionBlur, distance: v } })} />
      </ProSection>
    </div>
  );
};
