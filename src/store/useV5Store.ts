import { create } from 'zustand';
import {
  CollabChatMessage,
  CollabPeer,
  CollabState,
  DEFAULT_GI_SETTINGS,
  FrameSoundMarker,
  GlobalIllumination2D,
  LevelEntity,
  LevelProject,
  PhysicsWorldConfig,
  SfxPatch,
  SfxPresetId,
  ShaderEdge,
  ShaderGraphState,
  ShaderNode,
  ShaderNodeKind,
  Studio3DSettings,
  TelemetryStats,
} from '../types/v5';
import { DEFAULT_STUDIO3D_SETTINGS } from '../engine/renderer3d';
import { SHADER_PRESETS, getNodeDef } from '../engine/shaderGraph';
import { createDefaultPhysicsWorld, createVerletChain } from '../engine/physics2d';
import { createStarterLevel } from '../engine/levelPlaytest';
import { createSfxPatchFromPreset } from '../engine/sfxLab';

// Registry allowing MCP `inspect_viewport` to grab live PNG screenshots from any active canvas!
const viewportCaptureRegistry = new Map<string, () => string | null>();
export function registerViewportCapture(name: string, fn: () => string | null): () => void {
  viewportCaptureRegistry.set(name, fn);
  return () => { viewportCaptureRegistry.delete(name); };
}
export function captureRegisteredViewport(name: string): string | null {
  const fn = viewportCaptureRegistry.get(name);
  return fn ? fn() : null;
}

interface V5StudioState {
  // 1. 3D -> 2D Bridge
  studio3d: Studio3DSettings;
  updateStudio3D: (patch: Partial<Studio3DSettings>) => void;

  // 2. Nodal Shader Graph
  shaderGraph: ShaderGraphState;
  selectedShaderNodeId: string | null;
  setSelectedShaderNodeId: (id: string | null) => void;
  loadShaderPreset: (presetKey: string) => void;
  addShaderNode: (kind: ShaderNodeKind, x?: number, y?: number) => string;
  moveShaderNode: (id: string, x: number, y: number) => void;
  updateShaderNodeParams: (id: string, params: Record<string, any>) => void;
  deleteShaderNode: (id: string) => void;
  connectShaderPorts: (fromNode: string, fromPort: string, toNode: string, toPort: string) => void;
  deleteShaderEdge: (edgeId: string) => void;

  // 3. 2D Physics
  physics: PhysicsWorldConfig;
  physicsRunning: boolean;
  setPhysicsRunning: (r: boolean) => void;
  setPhysicsWorld: (w: PhysicsWorldConfig) => void;
  updatePhysicsSettings: (patch: Partial<Pick<PhysicsWorldConfig, 'gravityY' | 'windX' | 'windTurbulence' | 'floorY'>>) => void;
  addPhysicsChain: (kind: 'cape' | 'scarf' | 'hair' | 'tail' | 'rope' | 'chain', name?: string) => void;
  resetPhysicsWorld: () => void;

  // 4. 2D Global Illumination defaults
  gi: GlobalIllumination2D;
  updateGI: (patch: Partial<GlobalIllumination2D>) => void;

  // 5. Level Designer & Playtest
  level: LevelProject;
  playtestActive: boolean;
  setPlaytestActive: (active: boolean) => void;
  updateLevel: (patch: Partial<LevelProject>) => void;
  setLevelTile: (tx: number, ty: number, tileVal: number, decorLayer?: boolean) => void;
  addLevelEntity: (ent: Omit<LevelEntity, 'id'>) => void;
  deleteLevelEntity: (id: string) => void;
  resetStarterLevel: () => void;

  // 7. SFX Lab & Frame Sound Markers
  sfxPatches: SfxPatch[];
  activeSfxId: string;
  soundMarkers: FrameSoundMarker[];
  setActiveSfxId: (id: string) => void;
  addSfxFromPreset: (preset: SfxPresetId) => SfxPatch;
  addSfxPatches: (patches: SfxPatch[]) => void;
  updateSfxPatch: (id: string, patch: Partial<SfxPatch>) => void;
  deleteSfxPatch: (id: string) => void;
  addSoundMarker: (frameIndex: number, sfxId: string, volume?: number) => void;
  deleteSoundMarker: (id: string) => void;

  // 8. Collaboration & Telemetry
  collab: CollabState;
  updateCollab: (patch: Partial<CollabState>) => void;
  setCollabPeers: (peers: CollabPeer[], lockedLayers: Record<string, string>, sessionCode?: string) => void;
  updatePeerCursor: (peerId: string, name: string, color: string, x: number, y: number, layerId: string | null) => void;
  appendCollabChat: (msg: CollabChatMessage) => void;
  telemetry: TelemetryStats;
  updateTelemetry: (patch: Partial<TelemetryStats>) => void;
}

const initialSfx: SfxPatch[] = [
  createSfxPatchFromPreset('sword', 'sfx-sword'),
  createSfxPatchFromPreset('jump', 'sfx-jump'),
  createSfxPatchFromPreset('coin', 'sfx-coin'),
  createSfxPatchFromPreset('footstep_stone', 'sfx-step'),
  createSfxPatchFromPreset('laser', 'sfx-laser'),
];

export const useV5Store = create<V5StudioState>((set, get) => ({
  studio3d: { ...DEFAULT_STUDIO3D_SETTINGS },
  updateStudio3D: (patch) => set((s) => ({ studio3d: { ...s.studio3d, ...patch } })),

  shaderGraph: structuredClone(SHADER_PRESETS.fire.graph),
  selectedShaderNodeId: 'n4',
  setSelectedShaderNodeId: (selectedShaderNodeId) => set({ selectedShaderNodeId }),
  loadShaderPreset: (key) => {
    const p = SHADER_PRESETS[key];
    if (!p) return;
    set({ shaderGraph: structuredClone(p.graph), selectedShaderNodeId: p.graph.nodes[0]?.id || null });
  },
  addShaderNode: (kind, x = 260, y = 180) => {
    const def = getNodeDef(kind);
    const id = `sn-${Date.now().toString(36)}-${Math.floor(Math.random() * 999)}`;
    const node: ShaderNode = { id, kind, label: def.label, x, y, params: structuredClone(def.defaultParams) };
    set((s) => ({ shaderGraph: { ...s.shaderGraph, nodes: [...s.shaderGraph.nodes, node] }, selectedShaderNodeId: id }));
    return id;
  },
  moveShaderNode: (id, x, y) =>
    set((s) => ({
      shaderGraph: { ...s.shaderGraph, nodes: s.shaderGraph.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) },
    })),
  updateShaderNodeParams: (id, params) =>
    set((s) => ({
      shaderGraph: {
        ...s.shaderGraph,
        nodes: s.shaderGraph.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...params } } : n)),
      },
    })),
  deleteShaderNode: (id) =>
    set((s) => {
      const target = s.shaderGraph.nodes.find((n) => n.id === id);
      if (!target || target.kind === 'output') return s;
      return {
        shaderGraph: {
          ...s.shaderGraph,
          nodes: s.shaderGraph.nodes.filter((n) => n.id !== id),
          edges: s.shaderGraph.edges.filter((e) => e.fromNode !== id && e.toNode !== id),
        },
        selectedShaderNodeId: s.selectedShaderNodeId === id ? null : s.selectedShaderNodeId,
      };
    }),
  connectShaderPorts: (fromNode, fromPort, toNode, toPort) => {
    if (fromNode === toNode) return;
    const edge: ShaderEdge = { id: `se-${Date.now().toString(36)}-${Math.floor(Math.random() * 999)}`, fromNode, fromPort, toNode, toPort };
    set((s) => ({
      shaderGraph: {
        ...s.shaderGraph,
        edges: [...s.shaderGraph.edges.filter((e) => !(e.toNode === toNode && e.toPort === toPort)), edge],
      },
    }));
  },
  deleteShaderEdge: (edgeId) =>
    set((s) => ({ shaderGraph: { ...s.shaderGraph, edges: s.shaderGraph.edges.filter((e) => e.id !== edgeId) } })),

  physics: createDefaultPhysicsWorld(),
  physicsRunning: true,
  setPhysicsRunning: (physicsRunning) => set({ physicsRunning }),
  setPhysicsWorld: (physics) => set({ physics }),
  updatePhysicsSettings: (patch) => set((s) => ({ physics: { ...s.physics, ...patch } })),
  addPhysicsChain: (kind, name) =>
    set((s) => {
      const id = `chain-${Date.now().toString(36)}`;
      const count = s.physics.chains.length;
      const ch = createVerletChain({
        id,
        name: name || `${kind.toUpperCase()} ${count + 1}`,
        kind,
        startX: -30 + count * 28,
        startY: -50,
        nodeCount: kind === 'hair' ? 6 : 9,
        segmentLength: 13,
        thickness: kind === 'cape' ? 9 : 4,
        color: '#e4e4e7',
        colorEnd: '#71717a',
      });
      return { physics: { ...s.physics, chains: [...s.physics.chains, ch] } };
    }),
  resetPhysicsWorld: () => set({ physics: createDefaultPhysicsWorld() }),

  gi: { ...DEFAULT_GI_SETTINGS },
  updateGI: (patch) => set((s) => ({ gi: { ...s.gi, ...patch } })),

  level: createStarterLevel(),
  playtestActive: false,
  setPlaytestActive: (playtestActive) => set({ playtestActive }),
  updateLevel: (patch) => set((s) => ({ level: { ...s.level, ...patch } })),
  setLevelTile: (tx, ty, tileVal, decorLayer = false) =>
    set((s) => {
      const { cols, rows } = s.level;
      if (tx < 0 || ty < 0 || tx >= cols || ty >= rows) return s;
      const arr = decorLayer ? [...s.level.decorTiles] : [...s.level.tiles];
      arr[ty * cols + tx] = tileVal;
      return { level: decorLayer ? { ...s.level, decorTiles: arr } : { ...s.level, tiles: arr } };
    }),
  addLevelEntity: (ent) =>
    set((s) => ({
      level: { ...s.level, entities: [...s.level.entities, { ...ent, id: `ent-${Date.now().toString(36)}` }] },
    })),
  deleteLevelEntity: (id) =>
    set((s) => ({ level: { ...s.level, entities: s.level.entities.filter((e) => e.id !== id) } })),
  resetStarterLevel: () => set({ level: createStarterLevel() }),

  sfxPatches: initialSfx,
  activeSfxId: initialSfx[0].id,
  soundMarkers: [
    { id: 'sm-1', frameIndex: 1, sfxId: 'sfx-step', sfxName: 'Pas (Pierre)', volume: 0.7 },
    { id: 'sm-2', frameIndex: 5, sfxId: 'sfx-sword', sfxName: 'Coup d’épée (Slash)', volume: 0.85 },
  ],
  setActiveSfxId: (activeSfxId) => set({ activeSfxId }),
  addSfxFromPreset: (preset) => {
    const p = createSfxPatchFromPreset(preset);
    set((s) => ({ sfxPatches: [p, ...s.sfxPatches], activeSfxId: p.id }));
    return p;
  },
  addSfxPatches: (patches) => set((s) => ({ sfxPatches: [...patches, ...s.sfxPatches], activeSfxId: patches[0]?.id || s.activeSfxId })),
  updateSfxPatch: (id, patch) =>
    set((s) => ({ sfxPatches: s.sfxPatches.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
  deleteSfxPatch: (id) =>
    set((s) => {
      const rem = s.sfxPatches.filter((x) => x.id !== id);
      return { sfxPatches: rem, activeSfxId: s.activeSfxId === id ? (rem[0]?.id || '') : s.activeSfxId };
    }),
  addSoundMarker: (frameIndex, sfxId, volume = 0.85) => {
    const patch = get().sfxPatches.find((x) => x.id === sfxId);
    if (!patch) return;
    set((s) => ({
      soundMarkers: [
        ...s.soundMarkers,
        { id: `sm-${Date.now().toString(36)}`, frameIndex, sfxId: patch.id, sfxName: patch.name, volume },
      ],
    }));
  },
  deleteSoundMarker: (id) => set((s) => ({ soundMarkers: s.soundMarkers.filter((m) => m.id !== id) })),

  collab: {
    role: 'offline',
    running: false,
    port: 43211,
    hostUrl: 'ws://127.0.0.1:43211',
    sessionCode: '',
    userName: 'Artiste-Studio',
    peers: [],
    lockedLayers: {},
    chat: [],
  },
  updateCollab: (patch) => set((s) => ({ collab: { ...s.collab, ...patch } })),
  setCollabPeers: (peers, lockedLayers, sessionCode) =>
    set((s) => ({ collab: { ...s.collab, peers, lockedLayers, ...(sessionCode ? { sessionCode } : {}) } })),
  updatePeerCursor: (peerId, name, color, x, y, layerId) =>
    set((s) => {
      const exists = s.collab.peers.some((p) => p.id === peerId);
      const next = exists
        ? s.collab.peers.map((p) => (p.id === peerId ? { ...p, name, color, cursorX: x, cursorY: y, activeLayerId: layerId } : p))
        : [...s.collab.peers, { id: peerId, name, color, cursorX: x, cursorY: y, activeLayerId: layerId }];
      return { collab: { ...s.collab, peers: next } };
    }),
  appendCollabChat: (msg) => set((s) => ({ collab: { ...s.collab, chat: [...s.collab.chat.slice(-60), msg] } })),

  telemetry: { enabled: true, fps: 60, frameTimeMs: 16.6, ramMb: 0, gpuCacheCount: 0 },
  updateTelemetry: (patch) => set((s) => ({ telemetry: { ...s.telemetry, ...patch } })),
}));
