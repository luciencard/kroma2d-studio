import React, { useState } from 'react';
import {
  Blend,
  Brush,
  Circle,
  Compass,
  Eraser,
  Grid2x2,
  Grid3x3,
  Lasso,
  LayoutGrid,
  Minus,
  Move,
  PaintBucket,
  Pencil,
  Pipette,
  Square,
  SquareDashedMousePointer,
  SunMoon,
  Wand2,
} from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { ToolType } from '../types/studio';
import { applyAutoOutline } from '../engine/filters';
import { createVectorEllipseShape, createVectorRectShape } from '../engine/vectorEngine';
import { celKey } from '../store/useStudioStore';
import { AidsBar } from './apex/DrawAids';
import { CanvasViewport } from './CanvasViewport';
import { ColorPalettePanel } from './ColorPalettePanel';
import { FiltersPanel } from './FiltersPanel';
import { HistoryPanel } from './HistoryPanel';
import { LayerEffectsPanel } from './LayerEffectsPanel';
import { LayerPanel } from './LayerPanel';
import { ProjectTabBar } from './ProjectTabBar';
import { SymbolsSnapshotsPanel } from './SymbolsSnapshotsPanel';
import { TimelinePanel } from './TimelinePanel';
import { BlenderSlider, ProButton, ProColorButton, ProSegmented, ProSelect, ProToggle, SplitHandle } from './ui/ProControls';

const TOOLS: { id: ToolType; label: string; icon: React.ReactNode }[] = [
  { id: 'pencil', label: 'Crayon (B)', icon: <Pencil size={14} /> },
  { id: 'eraser', label: 'Gomme (E)', icon: <Eraser size={14} /> },
  { id: 'bucket', label: 'Remplissage (G)', icon: <PaintBucket size={14} /> },
  { id: 'eyedropper', label: 'Pipette (I)', icon: <Pipette size={14} /> },
  { id: 'line', label: 'Ligne (L)', icon: <Minus size={14} className="-rotate-45" /> },
  { id: 'rect', label: 'Rectangle (R)', icon: <Square size={14} /> },
  { id: 'filledRect', label: 'Rect. plein', icon: <Square size={14} fill="currentColor" /> },
  { id: 'ellipse', label: 'Ellipse (C)', icon: <Circle size={14} /> },
  { id: 'filledEllipse', label: 'Ellipse pleine', icon: <Circle size={14} fill="currentColor" /> },
  { id: 'dither', label: 'Tramage / Dither (D)', icon: <Grid3x3 size={14} /> },
  { id: 'gradient', label: 'Dégradé Tramé (J)', icon: <Blend size={14} /> },
  { id: 'shade', label: 'Shading Ink (S)', icon: <SunMoon size={14} /> },
  { id: 'customBrush', label: 'Pinceau Perso (K)', icon: <Brush size={14} /> },
  { id: 'tileStamp', label: 'Placement Tuile (T)', icon: <LayoutGrid size={14} /> },
  { id: 'selectRect', label: 'Sélection Rect. (M)', icon: <SquareDashedMousePointer size={14} /> },
  { id: 'selectLasso', label: 'Lasso', icon: <Lasso size={14} /> },
  { id: 'magicWand', label: 'Baguette (W)', icon: <Wand2 size={14} /> },
  { id: 'move', label: 'Déplacer (V)', icon: <Move size={14} /> },
];

export const DrawWorkspace: React.FC<{ animateMode?: boolean }> = ({ animateMode = false }) => {
  const s = useStudioStore();
  const [rightTab, setRightTab] = useState<'colors' | 'fx' | 'filters' | 'pro' | 'history'>('colors');
  const [layersHeight, setLayersHeight] = useState(210);

  return (
    <div className="flex flex-col flex-1 min-h-0 min-w-0 bg-[#18181a]">
      {/* Multi-Tab Open Projects Bar */}
      <ProjectTabBar />

      {/* Tool Options Bar */}
      <div className="h-[28px] bg-[#222225] border-b border-[#333338] px-2 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
        {/* v4.0 Draw Sub-Mode: Pixel / Vector Pen / Hitboxes & Sockets */}
        <ProSegmented
          compact
          value={s.drawSubMode}
          options={[
            { value: 'pixel', label: 'Pixel' },
            { value: 'vector', label: 'Vecteur' },
            { value: 'hitbox', label: 'Hitboxes' },
          ]}
          onChange={(v) => {
            s.setDrawSubMode(v);
            if (v === 'hitbox') setRightTab('pro');
          }}
        />
        <div className="h-3.5 w-px bg-[#333338]" />

        {s.drawSubMode === 'vector' && (
          <div className="flex items-center gap-1.5 shrink-0">
            <ProColorButton value={s.vectorStrokeColor} onChange={(c) => s.setVectorStyle({ vectorStrokeColor: c })} size={18} title="Contour" />
            <ProColorButton value={s.vectorFillColor} onChange={(c) => s.setVectorStyle({ vectorFillColor: c })} size={18} title="Remplissage" />
            <ProToggle compact checked={s.vectorFillEnabled} onChange={(v) => s.setVectorStyle({ vectorFillEnabled: v })} label="Fond" />
            <div className="w-20"><BlenderSlider compact label="Ép." value={s.vectorStrokeWidth} min={0.5} max={8} step={0.5} onChange={(v) => s.setVectorStyle({ vectorStrokeWidth: v })} /></div>
            <ProButton compact onClick={() => {
              const f = s.frames[s.activeFrameIndex]; if (!f) return;
              const sh = (s.vectorShapes[celKey(f.id, s.activeLayerId)] || []).find((x) => x.id === s.selectedVectorShapeId);
              if (sh) s.updateVectorShape(sh.id, { closed: !sh.closed });
            }}>Fermer</ProButton>
            <ProButton compact onClick={() => {
              const pad = Math.max(2, Math.floor(s.width * 0.2));
              s.addVectorShape(createVectorRectShape(pad, pad, s.width - pad * 2, s.height - pad * 2, s.vectorStrokeColor, s.vectorFillColor, s.vectorFillEnabled, s.vectorStrokeWidth));
            }}>Rect</ProButton>
            <ProButton compact onClick={() => {
              const r = Math.max(3, Math.floor(Math.min(s.width, s.height) * 0.3));
              s.addVectorShape(createVectorEllipseShape(s.width / 2, s.height / 2, r, r, s.vectorStrokeColor, s.vectorFillColor, s.vectorFillEnabled, s.vectorStrokeWidth));
            }}>Ellipse</ProButton>
            <ProButton compact variant="primary" onClick={() => { s.rasterizeVectorLayer(s.activeLayerId, true); s.addToast('Calque vectoriel rastérisé en Pixel Art', 'success'); }}>Rastériser</ProButton>
            <div className="h-3.5 w-px bg-[#333338]" />
          </div>
        )}

        {s.drawSubMode === 'hitbox' && (
          <div className="flex items-center gap-1.5 shrink-0">
            <ProSegmented
              compact
              value={s.activeCollisionKind}
              options={[
                { value: 'hitbox', label: 'Hitbox' },
                { value: 'hurtbox', label: 'Hurtbox' },
                { value: 'collider', label: 'Collider' },
                { value: 'socket', label: 'Socket' },
              ]}
              onChange={(v) => s.setActiveCollisionKind(v)}
            />
            <ProButton compact onClick={s.copyCollisionsToNextFrame}>Copier → F+1</ProButton>
            <ProButton compact onClick={() => s.setModal('showCodeGenModal', true)}>Code d'Intégration</ProButton>
            <div className="h-3.5 w-px bg-[#333338]" />
          </div>
        )}

        <div className="w-24 shrink-0">
          <BlenderSlider compact label="Taille" value={s.brushSize} min={1} max={16} unit="px" onChange={s.setBrushSize} />
        </div>

        <ProSegmented
          compact
          value={s.brushShape}
          options={[
            { value: 'square', label: '■', title: 'Brosse carrée' },
            { value: 'circle', label: '●', title: 'Brosse ronde' },
          ]}
          onChange={(v) => s.setBrushShape(v)}
        />

        <div className="h-3.5 w-px bg-[#333338]" />

        <ProToggle compact checked={s.pixelPerfect} onChange={s.setPixelPerfect} label="Pixel-Perfect" />

        <AidsBar />

        {(s.activeTool === 'dither' || s.activeTool === 'gradient') && (
          <ProSelect
            compact
            className="w-28"
            value={s.ditherPattern}
            options={[
              { value: 'checker', label: 'Damier 1px' },
              { value: 'bayer2', label: 'Bayer 2×2' },
              { value: 'bayer4', label: 'Bayer 4×4' },
              { value: 'bayer8', label: 'Bayer 8×8' },
              { value: 'diagonal', label: 'Diagonale' },
            ]}
            onChange={(v) => s.setDitherPattern(v)}
          />
        )}

        {s.activeTool === 'shade' && (
          <>
            <ProSegmented
              compact
              value={s.shadeMode}
              options={[
                { value: 'lighten', label: '+ Clair' },
                { value: 'darken', label: '− Sombre' },
              ]}
              onChange={(v) => s.setShadeMode(v)}
            />
            <ProSelect
              compact
              className="w-24"
              value={s.shadeInkMode}
              options={[
                { value: 'palette', label: 'Ramp Palette' },
                { value: 'hueShift', label: 'Hue-Shift' },
              ]}
              onChange={(v) => s.setShadeInkMode(v)}
            />
          </>
        )}

        {s.activeTool === 'customBrush' && (
          <div className="flex items-center gap-1.5">
            <ProButton compact onClick={s.captureSelectionAsBrush}>Capturer</ProButton>
            <ProToggle compact checked={s.customBrushTint} onChange={s.setCustomBrushTint} label="Teinter" />
          </div>
        )}

        {(s.activeTool === 'bucket' || s.activeTool === 'magicWand') && (
          <>
            <div className="w-20 shrink-0"><BlenderSlider compact label="Tol." value={s.tolerance} min={0} max={90} onChange={s.setTolerance} /></div>
            <ProToggle compact checked={s.contiguous} onChange={s.setContiguous} label="Contigu" />
          </>
        )}

        <div className="h-3.5 w-px bg-[#333338]" />

        <ProButton
          compact
          onClick={() => {
            s.applyFilterToActiveCel((im) => applyAutoOutline(im, { r: 10, g: 10, b: 14, a: 255 }, 1, 4, false), false, 'Contour 1-clic');
            s.addToast('Contour auto 1px appliqué', 'success');
          }}
          title="Auto-Outline en 1 clic sur le calque actif"
        >
          Contour 1px
        </ProButton>

        <ProSelect
          compact
          className="w-24"
          value={s.symmetry}
          options={[
            { value: 'none', label: 'Sym: Off' },
            { value: 'x', label: 'Sym X' },
            { value: 'y', label: 'Sym Y' },
            { value: 'xy', label: 'Sym X+Y' },
          ]}
          onChange={(v) => s.setSymmetry(v)}
        />

        <ProToggle
          compact
          checked={s.mosaicView}
          onChange={(v) => s.setLayout({ mosaicView: v })}
          label={<span className="inline-flex items-center gap-0.5"><Grid2x2 size={10} />3×3</span>}
          title="Vue Mosaïque 3×3 temps réel (textures seamless)"
        />
        <ProToggle compact checked={s.showGrid} onChange={s.setShowGrid} label="Grille" />
        <ProToggle compact checked={s.showRulers} onChange={(v) => s.setLayout({ showRulers: v })} label="Règles" />
        <ProToggle compact checked={s.previewFloating} onChange={(v) => s.setLayout({ previewFloating: v })} label="Aperçu" />
        <ProToggle compact checked={s.showDpad} onChange={s.setShowDpad} label={<span className="inline-flex items-center gap-0.5"><Compass size={10} />Pad</span>} />
      </div>

      {/* Main Docked Area */}
      <div className="flex flex-1 min-h-0 min-w-0">
        <aside className="w-[36px] bg-[#222225] border-r border-[#333338] py-1 flex flex-col items-center gap-[1px] overflow-y-auto shrink-0">
          {TOOLS.map((tool) => {
            const active = s.activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => s.setActiveTool(tool.id)}
                title={tool.label}
                className={`w-[28px] h-[25px] rounded-[3px] flex items-center justify-center border transition-colors cursor-pointer ${
                  active ? 'bg-[#3a3a40] border-[#71717a] text-white' : 'bg-transparent border-transparent text-[#a1a1aa] hover:bg-[#2e2e32] hover:text-[#e4e4e7]'
                }`}
              >
                {tool.icon}
              </button>
            );
          })}
        </aside>

        <CanvasViewport />

        <SplitHandle
          orientation="vertical"
          onDelta={(dx) => s.setLayout({ rightPanelWidth: Math.max(230, Math.min(440, s.rightPanelWidth - dx)) })}
        />

        <aside className="bg-[#1e1e21] flex flex-col shrink-0 min-h-0" style={{ width: s.rightPanelWidth }}>
          <div className="h-[24px] grid grid-cols-5 border-b border-[#333338] bg-[#222225] text-[10px] shrink-0">
            {(
              [
                ['colors', 'Coul.'],
                ['fx', 'FX'],
                ['filters', 'Filt.'],
                ['pro', 'Sym/V'],
                ['history', 'Hist.'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRightTab(k)}
                className={`cursor-pointer border-b-[2px] transition-colors truncate px-0.5 ${
                  rightTab === k ? 'border-[#e4e4e7] text-white bg-[#2a2a2e] font-medium' : 'border-transparent text-[#a1a1aa] hover:text-[#e4e4e7]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {rightTab === 'colors' && <ColorPalettePanel />}
            {rightTab === 'fx' && <LayerEffectsPanel />}
            {rightTab === 'filters' && <FiltersPanel />}
            {rightTab === 'pro' && <SymbolsSnapshotsPanel />}
            {rightTab === 'history' && <HistoryPanel />}
          </div>

          <SplitHandle orientation="horizontal" onDelta={(dy) => setLayersHeight((h) => Math.max(120, Math.min(400, h - dy)))} />

          <div style={{ height: layersHeight }} className="shrink-0 overflow-hidden">
            <LayerPanel />
          </div>
        </aside>
      </div>

      <SplitHandle orientation="horizontal" onDelta={(dy) => s.setLayout({ timelineHeight: Math.max(116, Math.min(380, s.timelineHeight - dy)) })} />
      <TimelinePanel height={animateMode ? Math.max(220, s.timelineHeight) : s.timelineHeight} />
    </div>
  );
};
