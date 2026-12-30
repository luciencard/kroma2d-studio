import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import {
  CameraPreset3D,
  MeshPreset3D,
  MultiPassBakeResult,
  Studio3DSettings,
} from '../types/v5';
import { createBlankImageData, hexToRgba, resizeImageData } from './pixelOps';
import { applyAutoOutline, applyPaletteQuantize } from './filters';

export const DEFAULT_STUDIO3D_SETTINGS: Studio3DSettings = {
  meshPreset: 'mannequin',
  customModelName: null,
  cameraMode: 'ortho',
  cameraPreset: 'threeQuarter',
  renderStyle: 'pixel',
  targetResolution: 48,
  quantizePalette: true,
  dithering: true,
  celBands: 3,
  outlineEnabled: true,
  outlineColor: '#0a0a0e',
  outlineThreshold: 0.22,
  yawDeg: 35,
  pitchDeg: 22,
  zoom: 1.0,
  lightAngleDeg: 45,
  animateMesh: true,
  bakeDirections: 8,
  bakeFramesPerDir: 1,
  includeNormalPass: true,
  includeDepthPass: true,
  includeSpecularPass: true,
};

/** Compute camera yaw/pitch for standard game-dev camera presets */
export function getCameraPresetAngles(preset: CameraPreset3D): { yawDeg: number; pitchDeg: number; ortho: boolean } {
  switch (preset) {
    case 'side': return { yawDeg: 90, pitchDeg: 0, ortho: true };
    case 'front': return { yawDeg: 0, pitchDeg: 0, ortho: true };
    case 'isometric': return { yawDeg: 45, pitchDeg: 35.264, ortho: true }; // True 2:1 dimetric/iso
    case 'topDown': return { yawDeg: 0, pitchDeg: 80, ortho: true };
    case 'threeQuarter':
    default: return { yawDeg: 35, pitchDeg: 22, ortho: true };
  }
}

/** Generate N evenly spaced turntable angles in degrees (1, 4, 8, or 16) */
export function computeTurntableAngles(directions: 1 | 4 | 8 | 16, baseYawDeg = 0): number[] {
  const out: number[] = [];
  const step = 360 / Math.max(1, directions);
  for (let i = 0; i < directions; i++) {
    out.push((baseYawDeg + i * step) % 360);
  }
  return out;
}

/** Pure-JS stylized pixelizer + cel-shading + palette quantize + Sobel edge outline (100% Node-testable!) */
export function stylize3DRenderPass(
  src: ImageData,
  opts: {
    targetWidth: number;
    targetHeight: number;
    renderStyle: 'pixel' | 'cel' | 'flat';
    celBands: number;
    quantizePalette: boolean;
    paletteColors?: string[];
    dithering: boolean;
    outlineEnabled: boolean;
    outlineColor: string;
  }
): ImageData {
  // 1. Nearest-neighbor downscale to target sprite resolution
  let img =
    src.width !== opts.targetWidth || src.height !== opts.targetHeight
      ? resizeImageData(src, opts.targetWidth, opts.targetHeight, 'nearest')
      : new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);

  // 2. Binary alpha cleanup for crisp pixel edges
  for (let i = 3; i < img.data.length; i += 4) {
    img.data[i] = img.data[i] >= 120 ? 255 : 0;
  }

  // 3. Cel-shading hard luminance banding
  if (opts.renderStyle === 'cel' || opts.renderStyle === 'pixel') {
    const bands = Math.max(2, Math.min(8, Math.round(opts.celBands || 3)));
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3] === 0) continue;
      // Paliers sur la luminance seule : par canal, une couleur neutre virait au cyan ou au rouge.
      const l = (img.data[i] * 0.2126 + img.data[i + 1] * 0.7152 + img.data[i + 2] * 0.0722) / 255;
      const q = (Math.min(bands - 1, Math.floor(l * bands)) + 0.5) / bands;
      const k = l > 0.002 ? (l * 0.35 + q * 0.65) / l : 1;
      const gain = Math.min(k, 1.6, 255 / Math.max(1, img.data[i], img.data[i + 1], img.data[i + 2]));
      for (let c = 0; c < 3; c++) img.data[i + c] = Math.round(img.data[i + c] * gain);
    }
  }

  // 4. Optional active palette quantization + Bayer dithering
  if (opts.renderStyle === 'pixel' && opts.quantizePalette && opts.paletteColors && opts.paletteColors.length > 0) {
    img = applyPaletteQuantize(img, opts.paletteColors, opts.dithering ? 'bayer' : 'none');
  }

  // 5. Crisp 1px exterior silhouette outline
  if (opts.outlineEnabled) {
    img = applyAutoOutline(img, hexToRgba(opts.outlineColor || '#0a0a0e', 255), 1, 4, false);
  }

  return img;
}

/** Pure-JS software fallback 3D silhouette/normal/depth rasterizer (for headless Node unit tests) */
export function rasterizeProceduralSpherePasses(size = 32, lightAngleDeg = 45): {
  albedo: ImageData;
  normal: ImageData;
  depth: ImageData;
  specular: ImageData;
} {
  const albedo = createBlankImageData(size, size);
  const normal = createBlankImageData(size, size);
  const depth = createBlankImageData(size, size);
  const specular = createBlankImageData(size, size);

  const cx = size / 2;
  const cy = size / 2;
  const rad = size * 0.38;
  const lRad = (lightAngleDeg * Math.PI) / 180;
  const lx = Math.cos(lRad) * 0.7;
  const ly = -0.5;
  const lz = Math.sin(lRad) * 0.5 + 0.5;
  const ll = Math.hypot(lx, ly, lz);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - cx) / rad;
      const dy = (y + 0.5 - cy) / rad;
      const r2 = dx * dx + dy * dy;
      if (r2 > 1) continue;
      const nz = Math.sqrt(Math.max(0, 1 - r2));
      const idx = (y * size + x) * 4;

      const ndl = Math.max(0.15, (dx * lx + dy * ly + nz * lz) / ll);
      const spec = Math.pow(Math.max(0, ndl), 12);

      albedo.data[idx] = Math.round(70 + 165 * ndl);
      albedo.data[idx + 1] = Math.round(130 + 110 * ndl);
      albedo.data[idx + 2] = Math.round(170 + 75 * ndl);
      albedo.data[idx + 3] = 255;

      normal.data[idx] = Math.round((dx * 0.5 + 0.5) * 255);
      normal.data[idx + 1] = Math.round((-dy * 0.5 + 0.5) * 255);
      normal.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normal.data[idx + 3] = 255;

      const dVal = Math.round(nz * 255);
      depth.data[idx] = dVal; depth.data[idx + 1] = dVal; depth.data[idx + 2] = dVal; depth.data[idx + 3] = 255;

      const sVal = Math.round(Math.min(1, spec) * 255);
      specular.data[idx] = sVal; specular.data[idx + 1] = sVal; specular.data[idx + 2] = sVal; specular.data[idx + 3] = 255;
    }
  }
  return { albedo, normal, depth, specular };
}

/** Build built-in procedural articulated 3D meshes in Three.js */
export function buildProceduralMesh3D(preset: MeshPreset3D): THREE.Group {
  const root = new THREE.Group();
  root.name = `preset_${preset}`;

  const mat = (color: number, emissive = 0x000000, shininess = 40) =>
    new THREE.MeshPhongMaterial({ color, emissive, shininess, flatShading: true });

  if (preset === 'mannequin') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.0, 0.45), mat(0x2d4ea8));
    body.position.y = 0.2;
    root.add(body);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.64, 0.62), mat(0xe4e4ec));
    head.position.y = 1.05;
    head.name = 'part_head';
    root.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.24, 0.12), mat(0x38d9f0, 0x166d80, 90));
    visor.position.set(0, 1.05, 0.31);
    root.add(visor);

    const cape = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.95, 0.08), mat(0x2896e0));
    cape.position.set(0, 0.12, -0.32);
    cape.rotation.x = 0.25;
    cape.name = 'part_cape';
    root.add(cape);

    const lArm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.78, 0.24), mat(0xcbd5e1));
    lArm.position.set(-0.54, 0.2, 0);
    lArm.name = 'part_arm_l';
    root.add(lArm);

    const rArm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.78, 0.24), mat(0xcbd5e1));
    rArm.position.set(0.54, 0.2, 0);
    rArm.name = 'part_arm_r';
    root.add(rArm);

    const lLeg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.78, 0.28), mat(0x475569));
    lLeg.position.set(-0.22, -0.68, 0);
    lLeg.name = 'part_leg_l';
    root.add(lLeg);

    const rLeg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.78, 0.28), mat(0x475569));
    rLeg.position.set(0.22, -0.68, 0);
    rLeg.name = 'part_leg_r';
    root.add(rLeg);
  } else if (preset === 'sword') {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.75, 0.07), mat(0xd4dce8, 0x101824, 110));
    blade.position.y = 0.48;
    root.add(blade);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.35, 4), mat(0xe4ecf5, 0x101824, 110));
    tip.rotation.y = Math.PI / 4;
    tip.position.y = 1.53;
    root.add(tip);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.22), mat(0x9a7b3c, 0x000000, 70));
    guard.position.y = -0.4;
    root.add(guard);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), mat(0x38d9f0, 0x1c92a8, 120));
    gem.position.set(0, -0.4, 0.08);
    root.add(gem);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.62, 8), mat(0x5a3d2b));
    grip.position.y = -0.78;
    root.add(grip);
    const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.15), mat(0x9a7b3c));
    pommel.position.y = -1.12;
    root.add(pommel);
  } else if (preset === 'crate') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), mat(0x8c6239));
    root.add(box);
    const frameMat = mat(0x52371e);
    const edges = [
      [0, 0.72, 0.72, 1.56, 0.14, 0.14],
      [0, -0.72, 0.72, 1.56, 0.14, 0.14],
      [0, 0.72, -0.72, 1.56, 0.14, 0.14],
      [0, -0.72, -0.72, 1.56, 0.14, 0.14],
    ];
    for (const [x, y, z, w, h, d] of edges) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat);
      m.position.set(x, y, z);
      root.add(m);
    }
    const brace = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.16, 1.56), mat(0x6e4a28));
    brace.rotation.z = Math.PI / 4;
    root.add(brace);
  } else if (preset === 'crystal') {
    const main = new THREE.Mesh(new THREE.OctahedronGeometry(0.75, 0), mat(0x64d2ff, 0x185b80, 120));
    main.scale.set(0.75, 1.65, 0.75);
    root.add(main);
    const shard1 = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), mat(0x88e5ff, 0x206f96, 120));
    shard1.scale.set(0.6, 1.4, 0.6);
    shard1.position.set(0.58, -0.22, 0.2);
    shard1.rotation.z = -0.35;
    root.add(shard1);
    const shard2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), mat(0x4eb8e8, 0x144f6e, 120));
    shard2.scale.set(0.6, 1.3, 0.6);
    shard2.position.set(-0.52, -0.3, -0.15);
    shard2.rotation.z = 0.4;
    root.add(shard2);
  } else if (preset === 'spaceship') {
    const hull = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.0, 6), mat(0xd4d4dc, 0x08080c, 80));
    hull.rotation.x = Math.PI / 2;
    root.add(hull);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.12, 0.72), mat(0x64748b));
    wing.position.set(0, -0.04, -0.2);
    root.add(wing);
    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), mat(0x38d9f0, 0x127894, 120));
    cockpit.position.set(0, 0.22, 0.15);
    cockpit.scale.set(0.85, 0.65, 1.3);
    root.add(cockpit);
    const thruster = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.3, 8), mat(0xff7a33, 0xcc4411, 100));
    thruster.rotation.x = Math.PI / 2;
    thruster.position.set(0, 0, -1.05);
    root.add(thruster);
  } else {
    // Ruin pillar
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.35, 1.3), mat(0x71717a));
    base.position.y = -0.95;
    root.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 1.75, 10), mat(0x9ca3af));
    root.add(shaft);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.32, 1.35), mat(0x71717a));
    cap.position.y = 0.95;
    root.add(cap);
  }

  return root;
}

/** Real WebGL2 / Three.js 3D-to-2D Engine Controller */
export class Studio3DEngine {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private orthoCam: THREE.OrthographicCamera;
  private perspCam: THREE.PerspectiveCamera;
  private dirLight: THREE.DirectionalLight;
  private ambLight: THREE.AmbientLight;
  private modelGroup: THREE.Group;
  private mixer: THREE.AnimationMixer | null = null;
  private gltfClips: THREE.AnimationClip[] = [];
  private normalMat = new THREE.MeshNormalMaterial({ flatShading: true });
  private depthMat = new THREE.MeshDepthMaterial();
  private specMat = new THREE.MeshPhongMaterial({ color: 0x050508, specular: 0xffffff, shininess: 140, flatShading: true });

  constructor(width = 320, height = 320) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setSize(width, height, false);
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.orthoCam = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 40);
    this.perspCam = new THREE.PerspectiveCamera(40, 1, 0.1, 40);

    this.ambLight = new THREE.AmbientLight(0xffffff, 0.55);
    this.scene.add(this.ambLight);
    this.dirLight = new THREE.DirectionalLight(0xffffff, 1.25);
    this.dirLight.position.set(3, 5, 4);
    this.scene.add(this.dirLight);

    this.modelGroup = new THREE.Group();
    this.scene.add(this.modelGroup);
    this.loadPreset('mannequin');
  }

  public getDomElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public loadPreset(preset: MeshPreset3D): void {
    this.clearModel();
    this.modelGroup.add(buildProceduralMesh3D(preset));
    this.mixer = null;
    this.gltfClips = [];
  }

  /** Modèle construit dans l'application (voxel, low-poly), avec ses animations et ses lumières. */
  public loadObject(obj: THREE.Object3D, clips: THREE.AnimationClip[] = []): void {
    this.clearModel(); this.normalizeAndAdd(obj); this.gltfClips = clips; this.mixer = null;
    if (clips.length) { this.mixer = new THREE.AnimationMixer(obj); this.mixer.clipAction(clips[0]).play(); }
  }
  /** Passe d'émission réelle : toutes les lumières éteintes, seul ce qui brille reste visible. */
  public renderEmission(settings: Studio3DSettings, timeSec: number, yaw: number): ImageData {
    const lights: [THREE.Light, number][] = []; this.scene.traverse((o) => { if ((o as THREE.Light).isLight) { lights.push([o as THREE.Light, (o as THREE.Light).intensity]); (o as THREE.Light).intensity = 0; } });
    const res = Math.max(16, Math.min(256, Math.round(settings.targetResolution || 48))); this.renderer.setSize(res, res, false); this.updatePose(timeSec, settings.animateMesh); this.renderer.render(this.scene, this.configureCameraAndLight(settings, yaw));
    const im = this.readRawCanvas(res); lights.forEach(([l, v]) => { l.intensity = v; }); for (let i = 0; i < im.data.length; i += 4) if (im.data[i + 3] < 120 || im.data[i] + im.data[i + 1] + im.data[i + 2] < 24) im.data[i + 3] = 0; else im.data[i + 3] = 255; return im;
  }

  public clipNames(): string[] { return this.gltfClips.map((c) => c.name); }
  public playClip(i: number): void { if (!this.mixer || !this.gltfClips[i]) return; this.mixer.stopAllAction(); this.mixer.clipAction(this.gltfClips[i]).reset().play(); }

  public async loadFromBase64(name: string, base64: string): Promise<{ ok: boolean; clipCount: number; error?: string }> {
    try {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const lower = name.toLowerCase();

      this.clearModel();
      if (lower.endsWith('.obj')) {
        const text = new TextDecoder().decode(bytes);
        const obj = new OBJLoader().parse(text);
        this.normalizeAndAdd(obj);
        return { ok: true, clipCount: 0 };
      }

      const gltf = await new Promise<any>((resolve, reject) => {
        new GLTFLoader().parse(bytes.buffer, '', resolve, reject);
      });
      this.normalizeAndAdd(gltf.scene);
      this.gltfClips = gltf.animations || [];
      if (this.gltfClips.length > 0) {
        this.mixer = new THREE.AnimationMixer(gltf.scene);
        this.mixer.clipAction(this.gltfClips[0]).play();
      }
      return { ok: true, clipCount: this.gltfClips.length };
    } catch (err: any) {
      return { ok: false, clipCount: 0, error: String(err?.message || err) };
    }
  }

  private clearModel(): void {
    while (this.modelGroup.children.length > 0) {
      this.modelGroup.remove(this.modelGroup.children[0]);
    }
  }

  private normalizeAndAdd(obj: THREE.Object3D): void {
    const box = new THREE.Box3().setFromObject(obj);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(0.01, size.x, size.y, size.z);
    const scale = 2.2 / maxDim;
    obj.scale.setScalar(scale);
    obj.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
    this.modelGroup.add(obj);
  }

  public updatePose(timeSec: number, animate: boolean): void {
    if (this.mixer && animate) {
      this.mixer.setTime(timeSec);
      return;
    }
    const meshRoot = this.modelGroup.children[0];
    if (!meshRoot) return;
    if (!animate) {
      meshRoot.position.y = 0;
      return;
    }
    const swing = Math.sin(timeSec * 4.5);
    const lArm = meshRoot.getObjectByName('part_arm_l');
    const rArm = meshRoot.getObjectByName('part_arm_r');
    const lLeg = meshRoot.getObjectByName('part_leg_l');
    const rLeg = meshRoot.getObjectByName('part_leg_r');
    const cape = meshRoot.getObjectByName('part_cape');
    if (lArm && rArm && lLeg && rLeg) {
      lArm.rotation.x = swing * 0.65;
      rArm.rotation.x = -swing * 0.65;
      lLeg.rotation.x = -swing * 0.55;
      rLeg.rotation.x = swing * 0.55;
      if (cape) cape.rotation.x = 0.25 + Math.abs(swing) * 0.22;
      meshRoot.position.y = Math.abs(Math.cos(timeSec * 4.5)) * 0.08;
    } else {
      meshRoot.position.y = Math.sin(timeSec * 2.5) * 0.12;
    }
  }

  private configureCameraAndLight(settings: Studio3DSettings, yawOverride?: number): THREE.Camera {
    const yaw = ((yawOverride ?? settings.yawDeg) * Math.PI) / 180;
    const pitch = (Math.max(-85, Math.min(85, settings.pitchDeg)) * Math.PI) / 180;
    const dist = 6.5 / Math.max(0.3, settings.zoom || 1);
    const cx = Math.sin(yaw) * Math.cos(pitch) * dist;
    const cy = Math.sin(pitch) * dist;
    const cz = Math.cos(yaw) * Math.cos(pitch) * dist;

    const lRad = (settings.lightAngleDeg * Math.PI) / 180;
    this.dirLight.position.set(Math.cos(lRad) * 5, 6, Math.sin(lRad) * 5);

    if (settings.cameraMode === 'ortho') {
      const half = 1.85 / Math.max(0.3, settings.zoom || 1);
      this.orthoCam.left = -half;
      this.orthoCam.right = half;
      this.orthoCam.top = half;
      this.orthoCam.bottom = -half;
      this.orthoCam.position.set(cx, cy, cz);
      this.orthoCam.lookAt(0, 0, 0);
      this.orthoCam.updateProjectionMatrix();
      return this.orthoCam;
    }
    this.perspCam.position.set(cx, cy, cz);
    this.perspCam.lookAt(0, 0, 0);
    this.perspCam.updateProjectionMatrix();
    return this.perspCam;
  }

  private readRawCanvas(res: number): ImageData {
    const tmp = document.createElement('canvas');
    tmp.width = res;
    tmp.height = res;
    const ctx = tmp.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.renderer.domElement, 0, 0, res, res);
    return ctx.getImageData(0, 0, res, res);
  }

  public renderStylizedPreview(
    settings: Studio3DSettings,
    timeSec: number,
    paletteColors?: string[],
    pass: 'albedo' | 'normal' | 'depth' | 'specular' = 'albedo',
    yawOverride?: number
  ): ImageData {
    const res = Math.max(16, Math.min(256, Math.round(settings.targetResolution || 48)));
    this.renderer.setSize(res, res, false);
    this.updatePose(timeSec, settings.animateMesh);
    const cam = this.configureCameraAndLight(settings, yawOverride);

    const prevOverride = this.scene.overrideMaterial;
    if (pass === 'normal') this.scene.overrideMaterial = this.normalMat;
    else if (pass === 'depth') this.scene.overrideMaterial = this.depthMat;
    else if (pass === 'specular') this.scene.overrideMaterial = this.specMat;
    else this.scene.overrideMaterial = null;

    this.renderer.render(this.scene, cam);
    const raw = this.readRawCanvas(res);
    this.scene.overrideMaterial = prevOverride;

    if (pass !== 'albedo') {
      for (let i = 3; i < raw.data.length; i += 4) raw.data[i] = raw.data[i] >= 120 ? 255 : 0;
      return raw;
    }

    return stylize3DRenderPass(raw, {
      targetWidth: res,
      targetHeight: res,
      renderStyle: settings.renderStyle,
      celBands: settings.celBands,
      quantizePalette: settings.quantizePalette,
      paletteColors,
      dithering: settings.dithering,
      outlineEnabled: settings.outlineEnabled,
      outlineColor: settings.outlineColor,
    });
  }

  /** Multi-pass 4/8/16-direction bake returning synchronized Albedo, Normal, Depth & Specular frame arrays */
  public bakeMultiPass(settings: Studio3DSettings, paletteColors?: string[]): MultiPassBakeResult {
    const angles = computeTurntableAngles(settings.bakeDirections, settings.yawDeg);
    const fPerDir = Math.max(1, Math.min(12, Math.round(settings.bakeFramesPerDir || 1)));
    const result: MultiPassBakeResult = { albedo: [], normal: [], depth: [], specular: [] };

    for (const yaw of angles) {
      for (let f = 0; f < fPerDir; f++) {
        const t = fPerDir > 1 ? (f / fPerDir) * 1.4 : 0;
        result.albedo.push(this.renderStylizedPreview(settings, t, paletteColors, 'albedo', yaw));
        if (settings.includeNormalPass) result.normal.push(this.renderStylizedPreview(settings, t, paletteColors, 'normal', yaw));
        if (settings.includeDepthPass) result.depth.push(this.renderStylizedPreview(settings, t, paletteColors, 'depth', yaw));
        if (settings.includeSpecularPass) result.specular.push(this.renderStylizedPreview(settings, t, paletteColors, 'specular', yaw));
      }
    }
    return result;
  }

  public dispose(): void {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
