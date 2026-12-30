import React, { useEffect, useMemo, useState } from 'react';
import { MODULES } from './apex/modules';
import { Search } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { applyAutoOutline, applyPaletteRemapByLuminance, cleanStrayPixels } from '../engine/filters';
import { generateAutoAnimation } from '../engine/animGenerators';
import { PALETTES } from '../assets/palettes';

interface CommandItem {
  id: string;
  category: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const s = useStudioStore();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const commands: CommandItem[] = useMemo(
    () => [
      { id: 'new-tab', category: 'Fichier', label: 'Nouveau projet / onglet', shortcut: 'Ctrl+N', run: () => s.setModal('showNewProjectModal', true) },
      { id: 'ws-draw', category: 'Espace', label: 'Aller à Dessin 2D', run: () => s.setWorkspace('draw') },
      { id: 'ws-slicer', category: 'Espace', label: 'Aller au Séparateur de Sprites', run: () => s.setWorkspace('slicer') },
      { id: 'ws-bg', category: 'Espace', label: 'Aller à Suppression de Fond', run: () => s.setWorkspace('bgremover') },
      { id: 'ws-anim', category: 'Espace', label: 'Aller à Animation Timeline', run: () => s.setWorkspace('animate') },
      { id: 'ws-rig', category: 'Espace', label: 'Aller à Rig & IK (Squelette 2D + Graph Editor)', run: () => s.setWorkspace('rig') },
      { id: 'ws-3d', category: 'Espace', label: 'Aller au Pont 3D → 2D (Pixel / Cel-Shading / Multi-Pass)', run: () => s.setWorkspace('studio3d') },
      { id: 'ws-shader', category: 'Espace', label: 'Aller au Shader Graph Nodal 2D (WebGL2 / GLSL)', run: () => s.setWorkspace('shader') },
      { id: 'ws-phys', category: 'Espace', label: 'Aller à Physique 2D Temps Réel (Verlet / Spring Bones)', run: () => s.setWorkspace('physics') },
      { id: 'ws-scene', category: 'Espace', label: 'Aller à Cinéma & GI 2D (Raycast / Audio / LUT)', run: () => s.setWorkspace('scene') },
      { id: 'ws-play', category: 'Espace', label: 'Aller à Monde & Playtest Jouable', shortcut: 'F5', run: () => s.setWorkspace('playtest') },
      { id: 'ws-mocap', category: 'Espace', label: 'Aller à Mocap 2D Live & Rotoscopie', run: () => s.setWorkspace('mocap') },
      { id: 'ws-sfx', category: 'Espace', label: 'Aller au SFX & Audio Synth Lab', run: () => s.setWorkspace('sfx') },
      { id: 'ws-collab', category: 'Espace', label: 'Aller à Collaboration Temps Réel LAN (Co-op)', run: () => s.setWorkspace('collab') },
      { id: 'ws-script', category: 'Espace', label: 'Aller à Script Studio (JS/TS & Plugins)', run: () => s.setWorkspace('script') },
      { id: 'ws-lib', category: 'Espace', label: 'Aller à Bibliothèque MIT', run: () => s.setWorkspace('library') },
      { id: 'ws-export', category: 'Espace', label: 'Aller à Exportation / Atlas / Live-Sync', run: () => s.setWorkspace('export') },
      { id: 'ws-ai', category: 'Espace', label: 'Aller à IA locale (détourage, upscale, depth, RIFE)', run: () => s.setWorkspace('ai') },
      { id: 'ws-comp', category: 'Espace', label: 'Aller au Compositeur nodal (chroma key, DoF, LUT .cube)', run: () => s.setWorkspace('compositor') },
      { id: 'ws-fluid', category: 'Espace', label: 'Aller aux Fluides Navier-Stokes', run: () => s.setWorkspace('fluid') },
      { id: 'ws-daw', category: 'Espace', label: 'Aller au Studio musical (Piano Roll, Tracker, SoundFont)', run: () => s.setWorkspace('daw') },
      { id: 'ws-paint', category: 'Espace', label: 'Aller à Peinture HD et manga', run: () => s.setWorkspace('paint') },
      { id: 'ws-story', category: 'Espace', label: 'Aller au Storyboard et animatic', run: () => s.setWorkspace('storyboard') },
      { id: 'ws-vault', category: 'Espace', label: 'Aller au Coffre d’assets et au manuel', run: () => s.setWorkspace('vault') },
      ...(['giant', 'autocolor', 'retouch', 'references', 'mesh', 'statemachine', 'vtuber', 'stage25d', 'titles', 'tracker', 'grade', 'forge', 'reactive', 'timelapse', 'plugins', 'health', 'voxel', 'lowpoly', 'sand', 'blueprint', 'dialogue', 'world', 'ui', 'look', 'versions', 'queue', 'director', 'cut', 'colors'] as const).map((w) => ({ id: `ws-${w}`, category: 'Espace', label: `Aller à ${MODULES[w].label} (${MODULES[w].hint})`, run: () => s.setWorkspace(w) })),
      { id: 'ws-mcp', category: 'MCP & IA', label: 'Ouvrir le panneau des agents IA (MCP)', run: () => s.setWorkspace('mcp') },
      { id: 'mode-vec', category: 'Mode', label: 'Activer Plume Vectorielle (Bézier)', run: () => { s.setWorkspace('draw'); s.setDrawSubMode('vector'); } },
      { id: 'mode-hit', category: 'Mode', label: 'Activer Éditeur Hitboxes & Sockets', run: () => { s.setWorkspace('draw'); s.setDrawSubMode('hitbox'); } },
      { id: 'modal-batch', category: 'Dev', label: 'Ouvrir Traitement par Lots (Batch CLI)...', run: () => s.setModal('showBatchModal', true) },
      { id: 'modal-codegen', category: 'Dev', label: 'Générer Code d’Intégration (Unity/Godot/Phaser/Pygame)...', run: () => s.setModal('showCodeGenModal', true) },
      { id: 'modal-compare', category: 'Versions', label: 'Comparateur Avant / Après (Snapshots)', run: () => s.setModal('showCompareModal', true) },
      { id: 'tool-pencil', category: 'Outil', label: 'Crayon Pixel-Perfect', shortcut: 'B', run: () => { s.setWorkspace('draw'); s.setActiveTool('pencil'); } },
      { id: 'tool-eraser', category: 'Outil', label: 'Gomme', shortcut: 'E', run: () => { s.setWorkspace('draw'); s.setActiveTool('eraser'); } },
      { id: 'tool-bucket', category: 'Outil', label: 'Pot de peinture', shortcut: 'G', run: () => { s.setWorkspace('draw'); s.setActiveTool('bucket'); } },
      { id: 'tool-gradient', category: 'Outil', label: 'Dégradé tramé (Dithered Gradient)', shortcut: 'J', run: () => { s.setWorkspace('draw'); s.setActiveTool('gradient'); } },
      { id: 'tool-shade', category: 'Outil', label: 'Shading Ink (Éclaircir / Assombrir)', shortcut: 'S', run: () => { s.setWorkspace('draw'); s.setActiveTool('shade'); } },
      { id: 'tool-brush', category: 'Outil', label: 'Capturer la sélection comme pinceau', run: () => s.captureSelectionAsBrush() },
      { id: 'mosaic', category: 'Affichage', label: 'Basculer Vue Mosaïque 3×3 (Seamless)', run: () => { const next = !s.mosaicView; s.setLayout({ mosaicView: next }); s.setTileWrap(next); } },
      { id: 'rulers', category: 'Affichage', label: 'Basculer Règles graduées', run: () => s.setLayout({ showRulers: !s.showRulers }) },
      { id: 'transform', category: 'Image', label: 'Transformation précise (RotSprite / Skew / Scale2x)', shortcut: 'Ctrl+T', run: () => s.setModal('showTransformModal', true) },
      { id: 'outline-1', category: 'FX', label: 'Contour Auto 1px (1 clic)', run: () => s.applyFilterToActiveCel((im) => applyAutoOutline(im, { r: 10, g: 10, b: 14, a: 255 }, 1, 4, false), false, 'Contour 1px') },
      { id: 'clean', category: 'FX', label: 'Nettoyer pixels isolés', run: () => s.applyFilterToActiveCel((im) => cleanStrayPixels(im), false, 'Nettoyage') },
      { id: 'skin-gameboy', category: 'Palette Swap', label: 'Skin → Palette GameBoy DMG (toutes frames)', run: () => s.applyFilterToActiveCel((im) => applyPaletteRemapByLuminance(im, PALETTES.find((p) => p.id === 'gameboy-dmg')!.colors), true, 'Skin GameBoy') },
      { id: 'skin-cyber', category: 'Palette Swap', label: 'Skin → Palette Cyberpunk Neon (toutes frames)', run: () => s.applyFilterToActiveCel((im) => applyPaletteRemapByLuminance(im, PALETTES.find((p) => p.id === 'cyberpunk-neon')!.colors), true, 'Skin Cyberpunk') },
      { id: 'anim-idle', category: 'Auto-Anim', label: 'Générer Respiration Idle (6f)', run: () => s.replaceFramesWithSequence(generateAutoAnimation(s.getCompositeFrame(s.activeFrameIndex), 'idleBreathe', { framesCount: 6 }), 'Idle') },
      { id: 'anim-squish', category: 'Auto-Anim', label: 'Générer Squish & Stretch (6f)', run: () => s.replaceFramesWithSequence(generateAutoAnimation(s.getCompositeFrame(s.activeFrameIndex), 'squishStretch', { framesCount: 6 }), 'Squish') },
      { id: 'layer-add', category: 'Calque', label: 'Nouveau calque', run: () => s.addLayer() },
      { id: 'group-add', category: 'Calque', label: 'Nouveau groupe de calques', run: () => s.addLayerGroup() },
      { id: 'mask-add', category: 'Calque', label: 'Ajouter un masque de fusion', run: () => s.addLayerMask(s.activeLayerId) },
      { id: 'flip-x', category: 'Image', label: 'Miroir Horizontal', run: () => s.flipSelection('x') },
      { id: 'flip-y', category: 'Image', label: 'Miroir Vertical', run: () => s.flipSelection('y') },
      { id: 'rot-90', category: 'Image', label: 'Rotation 90° Horaire', run: () => s.rotateSelection90(true) },
      { id: 'undo', category: 'Édition', label: 'Annuler', shortcut: 'Ctrl+Z', run: () => s.undo() },
      { id: 'redo', category: 'Édition', label: 'Rétablir', shortcut: 'Ctrl+Y', run: () => s.redo() },
      { id: 'prefs', category: 'Système', label: 'Préférences & Raccourcis', shortcut: 'Ctrl+,', run: () => s.setModal('showPreferencesModal', true) },
      { id: 'about', category: 'Aide', label: 'À propos de Kroma2D Studio', run: () => s.setModal('showAboutModal', true) },
    ],
    [s]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.label.toLowerCase().includes(q) || c.category.toLowerCase().includes(q));
  }, [commands, query]);

  useEffect(() => {
    if (s.showCommandPalette) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [s.showCommandPalette]);

  if (!s.showCommandPalette) return null;

  const exec = (item?: CommandItem) => {
    if (!item) return;
    s.setModal('showCommandPalette', false);
    item.run();
  };

  return (
    <div
      className="fixed inset-0 bg-black/55 flex items-start justify-center pt-20 z-[70]"
      onClick={() => s.setModal('showCommandPalette', false)}
    >
      <div
        className="w-[520px] bg-[#222225] border border-[#4a4a52] rounded-[4px] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3 py-2 border-b border-[#333338] bg-[#1b1b1e]">
          <Search size={13} className="text-[#71717a]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActiveIdx(0); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') s.setModal('showCommandPalette', false);
              else if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx((i) => Math.min(filtered.length - 1, i + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx((i) => Math.max(0, i - 1)); }
              else if (e.key === 'Enter') exec(filtered[activeIdx]);
            }}
            placeholder="Rechercher un outil, effet, export, preset... (Ctrl+K)"
            className="flex-1 bg-transparent text-[12px] text-[#e4e4e7] outline-none placeholder:text-[#71717a]"
          />
          <span className="text-[9px] font-mono text-[#71717a]">ESC</span>
        </div>

        <div className="max-h-72 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-[11px] text-[#71717a]">Aucune commande trouvée</div>
          ) : (
            filtered.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => exec(cmd)}
                className={`w-full px-3 py-1.5 flex items-center justify-between text-left text-[11px] cursor-pointer ${
                  idx === activeIdx ? 'bg-[#3a3a40] text-white' : 'text-[#d4d4d8]'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <span className="text-[9px] uppercase tracking-wider text-[#71717a] w-20 shrink-0">{cmd.category}</span>
                  <span className="truncate">{cmd.label}</span>
                </span>
                {cmd.shortcut && (
                  <span className="text-[9px] font-mono px-1.5 py-[1px] rounded-[2px] bg-[#18181a] border border-[#333338] text-[#a1a1aa]">
                    {cmd.shortcut}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
