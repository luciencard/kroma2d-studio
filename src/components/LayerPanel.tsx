import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
  Lock,
  Merge,
  Plus,
  Square,
  Trash2,
  Unlock,
} from 'lucide-react';
import { celKey, useStudioStore } from '../store/useStudioStore';
import { BlendMode, LayerMeta } from '../types/studio';
import { imageDataToDataURL } from '../engine/pixelOps';
import { BlenderSlider, ProIconButton, ProSelect, ProToggle } from './ui/ProControls';

const BLEND_OPTIONS: { value: BlendMode; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'multiply', label: 'Produit' },
  { value: 'screen', label: 'Superposition' },
  { value: 'overlay', label: 'Incrustation' },
  { value: 'add', label: 'Addition' },
  { value: 'darken', label: 'Obscurcir' },
  { value: 'lighten', label: 'Éclaircir' },
];

export const LayerPanel: React.FC = () => {
  const s = useStudioStore();
  const [editingId, setEditingId] = useState<string | null>(null);
  const activeLayer = s.layers.find((l) => l.id === s.activeLayerId);
  const activeFrame = s.frames[s.activeFrameIndex];
  const groups = s.layers.filter((l) => l.isGroup);

  const renderLayerRow = (layer: LayerMeta, indent: boolean) => {
    const isActive = layer.id === s.activeLayerId && !layer.isGroup;
    const isEditingMask = s.editingMaskLayerId === layer.id;
    const celImg = !layer.isGroup && activeFrame ? s.cels[celKey(activeFrame.id, layer.id)] : null;
    const maskImg = layer.hasMask ? s.masks[layer.id] : null;
    const celThumb = celImg ? imageDataToDataURL(celImg, 1) : '';
    const maskThumb = maskImg ? imageDataToDataURL(maskImg, 1) : '';

    return (
      <div
        key={layer.id}
        onClick={() => {
          if (layer.isGroup) s.toggleGroupCollapse(layer.id);
          else s.setActiveLayerId(layer.id);
        }}
        onDoubleClick={() => setEditingId(layer.id)}
        className={`flex items-center gap-1 px-1.5 py-1 rounded-[2px] cursor-pointer border text-[11px] ${
          indent ? 'ml-4' : ''
        } ${
          isActive
            ? 'bg-[#34343a] border-[#52525b] text-[#ffffff]'
            : 'bg-[#222225] border-transparent text-[#d4d4d8] hover:bg-[#2c2c31]'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            s.updateLayer(layer.id, { visible: !layer.visible });
          }}
          className="text-[#a1a1aa] hover:text-white cursor-pointer shrink-0"
          title="Visibilité"
        >
          {layer.visible ? <Eye size={11} /> : <EyeOff size={11} className="opacity-35" />}
        </button>

        {layer.isGroup ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              s.toggleGroupCollapse(layer.id);
            }}
            className="text-[#a1a1aa] flex items-center gap-0.5 shrink-0 cursor-pointer"
          >
            {layer.collapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
            {layer.collapsed ? <Folder size={12} /> : <FolderOpen size={12} />}
          </button>
        ) : (
          <div className="flex items-center gap-1 shrink-0">
            <div
              onClick={(e) => {
                e.stopPropagation();
                s.setActiveLayerId(layer.id);
              }}
              className={`w-[20px] h-[20px] checker-bg border rounded-[2px] flex items-center justify-center overflow-hidden ${
                isActive && !isEditingMask ? 'border-[#e4e4e7]' : 'border-[#3a3a40]'
              }`}
              title="Éditer le calque"
            >
              {celThumb && <img src={celThumb} alt="" className="max-w-full max-h-full pixelated" />}
            </div>

            {layer.hasMask && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  s.setEditingMaskLayerId(layer.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  s.toggleMaskEnabled(layer.id);
                }}
                className={`w-[16px] h-[20px] bg-[#18181a] border rounded-[2px] flex items-center justify-center overflow-hidden ${
                  isEditingMask
                    ? 'border-[#ffffff]'
                    : layer.maskEnabled === false
                    ? 'border-[#7f1d1d] opacity-40'
                    : 'border-[#52525b]'
                }`}
                title="Clic: éditer masque · Clic D: activer/désactiver"
              >
                {maskThumb && <img src={maskThumb} alt="" className="max-w-full max-h-full pixelated" />}
              </div>
            )}
          </div>
        )}

        {editingId === layer.id ? (
          <input
            autoFocus
            defaultValue={layer.name}
            onBlur={(e) => {
              s.updateLayer(layer.id, { name: e.target.value.trim() || layer.name });
              setEditingId(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                s.updateLayer(layer.id, { name: e.currentTarget.value.trim() || layer.name });
                setEditingId(null);
              }
            }}
            className="flex-1 min-w-0 bg-[#151517] px-1 rounded-[2px] text-[11px] outline-none border border-[#71717a]"
          />
        ) : (
          <span className="flex-1 min-w-0 truncate">{layer.name}</span>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            s.updateLayer(layer.id, { locked: !layer.locked });
          }}
          className="text-[#71717a] hover:text-[#e4e4e7] shrink-0 cursor-pointer"
          title="Verrouiller"
        >
          {layer.locked ? <Lock size={10} className="text-[#e4e4e7]" /> : <Unlock size={10} className="opacity-30" />}
        </button>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); s.moveLayer(layer.id, 'up'); }}
            className="text-[#71717a] hover:text-white cursor-pointer"
          >
            <ArrowUp size={10} />
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); s.moveLayer(layer.id, 'down'); }}
            className="text-[#71717a] hover:text-white cursor-pointer"
          >
            <ArrowDown size={10} />
          </button>
        </div>
      </div>
    );
  };

  // Build hierarchical display (top-to-bottom)
  const topLevel = [...s.layers].reverse().filter((l) => !l.parentId);

  return (
    <div className="flex flex-col h-full bg-[#1e1e21]">
      <div className="h-[24px] px-2 border-b border-[#333338] bg-[#222225] flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa] flex items-center gap-1">
          <Layers size={11} /> Calques
        </span>
        <div className="flex items-center gap-0.5">
          <ProIconButton size="sm" onClick={() => s.addLayer()} title="Nouveau calque">
            <Plus size={12} />
          </ProIconButton>
          <ProIconButton size="sm" onClick={() => s.addLayerGroup()} title="Nouveau groupe">
            <FolderPlus size={11} />
          </ProIconButton>
          <ProIconButton
            size="sm"
            onClick={() => {
              if (!activeLayer) return;
              if (activeLayer.hasMask) s.removeLayerMask(activeLayer.id);
              else s.addLayerMask(activeLayer.id);
            }}
            active={Boolean(activeLayer?.hasMask)}
            title={activeLayer?.hasMask ? 'Supprimer masque' : 'Ajouter masque de fusion'}
          >
            <Square size={10} />
          </ProIconButton>
          <ProIconButton size="sm" onClick={() => s.duplicateLayer(s.activeLayerId)} title="Dupliquer">
            <Copy size={11} />
          </ProIconButton>
          <ProIconButton size="sm" onClick={() => s.mergeLayerDown(s.activeLayerId)} title="Fusionner vers le bas">
            <Merge size={11} />
          </ProIconButton>
          <ProIconButton
            size="sm"
            onClick={() => s.deleteLayer(s.activeLayerId)}
            title="Supprimer"
            className="hover:text-[#f87171]"
          >
            <Trash2 size={11} />
          </ProIconButton>
        </div>
      </div>

      {/* Active layer blend/opacity/group controls */}
      {activeLayer && !activeLayer.isGroup && (
        <div className="p-1.5 border-b border-[#333338] bg-[#1b1b1e] space-y-1.5">
          <div className="grid grid-cols-2 gap-1">
            <ProSelect
              compact
              value={activeLayer.blendMode}
              options={BLEND_OPTIONS}
              onChange={(v) => s.updateLayer(activeLayer.id, { blendMode: v })}
            />
            <BlenderSlider
              compact
              label="Op."
              value={Math.round(activeLayer.opacity * 100)}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => s.updateLayer(activeLayer.id, { opacity: v / 100 })}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <ProToggle
              compact
              checked={activeLayer.alphaLock}
              onChange={(v) => s.updateLayer(activeLayer.id, { alphaLock: v })}
              label="Alpha Lock"
            />
            {groups.length > 0 && (
              <ProSelect
                compact
                className="w-24"
                value={activeLayer.parentId || ''}
                options={[
                  { value: '', label: 'Racine' },
                  ...groups.map((g) => ({ value: g.id, label: g.name })),
                ]}
                onChange={(v) => s.assignLayerParent(activeLayer.id, v || null)}
              />
            )}
          </div>
        </div>
      )}

      {/* Stack */}
      <div className="flex-1 overflow-y-auto p-1 space-y-[2px]">
        {topLevel.map((item) => {
          if (item.isGroup) {
            const children = [...s.layers].reverse().filter((c) => c.parentId === item.id);
            return (
              <div key={item.id} className="space-y-[1px]">
                {renderLayerRow(item, false)}
                {!item.collapsed && children.map((c) => renderLayerRow(c, true))}
              </div>
            );
          }
          return renderLayerRow(item, false);
        })}
      </div>
    </div>
  );
};
