import React, { useState } from 'react';
import { RotateCcw, Trash2, X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { BlenderSlider, ProButton, ProSegmented, ProToggle } from './ui/ProControls';

const KEY_LABELS: Record<string, string> = {
  pencil: 'Crayon',
  eraser: 'Gomme',
  bucket: 'Remplissage',
  eyedropper: 'Pipette',
  line: 'Ligne',
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  dither: 'Tramage',
  shade: 'Shading Ink',
  gradient: 'Dégradé tramé',
  customBrush: 'Pinceau perso',
  tileStamp: 'Placement tuile',
  selectRect: 'Sélection Rect.',
  magicWand: 'Baguette magique',
  move: 'Déplacer',
  swapColors: 'Inverser couleurs',
};

export const PreferencesModal: React.FC = () => {
  const s = useStudioStore();
  const [tab, setTab] = useState<'keys' | 'canvas' | 'system'>('keys');
  const [listeningKey, setListeningKey] = useState<string | null>(null);

  if (!s.showPreferencesModal) return null;

  const p = s.preferences;

  const handleClearCache = async () => {
    if (window.kromaAPI) {
      const res = await window.kromaAPI.cacheClear();
      s.addToast(`Cache nettoyé (${Math.round(res.freedBytes / 1024)} KB libérés)`, 'success');
    } else {
      s.addToast('Cache mémoire vidé', 'info');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/65 flex items-center justify-center z-50">
      <div className="w-[540px] max-h-[82vh] bg-[#222225] border border-[#424249] rounded-[4px] shadow-2xl flex flex-col overflow-hidden">
        <div className="h-[32px] px-3 bg-[#26262a] border-b border-[#333338] flex items-center justify-between shrink-0">
          <span className="text-[12px] font-semibold text-[#e4e4e7]">Préférences — Kroma2D Studio</span>
          <button type="button" onClick={() => s.setModal('showPreferencesModal', false)} className="text-[#a1a1aa] hover:text-white cursor-pointer">
            <X size={14} />
          </button>
        </div>

        <div className="px-3 py-2 border-b border-[#333338] bg-[#1e1e21] shrink-0">
          <ProSegmented
            className="w-full"
            value={tab}
            options={[
              { value: 'keys', label: 'Raccourcis clavier' },
              { value: 'canvas', label: 'Grille & Canvas' },
              { value: 'system', label: 'Auto-Save & Cache' },
            ]}
            onChange={(v) => setTab(v)}
          />
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 text-[11px]">
          {tab === 'keys' && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[#a1a1aa]">Cliquez sur un raccourci puis appuyez sur une touche pour le modifier.</span>
                <ProButton compact onClick={s.resetKeybindings}>
                  <RotateCcw size={10} /> Défaut
                </ProButton>
              </div>
              <div className="divide-y divide-[#2e2e32] border border-[#333338] rounded-[3px] bg-[#1b1b1e]">
                {Object.entries(KEY_LABELS).map(([action, label]) => (
                  <div key={action} className="px-2.5 py-1.5 flex items-center justify-between">
                    <span className="text-[#d4d4d8]">{label}</span>
                    <button
                      type="button"
                      onClick={() => setListeningKey(listeningKey === action ? null : action)}
                      onKeyDown={(e) => {
                        if (listeningKey !== action) return;
                        e.preventDefault();
                        e.stopPropagation();
                        if (e.key !== 'Escape') {
                          s.updatePreferences({
                            keybindings: { ...p.keybindings, [action]: e.key.toLowerCase() },
                          });
                        }
                        setListeningKey(null);
                      }}
                      className={`min-w-[64px] px-2 py-0.5 rounded-[2px] font-mono text-[10px] border cursor-pointer uppercase ${
                        listeningKey === action
                          ? 'bg-[#e4e4e7] text-[#18181a] border-[#e4e4e7]'
                          : 'bg-[#2e2e32] text-[#e4e4e7] border-[#424249]'
                      }`}
                    >
                      {listeningKey === action ? '...' : p.keybindings[action] || '—'}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'canvas' && (
            <div className="space-y-3">
              <div className="space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-[#71717a] font-semibold">Contraste du damier</span>
                <ProSegmented
                  className="w-full"
                  value={p.checkerTheme}
                  options={[
                    { value: 'dark', label: 'Sombre (Pro)' },
                    { value: 'medium', label: 'Moyen' },
                    { value: 'light', label: 'Clair' },
                  ]}
                  onChange={(v) => s.updatePreferences({ checkerTheme: v })}
                />
              </div>
              <BlenderSlider
                label="Opacité grille pixel"
                value={Math.round(p.gridOpacity * 100)}
                min={2}
                max={35}
                unit="%"
                onChange={(v) => s.updatePreferences({ gridOpacity: v / 100 })}
              />
              <div className="space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-[#71717a] font-semibold">Grille tuiles par défaut</span>
                <ProSegmented
                  className="w-full"
                  value={String(p.defaultTileGrid)}
                  options={[
                    { value: '0', label: 'Aucune' },
                    { value: '8', label: '8×8' },
                    { value: '16', label: '16×16' },
                    { value: '32', label: '32×32' },
                  ]}
                  onChange={(v) => {
                    s.updatePreferences({ defaultTileGrid: Number(v) });
                    s.setLayout({ tileGridSize: Number(v) });
                  }}
                />
              </div>
            </div>
          )}

          {tab === 'system' && (
            <div className="space-y-3">
              <ProToggle
                checked={p.autoSaveEnabled}
                onChange={(v) => s.updatePreferences({ autoSaveEnabled: v })}
                label="Activer la sauvegarde automatique (récupération crash)"
              />
              <BlenderSlider
                label="Intervalle Auto-Save"
                value={p.autoSaveIntervalSec}
                min={15}
                max={300}
                step={15}
                unit="s"
                onChange={(v) => s.updatePreferences({ autoSaveIntervalSec: v })}
              />
              <BlenderSlider
                label="Étapes max. Historique (Undo)"
                value={p.maxHistorySteps}
                min={15}
                max={100}
                step={5}
                onChange={(v) => s.updatePreferences({ maxHistorySteps: v })}
              />
              <div className="pt-2 border-t border-[#333338] flex items-center justify-between">
                <span className="text-[#a1a1aa]">Vider les fichiers temporaires vidéo & autosave</span>
                <ProButton variant="danger" onClick={handleClearCache}>
                  <Trash2 size={11} /> Vider le cache
                </ProButton>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
