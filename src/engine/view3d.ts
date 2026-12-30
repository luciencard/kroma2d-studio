/** Vue 3D commune au voxel et au low-poly : caméra orbitale, sol quadrillé, conversion vers Three.js. */
import * as THREE from 'three';
import type { Axis3, VoxelModel, VoxGeo, VoxMat } from './voxelStudio';
import { emitters, greedyMesh } from './voxelStudio';
import type { OutScene } from './meshExport';

export const VOX_MATERIALS = (): Record<VoxMat, THREE.Material> => ({ matte: new THREE.MeshLambertMaterial({ vertexColors: true }), metal: new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0xbfc4cc, shininess: 70 }), glass: new THREE.MeshPhongMaterial({ vertexColors: true, transparent: true, opacity: 0.45, specular: 0xffffff, shininess: 120, depthWrite: false }), emit: new THREE.MeshBasicMaterial({ vertexColors: true }) });
export function voxGeometry(g: VoxGeo, pal: THREE.Color[]): THREE.BufferGeometry { const b = new THREE.BufferGeometry(), c = new Float32Array(g.col.length * 3); g.col.forEach((v, i) => { const q = pal[v - 1] || pal[0]; c[i * 3] = q.r; c[i * 3 + 1] = q.g; c[i * 3 + 2] = q.b; }); b.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); b.setAttribute('normal', new THREE.BufferAttribute(g.nrm, 3)); b.setAttribute('color', new THREE.BufferAttribute(c, 3)); b.setIndex(new THREE.BufferAttribute(g.idx, 1)); return b; }
export const voxColors = (m: VoxelModel) => m.palette.map((p) => new THREE.Color(p.hex));
/** Modèle complet pour le rendu en sprites ; les voxels émissifs portent de vraies lumières. */
export function voxelObject(m: VoxelModel): THREE.Group { const o = new THREE.Group(), g = greedyMesh(m), mats = VOX_MATERIALS(), pal = voxColors(m); (Object.keys(mats) as VoxMat[]).forEach((k) => { if (g[k].idx.length) o.add(new THREE.Mesh(voxGeometry(g[k], pal), mats[k])); }); for (const e of emitters(m, 6)) { const l = new THREE.PointLight(e.hex, 0.5 + e.power * 0.12, 1.6, 1.4); l.position.set(...e.pos); o.add(l); } return o; }
/** Scène low-poly : nœuds, texture au pixel près et animation. */
export function sceneObject(s: OutScene): { root: THREE.Group; clips: THREE.AnimationClip[]; texture: THREE.DataTexture | null } {
  const tex = s.texture ? new THREE.DataTexture(new Uint8Array(s.texture.data.buffer as ArrayBuffer, s.texture.data.byteOffset, s.texture.data.byteLength), s.texture.width, s.texture.height) : null; if (tex) { tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true; }
  const mats = s.mats.map(() => new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5 })), root = new THREE.Group(), nodes = s.nodes.map((n, i) => { const g = new THREE.Group(); g.name = `n${i}`; g.position.fromArray(n.t); g.quaternion.fromArray(n.r); g.scale.fromArray(n.s); for (const p of n.prims) if (p.idx.length) { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(p.pos, 3)); b.setAttribute('normal', new THREE.BufferAttribute(p.nrm, 3)); b.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2)); b.setIndex(new THREE.BufferAttribute(p.idx, 1)); g.add(new THREE.Mesh(b, mats[p.mat])); } return g; });
  s.nodes.forEach((n, i) => (n.parent >= 0 ? nodes[n.parent] : root).add(nodes[i])); const clips = s.anims.map((a) => new THREE.AnimationClip(a.name, -1, a.channels.map((c) => (c.path === 'rotation' ? new THREE.QuaternionKeyframeTrack(`n${c.node}.quaternion`, c.times, c.values) : new THREE.VectorKeyframeTrack(`n${c.node}.${c.path === 'translation' ? 'position' : 'scale'}`, c.times, c.values))))); return { root, clips, texture: tex };
}
export const freeObject = (o: THREE.Object3D) => { o.traverse((q) => { const m = q as THREE.Mesh; m.geometry?.dispose(); (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach((x) => x.dispose()); }); o.removeFromParent(); };

export class OrbitView {
  readonly renderer: THREE.WebGLRenderer; readonly scene = new THREE.Scene(); readonly cam = new THREE.PerspectiveCamera(38, 1, 0.05, 2000); readonly ambient = new THREE.AmbientLight(0xffffff, 1.5); readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  yaw = 0.7; pitch = 0.45; dist = 60; target = new THREE.Vector3(); private ray = new THREE.Raycaster();
  constructor(readonly canvas: HTMLCanvasElement) { this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); this.renderer.setClearColor(0x141416); this.scene.add(this.ambient, this.sun, this.sun.target); }
  resize(w: number, h: number) { const r = Math.min(2, devicePixelRatio || 1); this.renderer.setPixelRatio(r); this.renderer.setSize(w, h, false); this.cam.aspect = w / Math.max(1, h); this.cam.updateProjectionMatrix(); }
  orbit(dx: number, dy: number) { this.yaw -= dx * 0.008; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dy * 0.008)); }
  pan(dx: number, dy: number) { const k = this.dist * 0.0013, r = new THREE.Vector3().setFromMatrixColumn(this.cam.matrix, 0), u = new THREE.Vector3().setFromMatrixColumn(this.cam.matrix, 1); this.target.addScaledVector(r, -dx * k).addScaledVector(u, dy * k); }
  zoom(d: number) { this.dist = Math.max(0.5, Math.min(900, this.dist * Math.exp(d * 0.001))); }
  render() { const c = Math.cos(this.pitch); this.cam.position.set(this.target.x + Math.sin(this.yaw) * c * this.dist, this.target.y + Math.sin(this.pitch) * this.dist, this.target.z + Math.cos(this.yaw) * c * this.dist); this.cam.lookAt(this.target); this.sun.position.copy(this.cam.position).add(new THREE.Vector3(this.dist * 0.4, this.dist, this.dist * 0.2)); this.sun.target.position.copy(this.target); this.sun.target.updateMatrixWorld(); this.renderer.render(this.scene, this.cam); }
  /** Rayon du pointeur ; x et y dans le canvas, en pixels CSS. */
  pick(x: number, y: number, w: number, h: number): { o: Axis3; d: Axis3 } { this.cam.updateMatrixWorld(); this.ray.setFromCamera(new THREE.Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), this.cam); return { o: this.ray.ray.origin.toArray() as Axis3, d: this.ray.ray.direction.toArray() as Axis3 }; }
  dispose() { this.renderer.dispose(); this.renderer.forceContextLoss(); }
}
