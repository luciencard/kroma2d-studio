export * from './v5';

export type WorkspaceMode =
  | 'draw'
  | 'slicer'
  | 'bgremover'
  | 'animate'
  | 'rig'
  | 'studio3d'
  | 'shader'
  | 'physics'
  | 'scene'
  | 'playtest'
  | 'mocap'
  | 'sfx'
  | 'ai'
  | 'compositor'
  | 'fluid'
  | 'daw'
  | 'paint'
  | 'storyboard'
  | 'vault'
  | 'script'
  | 'collab'
  | 'library'
  | 'export'
  | 'mcp'
  | 'mesh'
  | 'statemachine'
  | 'vtuber'
  | 'stage25d'
  | 'titles'
  | 'tracker'
  | 'grade'
  | 'forge'
  | 'reactive'
  | 'autocolor'
  | 'retouch'
  | 'giant'
  | 'references'
  | 'timelapse'
  | 'plugins'
  | 'health'
  | 'voxel'
  | 'lowpoly'
  | 'sand'
  | 'blueprint'
  | 'dialogue'
  | 'world'
  | 'ui'
  | 'look'
  | 'versions'
  | 'queue'
  | 'director' | 'cut' | 'colors';

export type DrawSubMode = 'pixel' | 'vector' | 'hitbox';

export type Language = 'fr' | 'en';

export type ToolType =
  | 'pencil'
  | 'eraser'
  | 'bucket'
  | 'eyedropper'
  | 'line'
  | 'rect'
  | 'filledRect'
  | 'ellipse'
  | 'filledEllipse'
  | 'dither'
  | 'shade'
  | 'gradient'
  | 'customBrush'
  | 'tileStamp'
  | 'selectRect'
  | 'selectLasso'
  | 'magicWand'
  | 'move';

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'add'
  | 'darken'
  | 'lighten';

export type SymmetryMode = 'none' | 'x' | 'y' | 'xy';

export type BrushShape = 'square' | 'circle';

export type DitherPattern = 'checker' | 'bayer2' | 'bayer4' | 'bayer8' | 'diagonal';

export type ShadeMode = 'lighten' | 'darken';

export type ShadeInkMode = 'palette' | 'hueShift';

export type PlaybackMode = 'forward' | 'reverse' | 'pingpong';

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface Point2D {
  x: number;
  y: number;
}

// Non-destructive Layer FX (rendered live in compositor)
export interface LayerEffects {
  enabled: boolean;
  outline: { enabled: boolean; color: string; thickness: 1 | 2; autoDarken?: boolean };
  dropShadow: { enabled: boolean; color: string; offsetX: number; offsetY: number; opacity: number };
  glow: { enabled: boolean; color: string; radius: number; opacity: number };
  hitFlash: { enabled: boolean; color: string; intensity: number };
  motionBlur: { enabled: boolean; angle: number; distance: number };
}

export const DEFAULT_LAYER_EFFECTS: LayerEffects = {
  enabled: true,
  outline: { enabled: false, color: '#0a0a0c', thickness: 1, autoDarken: false },
  dropShadow: { enabled: false, color: '#000000', offsetX: 1, offsetY: 2, opacity: 0.6 },
  glow: { enabled: false, color: '#e4e4e7', radius: 2, opacity: 0.75 },
  hitFlash: { enabled: false, color: '#ffffff', intensity: 0.85 },
  motionBlur: { enabled: false, angle: 0, distance: 3 },
};

export interface LayerMeta {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..1
  blendMode: BlendMode;
  alphaLock: boolean;
  isGroup?: boolean;
  parentId?: string | null;
  collapsed?: boolean;
  hasMask?: boolean;
  maskEnabled?: boolean;
  effects?: LayerEffects;
  isVector?: boolean;
  symbolId?: string;
  clip?: boolean; // écrêté par le premier calque non écrêté situé dessous
  adjustment?: import('../engine/retouch').Adjustment; // calque de réglage : agit sur tout ce qui est dessous
}

export interface FrameData {
  id: string;
  durationMs: number;
  name?: string;
}

export interface AnimationTag {
  id: string;
  name: string;
  color: string;
  from: number;
  to: number;
  direction: PlaybackMode;
}

export interface SelectionMask {
  width: number;
  height: number;
  data: Uint8Array;
  bounds: { x: number; y: number; w: number; h: number };
}

export interface OnionSkinSettings {
  enabled: boolean;
  prevFrames: number;
  nextFrames: number;
  prevColor: string;
  nextColor: string;
  opacity: number;
}

export interface ReferenceImageSettings {
  dataUrl: string;
  opacity: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  visible: boolean;
}

export interface PaletteDef {
  id: string;
  name: string;
  author: string;
  license: string;
  colors: string[];
}

export interface SliceBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  enabled: boolean;
  row: number;
}

export type MitAssetCategory = 'characters' | 'items' | 'tiles' | 'vfx' | 'ui';

export interface MitAssetDef {
  id: string;
  name: string;
  nameEn: string;
  category: MitAssetCategory;
  width: number;
  height: number;
  fps: number;
  tags: string[];
  license: 'MIT';
  author: string;
  frames: ImageData[];
}

export interface UserAssetRecord {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  framesBase64: string[];
  createdAt: number;
  category: string;
}

// Preferences & Custom Keybindings
export interface PreferencesState {
  keybindings: Record<string, string>;
  gridOpacity: number; // 0.02..0.4
  checkerTheme: 'dark' | 'medium' | 'light';
  defaultTileGrid: number; // 0 | 8 | 16 | 32
  autoSaveEnabled: boolean;
  autoSaveIntervalSec: number; // 15..300
  maxHistorySteps: number; // 15..100
}

export const DEFAULT_KEYBINDINGS: Record<string, string> = {
  pencil: 'b',
  eraser: 'e',
  bucket: 'g',
  eyedropper: 'i',
  line: 'l',
  rect: 'r',
  ellipse: 'c',
  dither: 'd',
  shade: 's',
  gradient: 'j',
  customBrush: 'k',
  tileStamp: 't',
  selectRect: 'm',
  magicWand: 'w',
  move: 'v',
  swapColors: 'x',
  commandPalette: 'ctrl+k',
  transform: 'ctrl+t',
  preferences: 'ctrl+,',
};

// Blender / Spine style 2D Scene & Video Sequencer Types
export type EasingType = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'bounce' | 'step';

export type SceneProperty = 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity' | 'animSpeed';

export type CameraProperty = 'x' | 'y' | 'zoom' | 'rotation' | 'shake';

export interface SceneKeyframe {
  id: string;
  time: number;
  property: SceneProperty;
  value: number;
  easing: EasingType;
}

export interface CameraKeyframe {
  id: string;
  time: number;
  property: CameraProperty;
  value: number;
  easing: EasingType;
}

export type SceneTrackKind = 'projectSprite' | 'mitAsset' | 'image' | 'text' | 'shape' | 'particles' | 'symbol' | 'rig';

export type ParticlePreset = 'sparks' | 'dust' | 'smoke' | 'fire' | 'rain' | 'snow' | 'aura' | 'stars';

export interface SceneTrack {
  id: string;
  name: string;
  kind: SceneTrackKind;
  visible: boolean;
  locked: boolean;
  zIndex: number;
  zDepth?: number; // -5..+5 for real 2.5D parallax
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  flipX: boolean;
  flipY: boolean;
  clipTagId?: string | null;
  animSpeed: number;
  pixelated: boolean;
  receiveLighting?: boolean;
  isOccluder?: boolean;
  isEmissive?: boolean;
  emissiveColor?: string;
  emissiveStrength?: number;
  symbolId?: string;
  mitAssetId?: string;
  imageDataUrl?: string;
  text?: string;
  textColor?: string;
  fontSize?: number;
  textOutline?: string;
  shapeKind?: 'rect' | 'circle' | 'star' | 'line';
  shapeColor?: string;
  shapeStroke?: string;
  shapeWidth?: number;
  shapeHeight?: number;
  particlePreset?: ParticlePreset;
  particleColor?: string;
  particleColorEnd?: string;
  particleCount?: number;
  particleSpeed?: number;
  particleGravity?: number;
  particleLifetime?: number;
  particleSize?: number;
  keyframes: SceneKeyframe[];
}

export type SceneBgKind =
  | 'solid'
  | 'gradient'
  | 'checker'
  | 'grid'
  | 'parallax-stars'
  | 'parallax-cyber'
  | 'image';

export interface SceneCamera {
  x: number;
  y: number;
  zoom: number;
  rotation: number;
  shake: number;
  keyframes?: CameraKeyframe[];
}

export interface ScenePostFX {
  vignette: boolean;
  crtScanlines: boolean;
  glow: boolean;
  chromaticAberration?: boolean;
  chromaticStrength?: number;
}

// ============================================================
// v4.0 — Rigging 2D & Inverse Kinematics (Bones + Graph Editor)
// ============================================================
export interface Bone2D {
  id: string;
  name: string;
  parentId: string | null;
  x: number; // root offset if parentId is null
  y: number;
  length: number;
  angle: number; // local angle in degrees
  minAngle: number;
  maxAngle: number;
  ikEnabled: boolean;
  ikTargetX: number;
  ikTargetY: number;
  attachedLayerId: string | null;
  color: string;
}

export interface BoneKeyframe {
  id: string;
  boneId: string;
  time: number;
  angle: number;
  ikTargetX?: number;
  ikTargetY?: number;
  easing: EasingType | 'bezier';
  cp1x: number;
  cp1y: number;
  cp2x: number;
  cp2y: number;
}

export interface RigProject {
  bones: Bone2D[];
  keyframes: BoneKeyframe[];
  duration: number;
  fps: number;
  poses?: { id: string; name: string; angles: Record<string, number> }[];
  skins?: { id: string; name: string; map: Record<string, string | null> }[];
  events?: { id: string; time: number; name: string }[];
}

// ============================================================
// v4.0 — Multi-Track Audio & Lip-Sync
// ============================================================
export type AudioCategory = 'voice' | 'music' | 'sfx';

export interface AudioTrack {
  id: string;
  name: string;
  category: AudioCategory;
  filePath?: string;
  dataUrl?: string;
  durationSec: number;
  startSec: number;
  trimStartSec: number;
  trimEndSec: number;
  volume: number; // 0..2
  fadeInSec: number;
  fadeOutSec: number;
  muted: boolean;
  waveformPeaks: number[];
}

export type LipSyncMouthState = 'closed' | 'half' | 'open' | 'o';

export interface LipSyncConfig {
  audioTrackId: string | null;
  thresholdLow: number;
  thresholdMed: number;
  thresholdHigh: number;
  mouthFrameMap: Record<LipSyncMouthState, number>;
}

// ============================================================
// v4.0 — Cinema Multi-Shots, 2D Lighting, Subtitles & LUT Grading
// ============================================================
export type ShotTransition = 'cut' | 'fadeBlack' | 'crossfade' | 'wipeLeft' | 'wipeRight';

export interface CinemaShot {
  id: string;
  name: string;
  durationSec: number;
  transition: ShotTransition;
  transitionDurationSec: number;
  bgKind?: SceneBgKind;
  cameraOverride?: Partial<SceneCamera>;
}

export interface Light2D {
  id: string;
  name: string;
  kind: 'ambient' | 'point' | 'spot';
  x: number;
  y: number;
  z: number;
  radius: number;
  angle: number; // spotlight direction in degrees
  spread: number; // spotlight cone half-angle in degrees
  color: string;
  intensity: number;
  enabled: boolean;
}

export interface SubtitleCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  yPos: number; // 0..1 ratio from top
  fontSize: number;
  style: 'clean' | 'outline' | 'box';
}

export type ColorGradingLut = 'none' | 'tealOrange' | 'noir' | 'vintage' | 'cyberCold' | 'bleachBypass';

export interface ColorGradingSettings {
  lut: ColorGradingLut;
  exposure: number; // -1..1
  contrast: number; // 0.5..1.8
  saturation: number; // 0..2
  temperature: number; // -1..1 (cool..warm)
  filmGrain: number; // 0..0.35
  cinemascope219: boolean;
  motionBlurFrames: number; // 0..4
}

export const DEFAULT_COLOR_GRADING: ColorGradingSettings = {
  lut: 'none',
  exposure: 0,
  contrast: 1,
  saturation: 1,
  temperature: 0,
  filmGrain: 0,
  cinemascope219: false,
  motionBlurFrames: 0,
};

// ============================================================
// v4.0 — Hitboxes, Hurtboxes & Anchor Sockets
// ============================================================
export type CollisionKind = 'hitbox' | 'hurtbox' | 'collider';

export interface CollisionBox {
  id: string;
  kind: CollisionKind;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AnchorSocket {
  id: string;
  name: string;
  x: number;
  y: number;
}

export interface FrameCollisionData {
  boxes: CollisionBox[];
  sockets: AnchorSocket[];
}

// ============================================================
// v4.0 — Hybrid Vector Layers (Cubic Bézier)
// ============================================================
export interface VectorAnchor {
  x: number;
  y: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
}

export interface VectorShape {
  id: string;
  kind: 'path' | 'rect' | 'ellipse';
  points: VectorAnchor[];
  closed: boolean;
  strokeColor: string;
  strokeWidth: number;
  fillColor: string;
  fillEnabled: boolean;
}

// ============================================================
// v4.0 — Symbols, Snapshots, Live-Sync & Local Plugins
// ============================================================
export interface SymbolDef {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  frames: ImageData[];
  updatedAt: number;
}

export interface ProjectSnapshot {
  id: string;
  name: string;
  timestamp: number;
  previewDataUrl: string;
  serializedK2d: string;
}

export type LiveSyncEngine =
  | 'unity'
  | 'godot'
  | 'phaser3'
  | 'pixijs'
  | 'unreal'
  | 'aseprite'
  | 'generic'
  | 'typescript';

export interface LiveSyncConfig {
  enabled: boolean;
  targetFolder: string;
  engine: LiveSyncEngine;
  includeNormalMap: boolean;
  includeHitboxes: boolean;
  scale: number;
  lastSyncAt?: number;
}

export interface LocalPluginRecord {
  id: string;
  name: string;
  description: string;
  code: string;
  createdAt: number;
}

export interface SceneProject {
  width: number;
  height: number;
  fps: number;
  duration: number;
  bgKind: SceneBgKind;
  bgColor1: string;
  bgColor2: string;
  bgImageDataUrl?: string;
  camera: SceneCamera;
  postFX: ScenePostFX;
  tracks: SceneTrack[];
  shots?: CinemaShot[];
  audioTracks?: AudioTrack[];
  lights?: Light2D[];
  subtitles?: SubtitleCue[];
  grading?: ColorGradingSettings;
  lipSync?: LipSyncConfig;
  gi?: import('./v5').GlobalIllumination2D;
}

export interface BgRemoverSettings {
  autoCorners: boolean;
  tolerance: number;
  keyColors: string[];
  keyTolerance: number;
  erode: number;
  defringe: number;
  feather: number;
}

export interface ToastMessage {
  id: string;
  text: string;
  type: 'info' | 'success' | 'warning' | 'error';
  filePath?: string;
}

// MCP Types
export type McpClientId = 'claude-code' | 'antigravity' | 'codex' | 'gemini-cli' | 'generic';

export interface McpClientStatus {
  id: McpClientId;
  name: string;
  subtitle: string;
  configPath: string;
  detected: boolean;
  connected: boolean;
  cliCommand?: string;
  error?: string;
}

export interface McpLogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'ok' | 'error';
  tool: string;
  summary: string;
  durationMs?: number;
}

export interface McpServerState {
  running: boolean;
  port: number;
  url: string;
  toolCount: number;
  bridgePath: string | null;
}

export interface McpToolCallRequest {
  callId: string;
  name: string;
  args: Record<string, any>;
}

export interface McpToolCallResult {
  content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>;
  isError?: boolean;
}

export interface ModelsStatus { ready: boolean; dir: string; total: number; missing: number; totalBytes: number; missingBytes: number }
export interface LiveState { running: boolean; port: number; clients: number; frames: number; url: string | null; ws: string | null }
export interface VaultHealth { files: number; bytes: number; folders: Record<string, { files: number; bytes: number }>; bad: { file: string; why: string; repairable: boolean }[]; deep: boolean }
export interface KromaAPI {
  isElectron: boolean;
  readImport: (filePath: string) => Promise<{ name: string; data: Uint8Array }>;
  openAny: (o: { title?: string; name?: string; extensions?: string[]; multiple?: boolean }) => Promise<{ canceled: boolean; files: { name: string; path: string; data: Uint8Array }[] }>;
  tilePut: (k: string, d: Uint8Array) => void; tileGet: (k: string) => Uint8Array | undefined; tileDelete: (k: string) => void;
  liveStart: (port: number) => Promise<LiveState & { ok: boolean; error?: string }>; liveStop: () => Promise<LiveState>; liveState: () => Promise<LiveState>;
  liveFrame: (b: Uint8Array) => void; liveParams: (v: Record<string, number>, oscPort?: number) => void;
  healthVault: (o: { deep: boolean }) => Promise<VaultHealth>; healthRepair: (files: string[]) => Promise<{ file: string; ok: boolean; error?: string }[]>;
  healthGpu: () => Promise<{ features: Record<string, string>; devices: { vendorId: number; deviceId: number; active: boolean; driverVersion?: string }[]; renderer: string; versions: Record<string, string>; cores: number; ramGb: number }>;
  onHealthProgress: (cb: (p: number) => void) => () => void;
  getAppInfo: () => Promise<{
    version: string;
    isElectron: boolean;
    ffmpegAvailable: boolean;
    ffmpegPath: string | null;
    userDataPath: string;
  }>;
  openImage: () => Promise<{
    canceled: boolean;
    filePath?: string;
    name?: string;
    base64?: string;
    mimeType?: string;
  }>;
  openAudio: () => Promise<{
    canceled: boolean;
    filePath?: string;
    name?: string;
    base64?: string;
    mimeType?: string;
  }>;
  openModel3D: () => Promise<{
    canceled: boolean;
    filePath?: string;
    name?: string;
    base64?: string;
  }>;
  openVideo: () => Promise<{
    canceled: boolean;
    filePath?: string;
    name?: string;
    base64?: string;
    mimeType?: string;
  }>;
  openProject: () => Promise<{
    canceled: boolean;
    filePath?: string;
    name?: string;
    content?: string;
  }>;
  saveFile: (opts: {
    title?: string;
    defaultPath?: string;
    filters?: { name: string; extensions: string[] }[];
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  selectFolder: (opts?: { title?: string }) => Promise<{ canceled: boolean; folderPath?: string }>;
  writeFile: (payload: {
    filePath: string;
    data: Uint8Array | string;
    encoding?: 'utf8' | 'base64';
  }) => Promise<{ ok: boolean; filePath: string; size: number }>;
  writeMultipleFiles: (payload: {
    folderPath: string;
    files: { name: string; data: Uint8Array | string; encoding?: 'utf8' | 'base64' }[];
  }) => Promise<{ ok: boolean; count: number; folderPath: string }>;
  openInExplorer: (targetPath: string) => Promise<{ ok: boolean }>;

  autosaveWrite: (content: string) => Promise<{ ok: boolean; timestamp?: number; error?: string }>;
  autosaveRead: () => Promise<{ exists: boolean; timestamp?: number; content?: string }>;
  autosaveClear: () => Promise<{ ok: boolean }>;
  prefsRead: () => Promise<Partial<PreferencesState> | null>;
  prefsWrite: (prefs: PreferencesState) => Promise<{ ok: boolean }>;
  cacheClear: () => Promise<{ ok: boolean; freedBytes: number }>;

  videoStart: (config: {
    width: number;
    height: number;
    fps: number;
    format: 'mp4' | 'webm' | 'mov' | 'webp' | 'gif' | 'png-seq';
    codec?: string;
    quality: 'low' | 'medium' | 'high' | 'lossless';
    outputPath: string;
  }) => Promise<{ ok: boolean; sessionId?: string; error?: string }>;
  videoPushFrame: (payload: {
    sessionId: string;
    frameIndex: number;
    pngBytes: Uint8Array | string;
  }) => Promise<{ ok: boolean; error?: string }>;
  videoFinish: (payload: {
    sessionId: string;
    outputPath?: string;
    durationSec?: number;
    audioTracks?: {
      filePath?: string;
      base64?: string;
      ext?: string;
      startSec: number;
      trimStartSec: number;
      trimEndSec: number;
      volume: number;
      fadeInSec: number;
      fadeOutSec: number;
      muted?: boolean;
    }[];
  }) => Promise<{ ok: boolean; outputPath?: string; size?: number; error?: string }>;
  videoCancel: (sessionId: string) => Promise<{ ok: boolean }>;

  listUserAssets: () => Promise<UserAssetRecord[]>;
  saveUserAsset: (asset: UserAssetRecord) => Promise<{ ok: boolean; id: string }>;
  deleteUserAsset: (id: string) => Promise<{ ok: boolean }>;

  listPlugins: () => Promise<LocalPluginRecord[]>;
  savePlugin: (plugin: LocalPluginRecord) => Promise<{ ok: boolean; id: string }>;
  deletePlugin: (id: string) => Promise<{ ok: boolean }>;

  listImagesInFolder: (folderPath: string) => Promise<{ ok: boolean; files: { filePath: string; name: string }[]; error?: string }>;
  readImageBase64: (filePath: string) => Promise<{ ok: boolean; base64?: string; mimeType?: string; error?: string }>;

  mcpStatus: () => Promise<McpServerState>;
  mcpStart: (port?: number) => Promise<McpServerState & { ok: boolean; error?: string }>;
  mcpStop: () => Promise<McpServerState & { ok: boolean }>;
  mcpListClients: () => Promise<McpClientStatus[]>;
  mcpConnectClient: (clientId: McpClientId) => Promise<{ ok: boolean; message?: string; error?: string; clients: McpClientStatus[] }>;
  mcpDisconnectClient: (clientId: McpClientId) => Promise<{ ok: boolean; message?: string; error?: string; clients: McpClientStatus[] }>;
  mcpGetGenericConfigs: () => Promise<{ httpJson: string; stdioJson: string; url: string; bridgePath: string }>;
  onMcpToolCall: (cb: (req: McpToolCallRequest) => void) => () => void;
  sendMcpToolResult: (payload: { callId: string; result: McpToolCallResult }) => void;
  onMcpLog: (cb: (entry: McpLogEntry) => void) => () => void;

  // v6 : IA locale, coffre de ressources, codecs
  aiRun: (task: string, args?: unknown, tag?: string) => Promise<{ ok: boolean; result?: any; error?: string }>;
  aiCancel: () => Promise<{ ok: boolean }>;
  aiGpus: () => Promise<{ names: string[]; devices: { vendorId: number; active: boolean; name: string }[] }>;
  onAiProgress: (cb: (p: { job?: string; progress: number }) => void) => () => void;
  onAiLog: (cb: (m: string) => void) => () => void;
  modelsStatus: () => Promise<ModelsStatus & { busy: boolean }>;
  modelsDownload: () => Promise<ModelsStatus & { ok: boolean; canceled?: boolean; error?: string }>;
  modelsCancel: () => Promise<{ ok: boolean }>;
  modelsImport: (folder?: string) => Promise<ModelsStatus & { ok: boolean; canceled?: boolean; error?: string }>;
  onModelsProgress: (cb: (p: { done: number; total: number; name: string }) => void) => () => void;
  vaultList: (rel: string) => Promise<{ path: string; bytes: number }[]>;
  vaultRead: (rel: string) => Promise<Uint8Array>;
  vaultSize: (rel: string) => Promise<number>;
  vaultReadRange: (rel: string, start: number, end: number) => Promise<Uint8Array>;
  vaultSummary: () => Promise<{ root: string; folders: Record<string, { files: number; bytes: number }>; total: number }>;
  vaultCredits: () => Promise<{ file: string; bytes: number; sha256: string; source: string; license: string; author: string }[]>;
  ttsPhonemes: (p: { voice: string; texts: string[] }) => Promise<{ ok: boolean; out?: string[]; error?: string }>;
  rqAdd: (p: Record<string, unknown>) => Promise<{ ok: boolean; id?: string; error?: string }>;
  rqState: () => Promise<import('../engine/renderQueue').QueueState>;
  rqAct: (p: { id?: string; what: string }) => Promise<{ ok: boolean; error?: string }>;
  rqWorkers: (n: number) => Promise<{ ok: boolean; error?: string }>;
  rqJob: (id: string) => Promise<{ ok: boolean; error?: string }>;
  rqFrame: (p: { id: string; i: number; png: Uint8Array }) => Promise<{ ok: boolean; error?: string }>;
  rqFile: (p: { id: string; suffix: string; data: Uint8Array | string }) => Promise<{ ok: boolean; error?: string }>;
  rqDone: (id: string) => Promise<{ ok: boolean; error?: string }>;
  rqFail: (p: { id: string; error: string }) => Promise<{ ok: boolean; error?: string }>;
  onRqState: (cb: (s: import('../engine/renderQueue').QueueState) => void) => () => void;
  onRqEnd: (cb: (j: import('../engine/renderQueue').RenderJob) => void) => () => void;
  gameDesktop: (p: { files: { name: string; data: Uint8Array | string }[]; name: string; slug: string; icon?: Uint8Array; folder?: string }) => Promise<{ canceled?: boolean; ok?: boolean; error?: string; folder?: string; exe?: string; bytes?: number }>;
  onGameProgress: (cb: (p: number) => void) => () => void;
  cut: (what: 'pick' | 'open' | 'strip' | 'peaks' | 'silences' | 'keep' | 'render' | 'cancel', p?: Record<string, unknown>) => Promise<any>;
  onCutProgress: (cb: (p: number) => void) => () => void;
  audioEncode: (p: { wav: Uint8Array; format: 'ogg' | 'mp3' | 'flac' }) => Promise<Uint8Array>;
  audioDecode: (p: { data?: Uint8Array; rel?: string }) => Promise<{ sampleRate: number; channels: number; interleaved: Uint8Array }>;
  videoPickFrames: (p?: { maxSize?: number; maxFrames?: number; fps?: number; filePath?: string }) => Promise<{ canceled: boolean; name?: string; width?: number; height?: number; fps?: number; truncated?: boolean; frames?: Uint8Array[] }>;
  videoEncoders: () => Promise<string[]>;

  // v5.0 LAN Collaboration Server & System Telemetry
  collabHost: (port?: number) => Promise<{ ok: boolean; port: number; url: string; sessionCode: string; lanUrls: string[]; error?: string }>;
  collabStop: () => Promise<{ ok: boolean }>;
  collabStatus: () => Promise<{ running: boolean; port: number; url: string; sessionCode: string; lanUrls: string[]; peerCount: number }>;
  getSystemMemory: () => Promise<{ rssMb: number; heapUsedMb: number }>;
}

declare global {
  interface Window {
    kromaAPI?: KromaAPI;
  }
}
