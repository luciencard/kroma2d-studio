import { Bone2D, BoneKeyframe, EasingType, RigProject } from '../types/studio';

export interface EvaluatedBone extends Bone2D {
  worldStartX: number;
  worldStartY: number;
  worldEndX: number;
  worldEndY: number;
  worldAngle: number; // degrees
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/** Newton-Raphson cubic Bézier timing curve evaluator (Graph Editor) */
export function evaluateCubicBezier(t: number, x1: number, y1: number, x2: number, y2: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped === 0 || clamped === 1) return clamped;

  const sampleX = (u: number) => ((3 * x1 - 3 * x2 + 1) * u + (3 * x2 - 6 * x1)) * u * u + 3 * x1 * u;
  const sampleY = (u: number) => ((3 * y1 - 3 * y2 + 1) * u + (3 * y2 - 6 * y1)) * u * u + 3 * y1 * u;
  const sampleDX = (u: number) => 3 * (3 * x1 - 3 * x2 + 1) * u * u + 2 * (3 * x2 - 6 * x1) * u + 3 * x1;

  let u = clamped;
  for (let i = 0; i < 8; i++) {
    const err = sampleX(u) - clamped;
    if (Math.abs(err) < 1e-5) break;
    const dx = sampleDX(u);
    if (Math.abs(dx) < 1e-6) break;
    u -= err / dx;
    u = Math.max(0, Math.min(1, u));
  }
  return sampleY(u);
}

function applyBoneEasing(t: number, kf: BoneKeyframe): number {
  const x = Math.max(0, Math.min(1, t));
  switch (kf.easing as EasingType | 'bezier') {
    case 'bezier': return evaluateCubicBezier(x, kf.cp1x, kf.cp1y, kf.cp2x, kf.cp2y);
    case 'easeIn': return x * x;
    case 'easeOut': return 1 - (1 - x) * (1 - x);
    case 'easeInOut': return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    case 'bounce': {
      const n1 = 7.5625, d1 = 2.75;
      if (x < 1 / d1) return n1 * x * x;
      if (x < 2 / d1) return n1 * (x - 1.5 / d1) * (x - 1.5 / d1) + 0.75;
      if (x < 2.5 / d1) return n1 * (x - 2.25 / d1) * (x - 2.25 / d1) + 0.9375;
      return n1 * (x - 2.625 / d1) * (x - 2.625 / d1) + 0.984375;
    }
    case 'step': return 0;
    default: return x;
  }
}

export function clampAngle(angle: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, angle));
}

/** Two-bone analytic IK solver (law of cosines) with optional angle constraints */
export function solveTwoBoneIK(
  rootX: number,
  rootY: number,
  l1: number,
  l2: number,
  targetX: number,
  targetY: number,
  bendDir: 1 | -1 = 1,
  constraints?: { min1?: number; max1?: number; min2?: number; max2?: number }
): { angle1: number; angle2: number; reached: boolean } {
  const dx = targetX - rootX;
  const dy = targetY - rootY;
  const rawDist = Math.hypot(dx, dy);
  const minReach = Math.max(0.01, Math.abs(l1 - l2) + 0.01);
  const maxReach = Math.max(minReach, l1 + l2 - 0.01);
  const dist = Math.max(minReach, Math.min(maxReach, rawDist));

  const baseAngle = Math.atan2(dy, dx);
  const cosA1 = Math.max(-1, Math.min(1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)));
  const a1Offset = Math.acos(cosA1) * bendDir;
  const cosA2 = Math.max(-1, Math.min(1, (l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2)));
  const bendAngle = (Math.PI - Math.acos(cosA2)) * -bendDir;

  let deg1 = (baseAngle + a1Offset) * RAD2DEG;
  let deg2 = bendAngle * RAD2DEG;

  if (constraints) {
    if (constraints.min1 !== undefined && constraints.max1 !== undefined) {
      deg1 = clampAngle(deg1, constraints.min1, constraints.max1);
    }
    if (constraints.min2 !== undefined && constraints.max2 !== undefined) {
      deg2 = clampAngle(deg2, constraints.min2, constraints.max2);
    }
  }

  return { angle1: deg1, angle2: deg2, reached: rawDist <= l1 + l2 + 0.5 };
}

/** Iterative FABRIK IK solver for arbitrary chain lengths */
export function solveFabrikChain(
  joints: { x: number; y: number }[],
  lengths: number[],
  targetX: number,
  targetY: number,
  iterations = 10
): { x: number; y: number }[] {
  if (joints.length < 2) return joints;
  const pts = joints.map((p) => ({ x: p.x, y: p.y }));
  const root = { x: pts[0].x, y: pts[0].y };
  const totalLen = lengths.reduce((a, b) => a + b, 0);
  const distToTarget = Math.hypot(targetX - root.x, targetY - root.y);

  if (distToTarget >= totalLen) {
    const dirX = (targetX - root.x) / Math.max(1e-5, distToTarget);
    const dirY = (targetY - root.y) / Math.max(1e-5, distToTarget);
    for (let i = 0; i < lengths.length; i++) {
      pts[i + 1] = { x: pts[i].x + dirX * lengths[i], y: pts[i].y + dirY * lengths[i] };
    }
    return pts;
  }

  for (let it = 0; it < iterations; it++) {
    // Backward reaching
    pts[pts.length - 1] = { x: targetX, y: targetY };
    for (let i = pts.length - 2; i >= 0; i--) {
      const dx = pts[i].x - pts[i + 1].x;
      const dy = pts[i].y - pts[i + 1].y;
      const d = Math.max(1e-5, Math.hypot(dx, dy));
      pts[i] = { x: pts[i + 1].x + (dx / d) * lengths[i], y: pts[i + 1].y + (dy / d) * lengths[i] };
    }
    // Forward reaching
    pts[0] = { x: root.x, y: root.y };
    for (let i = 0; i < pts.length - 1; i++) {
      const dx = pts[i + 1].x - pts[i].x;
      const dy = pts[i + 1].y - pts[i].y;
      const d = Math.max(1e-5, Math.hypot(dx, dy));
      pts[i + 1] = { x: pts[i].x + (dx / d) * lengths[i], y: pts[i].y + (dy / d) * lengths[i] };
    }
    if (Math.hypot(pts[pts.length - 1].x - targetX, pts[pts.length - 1].y - targetY) < 0.25) break;
  }
  return pts;
}

/** Topological Forward Kinematics solver */
export function solveForwardKinematics(bones: Bone2D[]): EvaluatedBone[] {
  const byId = new Map<string, EvaluatedBone>();
  const remaining = [...bones];
  const ordered: EvaluatedBone[] = [];

  let guard = 0;
  while (remaining.length > 0 && guard < bones.length * 2 + 2) {
    guard++;
    const idx = remaining.findIndex((b) => !b.parentId || byId.has(b.parentId));
    const bone = idx >= 0 ? remaining.splice(idx, 1)[0] : remaining.shift()!;
    const parent = bone.parentId ? byId.get(bone.parentId) : undefined;
    const startX = parent ? parent.worldEndX + bone.x : bone.x;
    const startY = parent ? parent.worldEndY + bone.y : bone.y;
    const localAngle = clampAngle(bone.angle, bone.minAngle, bone.maxAngle);
    const worldAngle = parent ? parent.worldAngle + localAngle : localAngle;
    const endX = startX + Math.cos(worldAngle * DEG2RAD) * bone.length;
    const endY = startY + Math.sin(worldAngle * DEG2RAD) * bone.length;
    const ev: EvaluatedBone = {
      ...bone,
      angle: localAngle,
      worldStartX: startX,
      worldStartY: startY,
      worldEndX: endX,
      worldEndY: endY,
      worldAngle,
    };
    byId.set(bone.id, ev);
    ordered.push(ev);
  }
  return ordered;
}

/** Evaluate interpolated bone pose at a given timeline timestamp */
export function evaluateRigAtTime(rig: RigProject, time: number): EvaluatedBone[] {
  const posedBones: Bone2D[] = rig.bones.map((bone) => {
    const kfs = rig.keyframes.filter((k) => k.boneId === bone.id).sort((a, b) => a.time - b.time);
    if (kfs.length === 0) return bone;
    let angle = bone.angle;
    if (time <= kfs[0].time) {
      angle = kfs[0].angle;
    } else if (time >= kfs[kfs.length - 1].time) {
      angle = kfs[kfs.length - 1].angle;
    } else {
      for (let i = 0; i < kfs.length - 1; i++) {
        const a = kfs[i];
        const b = kfs[i + 1];
        if (time >= a.time && time <= b.time) {
          const span = Math.max(1e-5, b.time - a.time);
          const u = applyBoneEasing((time - a.time) / span, a);
          angle = a.angle + (b.angle - a.angle) * u;
          break;
        }
      }
    }
    return { ...bone, angle };
  });

  return solveForwardKinematics(posedBones);
}

const rigLayerCanvasCache = new WeakMap<ImageData, HTMLCanvasElement>();
function getLayerCanvas(img: ImageData): HTMLCanvasElement {
  let c = rigLayerCanvasCache.get(img);
  if (!c) {
    c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d')!.putImageData(img, 0, 0);
    rigLayerCanvasCache.set(img, c);
  }
  return c;
}

/** Render rigged sprites & optional bone/IK overlay to a 2D canvas */
export function renderRigToCanvas(
  ctx: CanvasRenderingContext2D,
  rig: RigProject,
  time: number,
  getLayerImage: (layerId: string) => ImageData | null,
  canvasW: number,
  canvasH: number,
  showOverlay = true,
  selectedBoneId: string | null = null
): EvaluatedBone[] {
  const evaluated = evaluateRigAtTime(rig, time);
  const cx = canvasW / 2;
  const cy = canvasH / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.imageSmoothingEnabled = false;

  // 1. Attached sprite layers transformed by their parent bone
  for (const b of evaluated) {
    if (!b.attachedLayerId) continue;
    const img = getLayerImage(b.attachedLayerId);
    if (!img) continue;
    const lc = getLayerCanvas(img);
    ctx.save();
    ctx.translate(b.worldStartX, b.worldStartY);
    ctx.rotate((b.worldAngle + 90) * DEG2RAD);
    ctx.drawImage(lc, -img.width / 2, -img.height + b.length * 0.25);
    ctx.restore();
  }

  // 2. Bone skeleton & IK target handles overlay
  if (showOverlay) {
    for (const b of evaluated) {
      const sel = b.id === selectedBoneId;
      ctx.save();
      ctx.strokeStyle = sel ? '#ffffff' : b.color || '#a1a1aa';
      ctx.lineWidth = sel ? 2.5 : 1.5;

      // Diamond bone shape (Blender/Spine style)
      const dx = b.worldEndX - b.worldStartX;
      const dy = b.worldEndY - b.worldStartY;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const w = Math.max(4, Math.min(9, len * 0.16));
      const midX = b.worldStartX + dx * 0.22;
      const midY = b.worldStartY + dy * 0.22;

      ctx.fillStyle = sel ? 'rgba(228,228,231,0.32)' : 'rgba(161,161,170,0.18)';
      ctx.beginPath();
      ctx.moveTo(b.worldStartX, b.worldStartY);
      ctx.lineTo(midX + nx * w, midY + ny * w);
      ctx.lineTo(b.worldEndX, b.worldEndY);
      ctx.lineTo(midX - nx * w, midY - ny * w);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Joint pivot circle
      ctx.fillStyle = sel ? '#ffffff' : '#18181a';
      ctx.strokeStyle = sel ? '#18181a' : '#e4e4e7';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(b.worldStartX, b.worldStartY, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // IK target handle (crosshair diamond)
      if (b.ikEnabled) {
        ctx.strokeStyle = '#e4e4e7';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(b.worldEndX, b.worldEndY - 6);
        ctx.lineTo(b.worldEndX + 6, b.worldEndY);
        ctx.lineTo(b.worldEndX, b.worldEndY + 6);
        ctx.lineTo(b.worldEndX - 6, b.worldEndY);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  ctx.restore();
  return evaluated;
}
