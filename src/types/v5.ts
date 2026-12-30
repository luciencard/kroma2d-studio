// ============================================================
// Kroma2D Studio v5.0 — Revolutionary Production Suite Types
// ============================================================

// 1. 3D-to-2D Bridge ("Studio 3D → 2D")
export type MeshPreset3D = 'mannequin' | 'sword' | 'crate' | 'crystal' | 'spaceship' | 'pillar';
export type CameraPreset3D = 'side' | 'threeQuarter' | 'isometric' | 'topDown' | 'front';
export type RenderStyle3D = 'pixel' | 'cel' | 'flat';

export interface Studio3DSettings {
  meshPreset: MeshPreset3D;
  customModelName: string | null;
  cameraMode: 'ortho' | 'perspective';
  cameraPreset: CameraPreset3D;
  renderStyle: RenderStyle3D;
  targetResolution: number; // 24..160
  quantizePalette: boolean;
  dithering: boolean;
  celBands: number; // 2..6
  outlineEnabled: boolean;
  outlineColor: string;
  outlineThreshold: number; // 0.05..0.6
  yawDeg: number;
  pitchDeg: number;
  zoom: number;
  lightAngleDeg: number;
  animateMesh: boolean;
  bakeDirections: 1 | 4 | 8 | 16;
  bakeFramesPerDir: number;
  includeNormalPass: boolean;
  includeDepthPass: boolean;
  includeSpecularPass: boolean;
}

export interface MultiPassBakeResult {
  albedo: ImageData[];
  normal: ImageData[];
  depth: ImageData[];
  specular: ImageData[];
}

// 2. Nodal 2D Shader Graph (WebGL2 / GLSL)
export type ShaderPortType = 'float' | 'vec2' | 'color' | 'texture';

export type ShaderNodeKind =
  | 'spriteTex'
  | 'uv'
  | 'time'
  | 'mouse'
  | 'noise'
  | 'normalMap'
  | 'depthMap'
  | 'colorConst'
  | 'floatConst'
  | 'math'
  | 'uvDistort'
  | 'wave'
  | 'pixelate'
  | 'polar'
  | 'dissolve'
  | 'hologram'
  | 'glitch'
  | 'bloom'
  | 'waterReflect'
  | 'aura'
  | 'glowOutline'
  | 'paletteRemap'
  | 'output';

export interface ShaderNodePort {
  id: string;
  name: string;
  type: ShaderPortType;
}

export interface ShaderNode {
  id: string;
  kind: ShaderNodeKind;
  label: string;
  x: number;
  y: number;
  params: Record<string, any>;
}

export interface ShaderEdge {
  id: string;
  fromNode: string;
  fromPort: string;
  toNode: string;
  toPort: string;
}

export interface ShaderGraphState {
  nodes: ShaderNode[];
  edges: ShaderEdge[];
  activePreset: string;
}

export type ShaderExportTarget = 'glsl' | 'godot' | 'unity' | 'pygame';

// 3. Real-Time 2D Physics & Verlet Chains
export interface PhysicsRigidBody {
  id: string;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  restitution: number;
  friction: number;
  isStatic: boolean;
  color: string;
}

export interface VerletNode {
  x: number;
  y: number;
  oldX: number;
  oldY: number;
  pinned: boolean;
}

export interface VerletChain {
  id: string;
  name: string;
  kind: 'cape' | 'scarf' | 'hair' | 'tail' | 'rope' | 'chain';
  anchorBoneId: string | null;
  segmentLength: number;
  thickness: number;
  color: string;
  colorEnd: string;
  nodes: VerletNode[];
}

export interface SpringBoneState {
  id: string;
  name: string;
  boneId: string | null;
  angle: number;
  targetAngle: number;
  angularVelocity: number;
  stiffness: number;
  damping: number;
}

export interface PhysicsForceField {
  id: string;
  name: string;
  kind: 'attractor' | 'repulsor';
  x: number;
  y: number;
  strength: number;
  radius: number;
}

export interface PhysicsWorldConfig {
  gravityY: number;
  windX: number;
  windTurbulence: number;
  floorY: number;
  bodies: PhysicsRigidBody[];
  chains: VerletChain[];
  springs: SpringBoneState[];
  fields: PhysicsForceField[];
}

// 4. 2D Global Illumination, Raycast Shadows & Atmospheric FX
export interface GlobalIllumination2D {
  enabled: boolean;
  raycastShadows: boolean;
  shadowSoftness: number; // 0..1
  shadowLength: number; // 40..600
  giBounceEnabled: boolean;
  giIntensity: number; // 0..2
  giRadius: number; // 40..360
  emissiveThreshold: number; // 0.4..0.95
  godRaysEnabled: boolean;
  godRaysIntensity: number; // 0..1.5
  fogDensity: number; // 0..0.8
  fogColor: string;
  dustMotes: boolean;
  timeOfDay: number; // 0..24 hours
  dayNightCycleSpeed: number; // 0 = static, >0 animates across timeline
}

export const DEFAULT_GI_SETTINGS: GlobalIllumination2D = {
  enabled: true,
  raycastShadows: true,
  shadowSoftness: 0.45,
  shadowLength: 260,
  giBounceEnabled: true,
  giIntensity: 0.85,
  giRadius: 180,
  emissiveThreshold: 0.72,
  godRaysEnabled: false,
  godRaysIntensity: 0.55,
  fogDensity: 0.12,
  fogColor: '#1e1e24',
  dustMotes: true,
  timeOfDay: 14.5,
  dayNightCycleSpeed: 0,
};

// 5. Level Designer (Auto-Tile 47-Blob) & Live Playtest (F5)
export type PlaytestMode = 'platformer' | 'topdown';
export type LevelEntityKind = 'spawn' | 'platform' | 'light' | 'coin' | 'hazard' | 'decor' | 'enemy' | 'chest' | 'door' | 'exit' | 'trigger' | 'npc';

export interface LevelEntity {
  id: string;
  kind: LevelEntityKind;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  patrolDx?: number;
  patrolDy?: number;
  speed?: number;
  color?: string;
}

export interface LevelProject {
  cols: number;
  rows: number;
  tileSize: number;
  tiles: number[]; // 0 = empty, 1 = solid auto-tile wall, 2 = one-way platform, 3 = brick decor
  decorTiles: number[]; // background layer
  entities: LevelEntity[];
  playtestMode: PlaytestMode;
  gravity: number;
  moveSpeed: number;
  jumpForce: number;
  coyoteTimeMs: number;
  showDebugOverlay: boolean;
  tileColor: string;
  tileTopColor: string;
  bgColor: string;
}

// 6. Local 2D Motion Capture & Rotoscoping
export interface MocapPoseFrame {
  time: number;
  headX: number;
  headY: number;
  headTiltDeg: number;
  leftArmDeg: number;
  rightArmDeg: number;
  mouthOpen: number; // 0..1
  eyeBlink: number; // 0..1
  /** v6 : angles absolus des segments (mocap IA 33 points). */
  joints?: Partial<Record<import('../engine/v6/ai').JointId, number>>;
  blendshapes?: Record<string, number>;
}

// 7. Procedural SFX Synth Lab & Frame Sound Markers
export type SfxWaveform = 'sine' | 'square' | 'sawtooth' | 'triangle' | 'white' | 'pink';
export type SfxPresetId =
  | 'sword'
  | 'laser'
  | 'explosion'
  | 'jump'
  | 'footstep_stone'
  | 'footstep_grass'
  | 'coin'
  | 'hit'
  | 'ui_click'
  | 'ambient_wind';

export interface SfxPatch {
  id: string;
  name: string;
  preset: SfxPresetId;
  waveform: SfxWaveform;
  noiseMix: number; // 0..1
  frequency: number; // Hz 40..2400
  freqEnd: number; // Hz slide target
  durationSec: number; // 0.04..2.5
  attackSec: number;
  decaySec: number;
  sustainLevel: number; // 0..1
  releaseSec: number;
  filterType: 'none' | 'lowpass' | 'highpass';
  filterCutoff: number; // Hz 120..12000
  bitcrushBits: number; // 2..16 (16 = clean)
  reverbMix: number; // 0..0.8
  volume: number; // 0..1
}

export interface FrameSoundMarker {
  id: string;
  frameIndex: number;
  sfxId: string;
  sfxName: string;
  volume: number;
}

// 8. Real-Time LAN Collaboration & Performance Telemetry
export interface CollabPeer {
  id: string;
  name: string;
  color: string;
  cursorX: number;
  cursorY: number;
  activeLayerId: string | null;
}

export interface CollabChatMessage {
  id: string;
  sender: string;
  text: string;
  timestamp: number;
}

export interface CollabState {
  role: 'offline' | 'host' | 'client';
  running: boolean;
  port: number;
  hostUrl: string;
  sessionCode: string;
  userName: string;
  peers: CollabPeer[];
  lockedLayers: Record<string, string>; // layerId -> peerName
  chat: CollabChatMessage[];
}

export interface TelemetryStats {
  enabled: boolean;
  fps: number;
  frameTimeMs: number;
  ramMb: number;
  gpuCacheCount: number;
}
