import { CollabChatMessage, CollabPeer } from '../types/v5';

export interface CollabClientCallbacks {
  onRoster: (peers: CollabPeer[], lockedLayers: Record<string, string>, sessionCode: string) => void;
  onCursor: (peerId: string, name: string, color: string, x: number, y: number, layerId: string | null) => void;
  onStroke: (pixels: { x: number; y: number; color: string }[], layerId: string) => void;
  onChat: (msg: CollabChatMessage) => void;
  onStatusChange: (connected: boolean) => void;
}

export class CollabWsClient {
  private ws: WebSocket | null = null;
  public selfId: string | null = null;

  public connect(url: string, userName: string, cbs: CollabClientCallbacks): void {
    this.disconnect();
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      cbs.onStatusChange(true);
      ws.send(JSON.stringify({ type: 'hello', name: userName }));
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.type === 'welcome') {
          this.selfId = msg.selfId;
          cbs.onRoster(msg.peers || [], msg.lockedLayers || {}, msg.sessionCode || '');
        } else if (msg.type === 'roster') {
          cbs.onRoster(msg.peers || [], msg.lockedLayers || {}, msg.sessionCode || '');
        } else if (msg.type === 'cursor') {
          cbs.onCursor(msg.peerId, msg.name, msg.color, msg.x, msg.y, msg.layerId || null);
        } else if (msg.type === 'stroke' && Array.isArray(msg.pixels)) {
          cbs.onStroke(msg.pixels, msg.layerId || '');
        } else if (msg.type === 'chat') {
          cbs.onChat({ id: msg.id || String(Date.now()), sender: msg.sender || 'Peer', text: msg.text || '', timestamp: msg.timestamp || Date.now() });
        }
      } catch { /* ignore */ }
    };

    ws.onclose = () => { cbs.onStatusChange(false); };
    ws.onerror = () => { cbs.onStatusChange(false); };
  }

  public sendCursor(x: number, y: number, layerId: string | null): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'cursor', x, y, layerId }));
    }
  }

  public sendStroke(pixels: { x: number; y: number; color: string }[], layerId: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'stroke', pixels, layerId }));
    }
  }

  public sendLayerLock(layerId: string, lock: boolean): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'lock_layer', layerId, lock }));
    }
  }

  public sendChat(text: string): void {
    if (this.ws?.readyState === WebSocket.OPEN && text.trim()) {
      this.ws.send(JSON.stringify({ type: 'chat', text: text.trim() }));
    }
  }

  public disconnect(): void {
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }
    this.selfId = null;
  }
}

export const sharedCollabClient = new CollabWsClient();
