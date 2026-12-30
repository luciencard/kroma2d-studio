import React, { useEffect, useRef, useState } from 'react';
import { Redo2, Undo2 } from 'lucide-react';
import { GROUPS, groupOf } from './apex/modules';
import { openGroup } from './apex/WorkspaceHost';
import { useLayoutStore } from '../store/useApexStore';
import { pickAndImport, projectJson } from '../engine/projectIO';
import { useStudioStore } from '../store/useStudioStore';
import { deserializeProject, saveBytesSmart } from '../engine/exportEngine';
import { useQaStore } from '../store/useQaStore';
import { CVD_LABEL, GUIDES } from '../engine/screenQa';
import { autoTrimImageData, centerAlignImageData, getOpaqueBounds } from '../engine/pixelOps';

type MenuKey = 'file' | 'edit' | 'image' | 'layer' | 'view' | 'help' | null;

export const TopBar: React.FC = () => {
  const s = useStudioStore(), qa = useQaStore();
  const layoutGroup = useLayoutStore((l) => l.group), group = groupOf(s.workspace, layoutGroup);
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => { const n = navRef.current, a = n?.querySelector<HTMLElement>('[data-active]'); if (n && a) { const r = a.getBoundingClientRect(), q = n.getBoundingClientRect(); n.scrollLeft += r.left + r.width / 2 - q.left - q.width / 2; } }, [s.workspace]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpenMenu(null);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  const handleOpenProject = async () => {
    setOpenMenu(null);
    if (window.kromaAPI) {
      const res = await window.kromaAPI.openProject();
      if (!res.canceled && res.content) {
        try {
          const data = await deserializeProject(res.content);
          s.loadProjectData(data);
          s.addToast(`Projet "${data.projectName}" ouvert`, 'success');
        } catch (err: any) {
          s.addToast(`Erreur ouverture : ${err.message}`, 'error');
        }
      }
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.k2d,.p2d,.json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const data = await deserializeProject(await f.text());
      s.loadProjectData(data);
    };
    input.click();
  };

  const handleSaveProject = async () => {
    setOpenMenu(null);
    const json = projectJson();
    const safeName = `${s.projectName.replace(/[^a-zA-Z0-9_-]/g, '_')}.k2d`;
    const res = await saveBytesSmart(
      json,
      safeName,
      [{ name: 'Projet Kroma2D Studio', extensions: ['k2d', 'json'] }],
      'application/json'
    );
    if (res.saved) { s.markClean(); s.addToast(`Projet enregistré (${safeName})`, 'success', res.filePath); }
  };

  const handleAutoTrim = () => {
    setOpenMenu(null);
    const comp = s.getCompositeFrame(s.activeFrameIndex);
    const b = getOpaqueBounds(comp, 10);
    if (!b) return;
    s.transformProjectCanvas(b.w, b.h, (img) => autoTrimImageData(img, 10), `Trim ${b.w}×${b.h}`);
  };

  const handleCenterSprite = () => {
    setOpenMenu(null);
    s.applyFilterToActiveCel(
      (img) => centerAlignImageData(autoTrimImageData(img, 10), s.width, s.height, 'bottom-center'),
      false,
      'Centrer sprite'
    );
  };

  const MenuItem: React.FC<{ label: string; shortcut?: string; onClick: () => void; disabled?: boolean }> = ({
    label,
    shortcut,
    onClick,
    disabled,
  }) => (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="w-full px-3 py-1 text-left text-[11px] text-[#d4d4d8] hover:bg-[#3a3a40] hover:text-white disabled:opacity-35 flex items-center justify-between gap-4 cursor-pointer"
    >
      <span>{label}</span>
      {shortcut && <span className="text-[10px] text-[#71717a] font-mono">{shortcut}</span>}
    </button>
  );

  const Divider = () => <div className="h-px bg-[#333338] my-1" />;

  return (
    <header className="h-[32px] bg-[#222225] border-b border-[#333338] flex items-center px-2 gap-1.5 shrink-0 z-30 select-none">
      {/* Compact neutral app mark */}
      <div className="flex items-center gap-1.5 pr-2 border-r border-[#333338]">
        <div className="w-[22px] h-[18px] rounded-[2px] bg-[#2e2e32] border border-[#4a4a52] flex items-center justify-center text-[8px] font-bold tracking-tighter text-[#e4e4e7]">
          K2D
        </div>
        <span className="text-[11px] font-semibold text-[#e4e4e7] tracking-tight hidden 2xl:inline">
          Kroma2D
        </span>
      </div>

      {/* Native-style compact menus */}
      <div ref={menuRef} className="flex items-center gap-0.5 pr-2 border-r border-[#333338] relative">
        {(
          [
            { key: 'file', label: s.language === 'fr' ? 'Fichier' : 'File' },
            { key: 'edit', label: s.language === 'fr' ? 'Édition' : 'Edit' },
            { key: 'image', label: 'Image' },
            { key: 'layer', label: s.language === 'fr' ? 'Calque' : 'Layer' },
            { key: 'view', label: s.language === 'fr' ? 'Affichage' : 'View' },
            { key: 'help', label: s.language === 'fr' ? 'Aide' : 'Help' },
          ] as { key: 'file' | 'edit' | 'image' | 'layer' | 'view' | 'help'; label: string }[]
        ).map((m) => (
          <div key={m.key} className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === m.key ? null : m.key)}
              onMouseEnter={() => openMenu && setOpenMenu(m.key)}
              className={`px-2 py-1 text-[11px] rounded-[2px] cursor-pointer ${
                openMenu === m.key
                  ? 'bg-[#3a3a40] text-white'
                  : 'text-[#a1a1aa] hover:bg-[#2e2e32] hover:text-[#e4e4e7]'
              }`}
            >
              {m.label}
            </button>

            {openMenu === m.key && (
              <div className="absolute left-0 top-[26px] w-56 bg-[#222225] border border-[#424249] rounded-[3px] shadow-2xl py-1 z-50">
                {m.key === 'file' && (
                  <>
                    <MenuItem label="Nouveau projet..." shortcut="Ctrl+N" onClick={() => { setOpenMenu(null); s.setShowNewProjectModal(true); }} />
                    <MenuItem label="Ouvrir projet (.k2d)..." shortcut="Ctrl+O" onClick={handleOpenProject} />
                    <MenuItem label="Importer (Aseprite, PSD, SVG, Spine…)" onClick={() => { setOpenMenu(null); void pickAndImport(); }} />
                    <Divider />
                    <MenuItem label="Enregistrer projet (.k2d)" shortcut="Ctrl+S" onClick={handleSaveProject} />
                    <MenuItem label="Centre d'exportation..." onClick={() => { setOpenMenu(null); s.setWorkspace('export'); }} />
                    <Divider />
                    <MenuItem label="Traitement par Lots (Batch CLI)..." onClick={() => { setOpenMenu(null); s.setModal('showBatchModal', true); }} />
                    <MenuItem label="Générer le Code d'Intégration..." onClick={() => { setOpenMenu(null); s.setModal('showCodeGenModal', true); }} />
                  </>
                )}
                {m.key === 'edit' && (
                  <>
                    <MenuItem label="Annuler" shortcut="Ctrl+Z" disabled={s.historyIndex <= 0} onClick={() => { setOpenMenu(null); s.undo(); }} />
                    <MenuItem label="Rétablir" shortcut="Ctrl+Y" disabled={s.historyIndex >= s.history.length - 1} onClick={() => { setOpenMenu(null); s.redo(); }} />
                    <Divider />
                    <MenuItem label="Copier" shortcut="Ctrl+C" onClick={() => { setOpenMenu(null); s.copySelection(); }} />
                    <MenuItem label="Couper" shortcut="Ctrl+X" disabled={!s.selection} onClick={() => { setOpenMenu(null); s.cutSelection(); }} />
                    <MenuItem label="Coller" shortcut="Ctrl+V" disabled={!s.clipboard} onClick={() => { setOpenMenu(null); s.pasteClipboard(); }} />
                    <MenuItem label="Effacer sélection" shortcut="Suppr" disabled={!s.selection} onClick={() => { setOpenMenu(null); s.deleteSelection(); }} />
                    <Divider />
                    <MenuItem label="Tout sélectionner" shortcut="Ctrl+A" onClick={() => { setOpenMenu(null); s.selectAll(); }} />
                    <MenuItem label="Inverser sélection" shortcut="Ctrl+Shift+I" onClick={() => { setOpenMenu(null); s.invertSelection(); }} />
                    <MenuItem label="Désélectionner" shortcut="Ctrl+D" disabled={!s.selection} onClick={() => { setOpenMenu(null); s.setSelection(null); }} />
                    <Divider />
                    <MenuItem label="Palette de commandes..." shortcut="Ctrl+K" onClick={() => { setOpenMenu(null); s.setModal('showCommandPalette', true); }} />
                    <MenuItem label="Préférences..." shortcut="Ctrl+," onClick={() => { setOpenMenu(null); s.setModal('showPreferencesModal', true); }} />
                  </>
                )}
                {m.key === 'image' && (
                  <>
                    <MenuItem label="Miroir Horizontal" onClick={() => { setOpenMenu(null); s.flipSelection('x'); }} />
                    <MenuItem label="Miroir Vertical" onClick={() => { setOpenMenu(null); s.flipSelection('y'); }} />
                    <MenuItem label="Rotation 90° Horaire" onClick={() => { setOpenMenu(null); s.rotateSelection90(true); }} />
                    <MenuItem label="Rotation 90° Anti-horaire" onClick={() => { setOpenMenu(null); s.rotateSelection90(false); }} />
                    <MenuItem label="Transformer (RotSprite / Skew / Scale2x)..." shortcut="Ctrl+T" onClick={() => { setOpenMenu(null); s.setModal('showTransformModal', true); }} />
                    <Divider />
                    <MenuItem label="Recadrer sur la sélection" disabled={!s.selection} onClick={() => { setOpenMenu(null); s.cropToSelection(); }} />
                    <MenuItem label="Recadrage Auto (Trim)" onClick={handleAutoTrim} />
                    <MenuItem label="Centrer le sprite" onClick={handleCenterSprite} />
                  </>
                )}
                {m.key === 'layer' && (
                  <>
                    <MenuItem label="Nouveau calque" onClick={() => { setOpenMenu(null); s.addLayer(); }} />
                    <MenuItem label="Nouveau calque vectoriel (Bézier)" onClick={() => { setOpenMenu(null); s.addVectorLayer(); }} />
                    <MenuItem label="Nouveau groupe" onClick={() => { setOpenMenu(null); s.addLayerGroup(); }} />
                    <MenuItem label="Ajouter un masque" onClick={() => { setOpenMenu(null); s.addLayerMask(s.activeLayerId); }} />
                    <MenuItem label={`${s.layers.find((l) => l.id === s.activeLayerId)?.clip ? '✓ ' : ''}Écrêter par le calque du dessous`} onClick={() => { setOpenMenu(null); s.updateLayer(s.activeLayerId, { clip: !s.layers.find((l) => l.id === s.activeLayerId)?.clip }); s.recordHistory('Écrêtage'); }} />
                    <MenuItem label="Calques de réglage..." onClick={() => { setOpenMenu(null); s.setWorkspace('grade'); }} />
                    <Divider />
                    <MenuItem label="Dupliquer calque actif" onClick={() => { setOpenMenu(null); s.duplicateLayer(s.activeLayerId); }} />
                    <MenuItem label="Fusionner vers le bas" onClick={() => { setOpenMenu(null); s.mergeLayerDown(s.activeLayerId); }} />
                  </>
                )}
                {m.key === 'view' && (
                  <>
                    <MenuItem label={s.showGrid ? '✓ Grille pixel' : 'Grille pixel'} onClick={() => { setOpenMenu(null); s.setShowGrid(!s.showGrid); }} />
                    <MenuItem label={s.showRulers ? '✓ Règles graduées' : 'Règles graduées'} onClick={() => { setOpenMenu(null); s.setLayout({ showRulers: !s.showRulers }); }} />
                    <MenuItem label={s.previewFloating ? '✓ Aperçu flottant' : 'Aperçu flottant'} onClick={() => { setOpenMenu(null); s.setLayout({ previewFloating: !s.previewFloating }); }} />
                    <MenuItem label={s.showDpad ? '✓ Pad navigation' : 'Pad navigation'} onClick={() => { setOpenMenu(null); s.setShowDpad(!s.showDpad); }} />
                    <MenuItem label={s.mosaicView ? '✓ Vue Mosaïque 3×3' : 'Vue Mosaïque 3×3'} onClick={() => { setOpenMenu(null); s.setLayout({ mosaicView: !s.mosaicView }); }} />
                    <Divider />
                    <MenuItem label="Grille tuiles 8×8" onClick={() => { setOpenMenu(null); s.setLayout({ tileGridSize: s.tileGridSize === 8 ? 0 : 8 }); }} />
                    <MenuItem label="Grille tuiles 16×16" onClick={() => { setOpenMenu(null); s.setLayout({ tileGridSize: s.tileGridSize === 16 ? 0 : 16 }); }} />
                    <Divider />
                    <MenuItem label={qa.silhouette ? '✓ Silhouette' : 'Silhouette'} onClick={() => { setOpenMenu(null); qa.set({ silhouette: !qa.silhouette }); }} />
                    {(['protan', 'deutan', 'tritan'] as const).map((k) => <MenuItem key={k} label={`${qa.cvd === k ? '✓ ' : ''}Vision : ${CVD_LABEL[k]}`} onClick={() => { setOpenMenu(null); qa.set({ cvd: qa.cvd === k ? 'none' : k }); }} />)}
                    {Object.entries(GUIDES).map(([k, g]) => <MenuItem key={k} label={`${qa.guide === k ? '✓ ' : ''}Repères ${g.label}`} onClick={() => { setOpenMenu(null); qa.set({ guide: qa.guide === k ? '' : k }); }} />)}
                    <MenuItem label={qa.screen ? '✓ Écran cathodique' : 'Écran cathodique'} onClick={() => { setOpenMenu(null); qa.set({ screen: qa.screen ? '' : 'crt' }); }} />
                    <Divider />
                    <MenuItem label="Réinitialiser vue" onClick={() => { setOpenMenu(null); s.resetView(); }} />
                  </>
                )}
                {m.key === 'help' && (
                  <>
                    <MenuItem label="Palette de commandes" shortcut="Ctrl+K" onClick={() => { setOpenMenu(null); s.setModal('showCommandPalette', true); }} />
                    <MenuItem label="Préférences & Raccourcis" shortcut="Ctrl+," onClick={() => { setOpenMenu(null); s.setModal('showPreferencesModal', true); }} />
                    <Divider />
                    <MenuItem label="À propos de Kroma2D Studio..." onClick={() => { setOpenMenu(null); s.setModal('showAboutModal', true); }} />
                  </>
                )}
              </div>
            )}
          </div>
        ))}

        <div className="h-3.5 w-px bg-[#333338] mx-1" />

        <button
          type="button"
          onClick={s.undo}
          disabled={s.historyIndex <= 0}
          title="Annuler (Ctrl+Z)"
          className="w-[22px] h-[22px] rounded-[2px] flex items-center justify-center hover:bg-[#2e2e32] disabled:opacity-25 text-[#a1a1aa] hover:text-white cursor-pointer"
        >
          <Undo2 size={12} />
        </button>
        <button
          type="button"
          onClick={s.redo}
          disabled={s.historyIndex >= s.history.length - 1}
          title="Rétablir (Ctrl+Y)"
          className="w-[22px] h-[22px] rounded-[2px] flex items-center justify-center hover:bg-[#2e2e32] disabled:opacity-25 text-[#a1a1aa] hover:text-white cursor-pointer"
        >
          <Redo2 size={12} />
        </button>
      </div>

      <nav ref={navRef} onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY; }} aria-label="Espaces de travail" className="flex items-center gap-[2px] flex-1 min-w-0 overflow-x-auto no-scrollbar">
        {GROUPS.map((g, i) => {
          const active = group === g.id;
          return (
            <button key={g.id} type="button" data-active={active || undefined} title={`Ctrl+Alt+${i + 1}`} onClick={() => openGroup(g.id)} className={`h-[24px] px-2.5 rounded-[3px] text-[11px] whitespace-nowrap cursor-pointer border ${g.id === 'studio' ? 'ml-auto' : ''} ${active ? 'bg-[#3a3a40] text-white font-medium border-[#52525b]' : 'text-[#a1a1aa] hover:text-[#e4e4e7] hover:bg-[#2a2a2e] border-transparent'}`}>
              {g.label}
            </button>
          );
        })}
      </nav>

      {/* Compact right controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => s.setModal('showCommandPalette', true)}
          title="Palette de commandes (Ctrl+K)"
          className="h-[22px] px-2 rounded-[3px] bg-[#1b1b1e] hover:bg-[#2e2e32] border border-[#333338] text-[10px] font-mono text-[#a1a1aa] hover:text-[#e4e4e7] cursor-pointer"
        >
          Ctrl+K
        </button>
        <button
          type="button"
          onClick={() => s.setLanguage(s.language === 'fr' ? 'en' : 'fr')}
          className="h-[22px] px-2 rounded-[3px] bg-[#2e2e32] hover:bg-[#3a3a40] border border-[#3a3a40] text-[10px] font-semibold text-[#e4e4e7] cursor-pointer"
        >
          {s.language.toUpperCase()}
        </button>
      </div>
    </header>
  );
};
