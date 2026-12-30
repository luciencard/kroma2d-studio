import { BoneKeyframe } from '../types/studio';
import {
  PhysicsWorldConfig,
  VerletChain,
  VerletNode,
} from '../types/v5';
import { createBlankImageData, drawLinePixels, hexToRgba } from './pixelOps';

export function createVerletChain(opts: {
  id: string;
  name: string;
  kind: VerletChain['kind'];
  startX: number;
  startY: number;
  nodeCount: number;
  segmentLength: number;
  thickness: number;
  color: string;
  colorEnd: string;
  anchorBoneId?: string | null;
}): VerletChain {
  const nodes: VerletNode[] = [];
  for (let i = 0; i < Math.max(2, opts.nodeCount); i++) {
    const x = opts.startX - i * opts.segmentLength * 0.35;
    const y = opts.startY + i * opts.segmentLength * 0.85;
    nodes.push({ x, y, oldX: x, oldY: y, pinned: i === 0 });
  }
  return {
    id: opts.id,
    name: opts.name,
    kind: opts.kind,
    anchorBoneId: opts.anchorBoneId ?? null,
    segmentLength: opts.segmentLength,
    thickness: opts.thickness,
    color: opts.color,
    colorEnd: opts.colorEnd,
    nodes,
  };
}

export function createDefaultPhysicsWorld(): PhysicsWorldConfig {
  return {
    gravityY: 680,
    windX: 95,
    windTurbulence: 55,
    floorY: 160,
    bodies: [
      { id: 'rb-1', name: 'Balle Rebonds', x: -75, y: -70, vx: 60, vy: 0, radius: 14, mass: 1, restitution: 0.78, friction: 0.985, isStatic: false, color: '#d4d4d8' },
      { id: 'rb-2', name: 'Caisse', x: 75, y: -40, vx: -40, vy: 0, radius: 16, mass: 1.5, restitution: 0.55, friction: 0.96, isStatic: false, color: '#a1a1aa' },
    ],
    chains: [
      createVerletChain({
        id: 'chain-cape',
        name: 'Cape Héroïque',
        kind: 'cape',
        startX: 0,
        startY: -45,
        nodeCount: 9,
        segmentLength: 14,
        thickness: 9,
        color: '#e4e4e7',
        colorEnd: '#71717a',
        anchorBoneId: 'bone-root',
      }),
      createVerletChain({
        id: 'chain-scarf',
        name: 'Écharpe Vent',
        kind: 'scarf',
        startX: 20,
        startY: -55,
        nodeCount: 7,
        segmentLength: 12,
        thickness: 5,
        color: '#d4d4d8',
        colorEnd: '#52525b',
        anchorBoneId: null,
      }),
    ],
    springs: [
      { id: 'sp-1', name: 'Antenne / Armure', boneId: 'bone-arm', angle: 25, targetAngle: 0, angularVelocity: 0, stiffness: 85, damping: 4.5 },
    ],
    fields: [
      { id: 'fld-1', name: 'Attracteur', kind: 'attractor', x: 0, y: 20, strength: 0, radius: 180 },
    ],
  };
}

/** Deterministic 1-step 2D Physics solver: Rigid Bodies + Verlet Cloth/Chains + Spring Bones */
export function stepPhysicsWorld(
  world: PhysicsWorldConfig,
  dtSec: number,
  timeSec: number,
  bounds: { minX: number; maxX: number; minY: number; maxY: number } = { minX: -240, maxX: 240, minY: -180, maxY: 160 }
): PhysicsWorldConfig {
  const dt = Math.max(0.002, Math.min(0.033, dtSec));
  const windGust = world.windX + Math.sin(timeSec * 3.7) * world.windTurbulence + Math.cos(timeSec * 7.1) * world.windTurbulence * 0.4;
  const floorY = Math.min(bounds.maxY, world.floorY);

  // 1. Rigid Bodies integration + force fields + circle collisions
  const bodies = world.bodies.map((b) => ({ ...b }));
  for (const b of bodies) {
    if (b.isStatic) continue;
    let ax = windGust * 0.12;
    let ay = world.gravityY;
    for (const f of world.fields) {
      if (Math.abs(f.strength) < 0.1) continue;
      const dx = f.x - b.x;
      const dy = f.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d > 4 && d < f.radius) {
        const dir = f.kind === 'attractor' ? 1 : -1;
        const mag = ((1 - d / f.radius) * f.strength * 40) / Math.max(0.2, b.mass);
        ax += (dx / d) * mag * dir;
        ay += (dy / d) * mag * dir;
      }
    }
    b.vx = (b.vx + ax * dt) * b.friction;
    b.vy = b.vy + ay * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    if (b.y + b.radius > floorY) {
      b.y = floorY - b.radius;
      b.vy = -Math.abs(b.vy) * b.restitution;
      b.vx *= 0.94;
    }
    if (b.y - b.radius < bounds.minY) { b.y = bounds.minY + b.radius; b.vy = Math.abs(b.vy) * b.restitution; }
    if (b.x - b.radius < bounds.minX) { b.x = bounds.minX + b.radius; b.vx = Math.abs(b.vx) * b.restitution; }
    if (b.x + b.radius > bounds.maxX) { b.x = bounds.maxX - b.radius; b.vx = -Math.abs(b.vx) * b.restitution; }
  }

  // Pairwise rigid-body collision resolution
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius;
      if (dist > 0.001 && dist < minDist) {
        const nx = dx / dist, ny = dy / dist;
        const overlap = (minDist - dist) * 0.5;
        if (!a.isStatic) { a.x -= nx * overlap; a.y -= ny * overlap; }
        if (!b.isStatic) { b.x += nx * overlap; b.y += ny * overlap; }
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal < 0) {
          const e = Math.min(a.restitution, b.restitution);
          const imp = -(1 + e) * velAlongNormal / ((a.isStatic ? 0 : 1 / a.mass) + (b.isStatic ? 0 : 1 / b.mass) || 1);
          if (!a.isStatic) { a.vx -= (imp * nx) / a.mass; a.vy -= (imp * ny) / a.mass; }
          if (!b.isStatic) { b.vx += (imp * nx) / b.mass; b.vy += (imp * ny) / b.mass; }
        }
      }
    }
  }

  // 2. Verlet Cloth / Cape / Hair / Chain Integration + 6 Constraint Iterations
  const chains = world.chains.map((ch) => {
    const nodes = ch.nodes.map((n) => ({ ...n }));
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.pinned) continue;
      const vx = (n.x - n.oldX) * 0.985;
      const vy = (n.y - n.oldY) * 0.985;
      n.oldX = n.x;
      n.oldY = n.y;
      const flutter = Math.sin(timeSec * 6.5 + i * 0.9) * world.windTurbulence * 0.25;
      n.x += vx + (windGust + flutter) * dt * dt;
      n.y += vy + world.gravityY * dt * dt;
    }

    for (let iter = 0; iter < 6; iter++) {
      for (let i = 0; i < nodes.length - 1; i++) {
        const a = nodes[i], b = nodes[i + 1];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.max(0.001, Math.hypot(dx, dy));
        const diff = (d - ch.segmentLength) / d;
        if (a.pinned && !b.pinned) {
          b.x -= dx * diff;
          b.y -= dy * diff;
        } else if (!a.pinned && b.pinned) {
          a.x += dx * diff;
          a.y += dy * diff;
        } else if (!a.pinned && !b.pinned) {
          a.x += dx * diff * 0.5;
          a.y += dy * diff * 0.5;
          b.x -= dx * diff * 0.5;
          b.y -= dy * diff * 0.5;
        }
      }
      for (const n of nodes) {
        if (!n.pinned && n.y > floorY) n.y = floorY;
      }
    }
    return { ...ch, nodes };
  });

  // 3. Spring Bones (Secondary harmonic motion)
  const springs = world.springs.map((sp) => {
    const windImpulse = (windGust / 120) * 18;
    const accel = (sp.targetAngle + windImpulse - sp.angle) * sp.stiffness - sp.angularVelocity * sp.damping;
    const nextVel = sp.angularVelocity + accel * dt;
    const nextAngle = sp.angle + nextVel * dt;
    return { ...sp, angularVelocity: nextVel, angle: nextAngle };
  });

  return { ...world, bodies, chains, springs };
}

/** Bake N frames of 2D Physics simulation directly into crisp pixel-art ImageData[] + optional Rig keyframes */
export function bakePhysicsSimulation(
  initialWorld: PhysicsWorldConfig,
  opts: { frames: number; fps: number; width: number; height: number }
): { frames: ImageData[]; boneKeyframes: BoneKeyframe[]; finalWorld: PhysicsWorldConfig } {
  const n = Math.max(2, Math.min(48, Math.round(opts.frames || 12)));
  const fps = Math.max(4, Math.min(60, Math.round(opts.fps || 12)));
  const dt = 1 / fps;
  const w = Math.max(16, Math.min(256, Math.round(opts.width || 64)));
  const h = Math.max(16, Math.min(256, Math.round(opts.height || 64)));

  let sim = structuredClone(initialWorld);
  const frames: ImageData[] = [];
  const boneKeyframes: BoneKeyframe[] = [];

  for (let f = 0; f < n; f++) {
    const t = f * dt;
    // Substep 3x per frame for stability
    for (let s = 0; s < 3; s++) {
      sim = stepPhysicsWorld(sim, dt / 3, t + (s * dt) / 3);
    }

    const img = createBlankImageData(w, h);
    const toPx = (wx: number, wy: number) => ({
      x: Math.round((wx / 260) * (w / 2) + w / 2),
      y: Math.round((wy / 220) * (h / 2) + h / 2),
    });

    // Rasterize Verlet chains
    for (const ch of sim.chains) {
      const cA = hexToRgba(ch.color, 255);
      const cB = hexToRgba(ch.colorEnd, 255);
      for (let i = 0; i < ch.nodes.length - 1; i++) {
        const p0 = toPx(ch.nodes[i].x, ch.nodes[i].y);
        const p1 = toPx(ch.nodes[i + 1].x, ch.nodes[i + 1].y);
        const k = i / Math.max(1, ch.nodes.length - 2);
        const col = {
          r: Math.round(cA.r + (cB.r - cA.r) * k),
          g: Math.round(cA.g + (cB.g - cA.g) * k),
          b: Math.round(cA.b + (cB.b - cA.b) * k),
          a: 255,
        };
        const sz = Math.max(1, Math.round((ch.thickness / 220) * h));
        drawLinePixels(img, p0.x, p0.y, p1.x, p1.y, col, { size: sz, shape: 'circle' });
      }
    }

    // Rasterize Rigid Bodies
    for (const b of sim.bodies) {
      const pc = toPx(b.x, b.y);
      const rad = Math.max(2, Math.round((b.radius / 220) * h));
      const col = hexToRgba(b.color, 255);
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (dx * dx + dy * dy > rad * rad) continue;
          const px = pc.x + dx, py = pc.y + dy;
          if (px < 0 || py < 0 || px >= w || py >= h) continue;
          const idx = (py * w + px) * 4;
          img.data[idx] = col.r; img.data[idx + 1] = col.g; img.data[idx + 2] = col.b; img.data[idx + 3] = 255;
        }
      }
    }

    frames.push(img);

    // Record Spring Bone keyframes
    for (const sp of sim.springs) {
      if (sp.boneId) {
        boneKeyframes.push({
          id: `pkf-${sp.id}-${f}`,
          boneId: sp.boneId,
          time: Number(t.toFixed(2)),
          angle: Number(sp.angle.toFixed(1)),
          easing: 'linear',
          cp1x: 0.33, cp1y: 0.33, cp2x: 0.66, cp2y: 0.66,
        });
      }
    }
  }

  return { frames, boneKeyframes, finalWorld: sim };
}
