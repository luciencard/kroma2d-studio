import React, { useState } from 'react';
import { Boxes, Camera, Clapperboard, GitCompare, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { deserializeProject, serializeProject } from '../engine/exportEngine';
import { ProButton, ProIconButton, ProSection } from './ui/ProControls';

export const SymbolsSnapshotsPanel: React.FC = () => {
  const s = useStudioStore();
  const [snapName, setSnapName] = useState('');
  const [symName, setSymName] = useState('');
  const fId = s.frames[s.activeFrameIndex]?.id || '';
  const col = s.frameCollisions[fId] || { boxes: [], sockets: [] };

  const handleSaveSnapshot = () => {
    const json = serializeProject({
      projectName: s.projectName,
      width: s.width,
      height: s.height,
      fps: s.fps,
      layers: s.layers,
      frames: s.frames,
      cels: s.cels,
      masks: s.masks,
      tags: s.tags,
      frameCollisions: s.frameCollisions,
      vectorShapes: s.vectorShapes,
      rig: s.rig,
    });
    s.createSnapshot(snapName.trim() || `V${s.snapshots.length + 1}`, json);
    setSnapName('');
  };

  const handleRestore = async (serialized: string) => {
    if (!serialized) return;
    const data = await deserializeProject(serialized);
    s.restoreSnapshot(data);
  };

  return (
    <div className="h-full overflow-y-auto">
      {/* Hitboxes & Sockets Inspector when active */}
      {s.drawSubMode === 'hitbox' && (
        <ProSection title={`Collisions Frame #${s.activeFrameIndex + 1}`}>
          <div className="space-y-1 max-h-36 overflow-y-auto">
            {col.boxes.map((b) => (
              <div key={b.id} className={`flex items-center justify-between px-1.5 py-1 rounded-[2px] text-[10px] ${s.selectedCollisionId === b.id ? 'bg-[#3a3a40] text-white' : 'bg-[#18181a] text-[#a1a1aa]'}`}>
                <span className="truncate font-mono">{b.kind.slice(0, 3).toUpperCase()} {b.name} ({b.x},{b.y} {b.w}×{b.h})</span>
                <ProIconButton size="sm" onClick={() => s.deleteCollisionBox(b.id)}><Trash2 size={10} /></ProIconButton>
              </div>
            ))}
            {col.sockets.map((sk) => (
              <div key={sk.id} className={`flex items-center justify-between px-1.5 py-1 rounded-[2px] text-[10px] ${s.selectedCollisionId === sk.id ? 'bg-[#3a3a40] text-white' : 'bg-[#18181a] text-[#a1a1aa]'}`}>
                <span className="truncate font-mono">PIN {sk.name} ({sk.x},{sk.y})</span>
                <ProIconButton size="sm" onClick={() => s.deleteSocket(sk.id)}><Trash2 size={10} /></ProIconButton>
              </div>
            ))}
            {col.boxes.length === 0 && col.sockets.length === 0 && (
              <div className="text-[10px] text-[#71717a]">Dessinez sur le canvas pour ajouter des zones.</div>
            )}
          </div>
          <div className="flex gap-1 pt-1">
            <ProButton compact className="flex-1" onClick={s.copyCollisionsToNextFrame}>Copier → Frame +1</ProButton>
            <ProButton compact onClick={() => s.clearFrameCollisions()}>Vider</ProButton>
          </div>
        </ProSection>
      )}

      {/* Reusable Symbols */}
      <ProSection title={`Symboles (${s.symbols.length})`} rightSlot={<Boxes size={11} className="text-[#71717a]" />}>
        <div className="flex gap-1">
          <input
            value={symName}
            onChange={(e) => setSymName(e.target.value)}
            placeholder="Nom du symbole..."
            className="flex-1 h-[22px] px-2 rounded-[2px] bg-[#151517] border border-[#333338] text-[10px] text-[#e4e4e7] outline-none"
          />
          <ProButton compact variant="primary" onClick={() => { s.createSymbolFromCurrentProject(symName.trim() || undefined); setSymName(''); }}>
            Créer
          </ProButton>
        </div>
        <div className="space-y-1 max-h-32 overflow-y-auto pt-1">
          {s.symbols.length === 0 ? (
            <div className="text-[10px] text-[#71717a]">Convertissez un sprite en composant réutilisable multi-plans.</div>
          ) : (
            s.symbols.map((sym) => (
              <div key={sym.id} className="bg-[#18181a] border border-[#2e2e32] rounded-[2px] p-1.5 flex items-center justify-between gap-1">
                <div className="min-w-0">
                  <div className="text-[10px] text-[#e4e4e7] truncate font-medium">{sym.name}</div>
                  <div className="text-[9px] text-[#71717a] font-mono">{sym.frames.length}f · {sym.width}×{sym.height}</div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <ProIconButton size="sm" onClick={() => s.updateSymbolFromCurrentProject(sym.id)} title="Mettre à jour depuis le projet"><RefreshCw size={10} /></ProIconButton>
                  <ProIconButton size="sm" onClick={() => s.insertSymbolToScene(sym.id)} title="Insérer en Scène"><Clapperboard size={10} /></ProIconButton>
                  <ProIconButton size="sm" onClick={() => s.deleteSymbol(sym.id)} title="Supprimer"><Trash2 size={10} /></ProIconButton>
                </div>
              </div>
            ))
          )}
        </div>
      </ProSection>

      {/* Local Version Snapshots + Before/After Comparator */}
      <ProSection title={`Versions / Snapshots (${s.snapshots.length})`} rightSlot={<Camera size={11} className="text-[#71717a]" />}>
        <div className="flex gap-1">
          <input
            value={snapName}
            onChange={(e) => setSnapName(e.target.value)}
            placeholder="Jalon (ex: Avant outline)..."
            className="flex-1 h-[22px] px-2 rounded-[2px] bg-[#151517] border border-[#333338] text-[10px] text-[#e4e4e7] outline-none"
          />
          <ProButton compact variant="primary" onClick={handleSaveSnapshot}>Sauver</ProButton>
        </div>

        <div className="space-y-1 max-h-48 overflow-y-auto pt-1">
          {s.snapshots.map((sn) => (
            <div key={sn.id} className="bg-[#18181a] border border-[#2e2e32] rounded-[2px] p-1.5 flex items-center gap-2">
              {sn.previewDataUrl && <img src={sn.previewDataUrl} alt="" className="w-8 h-8 checker-bg rounded-[2px] pixelated shrink-0" />}
              <div className="flex-1 min-w-0">
                <div className="text-[10px] text-[#e4e4e7] truncate font-medium">{sn.name}</div>
                <div className="text-[9px] text-[#71717a] font-mono">{new Date(sn.timestamp).toLocaleTimeString('fr-FR')}</div>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <ProIconButton size="sm" onClick={() => { s.setCompareSnapshotIds([sn.id, 'current']); s.setModal('showCompareModal', true); }} title="Comparer Avant/Après"><GitCompare size={10} /></ProIconButton>
                <ProIconButton size="sm" onClick={() => handleRestore(sn.serializedK2d)} title="Restaurer"><RotateCcw size={10} /></ProIconButton>
                <ProIconButton size="sm" onClick={() => s.deleteSnapshot(sn.id)} title="Supprimer"><Trash2 size={10} /></ProIconButton>
              </div>
            </div>
          ))}
        </div>
      </ProSection>
    </div>
  );
};
