import React from 'react';
import { X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { ProButton } from './ui/ProControls';

export const AboutModal: React.FC = () => {
  const s = useStudioStore();
  if (!s.showAboutModal) return null;

  return (
    <div className="fixed inset-0 bg-black/65 flex items-center justify-center z-50">
      <div className="w-[400px] bg-[#222225] border border-[#424249] rounded-[4px] shadow-2xl overflow-hidden">
        <div className="h-[30px] px-3 bg-[#26262a] border-b border-[#333338] flex items-center justify-between">
          <span className="text-[12px] font-semibold text-[#e4e4e7]">À propos</span>
          <button type="button" onClick={() => s.setModal('showAboutModal', false)} className="text-[#a1a1aa] hover:text-white cursor-pointer">
            <X size={14} />
          </button>
        </div>

        <div className="p-4 space-y-3 text-[11px] text-[#a1a1aa]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[4px] bg-[#18181a] border border-[#4a4a52] flex items-center justify-center font-bold text-[#e4e4e7] text-sm">
              K2D
            </div>
            <div>
              <div className="text-[14px] font-semibold text-[#e4e4e7]">Kroma2D Studio</div>
              <div className="text-[10px] font-mono text-[#71717a]">Version 9.0.2 · © 2026 Kroma2D Studio, licence MIT</div>
            </div>
          </div>

          <p className="leading-relaxed">
            Suite desktop tout-en-un : Dessin Pixel & Vecteur, Rigging IK, Pont 3D→2D Multi-Pass (Three.js), Shader Graph Nodal WebGL2, Physique 2D Verlet/Ressorts, Éclairage Global 2D & Ombres Raycastées, Monde Auto-Tile & Playtest F5, Mocap 2D local, SFX Synth Lab, collaboration LAN, IA locale hors-ligne, compositeur nodal, fluides Navier-Stokes, studio musical SoundFont, peinture HD, manga, storyboard et MCP v3 (43 outils).
          </p>

          <div className="bg-[#1b1b1e] border border-[#333338] rounded-[3px] p-2.5 space-y-1 font-mono text-[10px]">
            <div>Projet : <span className="text-[#e4e4e7]">.k2d v6</span> (compatible v2 à v5 et .p2d)</div>
            <div>FFmpeg : <span className="text-[#e4e4e7]">{s.ffmpegAvailable ? 'Détecté (H.264 / H.265 / VP9 / Audio)' : 'Mode WebCodecs'}</span></div>
            <div>MCP v4 : <span className="text-[#e4e4e7]">{s.mcpRunning ? `En ligne (${s.mcpToolCount} outils)` : 'Arrêté'}</span></div>
          </div>

          <p className="leading-relaxed">
            Vos créations vous appartiennent. Le code de l’application est libre, sous licence MIT. Une version modifiée doit porter un autre nom. Les ressources d’autres auteurs gardent leur licence (Coffre, « Crédits et licences »).
          </p>

          <div className="flex justify-end">
            <ProButton variant="primary" onClick={() => s.setModal('showAboutModal', false)}>
              Fermer
            </ProButton>
          </div>
        </div>
      </div>
    </div>
  );
};
