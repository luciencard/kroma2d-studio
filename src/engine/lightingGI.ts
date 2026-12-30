import { Light2D } from '../types/studio';
import { GlobalIllumination2D } from '../types/v5';
import { hexToRgba } from './pixelOps';

export interface OccluderRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EmissiveSource {
  x: number;
  y: number;
  radius: number;
  color: string;
  strength: number;
}

/** Compute Day/Night sky ambient tint, sun angle and brightness from hour (0..24) */
export function evaluateDayNightCycle(hour: number): {
  phase: 'night' | 'dawn' | 'day' | 'dusk';
  ambientHex: string;
  sunHex: string;
  ambientIntensity: number;
  sunXNorm: number; // -1..1
  sunYNorm: number; // -1..1
} {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h < 8) {
    const t = (h - 5) / 3;
    return {
      phase: 'dawn',
      ambientHex: '#6c5a72',
      sunHex: '#ffb07c',
      ambientIntensity: 0.35 + t * 0.45,
      sunXNorm: -0.9 + t * 0.5,
      sunYNorm: -0.15 - t * 0.45,
    };
  }
  if (h >= 8 && h < 17.5) {
    const t = (h - 8) / 9.5;
    return {
      phase: 'day',
      ambientHex: '#dbe4f0',
      sunHex: '#fff6e0',
      ambientIntensity: 0.85 + Math.sin(t * Math.PI) * 0.15,
      sunXNorm: -0.45 + t * 0.9,
      sunYNorm: -0.6 - Math.sin(t * Math.PI) * 0.35,
    };
  }
  if (h >= 17.5 && h < 20.5) {
    const t = (h - 17.5) / 3;
    return {
      phase: 'dusk',
      ambientHex: '#59425c',
      sunHex: '#ff7e52',
      ambientIntensity: 0.78 - t * 0.52,
      sunXNorm: 0.45 + t * 0.5,
      sunYNorm: -0.55 + t * 0.45,
    };
  }
  return {
    phase: 'night',
    ambientHex: '#1b2338',
    sunHex: '#8da8d6',
    ambientIntensity: 0.24,
    sunXNorm: 0.2,
    sunYNorm: -0.75,
  };
}

/** 2D Raycast Shadow Visibility Test against AABB Occluders (pure math, 100% Node-testable!) */
export function computeShadowFactor2D(
  px: number,
  py: number,
  lightX: number,
  lightY: number,
  occluders: OccluderRect[],
  softness = 0.4
): number {
  const dx = px - lightX;
  const dy = py - lightY;
  const dist = Math.hypot(dx, dy);
  if (dist < 2 || occluders.length === 0) return 1;

  // Test 3 jittered rays if softness > 0 for penumbra shadows
  const offsets = softness > 0.05 ? [-softness * 14, 0, softness * 14] : [0];
  const nx = -dy / dist;
  const ny = dx / dist;
  let visibleRays = 0;

  for (const off of offsets) {
    const sx = lightX + nx * off;
    const sy = lightY + ny * off;
    const rdx = px - sx;
    const rdy = py - sy;
    let blocked = false;

    for (const oc of occluders) {
      // Skip if point is inside the occluder itself
      if (px >= oc.x && px <= oc.x + oc.w && py >= oc.y && py <= oc.y + oc.h) continue;
      // Slab ray-AABB intersection for t in (0.02, 0.98)
      const invX = Math.abs(rdx) > 1e-6 ? 1 / rdx : 1e9;
      const invY = Math.abs(rdy) > 1e-6 ? 1 / rdy : 1e9;
      const t1 = (oc.x - sx) * invX;
      const t2 = (oc.x + oc.w - sx) * invX;
      const t3 = (oc.y - sy) * invY;
      const t4 = (oc.y + oc.h - sy) * invY;
      const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4));
      const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4));
      if (tmax >= Math.max(0.02, tmin) && tmin < 0.98) {
        blocked = true;
        break;
      }
    }
    if (!blocked) visibleRays++;
  }
  return visibleRays / offsets.length;
}

/** Cast volumetric 2D shadow polygons from a light source behind each occluder */
function drawRaycastShadowPolygons(
  ctx: CanvasRenderingContext2D,
  lightX: number,
  lightY: number,
  occluders: OccluderRect[],
  shadowLen: number,
  alpha: number,
  softness: number
): void {
  if (occluders.length === 0 || alpha <= 0.01) return;
  ctx.save();
  ctx.fillStyle = `rgba(4,4,8,${Math.min(0.85, alpha).toFixed(3)})`;
  if (softness > 0.15) ctx.filter = `blur(${Math.round(softness * 10 * (ctx.getTransform?.().a ?? 1))}px)`;

  for (const oc of occluders) {
    const corners = [
      { x: oc.x, y: oc.y },
      { x: oc.x + oc.w, y: oc.y },
      { x: oc.x + oc.w, y: oc.y + oc.h },
      { x: oc.x, y: oc.y + oc.h },
    ];
    // Project silhouette edges facing away from light
    const edges = [
      [corners[0], corners[1]],
      [corners[1], corners[2]],
      [corners[2], corners[3]],
      [corners[3], corners[0]],
    ];
    for (const [a, b] of edges) {
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      // Outward normal
      const enx = ey;
      const eny = -ex;
      const toLightX = lightX - mx;
      const toLightY = lightY - my;
      if (enx * toLightX + eny * toLightY >= 0) continue; // front-facing

      const da = Math.max(1, Math.hypot(a.x - lightX, a.y - lightY));
      const db = Math.max(1, Math.hypot(b.x - lightX, b.y - lightY));
      const paX = a.x + ((a.x - lightX) / da) * shadowLen;
      const paY = a.y + ((a.y - lightY) / da) * shadowLen;
      const pbX = b.x + ((b.x - lightX) / db) * shadowLen;
      const pbY = b.y + ((b.y - lightY) / db) * shadowLen;

      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(pbX, pbY);
      ctx.lineTo(paX, paY);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Apply 2D Global Illumination, Raycast Shadows, God Rays, Fog, Dust Motes & Day/Night Cycle onto Scene Canvas */
export function applyGlobalIllumination2D(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  gi: GlobalIllumination2D,
  lights: Light2D[],
  occluders: OccluderRect[],
  emissives: EmissiveSource[],
  timeSec: number
): void {
  if (!gi.enabled) return;

  const effectiveHour = gi.timeOfDay + timeSec * gi.dayNightCycleSpeed;
  const dn = evaluateDayNightCycle(effectiveHour);

  // 1. Day/Night Atmospheric Ambient Tint
  ctx.save();
  const ambRgb = hexToRgba(dn.ambientHex);
  const darkness = Math.max(0, Math.min(0.75, 1 - dn.ambientIntensity));
  if (darkness > 0.03) {
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${Math.round(255 - (255 - ambRgb.r) * darkness)},${Math.round(255 - (255 - ambRgb.g) * darkness)},${Math.round(255 - (255 - ambRgb.b) * darkness)})`;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();

  // 2. Dynamic 2D Raycast Shadows from Point/Spot Lights + Sun
  if (gi.raycastShadows && occluders.length > 0) {
    const activeLights = lights.filter((l) => l.enabled && l.kind !== 'ambient' && l.intensity > 0.1);
    if (activeLights.length > 0) {
      for (const l of activeLights) {
        drawRaycastShadowPolygons(
          ctx,
          width / 2 + l.x,
          height / 2 + l.y,
          occluders,
          gi.shadowLength,
          Math.min(0.6, 0.28 * l.intensity),
          gi.shadowSoftness
        );
      }
    } else {
      // Sun shadow driven by Day/Night cycle
      const sunX = width * (0.5 + dn.sunXNorm * 0.65);
      const sunY = height * (0.5 + dn.sunYNorm * 0.65);
      drawRaycastShadowPolygons(ctx, sunX, sunY, occluders, gi.shadowLength, 0.35, gi.shadowSoftness);
    }
  }

  // 3. Multi-Bounce Emissive Global Illumination (2D Radiance)
  if (gi.giBounceEnabled && gi.giIntensity > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const sources: EmissiveSource[] = [
      ...emissives,
      ...lights
        .filter((l) => l.enabled && l.kind !== 'ambient' && l.intensity > 0.1)
        .map((l) => ({
          x: width / 2 + l.x,
          y: height / 2 + l.y,
          radius: Math.max(60, Math.min(l.radius, gi.giRadius * 2.2)),
          color: l.color,
          strength: l.intensity * 0.45,
        })),
    ];
    for (const em of sources) {
      const c = hexToRgba(em.color);
      const rad = Math.max(30, em.radius);
      const alpha = Math.min(0.75, em.strength * gi.giIntensity * 0.42);
      const grad = ctx.createRadialGradient(em.x, em.y, 4, em.x, em.y, rad);
      grad.addColorStop(0, `rgba(${c.r},${c.g},${c.b},${alpha.toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(${c.r},${c.g},${c.b},${(alpha * 0.35).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(em.x, em.y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 4. Volumetric 2D God Rays
  if (gi.godRaysEnabled && gi.godRaysIntensity > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const sunC = hexToRgba(dn.sunHex);
    const originX = width * (0.5 + dn.sunXNorm * 0.45);
    const originY = -height * 0.1;
    const rayCount = 7;
    for (let i = 0; i < rayCount; i++) {
      const ang = (Math.PI * 0.28) + (i / (rayCount - 1)) * (Math.PI * 0.44) + Math.sin(timeSec * 0.6 + i) * 0.03;
      const spread = 0.055;
      const len = Math.max(width, height) * 1.45;
      const alpha = (0.04 + 0.03 * Math.sin(timeSec * 1.3 + i * 1.7)) * gi.godRaysIntensity;
      const grad = ctx.createLinearGradient(originX, originY, originX + Math.cos(ang) * len, originY + Math.sin(ang) * len);
      grad.addColorStop(0, `rgba(${sunC.r},${sunC.g},${sunC.b},${alpha.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.lineTo(originX + Math.cos(ang - spread) * len, originY + Math.sin(ang - spread) * len);
      ctx.lineTo(originX + Math.cos(ang + spread) * len, originY + Math.sin(ang + spread) * len);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 5. Animated Depth Fog
  if (gi.fogDensity > 0.01) {
    ctx.save();
    const fc = hexToRgba(gi.fogColor || '#1e1e24');
    const fogGrad = ctx.createLinearGradient(0, height * 0.35, 0, height);
    fogGrad.addColorStop(0, `rgba(${fc.r},${fc.g},${fc.b},0)`);
    fogGrad.addColorStop(1, `rgba(${fc.r},${fc.g},${fc.b},${Math.min(0.8, gi.fogDensity).toFixed(3)})`);
    ctx.fillStyle = fogGrad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 6. Floating Illuminated Dust Motes
  if (gi.dustMotes) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const sunC = hexToRgba(dn.sunHex);
    for (let i = 0; i < 36; i++) {
      const sx = ((Math.sin(i * 19.7) * 43758.5 % 1 + 1) % 1) * width;
      const sy = ((Math.sin(i * 41.3) * 19283.1 % 1 + 1) % 1) * height;
      const px = (sx + timeSec * (8 + (i % 5) * 3)) % width;
      const py = (sy + Math.sin(timeSec * 1.4 + i) * 14 + height) % height;
      const a = 0.12 + 0.16 * Math.abs(Math.sin(timeSec * 2 + i));
      ctx.fillStyle = `rgba(${sunC.r},${sunC.g},${sunC.b},${a.toFixed(3)})`;
      ctx.fillRect(px, py, i % 3 === 0 ? 3 : 2, i % 3 === 0 ? 3 : 2);
    }
    ctx.restore();
  }
}
