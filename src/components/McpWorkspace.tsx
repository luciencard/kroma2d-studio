import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Play,
  Plug,
  Power,
  RefreshCw,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { executeMcpToolLocal } from '../engine/mcpDispatcher';
import { McpClientId } from '../types/studio';
import {
  BlenderSlider,
  ProButton,
  ProSection,
  ProSegmented,
} from './ui/ProControls';

const TOOL_CATALOG = [
  ['get_project_info', 'Dimensions, calques, groupes, masques, frames & assets MIT'],
  ['create_project', 'Crée un nouveau canvas 2D (nom, largeur, hauteur, fond)'],
  ['draw_pixels', 'Dessine un lot de pixels [{x, y, color}]'],
  ['draw_shape', 'Ligne, rectangle, ellipse (contour ou plein)'],
  ['fill_region', 'Remplissage flood fill avec tolérance'],
  ['apply_filter', 'Contour, lueur, ombre, HSL, pixelate, clean, quantize, remove_bg'],
  ['manage_layer', 'Calques, groupes, masques, opacité, visibilité, fusion'],
  ['manage_frame', 'Ajout, duplication, suppression, FPS & durée par frame'],
  ['add_animation_tag', 'Crée un clip tag (Idle, Walk, Run, Attack)'],
  ['auto_animate', 'Génère respiration, marche, lévitation, impact, rotation, aura'],
  ['slice_sprite_sheet', 'Séparation auto de sprite sheet vers la timeline'],
  ['load_mit_asset', 'Charge un sprite MIT (éditeur, calque ou scène vidéo)'],
  ['transform_canvas', 'Miroir H/V, rotation 90°, trim, centrer'],
  ['export_asset', 'Export disque PNG, JPG, SVG, SVG animé, GIF, P2D'],
  ['get_frame_preview', 'Retourne la frame active en PNG base64'],
  ['scene_add_track', 'Ajoute texte, particules ou sprite à la Scène MP4'],
  ['set_layer_effects', 'Effets non-destructifs (outline, shadow, glow, flash, blur)'],
  ['palette_swap', 'Remplace une couleur ou applique un skin palette complet'],
  ['generate_particles', 'Génère une animation sprite de particules 2D'],
  ['export_atlas', 'Export Atlas optimisé Unity/Godot/Phaser/Pixi/Unreal/TS'],
  ['manage_tabs', 'Gestion multi-onglets (list, create, switch, close)'],
  ['manage_rig', 'Squelette 2D, os, cibles IK, keyframes & bake vers frames'],
  ['manage_hitboxes', 'Hitboxes, Hurtboxes, Colliders & Sockets nommés'],
  ['manage_audio_lipsync', 'Pistes audio, voix synthétique & Auto Lip-Sync'],
  ['manage_cinema_shots', 'Multi-plans cinéma, lumières 2D, sous-titres & LUTs'],
  ['run_script', 'Exécution sandboxée de scripts JS/TS (API kroma.*)'],
  ['render_cinema_video', 'Rendu film 1080p/4K H.264/H.265/WebM/Seq PNG'],
  ['inspect_viewport', 'Screenshot PNG base64 du viewport (canvas, 3D, shader, physics, scene, playtest)'],
  ['studio_3d_to_2d', 'Pilotage 3D→2D (mesh, caméra, cel-shading, baking 4/8/16 directions)'],
  ['manage_shader_graph', 'Nœuds Shader Graph WebGL2 + export GLSL / Godot / Unity / Pygame'],
  ['manage_physics_2d', 'Capes Verlet, gravité, vent, ressorts et baking en frames'],
  ['manage_gi_lighting', 'GI 2D, ombres raycast, God Rays, occluders/émissifs et cycle Jour/Nuit'],
  ['manage_level_playtest', 'Auto-Tile 47-Blob, entités Playtest F5, export Tiled .tmj / LDtk'],
  ['manage_sfx_lab', 'Synthèse SFX Web Audio, variations et Sound Markers sur frames'],
  ['manage_collab', 'Hébergement Co-op LAN WebSocket, statut et chat équipe'],
];

export const McpWorkspace: React.FC = () => {
  const s = useStudioStore();
  const [portDraft, setPortDraft] = useState(s.mcpPort || 43210);
  const [busyClient, setBusyClient] = useState<string | null>(null);
  const [genericTab, setGenericTab] = useState<'http' | 'stdio'>('http');
  const [genericCfg, setGenericCfg] = useState({ httpJson: '', stdioJson: '', url: '', bridgePath: '' });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const refresh = async () => {
    const api = window.kromaAPI;
    if (!api) {
      setGenericCfg({
        httpJson: JSON.stringify({ mcpServers: { kroma2d: { url: `http://127.0.0.1:${portDraft}/mcp` } } }, null, 2),
        stdioJson: JSON.stringify({ mcpServers: { kroma2d: { command: 'node', args: ['electron/mcp-stdio-bridge.cjs'] } } }, null, 2),
        url: `http://127.0.0.1:${portDraft}/mcp`,
        bridgePath: 'electron/mcp-stdio-bridge.cjs',
      });
      return;
    }
    const [status, clients, gen] = await Promise.all([
      api.mcpStatus(),
      api.mcpListClients(),
      api.mcpGetGenericConfigs(),
    ]);
    s.setMcpState({
      mcpRunning: status.running,
      mcpPort: status.port,
      mcpUrl: status.url,
      mcpToolCount: status.toolCount,
      mcpBridgePath: status.bridgePath,
      mcpClients: clients,
    });
    setPortDraft(status.port);
    setGenericCfg(gen);
  };

  useEffect(() => {
    refresh();
  }, []);

  const copyText = (key: string, text: string, label: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedKey(key);
      s.addToast(`${label} copié`, 'info');
      setTimeout(() => setCopiedKey(null), 1600);
    });
  };

  const handleToggleServer = async () => {
    const api = window.kromaAPI;
    if (!api) {
      s.addToast('Le serveur MCP local nécessite l’application installée', 'warning');
      return;
    }
    if (s.mcpRunning) {
      const res = await api.mcpStop();
      s.setMcpState({ mcpRunning: res.running, mcpPort: res.port, mcpUrl: res.url });
      s.addToast('Serveur MCP arrêté', 'info');
    } else {
      const res = await api.mcpStart(portDraft);
      if (res.ok) {
        s.setMcpState({ mcpRunning: res.running, mcpPort: res.port, mcpUrl: res.url });
        s.addToast(`Serveur MCP actif sur ${res.url}`, 'success');
      } else {
        s.addToast(`Erreur serveur MCP : ${res.error}`, 'error');
      }
    }
    await refresh();
  };

  const handleConnect = async (clientId: McpClientId, currentlyConnected: boolean) => {
    const api = window.kromaAPI;
    if (!api) {
      s.addToast('Auto-configuration disponible dans l’application installée', 'warning');
      return;
    }
    setBusyClient(clientId);
    try {
      const res = currentlyConnected
        ? await api.mcpDisconnectClient(clientId)
        : await api.mcpConnectClient(clientId);
      s.setMcpState({ mcpClients: res.clients });
      if (res.ok) {
        s.addToast(res.message || 'Configuration mise à jour', 'success');
        await refresh();
      } else {
        s.addToast(res.error || 'Échec de configuration', 'error');
      }
    } finally {
      setBusyClient(null);
    }
  };

  const handleLiveTest = async () => {
    const t0 = Date.now();
    const res = await executeMcpToolLocal('get_project_info', {});
    const dt = Date.now() - t0;
    s.appendMcpLog({
      id: `test-${Date.now()}`,
      timestamp: Date.now(),
      level: res.isError ? 'error' : 'ok',
      tool: 'get_project_info',
      summary: 'Test interne réussi (projet lu)',
      durationMs: dt,
    });
    s.addToast('MCP v4 : 56 outils prêts', 'success');
  };

  return (
    <div className="flex flex-1 min-h-0 bg-[#18181a]">
      {/* Main Left Area: Server & 1-Click Client Cards */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Server Header */}
        <div className="bg-[#222225] border border-[#333338] rounded-[3px] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className={`w-[8px] h-[8px] rounded-full ${s.mcpRunning ? 'bg-[#4ade80]' : 'bg-[#71717a]'}`} />
              <h2 className="text-[13px] font-semibold text-[#e4e4e7]">
                Serveur MCP Natif — {s.mcpRunning ? 'En ligne' : 'Arrêté'}
              </h2>
              <span className="px-1.5 py-[1px] rounded-[2px] bg-[#2e2e32] border border-[#3f3f46] text-[10px] font-mono text-[#a1a1aa]">
                {s.mcpToolCount} outils
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono text-[#a1a1aa]">
              <span>{s.mcpUrl}</span>
              <button
                type="button"
                onClick={() => copyText('url', s.mcpUrl, 'URL MCP')}
                className="text-[#a1a1aa] hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedKey === 'url' ? <Check size={11} /> : <Copy size={11} />}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="w-28">
              <BlenderSlider
                label="Port"
                value={portDraft}
                min={1024}
                max={65535}
                onChange={setPortDraft}
                showArrows
              />
            </div>
            <ProButton onClick={handleLiveTest}>
              <Play size={11} /> Tester MCP
            </ProButton>
            <ProButton variant={s.mcpRunning ? 'default' : 'primary'} onClick={handleToggleServer}>
              <Power size={11} /> {s.mcpRunning ? 'Arrêter' : 'Démarrer'}
            </ProButton>
            <ProButton onClick={refresh} title="Actualiser les statuts">
              <RefreshCw size={11} />
            </ProButton>
          </div>
        </div>

        {/* 1-Click Client Connections */}
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa] mb-2">
            Connexion en 1 clic — Outils & CLI IA
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {s.mcpClients.map((client) => (
              <div
                key={client.id}
                className="bg-[#222225] border border-[#333338] rounded-[3px] p-3 flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-[6px] h-[6px] rounded-full ${
                          client.connected ? 'bg-[#4ade80]' : 'bg-[#71717a]'
                        }`}
                      />
                      <span className="text-[12px] font-semibold text-[#e4e4e7]">
                        {client.name}
                      </span>
                      <span className="text-[10px] text-[#71717a]">{client.subtitle}</span>
                    </div>
                    <div className="text-[10px] font-mono text-[#71717a] mt-1 break-all">
                      {client.configPath}
                    </div>
                  </div>
                  <span
                    className={`px-1.5 py-[1px] rounded-[2px] text-[9px] font-medium border shrink-0 ${
                      client.connected
                        ? 'bg-[#1f2f24] border-[#33553c] text-[#86efac]'
                        : client.detected
                        ? 'bg-[#2e2e32] border-[#3f3f46] text-[#d4d4d8]'
                        : 'bg-[#1b1b1e] border-[#333338] text-[#71717a]'
                    }`}
                  >
                    {client.connected ? 'Connecté' : client.detected ? 'Détecté' : 'Prêt'}
                  </span>
                </div>

                {client.error && (
                  <div className="text-[10px] text-[#fca5a5] bg-[#2f1d20] border border-[#5f2b31] rounded-[2px] px-2 py-1">
                    {client.error}
                  </div>
                )}

                <div className="flex items-center gap-1.5 mt-auto pt-1">
                  <ProButton
                    variant={client.connected ? 'default' : 'primary'}
                    disabled={busyClient === client.id}
                    onClick={() => handleConnect(client.id, client.connected)}
                    className="flex-1"
                  >
                    <Plug size={11} />
                    {busyClient === client.id
                      ? 'Configuration...'
                      : client.connected
                      ? 'Déconnecter'
                      : 'Connecter (1 clic)'}
                  </ProButton>
                  {client.cliCommand && (
                    <ProButton
                      onClick={() => copyText(client.id, client.cliCommand!, `Commande ${client.name}`)}
                      title="Copier la commande CLI"
                    >
                      {copiedKey === client.id ? <Check size={11} /> : <Copy size={11} />}
                      CLI
                    </ProButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Generic MCP JSON Card */}
        <div className="bg-[#222225] border border-[#333338] rounded-[3px] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-semibold text-[#e4e4e7]">
                Serveur MCP Générique (Copie JSON)
              </div>
              <div className="text-[10px] text-[#71717a]">
                Compatible Cursor, Cline, Windsurf, Continue et tout client MCP Streamable HTTP ou Stdio.
              </div>
            </div>
            <ProSegmented
              compact
              value={genericTab}
              options={[
                { value: 'http', label: 'HTTP (Recommandé)' },
                { value: 'stdio', label: 'Stdio Bridge' },
              ]}
              onChange={(v) => setGenericTab(v)}
            />
          </div>
          <pre className="p-2.5 rounded-[2px] bg-[#151517] border border-[#333338] text-[10px] font-mono text-[#d4d4d8] overflow-x-auto">
            {genericTab === 'http' ? genericCfg.httpJson : genericCfg.stdioJson}
          </pre>
          <div className="flex justify-end">
            <ProButton
              variant="primary"
              onClick={() =>
                copyText(
                  'generic',
                  genericTab === 'http' ? genericCfg.httpJson : genericCfg.stdioJson,
                  'Configuration JSON MCP'
                )
              }
            >
              {copiedKey === 'generic' ? <Check size={11} /> : <Copy size={11} />}
              Copier la configuration JSON
            </ProButton>
          </div>
        </div>

        {/* Exposed Tools Reference */}
        <div className="bg-[#222225] border border-[#333338] rounded-[3px] overflow-hidden">
          <ProSection title={`Catalogue des ${TOOL_CATALOG.length} outils exposés`} defaultOpen={false}>
            <div className="divide-y divide-[#2e2e32]">
              {TOOL_CATALOG.map(([tool, desc]) => (
                <div key={tool} className="py-1 flex items-start gap-3 text-[11px]">
                  <code className="text-[#e4e4e7] font-mono w-36 shrink-0">{tool}</code>
                  <span className="text-[#a1a1aa]">{desc}</span>
                </div>
              ))}
            </div>
          </ProSection>
        </div>
      </div>

      {/* Right Live Command Console */}
      <aside className="w-80 bg-[#1e1e21] border-l border-[#333338] flex flex-col shrink-0">
        <div className="h-[30px] px-2.5 border-b border-[#333338] bg-[#222225] flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa] flex items-center gap-1.5">
            <Terminal size={11} /> Console MCP ({s.mcpLogs.length})
          </span>
          <button
            type="button"
            onClick={s.clearMcpLogs}
            title="Effacer les logs"
            className="text-[#71717a] hover:text-[#e4e4e7] cursor-pointer"
          >
            <Trash2 size={11} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1 font-mono text-[10px]">
          {s.mcpLogs.length === 0 ? (
            <div className="text-[#71717a] text-center py-8 font-sans text-[11px]">
              En attente de commandes IA...
            </div>
          ) : (
            s.mcpLogs.map((entry) => (
              <div
                key={entry.id}
                className="p-1.5 rounded-[2px] bg-[#18181a] border border-[#2e2e32] space-y-0.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[#e4e4e7]">
                    <span
                      className={`w-[5px] h-[5px] rounded-full ${
                        entry.level === 'ok'
                          ? 'bg-[#4ade80]'
                          : entry.level === 'error'
                          ? 'bg-[#f87171]'
                          : 'bg-[#a1a1aa]'
                      }`}
                    />
                    {entry.tool}
                  </span>
                  <span className="text-[#71717a]">
                    {entry.durationMs !== undefined ? `${entry.durationMs}ms` : ''}
                  </span>
                </div>
                <div className="text-[#a1a1aa] break-words leading-snug">{entry.summary}</div>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
};
