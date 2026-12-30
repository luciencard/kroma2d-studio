import React, { useMemo, useState } from 'react';
import { Check, Copy, Lock, MessageSquare, Power, Search, Send, Unlock, Users } from 'lucide-react';
import { getMitAssets } from '../assets/mitAssetsData';
import { useStudioStore } from '../store/useStudioStore';
import { useV5Store } from '../store/useV5Store';
import { sharedCollabClient } from '../engine/collab';
import { cloneImageData, createBlankImageData, hexToRgba, imageDataToDataURL } from '../engine/pixelOps';
import { ProButton, ProSection } from './ui/ProControls';

export const CollabWorkspace: React.FC = () => {
  const s = useStudioStore();
  const v5 = useV5Store();
  const c = v5.collab;
  const [joinUrl, setJoinUrl] = useState(c.hostUrl || 'ws://127.0.0.1:43211');
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');
  const mitAssets = useMemo(() => getMitAssets(), []);

  const filteredAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    if (!q) return mitAssets.slice(0, 12);
    return mitAssets.filter((a) => a.name.toLowerCase().includes(q) || a.tags.some((t) => t.toLowerCase().includes(q))).slice(0, 12);
  }, [mitAssets, assetSearch]);

  const attachClientCallbacks = (url: string) => {
    sharedCollabClient.connect(url, c.userName || 'Artiste', {
      onRoster: (peers, lockedLayers, sessionCode) => v5.setCollabPeers(peers, lockedLayers, sessionCode),
      onCursor: (peerId, name, color, x, y, layerId) => v5.updatePeerCursor(peerId, name, color, x, y, layerId),
      onStroke: (pixels) => {
        const st = useStudioStore.getState();
        const copy = cloneImageData(st.getActiveCel() || createBlankImageData(st.width, st.height));
        for (const p of pixels) {
          if (p.x < 0 || p.y < 0 || p.x >= copy.width || p.y >= copy.height) continue;
          const i = (p.y * copy.width + p.x) * 4;
          const col = hexToRgba(p.color, 255);
          copy.data[i] = col.r; copy.data[i + 1] = col.g; copy.data[i + 2] = col.b; copy.data[i + 3] = col.a;
        }
        st.commitActiveCel(copy, 'Co-op Sync');
      },
      onChat: (msg) => v5.appendCollabChat(msg),
      onStatusChange: (connected) => {
        if (!connected && useV5Store.getState().collab.role === 'client') {
          v5.updateCollab({ role: 'offline', running: false, peers: [] });
        }
      },
    });
  };

  const handleHost = async () => {
    if (!window.kromaAPI) {
      s.addToast('L’hébergement LAN nécessite l’application installée', 'warning');
      return;
    }
    const res = await window.kromaAPI.collabHost(c.port || 43211);
    if (!res.ok) { s.addToast(res.error || 'Erreur serveur Co-op', 'error'); return; }
    v5.updateCollab({ role: 'host', running: true, port: res.port, hostUrl: res.url, sessionCode: res.sessionCode });
    attachClientCallbacks(`ws://127.0.0.1:${res.port}`);
    s.addToast(`Session Co-op hébergée (${res.sessionCode})`, 'success');
  };

  const handleJoin = () => {
    v5.updateCollab({ role: 'client', running: true, hostUrl: joinUrl });
    attachClientCallbacks(joinUrl);
    s.addToast(`Connexion à ${joinUrl}...`, 'info');
  };

  const handleStop = async () => {
    sharedCollabClient.disconnect();
    if (c.role === 'host') await window.kromaAPI?.collabStop();
    v5.updateCollab({ role: 'offline', running: false, peers: [], lockedLayers: {} });
    s.addToast('Session Co-op déconnectée', 'info');
  };

  const handleSendChat = () => {
    if (!chatText.trim()) return;
    if (c.running) sharedCollabClient.sendChat(chatText);
    else v5.appendCollabChat({ id: String(Date.now()), sender: c.userName, text: chatText.trim(), timestamp: Date.now() });
    setChatText('');
  };

  return (
    <div className="flex flex-1 min-h-0 bg-[#18181a]">
      {/* Main Left Area: Co-op LAN + Smart Asset Navigator */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="bg-[#222225] border border-[#333338] rounded-[3px] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className={`w-[8px] h-[8px] rounded-full ${c.running ? 'bg-[#4ade80]' : 'bg-[#71717a]'}`} />
              <h2 className="text-[13px] font-semibold text-[#e4e4e7]">
                Collaboration Temps Réel (Co-op LAN / WebSocket)
              </h2>
              {c.sessionCode && (
                <span className="px-2 py-0.5 rounded-[2px] bg-[#18181a] border border-[#4a4a52] font-mono text-[10px] text-[#e4e4e7]">
                  CODE: {c.sessionCode}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {!c.running ? (
                <ProButton compact variant="primary" onClick={handleHost}><Power size={11} /> Héberger Session (1 clic)</ProButton>
              ) : (
                <ProButton compact onClick={handleStop}><Power size={11} /> Arrêter / Quitter</ProButton>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
            <div className="space-y-1">
              <div className="text-[10px] text-[#71717a]">Votre nom d’artiste</div>
              <input
                value={c.userName}
                onChange={(e) => v5.updateCollab({ userName: e.target.value })}
                className="w-full h-[24px] px-2 rounded-[2px] bg-[#151517] border border-[#333338] text-[#e4e4e7] outline-none"
              />
            </div>
            <div className="space-y-1">
              <div className="text-[10px] text-[#71717a]">Rejoindre une session LAN (ws://IP:PORT)</div>
              <div className="flex gap-1">
                <input
                  value={joinUrl}
                  onChange={(e) => setJoinUrl(e.target.value)}
                  className="flex-1 h-[24px] px-2 rounded-[2px] bg-[#151517] border border-[#333338] font-mono text-[10px] text-[#e4e4e7] outline-none"
                />
                <ProButton compact onClick={handleJoin}>Rejoindre</ProButton>
                {c.running && (
                  <ProButton compact onClick={() => { navigator.clipboard.writeText(c.hostUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                    {copied ? <Check size={10} /> : <Copy size={10} />}
                  </ProButton>
                )}
              </div>
            </div>
          </div>

          {/* Layer Locks & Connected Peers */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div className="bg-[#18181a] border border-[#2e2e32] rounded-[2px] p-2 space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-[#71717a] font-semibold flex items-center gap-1">
                <Users size={10} /> Participants ({c.peers.length})
              </div>
              {c.peers.length === 0 ? (
                <div className="text-[10px] text-[#71717a]">Aucun pair connecté (hébergez ou rejoignez une session).</div>
              ) : (
                c.peers.map((p) => (
                  <div key={p.id} className="text-[10px] flex items-center justify-between text-[#d4d4d8]">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color }} />
                      {p.name}
                    </span>
                    <span className="font-mono text-[#71717a]">({p.cursorX}, {p.cursorY})</span>
                  </div>
                ))
              )}
            </div>

            <div className="bg-[#18181a] border border-[#2e2e32] rounded-[2px] p-2 space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-[#71717a] font-semibold">Verrouillage Calques Co-op</div>
              {s.layers.filter((l) => !l.isGroup).map((l) => {
                const owner = c.lockedLayers[l.id];
                return (
                  <div key={l.id} className="flex items-center justify-between text-[10px] text-[#d4d4d8]">
                    <span className="truncate">{l.name} {owner ? `(${owner})` : ''}</span>
                    <ProButton compact onClick={() => sharedCollabClient.sendLayerLock(l.id, !owner)}>
                      {owner ? <Unlock size={9} /> : <Lock size={9} />} {owner ? 'Libérer' : 'Verrouiller'}
                    </ProButton>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Smart Asset Browser (Quick Search & Drop to Canvas / Level) */}
        <div className="bg-[#222225] border border-[#333338] rounded-[3px] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[#e4e4e7]">Navigateur d’Assets Intelligent (MIT)</span>
            <div className="flex items-center gap-1.5 bg-[#151517] border border-[#333338] rounded-[2px] px-2 h-[22px] w-56">
              <Search size={11} className="text-[#71717a]" />
              <input value={assetSearch} onChange={(e) => setAssetSearch(e.target.value)} placeholder="Rechercher par nom/tag..." className="bg-transparent text-[10px] text-[#e4e4e7] outline-none flex-1" />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
            {filteredAssets.map((a) => (
              <div key={a.id} className="bg-[#18181a] border border-[#2e2e32] hover:border-[#52525b] rounded-[2px] p-2 space-y-1.5">
                <div className="h-14 checker-bg rounded-[2px] flex items-center justify-center">
                  <img src={imageDataToDataURL(a.frames[0], 2)} alt={a.name} className="max-h-12 pixelated" />
                </div>
                <div className="text-[10px] text-[#e4e4e7] truncate font-medium">{a.name}</div>
                <div className="flex gap-1">
                  <ProButton compact className="flex-1" onClick={() => { s.openFramesInNewTab(a.name, a.frames, a.fps, 'draw'); }}>Canvas</ProButton>
                  <ProButton compact onClick={() => { s.addLayer(a.name, a.frames[0]); s.setWorkspace('draw'); }}>+Calq</ProButton>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Team Chat Sidebar */}
      <aside className="w-[270px] bg-[#1e1e21] border-l border-[#333338] flex flex-col shrink-0">
        <div className="h-[32px] px-2.5 bg-[#222225] border-b border-[#333338] flex items-center gap-1.5 text-[11px] font-semibold text-[#e4e4e7]">
          <MessageSquare size={12} /> Chat Studio ({c.chat.length})
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {c.chat.length === 0 ? (
            <div className="text-[10px] text-[#71717a] text-center py-6">Aucun message pour l’instant.</div>
          ) : (
            c.chat.map((m) => (
              <div key={m.id} className="p-1.5 rounded-[2px] bg-[#18181a] border border-[#2e2e32] text-[10px]">
                <div className="flex justify-between text-[#71717a] text-[9px]">
                  <span className="text-[#e4e4e7] font-semibold">{m.sender}</span>
                  <span>{new Date(m.timestamp).toLocaleTimeString('fr-FR')}</span>
                </div>
                <div className="text-[#d4d4d8] mt-0.5 break-words">{m.text}</div>
              </div>
            ))
          )}
        </div>
        <div className="p-2 border-t border-[#333338] flex gap-1">
          <input
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSendChat(); }}
            placeholder="Message équipe..."
            className="flex-1 h-[24px] px-2 rounded-[2px] bg-[#151517] border border-[#333338] text-[10px] text-[#e4e4e7] outline-none"
          />
          <ProButton compact variant="primary" onClick={handleSendChat}><Send size={10} /></ProButton>
        </div>
      </aside>
    </div>
  );
};
