import React, { useEffect, useMemo, useState } from 'react';
import { Clapperboard, Download, Layers, Palette, Save, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { MIT_CATEGORIES, getMitAssets } from '../assets/mitAssetsData';
import { PALETTES } from '../assets/palettes';
import { PIXELART_ICONS, PIXEL_ICON_CATEGORIES, buildIconSvgString, rasterizeIconToImageData } from '../assets/pixelartIconsLoader';
import { useStudioStore } from '../store/useStudioStore';
import { MitAssetCategory, MitAssetDef, UserAssetRecord } from '../types/studio';
import { imageDataToDataURL, loadImageToImageData } from '../engine/pixelOps';
import { saveBytesSmart } from '../engine/exportEngine';
import { ProButton, ProColorButton, ProSegmented } from './ui/ProControls';

const AssetPreviewCard: React.FC<{
  asset: MitAssetDef;
  onOpen: () => void;
  onAddLayer: () => void;
  onAddScene: () => void;
}> = ({ asset, onOpen, onAddLayer, onAddScene }) => {
  const [fIdx, setFIdx] = useState(0);
  useEffect(() => {
    if (asset.frames.length <= 1) return;
    const t = window.setInterval(() => setFIdx((p) => (p + 1) % asset.frames.length), Math.max(80, Math.round(1000 / Math.max(1, asset.fps))));
    return () => window.clearInterval(t);
  }, [asset.frames.length, asset.fps]);

  const url = useMemo(() => imageDataToDataURL(asset.frames[fIdx] || asset.frames[0], 1), [asset, fIdx]);

  return (
    <div className="bg-[#222225] border border-[#333338] hover:border-[#52525b] rounded-[3px] overflow-hidden flex flex-col">
      <div className="h-24 checker-bg flex items-center justify-center p-2 relative border-b border-[#333338]">
        <img src={url} alt={asset.name} className="w-16 h-16 object-contain pixelated" />
        <span className="absolute top-1 left-1 px-1 py-[1px] rounded-[2px] bg-[#18181a]/90 border border-[#3a3a40] text-[#a1a1aa] text-[8px] font-mono">MIT</span>
        {asset.frames.length > 1 && (
          <span className="absolute top-1 right-1 px-1 py-[1px] rounded-[2px] bg-[#18181a]/90 border border-[#3a3a40] text-[#d4d4d8] text-[8px] font-mono">
            {asset.frames.length}f
          </span>
        )}
      </div>
      <div className="p-2 flex-1 flex flex-col gap-1.5">
        <div>
          <div className="text-[11px] font-semibold text-[#e4e4e7] truncate">{asset.name}</div>
          <div className="text-[9px] font-mono text-[#71717a]">{asset.width}×{asset.height} · {asset.fps} FPS</div>
        </div>
        <div className="grid grid-cols-3 gap-1 mt-auto">
          <ProButton compact variant="primary" className="col-span-2" onClick={onOpen}>Ouvrir</ProButton>
          <ProButton compact onClick={onAddLayer} title="Ajouter en calque"><Layers size={10} /></ProButton>
          <ProButton compact className="col-span-3" onClick={onAddScene}><Clapperboard size={10} /> Scène Vidéo</ProButton>
        </div>
      </div>
    </div>
  );
};

export const AssetLibraryWorkspace: React.FC = () => {
  const s = useStudioStore();
  const [tab, setTab] = useState<'sprites' | 'icons' | 'palettes' | 'user'>('sprites');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<MitAssetCategory | 'all'>('all');
  const [iconCat, setIconCat] = useState('Tout');
  const [iconColor, setIconColor] = useState('#e4e4e7');
  const [iconPageLimit, setIconPageLimit] = useState(120);
  const [showLicense, setShowLicense] = useState(false);
  const [userAssets, setUserAssets] = useState<UserAssetRecord[]>([]);

  const allSprites = useMemo(() => getMitAssets(), []);

  useEffect(() => {
    if (window.kromaAPI) window.kromaAPI.listUserAssets().then(setUserAssets).catch(() => {});
  }, [tab]);

  const filteredSprites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allSprites.filter((a) => {
      if (category !== 'all' && a.category !== category) return false;
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || a.nameEn.toLowerCase().includes(q) || a.tags.some((t) => t.toLowerCase().includes(q));
    });
  }, [allSprites, category, search]);

  const filteredIcons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PIXELART_ICONS.filter((ic) => {
      if (iconCat !== 'Tout' && ic.category !== iconCat) return false;
      if (!q) return true;
      return ic.name.toLowerCase().includes(q);
    });
  }, [iconCat, search]);

  const handleSaveCurrentToUser = async () => {
    const entry: UserAssetRecord = {
      id: `user-${Date.now()}`,
      name: s.projectName,
      width: s.width,
      height: s.height,
      fps: s.fps,
      framesBase64: s.getAllCompositeFrames().map((f) => imageDataToDataURL(f, 1)),
      createdAt: Date.now(),
      category: 'custom',
    };
    if (window.kromaAPI) {
      await window.kromaAPI.saveUserAsset(entry);
      setUserAssets(await window.kromaAPI.listUserAssets());
      s.addToast(`"${s.projectName}" sauvegardé`, 'success');
    } else {
      setUserAssets((p) => [entry, ...p]);
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      <div className="px-3 py-2 bg-[#222225] border-b border-[#333338] flex flex-wrap items-center justify-between gap-2">
        <ProSegmented
          value={tab}
          options={[
            { value: 'sprites', label: `Sprites MIT (${allSprites.length})` },
            { value: 'icons', label: `Icônes (${PIXELART_ICONS.length})` },
            { value: 'palettes', label: `Palettes (${PALETTES.length})` },
            { value: 'user', label: `Mes Assets (${userAssets.length})` },
          ]}
          onChange={(v) => setTab(v)}
        />

        <div className="flex items-center gap-2">
          {(tab === 'sprites' || tab === 'icons') && (
            <div className="relative">
              <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-[#71717a]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher..."
                className="h-[22px] pl-6 pr-2 rounded-[3px] bg-[#151517] border border-[#333338] text-[11px] w-44 outline-none focus:border-[#71717a]"
              />
            </div>
          )}
          <ProButton compact onClick={() => setShowLicense(true)}>
            <ShieldCheck size={11} /> Licence MIT
          </ProButton>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5">
        {tab === 'sprites' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1">
              {MIT_CATEGORIES.map((c) => (
                <ProButton key={c.id} compact active={category === c.id} onClick={() => setCategory(c.id)}>
                  {s.language === 'fr' ? c.labelFr : c.labelEn}
                </ProButton>
              ))}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-2.5">
              {filteredSprites.map((asset) => (
                <AssetPreviewCard
                  key={asset.id}
                  asset={asset}
                  onOpen={() => { s.loadFramesAsProject(asset.name, asset.frames, asset.fps, 'draw'); s.addToast(`"${asset.name}" ouvert`, 'success'); }}
                  onAddLayer={() => { s.addLayer(asset.name, asset.frames[0]); s.setWorkspace('draw'); }}
                  onAddScene={() => {
                    s.addSceneTrack({ name: asset.name, kind: 'mitAsset', mitAssetId: asset.id, visible: true, locked: false, x: 0, y: 0, scaleX: 6, scaleY: 6, rotation: 0, opacity: 1, flipX: false, flipY: false, animSpeed: 1, pixelated: true, keyframes: [] });
                    s.setWorkspace('scene');
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {tab === 'icons' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1">
                {PIXEL_ICON_CATEGORIES.map((c) => (
                  <ProButton key={c} compact active={iconCat === c} onClick={() => { setIconCat(c); setIconPageLimit(120); }}>{c}</ProButton>
                ))}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[#a1a1aa]">
                Couleur <ProColorButton value={iconColor} onChange={setIconColor} size={18} />
              </div>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-7 md:grid-cols-9 lg:grid-cols-12 gap-1.5">
              {filteredIcons.slice(0, iconPageLimit).map((ic) => (
                <div
                  key={ic.name}
                  onClick={async () => {
                    const img = await rasterizeIconToImageData(ic, 24, iconColor);
                    s.addLayer(ic.name, img);
                    s.setWorkspace('draw');
                    s.addToast(`Icône "${ic.name}" ajoutée`, 'success');
                  }}
                  title={`Ajouter "${ic.name}" en calque`}
                  className="bg-[#222225] border border-[#333338] hover:border-[#71717a] rounded-[3px] p-2 flex flex-col items-center gap-1 group cursor-pointer"
                >
                  <div className="w-6 h-6 flex items-center justify-center" dangerouslySetInnerHTML={{ __html: buildIconSvgString(ic, 22, iconColor) }} />
                  <span className="text-[9px] text-[#71717a] truncate w-full text-center">{ic.name}</span>
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await saveBytesSmart(buildIconSvgString(ic, 64, iconColor), `${ic.name}.svg`, [{ name: 'SVG', extensions: ['svg'] }], 'image/svg+xml');
                    }}
                    className="opacity-0 group-hover:opacity-100 text-[8px] text-[#d4d4d8] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <Download size={8} /> SVG
                  </button>
                </div>
              ))}
            </div>
            {filteredIcons.length > iconPageLimit && (
              <div className="text-center pt-1">
                <ProButton onClick={() => setIconPageLimit((p) => p + 180)}>
                  Afficher plus ({filteredIcons.length - iconPageLimit} restantes)
                </ProButton>
              </div>
            )}
          </div>
        )}

        {tab === 'palettes' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {PALETTES.map((p) => (
              <div key={p.id} className="bg-[#222225] border border-[#333338] rounded-[3px] p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[12px] font-semibold text-[#e4e4e7] flex items-center gap-1.5">
                      <Palette size={12} className="text-[#a1a1aa]" /> {p.name}
                    </div>
                    <div className="text-[10px] text-[#71717a]">{p.author} · {p.license} · {p.colors.length} coul.</div>
                  </div>
                  <ProButton compact onClick={() => { s.setActivePaletteId(p.id); s.setWorkspace('draw'); }}>Utiliser</ProButton>
                </div>
                <div className="flex flex-wrap gap-[2px]">
                  {p.colors.map((hex) => (
                    <div key={hex} className="w-5 h-5 rounded-[2px] border border-black/40" style={{ backgroundColor: hex }} title={hex} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'user' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#a1a1aa]">Bibliothèque locale persistante sur disque.</span>
              <ProButton variant="primary" onClick={handleSaveCurrentToUser}>
                <Save size={12} /> Sauver « {s.projectName} »
              </ProButton>
            </div>
            {userAssets.length === 0 ? (
              <div className="text-center py-12 text-[#71717a] text-xs">Aucun asset sauvegardé.</div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
                {userAssets.map((ua) => (
                  <div key={ua.id} className="bg-[#222225] border border-[#333338] rounded-[3px] overflow-hidden">
                    <div className="h-20 checker-bg flex items-center justify-center p-2 border-b border-[#333338]">
                      <img src={ua.framesBase64[0]} alt={ua.name} className="max-w-full max-h-full pixelated" />
                    </div>
                    <div className="p-2 space-y-1.5">
                      <div className="text-[11px] font-semibold truncate">{ua.name}</div>
                      <div className="text-[9px] font-mono text-[#71717a]">{ua.width}×{ua.height} · {ua.framesBase64.length}f</div>
                      <div className="flex gap-1">
                        <ProButton compact className="flex-1" onClick={async () => s.loadFramesAsProject(ua.name, await Promise.all(ua.framesBase64.map((u) => loadImageToImageData(u))), ua.fps, 'draw')}>Ouvrir</ProButton>
                        <ProButton compact variant="danger" onClick={async () => { if (window.kromaAPI) { await window.kromaAPI.deleteUserAsset(ua.id); setUserAssets(await window.kromaAPI.listUserAssets()); } }}><Trash2 size={10} /></ProButton>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {showLicense && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="w-[480px] bg-[#222225] border border-[#424249] rounded-[4px] shadow-2xl">
            <div className="h-[32px] px-3 border-b border-[#333338] flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#e4e4e7]">Licence MIT — Libre & Commercial</span>
              <button type="button" onClick={() => setShowLicense(false)} className="text-[#a1a1aa] hover:text-white cursor-pointer"><X size={14} /></button>
            </div>
            <div className="p-3.5 text-[11px] text-[#a1a1aa] space-y-2.5">
              <p>Tous les sprites, tuiles, VFX, icônes ({PIXELART_ICONS.length} issues de <em>pixelarticons</em> par Gerrit Halfmann) et palettes intégrés sont sous <strong className="text-[#e4e4e7]">Licence MIT</strong>. Le code de l’application Kroma2D Studio est aussi sous licence MIT.</p>
              <pre className="p-2.5 rounded-[2px] bg-[#151517] border border-[#333338] text-[10px] whitespace-pre-wrap text-[#a1a1aa]">
{`MIT License — Copyright (c) 2026 Kroma2D Studio (sprites et palettes)
Includes pixelarticons (MIT) by Gerrit Halfmann.`}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
