import { applyDelta, diffImages, sameImage, type ImageDelta } from '../engine/tiled';
import { create } from 'zustand';
import { applyV6, V6Payload } from '../engine/v6/projectV6';
import { getMitAssetById } from '../assets/mitAssetsData';
import {
  AnchorSocket,
  AnimationTag,
  AudioTrack,
  Bone2D,
  BoneKeyframe,
  BrushShape,
  CameraKeyframe,
  CameraProperty,
  CinemaShot,
  CollisionBox,
  CollisionKind,
  ColorGradingSettings,
  DEFAULT_COLOR_GRADING,
  DEFAULT_KEYBINDINGS,
  DEFAULT_LAYER_EFFECTS,
  DitherPattern,
  DrawSubMode,
  EasingType,
  FrameCollisionData,
  FrameData,
  Language,
  LayerEffects,
  LayerMeta,
  Light2D,
  LipSyncMouthState,
  LiveSyncConfig,
  McpClientStatus,
  McpLogEntry,
  OnionSkinSettings,
  PlaybackMode,
  PreferencesState,
  ProjectSnapshot,
  ReferenceImageSettings,
  RigProject,
  SceneKeyframe,
  SceneProject,
  SceneProperty,
  SceneTrack,
  SelectionMask,
  ShadeInkMode,
  ShadeMode,
  SubtitleCue,
  SymbolDef,
  SymmetryMode,
  ToastMessage,
  ToolType,
  VectorShape,
  WorkspaceMode,
} from '../types/studio';
import { applyLayerEffects } from '../engine/filters';
import { rasterizeVectorShapesToImageData } from '../engine/vectorEngine';
import { imageDataToDataURL } from '../engine/pixelOps';
import { solveTwoBoneIK, evaluateRigAtTime, renderRigToCanvas } from '../engine/rigEngine';
import {
  centerAlignImageData,
  clearSelectionPixels,
  cloneImageData,
  compositeLayers,
  createBlankImageData,
  cropImageData,
  extractSelectedPixels,
  flipImageData,
  flipSelectionRegion,
  invertSelectionMask,
  rectSelectionMask,
  rotate90,
  rotateSelectionRegion90,
  stampFloatingPixels,
} from '../engine/pixelOps';

export function celKey(frameId: string, layerId: string): string {
  return `${frameId}:${layerId}`;
}

export interface HistorySnapshot {
  packed?: Record<string, ImageDelta>; // différences avec l'étape suivante
  id: string;
  label: string;
  timestamp: number;
  width: number;
  height: number;
  layers: LayerMeta[];
  frames: FrameData[];
  cels: Record<string, ImageData>;
  masks: Record<string, ImageData>;
  activeFrameIndex: number;
  activeLayerId: string;
}

export interface ProjectTabDocument {
  id: string;
  projectName: string;
  width: number;
  height: number;
  layers: LayerMeta[];
  frames: FrameData[];
  cels: Record<string, ImageData>;
  masks: Record<string, ImageData>;
  editingMaskLayerId: string | null;
  tags: AnimationTag[];
  activeTagId: string | null;
  activeFrameIndex: number;
  activeLayerId: string;
  fps: number;
  history: HistorySnapshot[];
  historyIndex: number;
  dirty: boolean;
  frameCollisions?: Record<string, FrameCollisionData>;
  vectorShapes?: Record<string, VectorShape[]>;
  rig?: RigProject;
  snapshots?: ProjectSnapshot[];
}

function makeStarterRig(): RigProject {
  return {
    duration: 2,
    fps: 12,
    bones: [
      { id: 'bone-root', name: 'Torse', parentId: null, x: 0, y: 20, length: 48, angle: -90, minAngle: -180, maxAngle: 180, ikEnabled: false, ikTargetX: 0, ikTargetY: -28, attachedLayerId: null, color: '#e4e4e7' },
      { id: 'bone-arm', name: 'Bras', parentId: 'bone-root', x: 0, y: 0, length: 40, angle: 40, minAngle: -140, maxAngle: 140, ikEnabled: false, ikTargetX: 30, ikTargetY: -40, attachedLayerId: null, color: '#a1a1aa' },
      { id: 'bone-hand', name: 'Main', parentId: 'bone-arm', x: 0, y: 0, length: 34, angle: -30, minAngle: -140, maxAngle: 140, ikEnabled: true, ikTargetX: 52, ikTargetY: -50, attachedLayerId: null, color: '#d4d4d8' },
    ],
    keyframes: [
      { id: 'bkf-1', boneId: 'bone-arm', time: 0, angle: 30, easing: 'bezier', cp1x: 0.42, cp1y: 0, cp2x: 0.58, cp2y: 1 },
      { id: 'bkf-2', boneId: 'bone-arm', time: 1, angle: -40, easing: 'bezier', cp1x: 0.42, cp1y: 0, cp2x: 0.58, cp2y: 1 },
      { id: 'bkf-3', boneId: 'bone-arm', time: 2, angle: 30, easing: 'linear', cp1x: 0.33, cp1y: 0.33, cp2x: 0.66, cp2y: 0.66 },
    ],
  };
}

let uidCounter = 100;
export function genId(prefix: string): string {
  uidCounter++;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter}`;
}

function makeSnapshot(
  s: {
    width: number;
    height: number;
    layers: LayerMeta[];
    frames: FrameData[];
    cels: Record<string, ImageData>;
    masks: Record<string, ImageData>;
    activeFrameIndex: number;
    activeLayerId: string;
  },
  label: string
): HistorySnapshot {
  const celsCopy: Record<string, ImageData> = {};
  for (const [k, v] of Object.entries(s.cels)) celsCopy[k] = cloneImageData(v);
  const masksCopy: Record<string, ImageData> = {};
  for (const [k, v] of Object.entries(s.masks)) masksCopy[k] = cloneImageData(v);
  return {
    id: genId('hist'),
    label,
    timestamp: Date.now(),
    width: s.width,
    height: s.height,
    layers: s.layers.map((l) => ({ ...l, effects: l.effects ? structuredClone(l.effects) : undefined })),
    frames: s.frames.map((f) => ({ ...f })),
    cels: celsCopy,
    masks: masksCopy,
    activeFrameIndex: s.activeFrameIndex,
    activeLayerId: s.activeLayerId,
  };
}

/** Image d'une étape : entière, ou reconstruite depuis l'étape suivante (différence compressée). */
export function snapshotCel(h: HistorySnapshot[], i: number, k: string): ImageData | undefined {
  let j = i; while (j < h.length && !h[j].cels[k] && h[j].packed?.[k]) j++;
  let im = h[j]?.cels[k]; for (j--; im && j >= i; j--) im = applyDelta(im, h[j].packed![k]);
  return im;
}
/** Partage les images inchangées avec l'étape précédente et ne garde que les différences des grandes. */
function pushSnapshot(h: HistorySnapshot[], s: Parameters<typeof makeSnapshot>[0], label: string, max: number): HistorySnapshot[] {
  const prev = h[h.length - 1], snap = makeSnapshot({ ...s, cels: {}, masks: {} }, label), old = prev && { ...prev, cels: { ...prev.cels }, packed: { ...prev.packed } };
  for (const [k, v] of Object.entries(s.cels)) {
    const p = prev && (prev.cels[k] || snapshotCel(h, h.length - 1, k));
    if (p && sameImage(p, v)) { snap.cels[k] = p; continue; }
    snap.cels[k] = cloneImageData(v);
    if (old && p && p.width === v.width && p.height === v.height && v.width * v.height >= 65536) { old.packed[k] = diffImages(p, v); delete old.cels[k]; }
  }
  for (const [k, v] of Object.entries(s.masks)) { const p = prev?.masks[k]; snap.masks[k] = p && sameImage(p, v) ? p : cloneImageData(v); }
  return [...h.slice(0, -1), ...(old ? [old] : []), snap].slice(-max);
}

function makeStarterTab(): ProjectTabDocument {
  const width = 32;
  const height = 32;
  const bot = getMitAssetById('cyber-bot');
  const slash = getMitAssetById('vfx-slash');

  const layerChar: LayerMeta = {
    id: 'layer-char',
    name: 'Cyber Bot',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    alphaLock: false,
    parentId: null,
  };
  const layerFx: LayerMeta = {
    id: 'layer-fx',
    name: 'Effets VFX',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    alphaLock: false,
    parentId: null,
  };

  const frames: FrameData[] = [];
  const cels: Record<string, ImageData> = {};
  const botFrames = bot?.frames || [createBlankImageData(24, 24)];
  botFrames.forEach((f, idx) => {
    const fId = `frame-${idx + 1}`;
    frames.push({ id: fId, durationMs: 125 });
    cels[celKey(fId, layerChar.id)] = centerAlignImageData(f, width, height, 'bottom-center');
    const fxBlank = createBlankImageData(width, height);
    if (idx === 5 && slash?.frames[0]) {
      const s = slash.frames[0];
      for (let y = 0; y < s.height; y++) {
        for (let x = 0; x < s.width; x++) {
          const dx = x + 16;
          const dy = y + 8;
          if (dx >= 0 && dy >= 0 && dx < width && dy < height) {
            const si = (y * s.width + x) * 4;
            if (s.data[si + 3] > 0) {
              const di = (dy * width + dx) * 4;
              fxBlank.data[di] = s.data[si];
              fxBlank.data[di + 1] = s.data[si + 1];
              fxBlank.data[di + 2] = s.data[si + 2];
              fxBlank.data[di + 3] = s.data[si + 3];
            }
          }
        }
      }
    }
    cels[celKey(fId, layerFx.id)] = fxBlank;
  });

  const layers = [layerChar, layerFx];
  const masks: Record<string, ImageData> = {};
  return {
    id: 'tab-starter',
    projectName: 'Cyber Bot Demo',
    width,
    height,
    layers,
    frames,
    cels,
    masks,
    editingMaskLayerId: null,
    tags: [
      { id: 'tag-walk', name: 'Marche', color: '#71717A', from: 0, to: 3, direction: 'forward' },
      { id: 'tag-jump', name: 'Saut / Slash', color: '#A1A1AA', from: 4, to: 5, direction: 'forward' },
    ],
    activeTagId: null,
    activeFrameIndex: 0,
    activeLayerId: layerChar.id,
    fps: 8,
    history: [makeSnapshot({ width, height, layers, frames, cels, masks, activeFrameIndex: 0, activeLayerId: layerChar.id }, 'Ouverture du projet')],
    historyIndex: 0,
    dirty: false,
    frameCollisions: {
      'frame-1': {
        boxes: [
          { id: 'box-hurt-1', kind: 'hurtbox', name: 'Corps', x: 9, y: 8, w: 14, h: 22 },
        ],
        sockets: [
          { id: 'sock-hand-1', name: 'hand_weapon', x: 22, y: 18 },
          { id: 'sock-foot-1', name: 'foot_ground', x: 16, y: 30 },
        ],
      },
    },
    vectorShapes: {},
    rig: makeStarterRig(),
    snapshots: [],
  };
}

function makeStarterScene(): SceneProject {
  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration: 4,
    bgKind: 'parallax-cyber',
    bgColor1: '#111114',
    bgColor2: '#1C1C22',
    camera: { x: 0, y: 0, zoom: 1, rotation: 0, shake: 0, keyframes: [] },
    postFX: { vignette: true, crtScanlines: false, glow: false, chromaticAberration: false, chromaticStrength: 3 },
    shots: [
      { id: 'shot-1', name: 'Plan 1 — Intro', durationSec: 2, transition: 'fadeBlack', transitionDurationSec: 0.4 },
      { id: 'shot-2', name: 'Plan 2 — Action', durationSec: 2, transition: 'crossfade', transitionDurationSec: 0.4 },
    ],
    audioTracks: [],
    lights: [
      { id: 'light-amb', name: 'Ambiante', kind: 'ambient', x: 0, y: 0, z: 100, radius: 1200, angle: 0, spread: 180, color: '#d4d4d8', intensity: 0.85, enabled: true },
    ],
    subtitles: [],
    grading: { ...DEFAULT_COLOR_GRADING },
    lipSync: { audioTrackId: null, thresholdLow: 0.08, thresholdMed: 0.25, thresholdHigh: 0.55, mouthFrameMap: { closed: 0, half: 1, open: 2, o: 3 } },
    tracks: [
      {
        id: 'track-particles',
        name: 'Particules',
        kind: 'particles',
        visible: true,
        locked: false,
        zIndex: 0,
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        opacity: 0.75,
        flipX: false,
        flipY: false,
        animSpeed: 1,
        pixelated: true,
        particlePreset: 'stars',
        particleColor: '#e4e4e7',
        particleColorEnd: '#71717a',
        particleCount: 55,
        particleSpeed: 1,
        particleGravity: 0,
        particleLifetime: 1.5,
        particleSize: 4,
        keyframes: [],
      },
      {
        id: 'track-hero',
        name: 'Cyber Bot (Sprite)',
        kind: 'projectSprite',
        visible: true,
        locked: false,
        zIndex: 2,
        x: -260,
        y: 40,
        scaleX: 8,
        scaleY: 8,
        rotation: 0,
        opacity: 1,
        flipX: false,
        flipY: false,
        clipTagId: null,
        animSpeed: 1,
        pixelated: true,
        keyframes: [
          { id: 'kf-1', time: 0, property: 'x', value: -280, easing: 'easeInOut' },
          { id: 'kf-2', time: 2, property: 'x', value: 20, easing: 'easeInOut' },
          { id: 'kf-3', time: 4, property: 'x', value: 260, easing: 'linear' },
          { id: 'kf-4', time: 0, property: 'y', value: 55, easing: 'easeOut' },
          { id: 'kf-5', time: 2, property: 'y', value: 0, easing: 'easeIn' },
          { id: 'kf-6', time: 4, property: 'y', value: 55, easing: 'linear' },
        ],
      },
      {
        id: 'track-title',
        name: 'Titre Studio',
        kind: 'text',
        visible: true,
        locked: false,
        zIndex: 3,
        x: 0,
        y: -210,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        opacity: 1,
        flipX: false,
        flipY: false,
        animSpeed: 1,
        pixelated: false,
        text: 'KROMA2D STUDIO',
        textColor: '#f4f4f5',
        textOutline: '#18181b',
        fontSize: 64,
        keyframes: [
          { id: 'kf-t1', time: 0, property: 'opacity', value: 0, easing: 'easeOut' },
          { id: 'kf-t2', time: 0.8, property: 'opacity', value: 1, easing: 'linear' },
        ],
      },
    ],
  };
}

function extractDoc(s: StudioState): ProjectTabDocument {
  return {
    id: s.activeTabId,
    projectName: s.projectName,
    width: s.width,
    height: s.height,
    layers: s.layers,
    frames: s.frames,
    cels: s.cels,
    masks: s.masks,
    editingMaskLayerId: s.editingMaskLayerId,
    tags: s.tags,
    activeTagId: s.activeTagId,
    activeFrameIndex: s.activeFrameIndex,
    activeLayerId: s.activeLayerId,
    fps: s.fps,
    history: s.history,
    historyIndex: s.historyIndex,
    dirty: s.dirty,
    frameCollisions: s.frameCollisions,
    vectorShapes: s.vectorShapes,
    rig: s.rig,
    snapshots: s.snapshots,
  };
}

function syncTab(tabs: ProjectTabDocument[], doc: ProjectTabDocument): ProjectTabDocument[] {
  const exists = tabs.some((t) => t.id === doc.id);
  if (!exists) return [...tabs, doc];
  return tabs.map((t) => (t.id === doc.id ? doc : t));
}

interface StudioState {
  workspace: WorkspaceMode;
  language: Language;
  toasts: ToastMessage[];
  ffmpegAvailable: boolean;
  ffmpegPath: string | null;
  isElectron: boolean;

  // Modals
  showNewProjectModal: boolean;
  showCommandPalette: boolean;
  showPreferencesModal: boolean;
  showTransformModal: boolean;
  showAboutModal: boolean;
  showBatchModal: boolean;
  showCodeGenModal: boolean;
  showCompareModal: boolean;
  recoveryAvailable: { timestamp: number; content: string } | null;

  // v4.0 Sub-Modes, Collisions, Vector, Rig, Symbols, Snapshots, LiveSync
  drawSubMode: DrawSubMode;
  activeCollisionKind: CollisionKind | 'socket';
  selectedCollisionId: string | null;
  frameCollisions: Record<string, FrameCollisionData>;
  vectorShapes: Record<string, VectorShape[]>;
  selectedVectorShapeId: string | null;
  vectorStrokeColor: string;
  vectorStrokeWidth: number;
  vectorFillColor: string;
  vectorFillEnabled: boolean;
  rig: RigProject;
  selectedBoneId: string | null;
  rigTime: number;
  rigPlaying: boolean;
  symbols: SymbolDef[];
  snapshots: ProjectSnapshot[];
  compareSnapshotIds: [string, string] | null;
  liveSync: LiveSyncConfig;

  // Preferences
  preferences: PreferencesState;

  // Dock layout
  rightPanelWidth: number;
  timelineHeight: number;
  showRulers: boolean;
  tileGridSize: number;
  mosaicView: boolean;
  previewFloating: boolean;
  previewScale: number;

  // Multi-tab documents
  tabs: ProjectTabDocument[];
  activeTabId: string;
  dirty: boolean;

  // Active Document Fields
  projectName: string;
  width: number;
  height: number;
  layers: LayerMeta[];
  frames: FrameData[];
  cels: Record<string, ImageData>;
  masks: Record<string, ImageData>;
  editingMaskLayerId: string | null;
  tags: AnimationTag[];
  activeTagId: string | null;
  activeFrameIndex: number;
  activeLayerId: string;
  fps: number;
  isPlaying: boolean;
  playbackMode: PlaybackMode;
  onionSkin: OnionSkinSettings;
  canvasVersion: number;

  // Tools
  activeTool: ToolType;
  brushSize: number;
  brushShape: BrushShape;
  pixelPerfect: boolean;
  ditherPattern: DitherPattern;
  shadeMode: ShadeMode;
  shadeInkMode: ShadeInkMode;
  customBrush: ImageData | null;
  customBrushTint: boolean;
  tileStampImage: ImageData | null;
  tolerance: number;
  contiguous: boolean;
  symmetry: SymmetryMode;
  tileWrap: boolean;
  showGrid: boolean;
  showDpad: boolean;
  zoom: number;
  panX: number;
  panY: number;
  primaryColor: string;
  secondaryColor: string;
  activePaletteId: string;
  recentColors: string[];
  selection: SelectionMask | null;
  clipboard: { img: ImageData; bounds: { x: number; y: number; w: number; h: number } } | null;
  referenceImage: ReferenceImageSettings | null;

  // History
  history: HistorySnapshot[];
  historyIndex: number;

  // Hand-off
  slicerSourceImage: ImageData | null;
  bgRemoverSourceImage: ImageData | null;

  // Scene
  sceneProject: SceneProject;
  sceneTime: number;
  scenePlaying: boolean;
  selectedTrackId: string | null;

  // MCP
  mcpRunning: boolean;
  mcpPort: number;
  mcpUrl: string;
  mcpToolCount: number;
  mcpBridgePath: string | null;
  mcpClients: McpClientStatus[];
  mcpLogs: McpLogEntry[];

  // Actions
  setWorkspace: (w: WorkspaceMode) => void;
  setLanguage: (l: Language) => void;
  setAppEnv: (info: { isElectron: boolean; ffmpegAvailable: boolean; ffmpegPath: string | null }) => void;
  setModal: (key: 'showNewProjectModal' | 'showCommandPalette' | 'showPreferencesModal' | 'showTransformModal' | 'showAboutModal' | 'showBatchModal' | 'showCodeGenModal' | 'showCompareModal', open: boolean) => void;
  setShowNewProjectModal: (open: boolean) => void;
  setRecoveryAvailable: (r: { timestamp: number; content: string } | null) => void;
  updatePreferences: (patch: Partial<PreferencesState>) => void;
  resetKeybindings: () => void;
  setLayout: (patch: Partial<Pick<StudioState, 'rightPanelWidth' | 'timelineHeight' | 'showRulers' | 'tileGridSize' | 'mosaicView' | 'previewFloating' | 'previewScale'>>) => void;
  addToast: (text: string, type?: ToastMessage['type'], filePath?: string) => void;
  dismissToast: (id: string) => void;

  // Tabs
  switchTab: (tabId: string) => void;
  createNewTab: (name: string, w: number, h: number, bgHex?: string | null) => void;
  openFramesInNewTab: (name: string, imgs: ImageData[], fps?: number, openWorkspace?: WorkspaceMode) => void;
  closeTab: (tabId: string) => void;
  markClean: () => void;

  // Tool actions
  setActiveTool: (t: ToolType) => void;
  setBrushSize: (s: number) => void;
  setBrushShape: (s: BrushShape) => void;
  setPixelPerfect: (v: boolean) => void;
  setDitherPattern: (p: DitherPattern) => void;
  setShadeMode: (m: ShadeMode) => void;
  setShadeInkMode: (m: ShadeInkMode) => void;
  captureSelectionAsBrush: () => void;
  clearCustomBrush: () => void;
  setCustomBrushTint: (v: boolean) => void;
  setTileStampImage: (img: ImageData | null) => void;
  setTolerance: (v: number) => void;
  setContiguous: (v: boolean) => void;
  setSymmetry: (m: SymmetryMode) => void;
  setTileWrap: (v: boolean) => void;
  setShowGrid: (v: boolean) => void;
  setShowDpad: (v: boolean) => void;
  setZoom: (z: number) => void;
  setPan: (x: number, y: number) => void;
  resetView: () => void;
  setPrimaryColor: (hex: string) => void;
  setSecondaryColor: (hex: string) => void;
  swapColors: () => void;
  setActivePaletteId: (id: string) => void;
  setSelection: (mask: SelectionMask | null) => void;
  setReferenceImage: (ref: ReferenceImageSettings | null) => void;

  // History & Project
  recordHistory: (label: string) => void;
  undo: () => void;
  redo: () => void;
  jumpToHistory: (index: number) => void;
  newProject: (name: string, w: number, h: number, bgHex?: string | null) => void;
  loadProjectData: (data: {
    projectName: string;
    width: number;
    height: number;
    fps: number;
    layers: LayerMeta[];
    frames: FrameData[];
    tags: AnimationTag[];
    cels: Record<string, ImageData>;
    masks?: Record<string, ImageData>;
    frameCollisions?: Record<string, FrameCollisionData>;
    vectorShapes?: Record<string, VectorShape[]>;
    rig?: RigProject;
    snapshots?: ProjectSnapshot[];
    symbols?: SymbolDef[];
    liveSync?: LiveSyncConfig;
    v6?: V6Payload;
  }) => void;
  loadFramesAsProject: (name: string, frames: ImageData[], fps?: number, openWorkspace?: WorkspaceMode) => void;
  commitActiveCel: (img: ImageData, historyLabel?: string) => void;
  commitActiveMask: (img: ImageData, historyLabel?: string) => void;
  getActiveCel: () => ImageData | null;
  getActiveMask: () => ImageData | null;
  getCompositeFrame: (frameIndex: number) => ImageData;
  getAllCompositeFrames: () => ImageData[];
  applyFilterToActiveCel: (fn: (img: ImageData) => ImageData, applyAllFrames?: boolean, label?: string) => void;
  transformProjectCanvas: (nextW: number, nextH: number, mapper: (img: ImageData) => ImageData, label?: string) => void;
  flipCanvas: (axis: 'x' | 'y') => void;
  rotateCanvas90: (cw?: boolean) => void;

  // Selection
  selectAll: () => void;
  invertSelection: () => void;
  deleteSelection: () => void;
  copySelection: () => void;
  cutSelection: () => void;
  pasteClipboard: () => void;
  flipSelection: (axis: 'x' | 'y') => void;
  rotateSelection90: (cw?: boolean) => void;
  cropToSelection: () => void;

  // Layers, Groups, Masks & Non-Destructive FX
  addLayer: (name?: string, initialImage?: ImageData, parentId?: string | null) => void;
  addLayerGroup: (name?: string) => void;
  toggleGroupCollapse: (groupId: string) => void;
  assignLayerParent: (layerId: string, parentId: string | null) => void;
  addLayerMask: (layerId: string) => void;
  removeLayerMask: (layerId: string) => void;
  toggleMaskEnabled: (layerId: string) => void;
  setEditingMaskLayerId: (layerId: string | null) => void;
  updateLayerEffects: (layerId: string, patch: Partial<LayerEffects>) => void;
  bakeLayerEffects: (layerId: string) => void;
  deleteLayer: (layerId: string) => void;
  duplicateLayer: (layerId: string) => void;
  moveLayer: (layerId: string, dir: 'up' | 'down') => void;
  updateLayer: (layerId: string, patch: Partial<LayerMeta>) => void;
  setActiveLayerId: (id: string) => void;
  mergeLayerDown: (layerId: string) => void;

  // Frames / Anim
  setActiveFrameIndex: (idx: number) => void;
  addFrame: (duplicate?: boolean) => void;
  deleteFrame: (idx: number) => void;
  duplicateFrame: (idx: number) => void;
  setFrameDuration: (idx: number, ms: number) => void;
  setFps: (fps: number) => void;
  setIsPlaying: (p: boolean) => void;
  setPlaybackMode: (m: PlaybackMode) => void;
  setOnionSkin: (patch: Partial<OnionSkinSettings>) => void;
  addTag: (tag: Omit<AnimationTag, 'id'>) => void;
  deleteTag: (id: string) => void;
  setActiveTagId: (id: string | null) => void;
  replaceFramesWithSequence: (imgs: ImageData[], layerName?: string) => void;

  setSlicerSourceImage: (img: ImageData | null) => void;
  setBgRemoverSourceImage: (img: ImageData | null) => void;

  // Scene & Camera Keyframes
  updateScene: (patch: Partial<SceneProject>) => void;
  setSceneTime: (t: number) => void;
  setScenePlaying: (p: boolean) => void;
  setSelectedTrackId: (id: string | null) => void;
  addSceneTrack: (track: Omit<SceneTrack, 'id' | 'zIndex'>) => void;
  updateSceneTrack: (id: string, patch: Partial<SceneTrack>) => void;
  deleteSceneTrack: (id: string) => void;
  addSceneKeyframe: (trackId: string, property: SceneProperty, value: number, time?: number, easing?: EasingType) => void;
  deleteSceneKeyframe: (trackId: string, kfId: string) => void;
  addCameraKeyframe: (property: CameraProperty, value: number, time?: number, easing?: EasingType) => void;
  deleteCameraKeyframe: (kfId: string) => void;

  // MCP
  setMcpState: (patch: Partial<Pick<StudioState, 'mcpRunning' | 'mcpPort' | 'mcpUrl' | 'mcpToolCount' | 'mcpBridgePath' | 'mcpClients'>>) => void;
  appendMcpLog: (entry: McpLogEntry) => void;
  clearMcpLogs: () => void;

  // v4.0 Actions: Draw SubMode, Collisions/Sockets, Vector, Rig/IK, Symbols, Snapshots, LiveSync, Cinema
  setDrawSubMode: (mode: DrawSubMode) => void;
  setActiveCollisionKind: (kind: CollisionKind | 'socket') => void;
  setSelectedCollisionId: (id: string | null) => void;
  addCollisionBox: (box: Omit<CollisionBox, 'id'>, frameId?: string) => string;
  updateCollisionBox: (boxId: string, patch: Partial<CollisionBox>, frameId?: string) => void;
  deleteCollisionBox: (boxId: string, frameId?: string) => void;
  addSocket: (socket: Omit<AnchorSocket, 'id'>, frameId?: string) => string;
  updateSocket: (socketId: string, patch: Partial<AnchorSocket>, frameId?: string) => void;
  deleteSocket: (socketId: string, frameId?: string) => void;
  copyCollisionsToNextFrame: () => void;
  clearFrameCollisions: (frameId?: string) => void;

  addVectorLayer: (name?: string) => void;
  setSelectedVectorShapeId: (id: string | null) => void;
  setVectorStyle: (patch: Partial<Pick<StudioState, 'vectorStrokeColor' | 'vectorStrokeWidth' | 'vectorFillColor' | 'vectorFillEnabled'>>) => void;
  addVectorShape: (shape: Omit<VectorShape, 'id'>) => string;
  updateVectorShape: (shapeId: string, patch: Partial<VectorShape>) => void;
  deleteVectorShape: (shapeId: string) => void;
  rasterizeVectorLayer: (layerId?: string, crispPixelArt?: boolean) => void;

  setSelectedBoneId: (id: string | null) => void;
  setRigTime: (t: number) => void;
  setRigPlaying: (p: boolean) => void;
  updateRig: (patch: Partial<RigProject>) => void;
  addBone: (bone: Partial<Bone2D> & { name: string }) => string;
  updateBone: (boneId: string, patch: Partial<Bone2D>) => void;
  deleteBone: (boneId: string) => void;
  setBoneIkTarget: (boneId: string, targetX: number, targetY: number) => void;
  addBoneKeyframe: (boneId: string, angle: number, time?: number, easing?: EasingType | 'bezier') => void;
  updateBoneKeyframe: (kfId: string, patch: Partial<BoneKeyframe>) => void;
  deleteBoneKeyframe: (kfId: string) => void;
  bakeRigToFrames: (framesCount?: number) => void;

  createSymbolFromCurrentProject: (name?: string) => string;
  updateSymbolFromCurrentProject: (symbolId: string) => void;
  deleteSymbol: (symbolId: string) => void;
  insertSymbolToScene: (symbolId: string) => void;

  createSnapshot: (name?: string, serializedK2d?: string) => void;
  deleteSnapshot: (id: string) => void;
  restoreSnapshot: (data: {
    projectName: string; width: number; height: number; fps: number;
    layers: LayerMeta[]; frames: FrameData[]; tags: AnimationTag[];
    cels: Record<string, ImageData>; masks?: Record<string, ImageData>;
  }) => void;
  setCompareSnapshotIds: (pair: [string, string] | null) => void;

  updateLiveSync: (patch: Partial<LiveSyncConfig>) => void;

  addCinemaShot: (shot?: Partial<CinemaShot>) => void;
  updateCinemaShot: (id: string, patch: Partial<CinemaShot>) => void;
  deleteCinemaShot: (id: string) => void;
  addAudioTrack: (track: Omit<AudioTrack, 'id'>) => string;
  updateAudioTrack: (id: string, patch: Partial<AudioTrack>) => void;
  deleteAudioTrack: (id: string) => void;
  addLight2D: (light: Omit<Light2D, 'id'>) => string;
  updateLight2D: (id: string, patch: Partial<Light2D>) => void;
  deleteLight2D: (id: string) => void;
  addSubtitleCue: (cue: Omit<SubtitleCue, 'id'>) => string;
  updateSubtitleCue: (id: string, patch: Partial<SubtitleCue>) => void;
  deleteSubtitleCue: (id: string) => void;
  updateColorGrading: (patch: Partial<ColorGradingSettings>) => void;
  applyLipSyncToProject: (states: LipSyncMouthState[], mouthFrameMap: Record<LipSyncMouthState, number>) => void;
}

const starterTab = makeStarterTab();

export const useStudioStore = create<StudioState>((set, get) => ({
  workspace: 'draw',
  language: 'fr',
  toasts: [],
  ffmpegAvailable: false,
  ffmpegPath: null,
  isElectron: false,

  showNewProjectModal: false,
  showCommandPalette: false,
  showPreferencesModal: false,
  showTransformModal: false,
  showAboutModal: false,
  showBatchModal: false,
  showCodeGenModal: false,
  showCompareModal: false,
  recoveryAvailable: null,

  drawSubMode: 'pixel',
  activeCollisionKind: 'hitbox',
  selectedCollisionId: null,
  frameCollisions: starterTab.frameCollisions || {},
  vectorShapes: starterTab.vectorShapes || {},
  selectedVectorShapeId: null,
  vectorStrokeColor: '#e4e4e7',
  vectorStrokeWidth: 2,
  vectorFillColor: '#71717a',
  vectorFillEnabled: true,
  rig: starterTab.rig || makeStarterRig(),
  selectedBoneId: 'bone-arm',
  rigTime: 0,
  rigPlaying: false,
  symbols: [],
  snapshots: starterTab.snapshots || [],
  compareSnapshotIds: null,
  liveSync: {
    enabled: false,
    targetFolder: '',
    engine: 'unity',
    includeNormalMap: true,
    includeHitboxes: true,
    scale: 1,
  },

  preferences: {
    keybindings: { ...DEFAULT_KEYBINDINGS },
    gridOpacity: 0.08,
    checkerTheme: 'dark',
    defaultTileGrid: 0,
    autoSaveEnabled: true,
    autoSaveIntervalSec: 45,
    maxHistorySteps: 40,
  },

  rightPanelWidth: 274,
  timelineHeight: 176,
  showRulers: true,
  tileGridSize: 0,
  mosaicView: false,
  previewFloating: true,
  previewScale: 3,

  tabs: [starterTab],
  activeTabId: starterTab.id,
  dirty: false,

  projectName: starterTab.projectName,
  width: starterTab.width,
  height: starterTab.height,
  layers: starterTab.layers,
  frames: starterTab.frames,
  cels: starterTab.cels,
  masks: starterTab.masks,
  editingMaskLayerId: null,
  tags: starterTab.tags,
  activeTagId: null,
  activeFrameIndex: 0,
  activeLayerId: starterTab.activeLayerId,
  fps: starterTab.fps,
  isPlaying: false,
  playbackMode: 'forward',
  onionSkin: {
    enabled: false,
    prevFrames: 1,
    nextFrames: 1,
    prevColor: '#ef4444',
    nextColor: '#a1a1aa',
    opacity: 0.3,
  },
  canvasVersion: 1,

  activeTool: 'pencil',
  brushSize: 1,
  brushShape: 'square',
  pixelPerfect: true,
  ditherPattern: 'bayer4',
  shadeMode: 'lighten',
  shadeInkMode: 'palette',
  customBrush: null,
  customBrushTint: false,
  tileStampImage: null,
  tolerance: 18,
  contiguous: true,
  symmetry: 'none',
  tileWrap: false,
  showGrid: true,
  showDpad: false,
  zoom: 12,
  panX: 0,
  panY: 0,
  primaryColor: '#22d3ee',
  secondaryColor: '#0b0f1d',
  activePaletteId: 'cyber-bot',
  recentColors: ['#22d3ee', '#7af4ff', '#1282e3', '#173680', '#f0f7ff', '#0b0f1d', '#e4e4e7'],
  selection: null,
  clipboard: null,
  referenceImage: null,

  history: starterTab.history,
  historyIndex: starterTab.historyIndex,

  slicerSourceImage: null,
  bgRemoverSourceImage: null,

  sceneProject: makeStarterScene(),
  sceneTime: 0,
  scenePlaying: false,
  selectedTrackId: 'track-hero',

  mcpRunning: false,
  mcpPort: 43210,
  mcpUrl: 'http://127.0.0.1:43210/mcp',
  mcpToolCount: 43,
  mcpBridgePath: null,
  mcpClients: [],
  mcpLogs: [],

  setWorkspace: (workspace) => set({ workspace }),
  setLanguage: (language) => set({ language }),
  setAppEnv: (info) => set(info),
  setModal: (key, open) => set({ [key]: open } as any),
  setShowNewProjectModal: (showNewProjectModal) => set({ showNewProjectModal }),
  setRecoveryAvailable: (recoveryAvailable) => set({ recoveryAvailable }),
  updatePreferences: (patch) =>
    set((s) => {
      const next = { ...s.preferences, ...patch };
      window.kromaAPI?.prefsWrite(next).catch(() => {});
      return { preferences: next };
    }),
  resetKeybindings: () =>
    set((s) => {
      const next = { ...s.preferences, keybindings: { ...DEFAULT_KEYBINDINGS } };
      window.kromaAPI?.prefsWrite(next).catch(() => {});
      return { preferences: next };
    }),
  setLayout: (patch) => set(patch),
  addToast: (text, type = 'info', filePath) => {
    const id = genId('toast');
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, type, filePath }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 4500);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  // Multi-Tab Document Management
  switchTab: (tabId) => {
    const s = get();
    if (tabId === s.activeTabId) return;
    const saved = syncTab(s.tabs, extractDoc(s));
    const target = saved.find((t) => t.id === tabId);
    if (!target) return;
    const fitZoom = Math.max(1, Math.min(24, Math.floor(420 / Math.max(target.width, target.height))));
    set({
      tabs: saved,
      activeTabId: target.id,
      projectName: target.projectName,
      width: target.width,
      height: target.height,
      layers: target.layers,
      frames: target.frames,
      cels: target.cels,
      masks: target.masks,
      editingMaskLayerId: target.editingMaskLayerId,
      tags: target.tags,
      activeTagId: target.activeTagId,
      activeFrameIndex: target.activeFrameIndex,
      activeLayerId: target.activeLayerId,
      fps: target.fps,
      history: target.history,
      historyIndex: target.historyIndex,
      dirty: target.dirty,
      frameCollisions: target.frameCollisions || {},
      vectorShapes: target.vectorShapes || {},
      rig: target.rig || makeStarterRig(),
      snapshots: target.snapshots || [],
      selectedCollisionId: null,
      selectedVectorShapeId: null,
      selection: null,
      zoom: fitZoom,
      panX: 0,
      panY: 0,
      canvasVersion: s.canvasVersion + 1,
    });
  },

  createNewTab: (name, w, h, bgHex = null) => {
    const s = get();
    const saved = syncTab(s.tabs, extractDoc(s));
    const id = genId('tab');
    const layerId = genId('layer');
    const frameId = genId('frame');
    const bgFill = bgHex
      ? {
          r: parseInt(bgHex.slice(1, 3), 16),
          g: parseInt(bgHex.slice(3, 5), 16),
          b: parseInt(bgHex.slice(5, 7), 16),
          a: 255,
        }
      : undefined;
    const layers: LayerMeta[] = [
      { id: layerId, name: 'Calque 1', visible: true, locked: false, opacity: 1, blendMode: 'normal', alphaLock: false, parentId: null },
    ];
    const frames: FrameData[] = [{ id: frameId, durationMs: 125 }];
    const cels: Record<string, ImageData> = { [celKey(frameId, layerId)]: createBlankImageData(w, h, bgFill) };
    const snap = makeSnapshot({ width: w, height: h, layers, frames, cels, masks: {}, activeFrameIndex: 0, activeLayerId: layerId }, `Nouveau ${w}×${h}`);
    const newDoc: ProjectTabDocument = {
      id, projectName: name || 'Sans titre', width: w, height: h, layers, frames, cels, masks: {},
      editingMaskLayerId: null, tags: [], activeTagId: null, activeFrameIndex: 0, activeLayerId: layerId,
      fps: 8, history: [snap], historyIndex: 0, dirty: false,
    };
    const fitZoom = Math.max(1, Math.min(24, Math.floor(420 / Math.max(w, h))));
    set({
      tabs: [...saved, newDoc],
      activeTabId: id,
      projectName: newDoc.projectName,
      width: w, height: h, layers, frames, cels, masks: {}, editingMaskLayerId: null,
      tags: [], activeTagId: null, activeFrameIndex: 0, activeLayerId: layerId, fps: 8,
      history: [snap], historyIndex: 0, dirty: false, selection: null, zoom: fitZoom, panX: 0, panY: 0,
      canvasVersion: s.canvasVersion + 1,
    });
  },

  openFramesInNewTab: (name, imgs, fps = 8, openWorkspace = 'draw') => {
    if (imgs.length === 0) return;
    const s = get();
    const saved = syncTab(s.tabs, extractDoc(s));
    const id = genId('tab');
    const w = Math.max(...imgs.map((i) => i.width));
    const h = Math.max(...imgs.map((i) => i.height));
    const layerId = genId('layer');
    const frames: FrameData[] = [];
    const cels: Record<string, ImageData> = {};
    const dur = Math.round(1000 / Math.max(1, fps));
    imgs.forEach((im, idx) => {
      const fId = genId(`f${idx}`);
      frames.push({ id: fId, durationMs: dur });
      cels[celKey(fId, layerId)] =
        im.width === w && im.height === h ? cloneImageData(im) : centerAlignImageData(im, w, h, 'bottom-center');
    });
    const layers: LayerMeta[] = [
      { id: layerId, name: 'Sprite', visible: true, locked: false, opacity: 1, blendMode: 'normal', alphaLock: false, parentId: null },
    ];
    const snap = makeSnapshot({ width: w, height: h, layers, frames, cels, masks: {}, activeFrameIndex: 0, activeLayerId: layerId }, `Import ${name}`);
    const newDoc: ProjectTabDocument = {
      id, projectName: name, width: w, height: h, layers, frames, cels, masks: {},
      editingMaskLayerId: null, tags: [], activeTagId: null, activeFrameIndex: 0, activeLayerId: layerId,
      fps, history: [snap], historyIndex: 0, dirty: true,
    };
    const fitZoom = Math.max(1, Math.min(24, Math.floor(420 / Math.max(w, h))));
    set({
      tabs: [...saved, newDoc],
      activeTabId: id,
      projectName: name, width: w, height: h, fps, layers, frames, cels, masks: {},
      editingMaskLayerId: null, tags: [], activeTagId: null, activeFrameIndex: 0, activeLayerId: layerId,
      workspace: openWorkspace, history: [snap], historyIndex: 0, dirty: true,
      selection: null, zoom: fitZoom, panX: 0, panY: 0, canvasVersion: s.canvasVersion + 1,
    });
  },

  closeTab: (tabId) => {
    const s = get();
    if (s.tabs.length <= 1) return;
    const saved = syncTab(s.tabs, extractDoc(s));
    const idx = saved.findIndex((t) => t.id === tabId);
    const remaining = saved.filter((t) => t.id !== tabId);
    if (tabId !== s.activeTabId) {
      set({ tabs: remaining });
      return;
    }
    const next = remaining[Math.max(0, idx - 1)];
    const fitZoom = Math.max(1, Math.min(24, Math.floor(420 / Math.max(next.width, next.height))));
    set({
      tabs: remaining,
      activeTabId: next.id,
      projectName: next.projectName, width: next.width, height: next.height,
      layers: next.layers, frames: next.frames, cels: next.cels, masks: next.masks,
      editingMaskLayerId: next.editingMaskLayerId, tags: next.tags, activeTagId: next.activeTagId,
      activeFrameIndex: next.activeFrameIndex, activeLayerId: next.activeLayerId, fps: next.fps,
      history: next.history, historyIndex: next.historyIndex, dirty: next.dirty,
      frameCollisions: next.frameCollisions || {},
      vectorShapes: next.vectorShapes || {},
      rig: next.rig || makeStarterRig(),
      snapshots: next.snapshots || [],
      selectedCollisionId: null, selectedVectorShapeId: null,
      selection: null, zoom: fitZoom, panX: 0, panY: 0, canvasVersion: s.canvasVersion + 1,
    });
  },

  markClean: () =>
    set((s) => ({
      dirty: false,
      tabs: s.tabs.map((t) => (t.id === s.activeTabId ? { ...t, dirty: false } : t)),
    })),

  // Tools
  setActiveTool: (activeTool) => set({ activeTool }),
  setBrushSize: (brushSize) => set({ brushSize: Math.max(1, Math.min(32, Math.round(brushSize))) }),
  setBrushShape: (brushShape) => set({ brushShape }),
  setPixelPerfect: (pixelPerfect) => set({ pixelPerfect }),
  setDitherPattern: (ditherPattern) => set({ ditherPattern }),
  setShadeMode: (shadeMode) => set({ shadeMode }),
  setShadeInkMode: (shadeInkMode) => set({ shadeInkMode }),
  captureSelectionAsBrush: () => {
    const s = get();
    const cel = s.getActiveCel();
    if (!cel) return;
    let brush: ImageData;
    if (s.selection) {
      const { extracted } = extractSelectedPixels(cel, s.selection);
      brush = cropImageData(extracted, s.selection.bounds.x, s.selection.bounds.y, s.selection.bounds.w, s.selection.bounds.h);
    } else {
      brush = cloneImageData(cel);
    }
    set({ customBrush: brush, activeTool: 'customBrush' });
    s.addToast(`Pinceau capturé (${brush.width}×${brush.height}px)`, 'success');
  },
  clearCustomBrush: () => set({ customBrush: null }),
  setCustomBrushTint: (customBrushTint) => set({ customBrushTint }),
  setTileStampImage: (tileStampImage) => set({ tileStampImage }),
  setTolerance: (tolerance) => set({ tolerance: Math.max(0, Math.min(120, Math.round(tolerance))) }),
  setContiguous: (contiguous) => set({ contiguous }),
  setSymmetry: (symmetry) => set({ symmetry }),
  setTileWrap: (tileWrap) => set({ tileWrap }),
  setShowGrid: (showGrid) => set({ showGrid }),
  setShowDpad: (showDpad) => set({ showDpad }),
  setZoom: (z) => set({ zoom: Math.max(0.5, Math.min(48, z)) }),
  setPan: (panX, panY) => set({ panX, panY }),
  resetView: () => {
    const { width, height } = get();
    set({ zoom: Math.max(1, Math.min(24, Math.floor(420 / Math.max(width, height)))), panX: 0, panY: 0 });
  },
  setPrimaryColor: (hex) =>
    set((s) => ({
      primaryColor: hex,
      recentColors: [hex, ...s.recentColors.filter((c) => c.toLowerCase() !== hex.toLowerCase())].slice(0, 14),
    })),
  setSecondaryColor: (secondaryColor) => set({ secondaryColor }),
  swapColors: () => set((s) => ({ primaryColor: s.secondaryColor, secondaryColor: s.primaryColor })),
  setActivePaletteId: (activePaletteId) => set({ activePaletteId }),
  setSelection: (selection) => set({ selection }),
  setReferenceImage: (referenceImage) => set({ referenceImage }),

  recordHistory: (label) => {
    const s = get();
    const maxSteps = s.preferences.maxHistorySteps || 40;
    let trimmed = s.history.slice(0, s.historyIndex + 1);
    const tip = trimmed[trimmed.length - 1];
    // Après une annulation, la dernière étape gardée doit redevenir autonome avant d'en ajouter une.
    if (tip?.packed && Object.keys(tip.packed).length && s.historyIndex < s.history.length - 1) {
      const cels = { ...tip.cels };
      for (const k of Object.keys(tip.packed)) if (!cels[k]) cels[k] = snapshotCel(s.history, s.historyIndex, k)!;
      trimmed = [...trimmed.slice(0, -1), { ...tip, cels, packed: undefined }];
    }
    const next = pushSnapshot(trimmed, s, label, maxSteps);
    set({ history: next, historyIndex: next.length - 1, dirty: true });
  },
  undo: () => { const s = get(); if (s.historyIndex > 0) get().jumpToHistory(s.historyIndex - 1); },
  redo: () => { const s = get(); if (s.historyIndex < s.history.length - 1) get().jumpToHistory(s.historyIndex + 1); },
  jumpToHistory: (index) => {
    const s = get();
    const clamped = Math.max(0, Math.min(s.history.length - 1, index));
    const snap = s.history[clamped];
    if (!snap) return;
    const celsCopy: Record<string, ImageData> = {};
    for (const k of new Set([...Object.keys(snap.cels), ...Object.keys(snap.packed || {})])) {
      const v = snapshotCel(s.history, clamped, k)!;
      celsCopy[k] = s.cels[k] && sameImage(s.cels[k], v) ? s.cels[k] : cloneImageData(v);
    }
    const masksCopy: Record<string, ImageData> = {};
    for (const [k, v] of Object.entries(snap.masks)) masksCopy[k] = cloneImageData(v);
    set({
      width: snap.width, height: snap.height,
      layers: snap.layers.map((l) => ({ ...l, effects: l.effects ? structuredClone(l.effects) : undefined })),
      frames: snap.frames.map((f) => ({ ...f })),
      cels: celsCopy, masks: masksCopy,
      activeFrameIndex: Math.min(snap.activeFrameIndex, snap.frames.length - 1),
      activeLayerId: snap.activeLayerId,
      historyIndex: clamped, selection: null, editingMaskLayerId: null,
      canvasVersion: s.canvasVersion + 1,
    });
  },

  newProject: (name, w, h, bgHex = null) => get().createNewTab(name, w, h, bgHex),
  loadProjectData: (data) => {
    const s = get();
    const masks = data.masks || {};
    const activeLayerId = data.layers.find((l) => !l.isGroup)?.id || data.layers[0]?.id || '';
    const fitZoom = Math.max(1, Math.min(24, Math.floor(420 / Math.max(data.width, data.height))));
    const snap = makeSnapshot({ width: data.width, height: data.height, layers: data.layers, frames: data.frames, cels: data.cels, masks, activeFrameIndex: 0, activeLayerId }, 'Ouverture projet');
    const { v6, ...base } = data;
    if (v6) applyV6(v6);
    set({
      ...base, masks, editingMaskLayerId: null, activeTagId: null, activeFrameIndex: 0, activeLayerId,
      frameCollisions: data.frameCollisions || {},
      vectorShapes: data.vectorShapes || {},
      rig: data.rig || s.rig,
      snapshots: data.snapshots || [],
      symbols: data.symbols || s.symbols,
      liveSync: data.liveSync || s.liveSync,
      selectedCollisionId: null, selectedVectorShapeId: null,
      selection: null, history: [snap], historyIndex: 0, dirty: false, zoom: fitZoom, panX: 0, panY: 0,
      canvasVersion: s.canvasVersion + 1,
    });
  },
  loadFramesAsProject: (name, imgs, fps = 8, openWorkspace = 'draw') => get().openFramesInNewTab(name, imgs, fps, openWorkspace),

  commitActiveCel: (img, historyLabel = 'Dessin') => {
    const s = get();
    const frame = s.frames[s.activeFrameIndex];
    if (!frame) return;
    set({ cels: { ...s.cels, [celKey(frame.id, s.activeLayerId)]: img }, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(historyLabel);
  },
  commitActiveMask: (img, historyLabel = 'Édition masque') => {
    const s = get();
    if (!s.editingMaskLayerId) return;
    set({ masks: { ...s.masks, [s.editingMaskLayerId]: img }, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(historyLabel);
  },
  getActiveCel: () => {
    const s = get();
    const f = s.frames[s.activeFrameIndex];
    return f ? s.cels[celKey(f.id, s.activeLayerId)] || null : null;
  },
  getActiveMask: () => {
    const s = get();
    if (!s.editingMaskLayerId) return null;
    return s.masks[s.editingMaskLayerId] || createBlankImageData(s.width, s.height, { r: 255, g: 255, b: 255, a: 255 });
  },
  getCompositeFrame: (frameIndex) => {
    const s = get();
    const f = s.frames[frameIndex];
    if (!f) return createBlankImageData(s.width, s.height);
    return compositeLayers(
      s.layers,
      (lid) => s.cels[celKey(f.id, lid)],
      s.width,
      s.height,
      (lid) => s.masks[lid],
      (im, layer) => applyLayerEffects(im, layer.effects)
    );
  },
  getAllCompositeFrames: () => {
    const s = get();
    return s.frames.map((f) =>
      compositeLayers(
        s.layers,
        (lid) => s.cels[celKey(f.id, lid)],
        s.width,
        s.height,
        (lid) => s.masks[lid],
        (im, layer) => applyLayerEffects(im, layer.effects)
      )
    );
  },
  applyFilterToActiveCel: (fn, applyAllFrames = false, label = 'Filtre FX') => {
    const s = get();
    const nextCels = { ...s.cels };
    if (applyAllFrames) {
      for (const f of s.frames) {
        const k = celKey(f.id, s.activeLayerId);
        nextCels[k] = fn(nextCels[k] || createBlankImageData(s.width, s.height));
      }
    } else {
      const f = s.frames[s.activeFrameIndex];
      if (!f) return;
      const k = celKey(f.id, s.activeLayerId);
      nextCels[k] = fn(nextCels[k] || createBlankImageData(s.width, s.height));
    }
    set({ cels: nextCels, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(label);
  },
  transformProjectCanvas: (nextW, nextH, mapper, label = 'Transformation') => {
    const s = get();
    const nextCels: Record<string, ImageData> = {};
    for (const [k, img] of Object.entries(s.cels)) nextCels[k] = mapper(img);
    const nextMasks: Record<string, ImageData> = {};
    for (const [k, img] of Object.entries(s.masks)) nextMasks[k] = mapper(img);
    set({ width: nextW, height: nextH, cels: nextCels, masks: nextMasks, selection: null, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(label);
  },
  flipCanvas: (axis) => get().transformProjectCanvas(get().width, get().height, (im) => flipImageData(im, axis), axis === 'x' ? 'Miroir H' : 'Miroir V'),
  rotateCanvas90: (cw = true) => get().transformProjectCanvas(get().height, get().width, (im) => rotate90(im, cw), cw ? 'Rotation 90° H' : 'Rotation 90° AH'),

  // Selection
  selectAll: () => set((s) => ({ selection: rectSelectionMask(0, 0, s.width - 1, s.height - 1, s.width, s.height) })),
  invertSelection: () => set((s) => ({ selection: s.selection ? invertSelectionMask(s.selection) : rectSelectionMask(0, 0, s.width - 1, s.height - 1, s.width, s.height) })),
  deleteSelection: () => {
    const s = get();
    const cel = s.getActiveCel();
    if (s.selection && cel) s.commitActiveCel(clearSelectionPixels(cel, s.selection), 'Effacer sélection');
  },
  copySelection: () => {
    const s = get();
    const cel = s.getActiveCel();
    if (!cel) return;
    if (!s.selection) {
      set({ clipboard: { img: cloneImageData(cel), bounds: { x: 0, y: 0, w: s.width, h: s.height } } });
      s.addToast('Calque copié', 'info');
      return;
    }
    const { extracted } = extractSelectedPixels(cel, s.selection);
    set({ clipboard: { img: cropImageData(extracted, s.selection.bounds.x, s.selection.bounds.y, s.selection.bounds.w, s.selection.bounds.h), bounds: { ...s.selection.bounds } } });
    s.addToast('Sélection copiée', 'info');
  },
  cutSelection: () => { get().copySelection(); get().deleteSelection(); },
  pasteClipboard: () => {
    const s = get();
    if (!s.clipboard) return;
    const base = s.getActiveCel() || createBlankImageData(s.width, s.height);
    s.commitActiveCel(stampFloatingPixels(base, s.clipboard.img, s.clipboard.bounds.x, s.clipboard.bounds.y), 'Coller');
    s.setSelection(rectSelectionMask(s.clipboard.bounds.x, s.clipboard.bounds.y, s.clipboard.bounds.x + s.clipboard.bounds.w - 1, s.clipboard.bounds.y + s.clipboard.bounds.h - 1, s.width, s.height));
  },
  flipSelection: (axis) => {
    const s = get();
    if (!s.selection) return get().flipCanvas(axis);
    const cel = s.getActiveCel();
    if (!cel) return;
    const res = flipSelectionRegion(cel, s.selection, axis);
    set({ selection: res.selection });
    s.commitActiveCel(res.img, axis === 'x' ? 'Miroir sélection H' : 'Miroir sélection V');
  },
  rotateSelection90: (cw = true) => {
    const s = get();
    if (!s.selection) return get().rotateCanvas90(cw);
    const cel = s.getActiveCel();
    if (!cel) return;
    const res = rotateSelectionRegion90(cel, s.selection, cw);
    set({ selection: res.selection });
    s.commitActiveCel(res.img, 'Rotation sélection 90°');
  },
  cropToSelection: () => {
    const s = get();
    if (!s.selection) return;
    const b = s.selection.bounds;
    s.transformProjectCanvas(b.w, b.h, (im) => cropImageData(im, b.x, b.y, b.w, b.h), `Recadrer ${b.w}×${b.h}`);
  },

  // Layers, Groups, Masks, FX
  addLayer: (name, initialImage, parentId = null) => {
    const s = get();
    const id = genId('layer');
    const nl: LayerMeta = { id, name: name || `Calque ${s.layers.filter((l) => !l.isGroup).length + 1}`, visible: true, locked: false, opacity: 1, blendMode: 'normal', alphaLock: false, parentId };
    const nextCels = { ...s.cels };
    s.frames.forEach((f, idx) => {
      nextCels[celKey(f.id, id)] = idx === s.activeFrameIndex && initialImage
        ? (initialImage.width === s.width && initialImage.height === s.height ? cloneImageData(initialImage) : centerAlignImageData(initialImage, s.width, s.height, 'center'))
        : createBlankImageData(s.width, s.height);
    });
    set({ layers: [...s.layers, nl], cels: nextCels, activeLayerId: id, editingMaskLayerId: null, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(`Calque: ${nl.name}`);
  },
  addLayerGroup: (name) => {
    const s = get();
    const id = genId('group');
    const grp: LayerMeta = { id, name: name || `Groupe ${s.layers.filter((l) => l.isGroup).length + 1}`, visible: true, locked: false, opacity: 1, blendMode: 'normal', alphaLock: false, isGroup: true, collapsed: false, parentId: null };
    set({ layers: [...s.layers, grp], canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(`Groupe: ${grp.name}`);
  },
  toggleGroupCollapse: (groupId) => set((s) => ({ layers: s.layers.map((l) => (l.id === groupId ? { ...l, collapsed: !l.collapsed } : l)) })),
  assignLayerParent: (layerId, parentId) => {
    set((s) => ({ layers: s.layers.map((l) => (l.id === layerId && layerId !== parentId ? { ...l, parentId } : l)), canvasVersion: s.canvasVersion + 1 }));
    get().recordHistory('Déplacer dans groupe');
  },
  addLayerMask: (layerId) => {
    const s = get();
    const layer = s.layers.find((l) => l.id === layerId);
    if (!layer || layer.isGroup) return;
    set({
      layers: s.layers.map((l) => (l.id === layerId ? { ...l, hasMask: true, maskEnabled: true } : l)),
      masks: { ...s.masks, [layerId]: createBlankImageData(s.width, s.height, { r: 255, g: 255, b: 255, a: 255 }) },
      editingMaskLayerId: layerId, activeLayerId: layerId, canvasVersion: s.canvasVersion + 1,
    });
    get().recordHistory(`Masque: ${layer.name}`);
  },
  removeLayerMask: (layerId) => {
    const s = get();
    const nm = { ...s.masks };
    delete nm[layerId];
    set({ layers: s.layers.map((l) => (l.id === layerId ? { ...l, hasMask: false, maskEnabled: false } : l)), masks: nm, editingMaskLayerId: s.editingMaskLayerId === layerId ? null : s.editingMaskLayerId, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory('Masque supprimé');
  },
  toggleMaskEnabled: (layerId) => set((s) => ({ layers: s.layers.map((l) => (l.id === layerId ? { ...l, maskEnabled: l.maskEnabled === false } : l)), canvasVersion: s.canvasVersion + 1 })),
  setEditingMaskLayerId: (editingMaskLayerId) => set({ editingMaskLayerId }),
  updateLayerEffects: (layerId, patch) => {
    set((s) => ({
      layers: s.layers.map((l) => {
        if (l.id !== layerId) return l;
        const curr: LayerEffects = l.effects ? structuredClone(l.effects) : structuredClone(DEFAULT_LAYER_EFFECTS);
        const merged: LayerEffects = {
          enabled: patch.enabled ?? curr.enabled,
          outline: { ...curr.outline, ...(patch.outline || {}) },
          dropShadow: { ...curr.dropShadow, ...(patch.dropShadow || {}) },
          glow: { ...curr.glow, ...(patch.glow || {}) },
          hitFlash: { ...curr.hitFlash, ...(patch.hitFlash || {}) },
          motionBlur: { ...curr.motionBlur, ...(patch.motionBlur || {}) },
        };
        return { ...l, effects: merged };
      }),
      dirty: true,
      canvasVersion: s.canvasVersion + 1,
    }));
  },
  bakeLayerEffects: (layerId) => {
    const s = get();
    const layer = s.layers.find((l) => l.id === layerId);
    if (!layer || !layer.effects) return;
    const nextCels = { ...s.cels };
    for (const f of s.frames) {
      const k = celKey(f.id, layerId);
      if (nextCels[k]) nextCels[k] = applyLayerEffects(nextCels[k], layer.effects);
    }
    set({
      cels: nextCels,
      layers: s.layers.map((l) => (l.id === layerId ? { ...l, effects: undefined } : l)),
      canvasVersion: s.canvasVersion + 1,
    });
    get().recordHistory(`Pixelliser FX: ${layer.name}`);
  },
  deleteLayer: (layerId) => {
    const s = get();
    const target = s.layers.find((l) => l.id === layerId);
    if (!target || (!target.isGroup && s.layers.filter((l) => !l.isGroup).length <= 1)) return;
    const nextLayers = s.layers.filter((l) => l.id !== layerId).map((l) => (l.parentId === layerId ? { ...l, parentId: null } : l));
    const nextCels = { ...s.cels };
    for (const f of s.frames) delete nextCels[celKey(f.id, layerId)];
    const nextMasks = { ...s.masks };
    delete nextMasks[layerId];
    set({
      layers: nextLayers, cels: nextCels, masks: nextMasks,
      editingMaskLayerId: s.editingMaskLayerId === layerId ? null : s.editingMaskLayerId,
      activeLayerId: s.activeLayerId === layerId ? (nextLayers.find((l) => !l.isGroup)?.id || nextLayers[0]?.id || '') : s.activeLayerId,
      canvasVersion: s.canvasVersion + 1,
    });
    get().recordHistory(`Supprimer: ${target.name}`);
  },
  duplicateLayer: (layerId) => {
    const s = get();
    const src = s.layers.find((l) => l.id === layerId);
    if (!src || src.isGroup) return;
    const id = genId('layer');
    const copy: LayerMeta = { ...src, id, name: `${src.name} copie`, effects: src.effects ? structuredClone(src.effects) : undefined };
    const nl = [...s.layers];
    nl.splice(s.layers.indexOf(src) + 1, 0, copy);
    const nc = { ...s.cels };
    for (const f of s.frames) nc[celKey(f.id, id)] = s.cels[celKey(f.id, layerId)] ? cloneImageData(s.cels[celKey(f.id, layerId)]) : createBlankImageData(s.width, s.height);
    set({ layers: nl, cels: nc, activeLayerId: id, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(`Dupliquer: ${src.name}`);
  },
  moveLayer: (layerId, dir) => {
    const s = get();
    const idx = s.layers.findIndex((l) => l.id === layerId);
    const target = dir === 'up' ? idx + 1 : idx - 1;
    if (idx < 0 || target < 0 || target >= s.layers.length) return;
    const nl = [...s.layers];
    const [item] = nl.splice(idx, 1);
    nl.splice(target, 0, item);
    set({ layers: nl, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory('Réordonner calque');
  },
  updateLayer: (layerId, patch) => set((s) => ({ layers: s.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)), canvasVersion: s.canvasVersion + 1, dirty: true })),
  setActiveLayerId: (id) => {
    if (get().layers.find((l) => l.id === id)?.isGroup) return;
    set({ activeLayerId: id, editingMaskLayerId: null });
  },
  mergeLayerDown: (layerId) => {
    const s = get();
    const idx = s.layers.findIndex((l) => l.id === layerId);
    if (idx <= 0) return;
    const upper = s.layers[idx], lower = s.layers[idx - 1];
    if (upper.isGroup || lower.isGroup) return;
    const nc = { ...s.cels };
    for (const f of s.frames) {
      nc[celKey(f.id, lower.id)] = compositeLayers([lower, upper], (id) => s.cels[celKey(f.id, id)], s.width, s.height, (id) => s.masks[id], (im, l) => applyLayerEffects(im, l.effects));
      delete nc[celKey(f.id, upper.id)];
    }
    set({ layers: s.layers.filter((l) => l.id !== layerId), cels: nc, activeLayerId: lower.id, editingMaskLayerId: null, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(`Fusionner: ${upper.name}`);
  },

  // Frames / Anim
  setActiveFrameIndex: (idx) => set((s) => ({ activeFrameIndex: Math.max(0, Math.min(s.frames.length - 1, idx)) })),
  addFrame: (duplicate = false) => {
    const s = get();
    const newId = genId('frame');
    const cf = s.frames[s.activeFrameIndex];
    const nc = { ...s.cels };
    for (const l of s.layers) {
      if (l.isGroup) continue;
      nc[celKey(newId, l.id)] = duplicate && cf && s.cels[celKey(cf.id, l.id)] ? cloneImageData(s.cels[celKey(cf.id, l.id)]) : createBlankImageData(s.width, s.height);
    }
    const nf = [...s.frames];
    nf.splice(s.activeFrameIndex + 1, 0, { id: newId, durationMs: Math.round(1000 / Math.max(1, s.fps)) });
    set({ frames: nf, cels: nc, activeFrameIndex: s.activeFrameIndex + 1, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(duplicate ? 'Dupliquer frame' : 'Nouvelle frame');
  },
  duplicateFrame: (idx) => {
    const s = get();
    const sf = s.frames[idx];
    if (!sf) return;
    const newId = genId('frame');
    const nc = { ...s.cels };
    for (const l of s.layers) if (!l.isGroup) nc[celKey(newId, l.id)] = s.cels[celKey(sf.id, l.id)] ? cloneImageData(s.cels[celKey(sf.id, l.id)]) : createBlankImageData(s.width, s.height);
    const nf = [...s.frames];
    nf.splice(idx + 1, 0, { id: newId, durationMs: sf.durationMs });
    set({ frames: nf, cels: nc, activeFrameIndex: idx + 1, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(`Dupliquer F${idx + 1}`);
  },
  deleteFrame: (idx) => {
    const s = get();
    if (s.frames.length <= 1) return;
    const t = s.frames[idx];
    const nc = { ...s.cels };
    for (const l of s.layers) delete nc[celKey(t.id, l.id)];
    const nf = s.frames.filter((_, i) => i !== idx);
    set({ frames: nf, cels: nc, activeFrameIndex: Math.min(s.activeFrameIndex, nf.length - 1), canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(`Supprimer F${idx + 1}`);
  },
  setFrameDuration: (idx, ms) => set((s) => ({ frames: s.frames.map((f, i) => (i === idx ? { ...f, durationMs: Math.max(20, Math.round(ms)) } : f)) })),
  setFps: (fps) => set({ fps: Math.max(1, Math.min(60, Math.round(fps))) }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setPlaybackMode: (playbackMode) => set({ playbackMode }),
  setOnionSkin: (patch) => set((s) => ({ onionSkin: { ...s.onionSkin, ...patch } })),
  addTag: (tag) => set((s) => ({ tags: [...s.tags, { ...tag, id: genId('tag') }] })),
  deleteTag: (id) => set((s) => ({ tags: s.tags.filter((t) => t.id !== id), activeTagId: s.activeTagId === id ? null : s.activeTagId })),
  setActiveTagId: (activeTagId) => set({ activeTagId }),
  replaceFramesWithSequence: (imgs, layerName = 'Auto-Anim') => {
    const s = get();
    if (imgs.length === 0) return;
    const lid = genId('layer');
    const frames: FrameData[] = [];
    const cels: Record<string, ImageData> = {};
    const dur = Math.round(1000 / Math.max(1, s.fps));
    imgs.forEach((im, i) => {
      const fId = genId(`af${i}`);
      frames.push({ id: fId, durationMs: dur });
      cels[celKey(fId, lid)] = cloneImageData(im);
    });
    set({
      layers: [{ id: lid, name: layerName, visible: true, locked: false, opacity: 1, blendMode: 'normal', alphaLock: false, parentId: null }],
      frames, cels, masks: {}, editingMaskLayerId: null, activeLayerId: lid, activeFrameIndex: 0, canvasVersion: s.canvasVersion + 1,
    });
    get().recordHistory(`Auto-anim: ${layerName}`);
  },

  setSlicerSourceImage: (slicerSourceImage) => set({ slicerSourceImage }),
  setBgRemoverSourceImage: (bgRemoverSourceImage) => set({ bgRemoverSourceImage }),

  // Scene & Camera Keyframes
  updateScene: (patch) => set((s) => ({ sceneProject: { ...s.sceneProject, ...patch } })),
  setSceneTime: (t) => set((s) => ({ sceneTime: Math.max(0, Math.min(s.sceneProject.duration, t)) })),
  setScenePlaying: (scenePlaying) => set({ scenePlaying }),
  setSelectedTrackId: (selectedTrackId) => set({ selectedTrackId }),
  addSceneTrack: (track) =>
    set((s) => {
      const id = genId('track');
      const maxZ = s.sceneProject.tracks.reduce((m, t) => Math.max(m, t.zIndex), 0);
      return { sceneProject: { ...s.sceneProject, tracks: [...s.sceneProject.tracks, { ...track, id, zIndex: maxZ + 1 }] }, selectedTrackId: id };
    }),
  updateSceneTrack: (id, patch) => set((s) => ({ sceneProject: { ...s.sceneProject, tracks: s.sceneProject.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) } })),
  deleteSceneTrack: (id) => set((s) => ({ sceneProject: { ...s.sceneProject, tracks: s.sceneProject.tracks.filter((t) => t.id !== id) }, selectedTrackId: s.selectedTrackId === id ? null : s.selectedTrackId })),
  addSceneKeyframe: (trackId, property, value, time, easing = 'easeInOut') =>
    set((s) => {
      const t = time !== undefined ? time : s.sceneTime;
      return {
        sceneProject: {
          ...s.sceneProject,
          tracks: s.sceneProject.tracks.map((tr) =>
            tr.id !== trackId
              ? tr
              : {
                  ...tr,
                  keyframes: [
                    ...tr.keyframes.filter((k) => !(k.property === property && Math.abs(k.time - t) < 0.04)),
                    { id: genId('kf'), time: Number(t.toFixed(2)), property, value, easing },
                  ].sort((a, b) => a.time - b.time),
                }
          ),
        },
      };
    }),
  deleteSceneKeyframe: (trackId, kfId) =>
    set((s) => ({ sceneProject: { ...s.sceneProject, tracks: s.sceneProject.tracks.map((tr) => (tr.id === trackId ? { ...tr, keyframes: tr.keyframes.filter((k) => k.id !== kfId) } : tr)) } })),
  addCameraKeyframe: (property, value, time, easing = 'easeInOut') =>
    set((s) => {
      const t = time !== undefined ? time : s.sceneTime;
      const existing = s.sceneProject.camera.keyframes || [];
      const nextKfs: CameraKeyframe[] = [
        ...existing.filter((k) => !(k.property === property && Math.abs(k.time - t) < 0.04)),
        { id: genId('ckf'), time: Number(t.toFixed(2)), property, value, easing },
      ].sort((a, b) => a.time - b.time);
      return { sceneProject: { ...s.sceneProject, camera: { ...s.sceneProject.camera, keyframes: nextKfs } } };
    }),
  deleteCameraKeyframe: (kfId) =>
    set((s) => ({
      sceneProject: {
        ...s.sceneProject,
        camera: { ...s.sceneProject.camera, keyframes: (s.sceneProject.camera.keyframes || []).filter((k) => k.id !== kfId) },
      },
    })),

  setMcpState: (patch) => set(patch),
  appendMcpLog: (entry) => set((s) => ({ mcpLogs: [entry, ...s.mcpLogs].slice(0, 120) })),
  clearMcpLogs: () => set({ mcpLogs: [] }),

  // v4.0 — Draw Sub-Mode & Hitboxes/Sockets
  setDrawSubMode: (drawSubMode) => set({ drawSubMode }),
  setActiveCollisionKind: (activeCollisionKind) => set({ activeCollisionKind }),
  setSelectedCollisionId: (selectedCollisionId) => set({ selectedCollisionId }),
  addCollisionBox: (box, frameId) => {
    const s = get();
    const fId = frameId || s.frames[s.activeFrameIndex]?.id;
    if (!fId) return '';
    const id = genId('box');
    const cur = s.frameCollisions[fId] || { boxes: [], sockets: [] };
    set({
      frameCollisions: { ...s.frameCollisions, [fId]: { ...cur, boxes: [...cur.boxes, { ...box, id }] } },
      selectedCollisionId: id,
      dirty: true,
    });
    return id;
  },
  updateCollisionBox: (boxId, patch, frameId) => {
    const s = get();
    const fId = frameId || s.frames[s.activeFrameIndex]?.id;
    if (!fId) return;
    const cur = s.frameCollisions[fId] || { boxes: [], sockets: [] };
    set({
      frameCollisions: { ...s.frameCollisions, [fId]: { ...cur, boxes: cur.boxes.map((b) => (b.id === boxId ? { ...b, ...patch } : b)) } },
      dirty: true,
    });
  },
  deleteCollisionBox: (boxId, frameId) => {
    const s = get();
    const fId = frameId || s.frames[s.activeFrameIndex]?.id;
    if (!fId) return;
    const cur = s.frameCollisions[fId] || { boxes: [], sockets: [] };
    set({
      frameCollisions: { ...s.frameCollisions, [fId]: { ...cur, boxes: cur.boxes.filter((b) => b.id !== boxId) } },
      selectedCollisionId: s.selectedCollisionId === boxId ? null : s.selectedCollisionId,
      dirty: true,
    });
  },
  addSocket: (socket, frameId) => {
    const s = get();
    const fId = frameId || s.frames[s.activeFrameIndex]?.id;
    if (!fId) return '';
    const id = genId('sock');
    const cur = s.frameCollisions[fId] || { boxes: [], sockets: [] };
    set({
      frameCollisions: { ...s.frameCollisions, [fId]: { ...cur, sockets: [...cur.sockets, { ...socket, id }] } },
      selectedCollisionId: id,
      dirty: true,
    });
    return id;
  },
  updateSocket: (socketId, patch, frameId) => {
    const s = get();
    const fId = frameId || s.frames[s.activeFrameIndex]?.id;
    if (!fId) return;
    const cur = s.frameCollisions[fId] || { boxes: [], sockets: [] };
    set({
      frameCollisions: { ...s.frameCollisions, [fId]: { ...cur, sockets: cur.sockets.map((sk) => (sk.id === socketId ? { ...sk, ...patch } : sk)) } },
      dirty: true,
    });
  },
  deleteSocket: (socketId, frameId) => {
    const s = get();
    const fId = frameId || s.frames[s.activeFrameIndex]?.id;
    if (!fId) return;
    const cur = s.frameCollisions[fId] || { boxes: [], sockets: [] };
    set({
      frameCollisions: { ...s.frameCollisions, [fId]: { ...cur, sockets: cur.sockets.filter((sk) => sk.id !== socketId) } },
      selectedCollisionId: s.selectedCollisionId === socketId ? null : s.selectedCollisionId,
      dirty: true,
    });
  },
  copyCollisionsToNextFrame: () => {
    const s = get();
    const curF = s.frames[s.activeFrameIndex];
    const nextF = s.frames[s.activeFrameIndex + 1];
    if (!curF || !nextF) return;
    const src = s.frameCollisions[curF.id] || { boxes: [], sockets: [] };
    set({
      frameCollisions: {
        ...s.frameCollisions,
        [nextF.id]: {
          boxes: src.boxes.map((b) => ({ ...b, id: genId('box') })),
          sockets: src.sockets.map((sk) => ({ ...sk, id: genId('sock') })),
        },
      },
      activeFrameIndex: s.activeFrameIndex + 1,
      dirty: true,
    });
    s.addToast(`Collisions copiées vers Frame #${s.activeFrameIndex + 2}`, 'success');
  },
  clearFrameCollisions: (frameId) => {
    const s = get();
    const fId = frameId || s.frames[s.activeFrameIndex]?.id;
    if (!fId) return;
    const next = { ...s.frameCollisions };
    delete next[fId];
    set({ frameCollisions: next, selectedCollisionId: null, dirty: true });
  },

  // v4.0 — Hybrid Vector Layers (Bézier)
  addVectorLayer: (name) => {
    const s = get();
    const id = genId('vlayer');
    const nl: LayerMeta = {
      id,
      name: name || `Vecteur ${s.layers.filter((l) => l.isVector).length + 1}`,
      visible: true, locked: false, opacity: 1, blendMode: 'normal', alphaLock: false, parentId: null, isVector: true,
    };
    const nextCels = { ...s.cels };
    s.frames.forEach((f) => { nextCels[celKey(f.id, id)] = createBlankImageData(s.width, s.height); });
    set({ layers: [...s.layers, nl], cels: nextCels, activeLayerId: id, drawSubMode: 'vector', canvasVersion: s.canvasVersion + 1, dirty: true });
    get().recordHistory(`Calque vectoriel: ${nl.name}`);
  },
  setSelectedVectorShapeId: (selectedVectorShapeId) => set({ selectedVectorShapeId }),
  setVectorStyle: (patch) => set(patch),
  addVectorShape: (shape) => {
    const s = get();
    const f = s.frames[s.activeFrameIndex];
    if (!f) return '';
    const key = celKey(f.id, s.activeLayerId);
    const id = genId('vshape');
    const list = s.vectorShapes[key] || [];
    const nextList = [...list, { ...shape, id }];
    set({
      vectorShapes: { ...s.vectorShapes, [key]: nextList },
      selectedVectorShapeId: id,
      dirty: true,
      canvasVersion: s.canvasVersion + 1,
    });
    return id;
  },
  updateVectorShape: (shapeId, patch) => {
    const s = get();
    const f = s.frames[s.activeFrameIndex];
    if (!f) return;
    const key = celKey(f.id, s.activeLayerId);
    const list = s.vectorShapes[key] || [];
    set({
      vectorShapes: { ...s.vectorShapes, [key]: list.map((sh) => (sh.id === shapeId ? { ...sh, ...patch } : sh)) },
      dirty: true,
      canvasVersion: s.canvasVersion + 1,
    });
  },
  deleteVectorShape: (shapeId) => {
    const s = get();
    const f = s.frames[s.activeFrameIndex];
    if (!f) return;
    const key = celKey(f.id, s.activeLayerId);
    const list = s.vectorShapes[key] || [];
    set({
      vectorShapes: { ...s.vectorShapes, [key]: list.filter((sh) => sh.id !== shapeId) },
      selectedVectorShapeId: s.selectedVectorShapeId === shapeId ? null : s.selectedVectorShapeId,
      dirty: true,
      canvasVersion: s.canvasVersion + 1,
    });
  },
  rasterizeVectorLayer: (layerId, crispPixelArt = true) => {
    const s = get();
    const f = s.frames[s.activeFrameIndex];
    if (!f) return;
    const lid = layerId || s.activeLayerId;
    const key = celKey(f.id, lid);
    const shapes = s.vectorShapes[key] || [];
    if (shapes.length === 0) return;
    const rast = rasterizeVectorShapesToImageData(shapes, s.width, s.height, crispPixelArt);
    const existing = s.cels[key] ? cloneImageData(s.cels[key]) : createBlankImageData(s.width, s.height);
    const merged = stampFloatingPixels(existing, rast, 0, 0);
    set({ cels: { ...s.cels, [key]: merged }, canvasVersion: s.canvasVersion + 1 });
    get().recordHistory(crispPixelArt ? 'Rastériser Vecteur (Pixel Crisp)' : 'Rastériser Vecteur (Lissé)');
  },

  // v4.0 — Rigging 2D & IK
  setSelectedBoneId: (selectedBoneId) => set({ selectedBoneId }),
  setRigTime: (t) => set((s) => ({ rigTime: Math.max(0, Math.min(s.rig.duration, t)) })),
  setRigPlaying: (rigPlaying) => set({ rigPlaying }),
  updateRig: (patch) => set((s) => ({ rig: { ...s.rig, ...patch }, dirty: true })),
  addBone: (bone) => {
    const s = get();
    const id = genId('bone');
    const newBone: Bone2D = {
      id,
      name: bone.name,
      parentId: bone.parentId ?? s.selectedBoneId ?? null,
      x: bone.x ?? 0,
      y: bone.y ?? 0,
      length: bone.length ?? 36,
      angle: bone.angle ?? 0,
      minAngle: bone.minAngle ?? -160,
      maxAngle: bone.maxAngle ?? 160,
      ikEnabled: bone.ikEnabled ?? false,
      ikTargetX: bone.ikTargetX ?? 40,
      ikTargetY: bone.ikTargetY ?? -40,
      attachedLayerId: bone.attachedLayerId ?? null,
      color: bone.color ?? '#d4d4d8',
    };
    set({ rig: { ...s.rig, bones: [...s.rig.bones, newBone] }, selectedBoneId: id, dirty: true });
    return id;
  },
  updateBone: (boneId, patch) =>
    set((s) => ({
      rig: { ...s.rig, bones: s.rig.bones.map((b) => (b.id === boneId ? { ...b, ...patch } : b)) },
      dirty: true,
    })),
  deleteBone: (boneId) =>
    set((s) => {
      const next = s.rig.bones.filter((b) => b.id !== boneId).map((b) => (b.parentId === boneId ? { ...b, parentId: null } : b));
      return {
        rig: { ...s.rig, bones: next, keyframes: s.rig.keyframes.filter((k) => k.boneId !== boneId) },
        selectedBoneId: s.selectedBoneId === boneId ? (next[0]?.id || null) : s.selectedBoneId,
        dirty: true,
      };
    }),
  setBoneIkTarget: (boneId, targetX, targetY) => {
    const s = get();
    const endBone = s.rig.bones.find((b) => b.id === boneId);
    if (!endBone) return;
    const parent = endBone.parentId ? s.rig.bones.find((b) => b.id === endBone.parentId) : null;
    if (!parent) {
      get().updateBone(boneId, { ikTargetX: targetX, ikTargetY: targetY });
      return;
    }
    const evaluated = evaluateRigAtTime(s.rig, s.rigTime);
    const evParent = evaluated.find((b) => b.id === parent.id);
    if (!evParent) return;
    const sol = solveTwoBoneIK(
      evParent.worldStartX,
      evParent.worldStartY,
      parent.length,
      endBone.length,
      targetX,
      targetY,
      1,
      { min1: parent.minAngle, max1: parent.maxAngle, min2: endBone.minAngle, max2: endBone.maxAngle }
    );
    const gParentWorld = evParent.worldAngle - parent.angle;
    const localAngle1 = Math.max(parent.minAngle, Math.min(parent.maxAngle, sol.angle1 - gParentWorld));
    const localAngle2 = Math.max(endBone.minAngle, Math.min(endBone.maxAngle, sol.angle2));
    set({
      rig: {
        ...s.rig,
        bones: s.rig.bones.map((b) => {
          if (b.id === parent.id) return { ...b, angle: Number(localAngle1.toFixed(1)) };
          if (b.id === endBone.id) return { ...b, angle: Number(localAngle2.toFixed(1)), ikEnabled: true, ikTargetX: Math.round(targetX), ikTargetY: Math.round(targetY) };
          return b;
        }),
      },
      dirty: true,
    });
  },
  addBoneKeyframe: (boneId, angle, time, easing = 'bezier') => {
    const s = get();
    const t = Number((time !== undefined ? time : s.rigTime).toFixed(2));
    const nextKfs: BoneKeyframe[] = [
      ...s.rig.keyframes.filter((k) => !(k.boneId === boneId && Math.abs(k.time - t) < 0.03)),
      { id: genId('bkf'), boneId, time: t, angle, easing, cp1x: 0.42, cp1y: 0, cp2x: 0.58, cp2y: 1 },
    ].sort((a, b) => a.time - b.time);
    set({ rig: { ...s.rig, keyframes: nextKfs }, dirty: true });
  },
  updateBoneKeyframe: (kfId, patch) =>
    set((s) => ({
      rig: { ...s.rig, keyframes: s.rig.keyframes.map((k) => (k.id === kfId ? { ...k, ...patch } : k)) },
      dirty: true,
    })),
  deleteBoneKeyframe: (kfId) =>
    set((s) => ({ rig: { ...s.rig, keyframes: s.rig.keyframes.filter((k) => k.id !== kfId) }, dirty: true })),
  bakeRigToFrames: (framesCount = 8) => {
    const s = get();
    if (typeof document === 'undefined') return;
    const count = Math.max(2, Math.min(32, Math.round(framesCount)));
    const w = Math.max(s.width, 96);
    const h = Math.max(s.height, 96);
    const out: ImageData[] = [];
    const activeFrame = s.frames[s.activeFrameIndex];
    const layerGetter = (lid: string) => {
      if (!activeFrame) return null;
      return s.cels[celKey(activeFrame.id, lid)] || null;
    };
    for (let i = 0; i < count; i++) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d')!;
      const t = (i / count) * s.rig.duration;
      renderRigToCanvas(ctx, s.rig, t, layerGetter, w, h, true, null);
      out.push(ctx.getImageData(0, 0, w, h));
    }
    s.openFramesInNewTab(`${s.projectName}_rig_baked`, out, s.rig.fps, 'animate');
    s.addToast(`Rig baké en ${count} frames`, 'success');
  },

  // v4.0 — Reusable Symbols
  createSymbolFromCurrentProject: (name) => {
    const s = get();
    const id = genId('sym');
    const frames = s.getAllCompositeFrames().map(cloneImageData);
    const sym: SymbolDef = {
      id,
      name: name || `${s.projectName} (Symbole)`,
      width: s.width,
      height: s.height,
      fps: s.fps,
      frames,
      updatedAt: Date.now(),
    };
    set({ symbols: [...s.symbols, sym] });
    s.addToast(`Symbole "${sym.name}" créé`, 'success');
    return id;
  },
  updateSymbolFromCurrentProject: (symbolId) => {
    const s = get();
    const frames = s.getAllCompositeFrames().map(cloneImageData);
    set({
      symbols: s.symbols.map((sym) =>
        sym.id === symbolId ? { ...sym, width: s.width, height: s.height, fps: s.fps, frames, updatedAt: Date.now() } : sym
      ),
      canvasVersion: s.canvasVersion + 1,
    });
    s.addToast('Symbole mis à jour (toutes instances synchronisées)', 'success');
  },
  deleteSymbol: (symbolId) => set((s) => ({ symbols: s.symbols.filter((x) => x.id !== symbolId) })),
  insertSymbolToScene: (symbolId) => {
    const s = get();
    const sym = s.symbols.find((x) => x.id === symbolId);
    if (!sym) return;
    s.addSceneTrack({
      name: sym.name,
      kind: 'symbol',
      symbolId: sym.id,
      visible: true, locked: false, zDepth: 0,
      x: 0, y: 0, scaleX: 6, scaleY: 6, rotation: 0, opacity: 1,
      flipX: false, flipY: false, animSpeed: 1, pixelated: true, keyframes: [],
    });
    s.setWorkspace('scene');
    s.addToast(`Instance "${sym.name}" ajoutée à la scène`, 'success');
  },

  // v4.0 — Local Snapshots & Before/After Comparator
  createSnapshot: (name, serializedK2d = '') => {
    const s = get();
    const comp = s.getCompositeFrame(s.activeFrameIndex);
    let previewDataUrl = '';
    try { previewDataUrl = imageDataToDataURL(comp, 2); } catch { /* node safe */ }
    const snap: ProjectSnapshot = {
      id: genId('snap'),
      name: name || `Version ${s.snapshots.length + 1}`,
      timestamp: Date.now(),
      previewDataUrl,
      serializedK2d,
    };
    set({ snapshots: [snap, ...s.snapshots].slice(0, 20), dirty: true });
    s.addToast(`Snapshot "${snap.name}" sauvegardé`, 'success');
  },
  deleteSnapshot: (id) => set((s) => ({ snapshots: s.snapshots.filter((x) => x.id !== id) })),
  restoreSnapshot: (data) => {
    const s = get();
    s.loadProjectData({ ...data, snapshots: s.snapshots });
    s.addToast('Snapshot restauré', 'success');
  },
  setCompareSnapshotIds: (compareSnapshotIds) => set({ compareSnapshotIds }),

  // v4.0 — Live-Sync
  updateLiveSync: (patch) => set((s) => ({ liveSync: { ...s.liveSync, ...patch } })),

  // v4.0 — Cinema Shots, Audio, Lights, Subtitles, Grading & Lip-Sync
  addCinemaShot: (shot) =>
    set((s) => {
      const existing = s.sceneProject.shots || [];
      const next: CinemaShot = {
        id: genId('shot'),
        name: shot?.name || `Plan ${existing.length + 1}`,
        durationSec: shot?.durationSec ?? 2,
        transition: shot?.transition || 'crossfade',
        transitionDurationSec: shot?.transitionDurationSec ?? 0.4,
        bgKind: shot?.bgKind,
      };
      const shots = [...existing, next];
      const totalDur = shots.reduce((sum, sh) => sum + sh.durationSec, 0);
      return { sceneProject: { ...s.sceneProject, shots, duration: Math.max(1, Number(totalDur.toFixed(1))) } };
    }),
  updateCinemaShot: (id, patch) =>
    set((s) => {
      const shots = (s.sceneProject.shots || []).map((sh) => (sh.id === id ? { ...sh, ...patch } : sh));
      const totalDur = shots.reduce((sum, sh) => sum + sh.durationSec, 0);
      return { sceneProject: { ...s.sceneProject, shots, duration: Math.max(1, Number(totalDur.toFixed(1))) } };
    }),
  deleteCinemaShot: (id) =>
    set((s) => {
      const shots = (s.sceneProject.shots || []).filter((sh) => sh.id !== id);
      const totalDur = shots.reduce((sum, sh) => sum + sh.durationSec, 0);
      return { sceneProject: { ...s.sceneProject, shots, duration: Math.max(1, Number(totalDur.toFixed(1)) || s.sceneProject.duration) } };
    }),
  addAudioTrack: (track) => {
    const id = genId('aud');
    set((s) => ({
      sceneProject: { ...s.sceneProject, audioTracks: [...(s.sceneProject.audioTracks || []), { ...track, id }] },
    }));
    return id;
  },
  updateAudioTrack: (id, patch) =>
    set((s) => ({
      sceneProject: {
        ...s.sceneProject,
        audioTracks: (s.sceneProject.audioTracks || []).map((a) => (a.id === id ? { ...a, ...patch } : a)),
      },
    })),
  deleteAudioTrack: (id) =>
    set((s) => ({
      sceneProject: { ...s.sceneProject, audioTracks: (s.sceneProject.audioTracks || []).filter((a) => a.id !== id) },
    })),
  addLight2D: (light) => {
    const id = genId('lgt');
    set((s) => ({
      sceneProject: { ...s.sceneProject, lights: [...(s.sceneProject.lights || []), { ...light, id }] },
    }));
    return id;
  },
  updateLight2D: (id, patch) =>
    set((s) => ({
      sceneProject: {
        ...s.sceneProject,
        lights: (s.sceneProject.lights || []).map((l) => (l.id === id ? { ...l, ...patch } : l)),
      },
    })),
  deleteLight2D: (id) =>
    set((s) => ({
      sceneProject: { ...s.sceneProject, lights: (s.sceneProject.lights || []).filter((l) => l.id !== id) },
    })),
  addSubtitleCue: (cue) => {
    const id = genId('sub');
    set((s) => ({
      sceneProject: { ...s.sceneProject, subtitles: [...(s.sceneProject.subtitles || []), { ...cue, id }] },
    }));
    return id;
  },
  updateSubtitleCue: (id, patch) =>
    set((s) => ({
      sceneProject: {
        ...s.sceneProject,
        subtitles: (s.sceneProject.subtitles || []).map((sb) => (sb.id === id ? { ...sb, ...patch } : sb)),
      },
    })),
  deleteSubtitleCue: (id) =>
    set((s) => ({
      sceneProject: { ...s.sceneProject, subtitles: (s.sceneProject.subtitles || []).filter((sb) => sb.id !== id) },
    })),
  updateColorGrading: (patch) =>
    set((s) => ({
      sceneProject: {
        ...s.sceneProject,
        grading: { ...(s.sceneProject.grading || DEFAULT_COLOR_GRADING), ...patch },
      },
    })),
  applyLipSyncToProject: (states, mouthFrameMap) => {
    const s = get();
    if (states.length === 0) return;
    const baseFrames = s.getAllCompositeFrames();
    const out: ImageData[] = states.map((st) => {
      const idx = Math.max(0, Math.min(baseFrames.length - 1, mouthFrameMap[st] ?? 0));
      return cloneImageData(baseFrames[idx] || createBlankImageData(s.width, s.height));
    });
    s.replaceFramesWithSequence(out, 'Lip-Sync Auto');
    s.addToast(`Lip-Sync appliqué (${out.length} frames)`, 'success');
  },
}));
