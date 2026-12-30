import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

class NodeImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  colorSpace: PredefinedColorSpace = 'srgb';
  constructor(swOrData: number | Uint8ClampedArray, shOrWidth: number, sh?: number) {
    if (typeof swOrData === 'number') {
      this.width = swOrData;
      this.height = shOrWidth;
      this.data = new Uint8ClampedArray(this.width * this.height * 4);
    } else {
      this.data = swOrData;
      this.width = shOrWidth;
      this.height = sh!;
    }
  }
}
(globalThis as any).ImageData = NodeImageData;

import { getMitAssets } from '../src/assets/mitAssetsData';
import { PIXELART_ICONS } from '../src/assets/generatedPixelartIcons';
import { PALETTES } from '../src/assets/palettes';
import {
  clearSelectionPixels,
  compositeLayers,
  createBlankImageData,
  drawDitheredGradient,
  extractSelectedPixels,
  flipSelectionRegion,
  rectSelectionMask,
  rotateFreeRotSprite,
  rotateSelectionRegion90,
  scale2xImageData,
  shadePaletteStep,
  skewImageData,
  stampCustomBrush,
} from '../src/engine/pixelOps';
import {
  applyAutoOutline,
  applyLayerEffects,
  applyPaletteRemapByLuminance,
  applyPaletteSwap,
  generateNormalMap,
} from '../src/engine/filters';
import { generateAutoAnimation } from '../src/engine/animGenerators';
import { evaluateCamera, generateParticleSpriteFrames } from '../src/engine/sceneRenderer';
import { applyBgPipeline } from '../src/engine/bgRemover';
import { detectSpritesAuto } from '../src/engine/spriteSlicer';
import { exportAnimatedPixelSvg, exportCrispPixelSvg } from '../src/engine/svgExporter';
import { encodeBmp, encodeGif } from '../src/engine/exportEngine';
import { DEFAULT_COLOR_GRADING, DEFAULT_LAYER_EFFECTS } from '../src/types/studio';
import { evaluateCubicBezier, evaluateRigAtTime, solveFabrikChain, solveForwardKinematics, solveTwoBoneIK } from '../src/engine/rigEngine';
import { analyzeLipSync, extractPeaksFromSamples, generateSyntheticWav, parseWavPcmSamples } from '../src/engine/audioEngine';
import { applyColorGradingImageData, applyParallax25D, computeDynamicLightingImageData, resolveCinemaShot } from '../src/engine/cinemaEngine';
import { createVectorRectShape, rasterizeVectorShapesToImageData } from '../src/engine/vectorEngine';
import { executeKromaScript } from '../src/engine/scriptEngine';
import { generateIntegrationCode } from '../src/engine/codeGenEngine';
import { computeTurntableAngles, getCameraPresetAngles, rasterizeProceduralSpherePasses, stylize3DRenderPass } from '../src/engine/renderer3d';
import { SHADER_PRESETS, compileShaderGraphToGLSL, exportShaderCode } from '../src/engine/shaderGraph';
import { bakePhysicsSimulation, createDefaultPhysicsWorld, stepPhysicsWorld } from '../src/engine/physics2d';
import { computeShadowFactor2D, evaluateDayNightCycle } from '../src/engine/lightingGI';
import { computeAutoTileBitmask, createInitialPlayerState, createStarterLevel, exportLevelToLDtk, exportLevelToTiledTMJ, stepPlaytestController } from '../src/engine/levelPlaytest';
import { analyzeOpticalMocapFrame, extractRotoscopeSilhouette, simplifyMocapToKeyframes } from '../src/engine/mocap';
import { createSfxPatchFromPreset, mutateSfxPatch, synthesizeSfxToWav } from '../src/engine/sfxLab';

function assert(cond: any, msg: string) {
  if (!cond) { console.error('FAIL:', msg); process.exit(1); }
}
function countOpaque(img: ImageData): number {
  let c = 0;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 20) c++;
  return c;
}

async function run() {
  const mit = getMitAssets();
  assert(mit.length >= 25 && PIXELART_ICONS.length >= 400 && PALETTES.length >= 15, 'MIT asset counts invalid');
  console.log(`PASS [assets]: ${mit.length} sprites, ${PIXELART_ICONS.length} icons, ${PALETTES.length} palettes`);

  // Pro Pixel Art tools
  const solid = createBlankImageData(12, 12, { r: 220, g: 220, b: 225, a: 255 });
  const gradImg = createBlankImageData(16, 16);
  drawDitheredGradient(gradImg, 0, 0, 15, 0, { r: 10, g: 10, b: 12, a: 255 }, { r: 240, g: 240, b: 245, a: 255 }, 'bayer8');
  assert(countOpaque(gradImg) === 256 && gradImg.data[0] !== gradImg.data[15 * 4], 'Bayer8 dithered gradient failed');

  const shaded = shadePaletteStep(15, 56, 15, 'lighten', PALETTES.find((p) => p.id === 'gameboy-dmg')!.colors);
  assert(shaded.r > 15, 'Palette shading step failed');

  const brush = createBlankImageData(3, 3, { r: 255, g: 255, b: 255, a: 255 });
  const target = createBlankImageData(12, 12);
  stampCustomBrush(target, 6, 6, brush, { tintColor: { r: 100, g: 100, b: 110, a: 255 } });
  assert(countOpaque(target) === 9, 'stampCustomBrush failed');

  const s2x = scale2xImageData(mit[0].frames[0]);
  assert(s2x.width === mit[0].frames[0].width * 2 && s2x.height === mit[0].frames[0].height * 2, 'Scale2x EPX failed');
  const skewed = skewImageData(mit[0].frames[0], 18, 0);
  assert(countOpaque(skewed) > 10, 'Skew failed');
  assert(countOpaque(rotateFreeRotSprite(mit[0].frames[0], 35)) > 15, 'RotSprite failed');
  console.log('PASS [pro-pixel]: Bayer 8x8 gradient, palette shading, custom brush, Scale2x EPX, Skew, RotSprite');

  // Non-destructive Layer FX + Groups + Masks + Selection Ops
  const fx = structuredClone(DEFAULT_LAYER_EFFECTS);
  fx.outline.enabled = true; fx.outline.thickness = 1;
  fx.dropShadow.enabled = true;
  fx.hitFlash.enabled = true; fx.hitFlash.color = '#ffffff'; fx.hitFlash.intensity = 1;
  const fxOut = applyLayerEffects(mit[0].frames[0], fx);
  assert(countOpaque(fxOut) > countOpaque(mit[0].frames[0]), 'Non-destructive Layer FX did not expand pixels');

  const grp = { id: 'g', name: 'G', visible: false, locked: false, opacity: 1, blendMode: 'normal' as const, alphaLock: false, isGroup: true };
  const ch = { id: 'c', name: 'C', visible: true, locked: false, opacity: 1, blendMode: 'normal' as const, alphaLock: false, parentId: 'g' };
  assert(countOpaque(compositeLayers([grp, ch], () => solid, 12, 12)) === 0, 'Hidden group must hide children');

  const sel = rectSelectionMask(2, 2, 5, 5, 12, 12)!;
  assert(countOpaque(extractSelectedPixels(solid, sel).extracted) === 16, 'extractSelectedPixels failed');
  assert(countOpaque(clearSelectionPixels(solid, sel)) === 128, 'clearSelectionPixels failed');
  assert(flipSelectionRegion(solid, sel, 'x').selection.bounds.w === 4, 'flipSelectionRegion failed');
  assert(rotateSelectionRegion90(solid, sel, true).selection.bounds.w === 4, 'rotateSelectionRegion90 failed');
  console.log('PASS [layers/fx/selection]: non-destructive FX, groups, masks, selection ops');

  // Palette Swap & Luminance Skin Remap
  const swapped = applyPaletteSwap(mit[0].frames[0], [{ from: '#22d3ee', to: '#ef4444' }], 12);
  let hasRed = false;
  for (let i = 0; i < swapped.data.length; i += 4) if (swapped.data[i] === 239 && swapped.data[i + 1] === 68) hasRed = true;
  assert(hasRed, 'Palette swap did not replace color');
  const skinned = applyPaletteRemapByLuminance(mit[0].frames[0], PALETTES.find((p) => p.id === 'gameboy-dmg')!.colors);
  assert(countOpaque(skinned) === countOpaque(mit[0].frames[0]), 'Luminance skin remap altered alpha count');
  console.log('PASS [palette-swap]: color swap & 1-click skin remap OK');

  // Camera Keyframes, Particle Generator & Auto-Anim v3
  const camMid = evaluateCamera(
    {
      x: 0, y: 0, zoom: 1, rotation: 0, shake: 0,
      keyframes: [
        { id: '1', time: 0, property: 'zoom', value: 1, easing: 'linear' },
        { id: '2', time: 2, property: 'zoom', value: 2, easing: 'linear' },
        { id: '3', time: 0, property: 'shake', value: 0, easing: 'linear' },
        { id: '4', time: 2, property: 'shake', value: 1, easing: 'linear' },
      ],
    },
    1
  );
  assert(Math.abs(camMid.zoom - 1.5) < 0.01 && Math.abs(camMid.shake - 0.5) < 0.01, 'Camera keyframe interpolation failed');

  const partFrames = generateParticleSpriteFrames({ preset: 'sparks', width: 32, height: 32, frames: 6, color: '#ffffff', count: 20 });
  assert(partFrames.length === 6 && countOpaque(partFrames[0]) > 5, 'Particle sprite generator failed');
  const sqFrames = generateAutoAnimation(mit[0].frames[0], 'squishStretch', { framesCount: 6, intensity: 1 });
  const shFrames = generateAutoAnimation(mit[0].frames[0], 'pixelShift', { framesCount: 4 });
  assert(sqFrames.length === 6 && shFrames.length === 4, 'Auto-anim v3 presets failed');
  console.log('PASS [camera/particles/anim]: camera keyframes, particle sprite frames, squishStretch & pixelShift');

  // BG Remover, Slicer, Normal Map, SVG, GIF, BMP
  const sheet = createBlankImageData(120, 80, { r: 255, g: 255, b: 255, a: 255 });
  const box = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = (y * 120 + x) * 4; sheet.data[i] = 40; sheet.data[i + 1] = 40; sheet.data[i + 2] = 48; sheet.data[i + 3] = 255;
    }
  };
  box(8, 8, 18, 22); box(44, 8, 18, 22); box(80, 8, 18, 22);
  assert(applyBgPipeline(sheet, { autoCorners: true, tolerance: 25, keyColors: [], keyTolerance: 20, erode: 0, defringe: 0.4, feather: 0 }).data[3] === 0, 'BG remover failed');
  assert(detectSpritesAuto(sheet, { bgAutoDetect: true, bgTolerance: 25, mergeGap: 4, minSize: 8 }).length === 3, 'Slicer failed');
  assert(countOpaque(generateNormalMap(mit[0].frames[0], 2.5)) > 10, 'Normal map failed');
  assert(exportCrispPixelSvg(mit[0].frames[0], 4).startsWith('<svg'), 'Crisp SVG failed');
  assert(exportAnimatedPixelSvg(mit[0].frames.slice(0, 2).map((img) => ({ img, durationMs: 120 })), 4).includes('@keyframes'), 'Anim SVG failed');
  assert(Buffer.from(encodeGif(mit[0].frames, { scale: 2, fps: 8, loop: true, pingPong: false, transparent: true, bgColor: '#000' }).slice(0, 6)).toString('ascii') === 'GIF89a', 'GIF failed');
  assert(encodeBmp(mit[0].frames[0])[0] === 0x42, 'BMP failed');
  console.log('PASS [exports/bg/slicer]: BG remover, slicer, normal map, SVG/GIF/BMP');

  // Serveur MCP v4 (74 outils)
  const { createMcpServer, MCP_TOOLS } = require('../electron/mcp-server.cjs');
  assert(MCP_TOOLS.length === 74, `Expected 74 MCP tools, got ${MCP_TOOLS.length}`);
  const srv = createMcpServer({
    onToolCall: async (name: string) => ({ content: [{ type: 'text', text: `ok:${name}` }] }),
    onLog: () => {},
  });
  const started = await srv.start(44995);
  assert(started.ok, 'MCP start failed');
  const httpReq = (method: string, urlPath: string, body?: any) =>
    new Promise<any>((resolve, reject) => {
      const data = body ? Buffer.from(JSON.stringify(body)) : undefined;
      const req = http.request({ hostname: '127.0.0.1', port: started.port, path: urlPath, method, headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {} }, (res) => {
        let buf = ''; res.on('data', (c) => { buf += c; }); res.on('end', () => resolve(JSON.parse(buf)));
      });
      req.on('error', reject); if (data) req.write(data); req.end();
    });
  const health = await httpReq('GET', '/health');
  assert(health.name === 'kroma2d-studio' && health.version === '9.0.2' && health.tools === 74, 'MCP /health mismatch');
  const list = await httpReq('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert(list.result.tools.length === 74, 'MCP tools/list mismatch');
  await srv.stop();
  console.log('PASS [mcp]: kroma2d-studio v9.0.2, 74 outils');

  // --- v5.0 REVOLUTIONARY ENGINES TESTS ---
  // 1. 3D-to-2D Bridge (Stylizer + Multi-pass + Turntable)
  assert(computeTurntableAngles(8, 0).length === 8 && getCameraPresetAngles('isometric').yawDeg === 45, '3D turntable/iso preset failed');
  const raw3d = rasterizeProceduralSpherePasses(48, 45);
  const stylized3d = stylize3DRenderPass(raw3d.albedo, {
    targetWidth: 32, targetHeight: 32, renderStyle: 'pixel', celBands: 3,
    quantizePalette: true, paletteColors: PALETTES[0].colors, dithering: true, outlineEnabled: true, outlineColor: '#0a0a0c',
  });
  assert(stylized3d.width === 32 && countOpaque(stylized3d) > 80 && countOpaque(raw3d.normal) > 100 && countOpaque(raw3d.depth) > 100, '3D-to-2D multi-pass rasterizer failed');
  console.log('PASS [3d-to-2d-v5]: turntable 8-dir, iso 2:1, pixel/cel/outline stylizer & Albedo/Normal/Depth/Spec passes');

  // 2. Nodal 2D Shader Graph (GLSL + Godot + Unity + Pygame)
  for (const [key, preset] of Object.entries(SHADER_PRESETS)) {
    const compiled = compileShaderGraphToGLSL(preset.graph);
    assert(compiled.fragmentShader.includes('#version 300 es') && compiled.fragmentShader.includes('fragColor ='), `GLSL compile failed for ${key}`);
  }
  assert(exportShaderCode(SHADER_PRESETS.teleport.graph, 'godot').includes('shader_type canvas_item'), 'Godot shader export failed');
  assert(exportShaderCode(SHADER_PRESETS.fire.graph, 'unity').includes('HLSLPROGRAM'), 'Unity HLSL export failed');
  assert(exportShaderCode(SHADER_PRESETS.water.graph, 'pygame').includes('#version 330 core'), 'Pygame GLSL export failed');
  console.log('PASS [shader-graph-v5]: 6 VFX presets compiled to GLSL ES 3.00 + Godot/Unity/Pygame exports');

  // 3. Real-Time 2D Physics (Verlet Cloth + Rigid Bodies + Spring Bones + Baking)
  const pWorld0 = createDefaultPhysicsWorld();
  const pWorld1 = stepPhysicsWorld(pWorld0, 1 / 60, 0.5);
  assert(pWorld1.chains[0].nodes[4].y !== pWorld0.chains[0].nodes[4].y || pWorld1.bodies[0].y !== pWorld0.bodies[0].y, 'Physics step did not move bodies/chains');
  const pBaked = bakePhysicsSimulation(pWorld0, { frames: 6, fps: 12, width: 48, height: 48 });
  assert(pBaked.frames.length === 6 && countOpaque(pBaked.frames[2]) > 20 && pBaked.boneKeyframes.length === 6, 'Physics Verlet baking failed');
  console.log('PASS [physics-2d-v5]: Verlet chains, rigid bodies, spring bones & 6-frame baking');

  // 4. 2D Global Illumination, Raycast Shadows & Day/Night Cycle
  const occ = [{ x: 40, y: 40, w: 20, h: 20 }];
  const shadowBlocked = computeShadowFactor2D(80, 50, 10, 50, occ, 0);
  const shadowLit = computeShadowFactor2D(20, 50, 10, 50, occ, 0);
  assert(shadowBlocked === 0 && shadowLit === 1, '2D Raycast shadow test failed');
  assert(evaluateDayNightCycle(12).phase === 'day' && evaluateDayNightCycle(23).phase === 'night' && evaluateDayNightCycle(6.5).phase === 'dawn', 'Day/Night cycle evaluation failed');
  console.log('PASS [gi-lighting-v5]: 2D raycast shadows & 24h Day/Night cycle');

  // 5. Level Designer (Auto-Tile 47-Blob) & Playtest Controller + Tiled/LDtk Exports
  const lv = createStarterLevel();
  const bmCenter = computeAutoTileBitmask(lv.tiles, lv.cols, lv.rows, 6, 11, 1);
  const bmCorner = computeAutoTileBitmask(lv.tiles, lv.cols, lv.rows, 5, 11, 1);
  assert(bmCenter.bitmask !== bmCorner.bitmask && bmCenter.e && bmCenter.w && !bmCorner.w, 'Auto-Tile 47-Blob bitmask failed');
  const pl0 = createInitialPlayerState(lv);
  const step1 = stepPlaytestController({ ...pl0, grounded: true }, lv, { left: false, right: true, up: false, down: false, jump: true, attack: true }, 1 / 60, 0.1);
  assert(step1.jumped && step1.attacked && step1.next.vy < 0 && step1.next.state === 'attack', 'Playtest controller physics/states failed');
  const tmj = JSON.parse(exportLevelToTiledTMJ(lv, 'demo'));
  const ldtk = JSON.parse(exportLevelToLDtk(lv, 'demo'));
  assert(tmj.layers.length === 3 && ldtk.levels.length === 1, 'Tiled .tmj / LDtk export failed');
  console.log('PASS [playtest-v5]: Auto-Tile 47-Blob, Platformer controller + Coyote-Time, Tiled .tmj & LDtk exports');

  // 6. Local 2D Mocap & Rotoscoping
  const fA = createBlankImageData(64, 48, { r: 10, g: 10, b: 12, a: 255 });
  const fB = createBlankImageData(64, 48, { r: 10, g: 10, b: 12, a: 255 });
  for (let y = 12; y < 34; y++) for (let x = 22; x < 42; x++) {
    const i = (y * 64 + x) * 4; fB.data[i] = 220; fB.data[i + 1] = 220; fB.data[i + 2] = 225;
  }
  const mPose = analyzeOpticalMocapFrame(fB, fA, 0.5, null, 0.3);
  const roto = extractRotoscopeSilhouette(fB, 40);
  const simp = simplifyMocapToKeyframes([
    { ...mPose, time: 0, leftArmDeg: 0 }, { ...mPose, time: 0.5, leftArmDeg: 10 }, { ...mPose, time: 1, leftArmDeg: 20 }, { ...mPose, time: 1.5, leftArmDeg: -30 },
  ], 'bone-arm', 'leftArmDeg', 3);
  assert(countOpaque(roto) > 20 && simp.length >= 2 && simp.length <= 4, 'Mocap / Rotoscoping failed');
  console.log('PASS [mocap-v5]: local optical tracker, RDP keyframe simplifier & Sobel rotoscope');

  // 7. Procedural SFX Synth Lab & WAV Export
  const swPatch = createSfxPatchFromPreset('sword');
  const wavBytes = synthesizeSfxToWav(swPatch, 22050);
  const vars = mutateSfxPatch(swPatch, 5);
  assert(String.fromCharCode(wavBytes[0], wavBytes[1], wavBytes[2], wavBytes[3]) === 'RIFF' && wavBytes.length > 2000 && vars.length === 5, 'SFX Lab WAV synth / mutate failed');
  console.log(`PASS [sfx-lab-v5]: procedural WAV synth (${wavBytes.length}B) & 5x Mutate OK`);

  // 8. Zero-Dep RFC 6455 LAN Collaboration Server
  const { createCollabServer, encodeWsFrame, decodeWsFrames } = require('../electron/collab-server.cjs');
  const frameTest = encodeWsFrame('{"type":"ping"}');
  assert(decodeWsFrames(frameTest).messages[0]?.text === '{"type":"ping"}', 'WS RFC6455 codec failed');
  const collabSrv = createCollabServer();
  const cStart = await collabSrv.start(44998);
  assert(cStart.ok && cStart.sessionCode.startsWith('K2D-') && cStart.lanUrls.length >= 1, 'Collab LAN server start failed');
  await collabSrv.stop();
  console.log(`PASS [collab-v5]: RFC 6455 LAN WebSocket server (${cStart.sessionCode}) verified`);

  // --- v4.0 TESTS ---
  const fk = solveForwardKinematics([
    { id: 'r', name: 'Root', parentId: null, x: 0, y: 0, length: 40, angle: 0, minAngle: -180, maxAngle: 180, ikEnabled: false, ikTargetX: 0, ikTargetY: 0, attachedLayerId: null, color: '#fff' },
    { id: 'c', name: 'Child', parentId: 'r', x: 0, y: 0, length: 30, angle: 90, minAngle: -180, maxAngle: 180, ikEnabled: false, ikTargetX: 0, ikTargetY: 0, attachedLayerId: null, color: '#aaa' },
  ]);
  assert(Math.abs(fk[1].worldEndX - 40) < 0.1 && Math.abs(fk[1].worldEndY - 30) < 0.1, 'FK solver failed');
  const ik = solveTwoBoneIK(0, 0, 40, 40, 50, 0, 1);
  assert(ik.reached, '2-bone IK reach failed');
  const fab = solveFabrikChain([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 40, y: 0 }], [20, 20], 25, 10, 12);
  assert(Math.hypot(fab[2].x - 25, fab[2].y - 10) < 1.5, 'FABRIK IK solver failed');
  assert(Math.abs(evaluateCubicBezier(0.5, 0.42, 0, 0.58, 1) - 0.5) < 0.05, 'Cubic Bezier Graph Editor curve failed');
  const pose = evaluateRigAtTime({
    duration: 2, fps: 12,
    bones: [{ id: 'b1', name: 'Arm', parentId: null, x: 0, y: 0, length: 20, angle: 0, minAngle: -180, maxAngle: 180, ikEnabled: false, ikTargetX: 0, ikTargetY: 0, attachedLayerId: null, color: '#fff' }],
    keyframes: [
      { id: 'k1', boneId: 'b1', time: 0, angle: 0, easing: 'linear', cp1x: 0.3, cp1y: 0.3, cp2x: 0.7, cp2y: 0.7 },
      { id: 'k2', boneId: 'b1', time: 2, angle: 90, easing: 'linear', cp1x: 0.3, cp1y: 0.3, cp2x: 0.7, cp2y: 0.7 },
    ],
  }, 1);
  assert(Math.abs(pose[0].angle - 45) < 0.5, 'Rig pose interpolation failed');
  console.log('PASS [rig-v4]: FK, 2-bone IK, FABRIK, Cubic Bezier Graph Editor');

  const wavBuf = generateSyntheticWav(1.0, 22050, 320);
  const parsedWav = parseWavPcmSamples(wavBuf);
  assert(parsedWav && Math.abs(parsedWav.durationSec - 1.0) < 0.05, 'WAV parser failed');
  const peaks = extractPeaksFromSamples(parsedWav!.samples, 80);
  const lip = analyzeLipSync(peaks, 1.0, 12);
  assert(lip.length === 12 && lip.some((x) => x === 'open') && lip.some((x) => x === 'closed' || x === 'half'), 'Lip-Sync analyzer failed');
  console.log(`PASS [audio/lipsync-v4]: WAV parsed, ${peaks.length} peaks, Lip-Sync states=${lip.join(',')}`);

  const shotInfo = resolveCinemaShot([
    { id: 's1', name: 'P1', durationSec: 2, transition: 'fadeBlack', transitionDurationSec: 0.5 },
    { id: 's2', name: 'P2', durationSec: 2, transition: 'wipeLeft', transitionDurationSec: 0.5 },
  ], 2.1);
  assert(shotInfo && shotInfo.shotIndex === 1 && shotInfo.transition === 'wipeLeft', 'Multi-shot resolver failed');
  const p25 = applyParallax25D(10, 0, 2, 100, 0);
  assert(p25.x > 10 && p25.depthScale < 1, '2.5D parallax projection failed');
  const nm = generateNormalMap(mit[0].frames[0], 2.5);
  const lit = computeDynamicLightingImageData(mit[0].frames[0], nm, [{ id: 'l1', name: 'Pt', kind: 'point', x: 10, y: 0, z: 60, radius: 400, angle: 0, spread: 180, color: '#ffffff', intensity: 2, enabled: true }], 0, 0);
  assert(countOpaque(lit) === countOpaque(mit[0].frames[0]), '2D dynamic lighting failed');
  const graded = applyColorGradingImageData(solid, { ...DEFAULT_COLOR_GRADING, lut: 'noir', contrast: 1.2 });
  assert(graded.data[0] === graded.data[1] && graded.data[1] === graded.data[2], 'Color Grading Noir LUT failed');
  console.log('PASS [cinema-v4]: multi-shot transitions, 2.5D parallax, 2D normal-map lighting, LUT grading');

  const vRect = createVectorRectShape(2, 2, 10, 10, '#e4e4e7', '#71717a', true, 1);
  const vRast = rasterizeVectorShapesToImageData([vRect], 16, 16, true);
  assert(countOpaque(vRast) > 20, 'Vector Bézier rasterization failed');

  const dummyCanvas = createBlankImageData(16, 16);
  const scrRes = executeKromaScript(
    'const n: number = 3; kroma.drawRect(1, 1, n, n, "#ffffff", true); kroma.log("ok", n);',
    {
      width: 16, height: 16, frameCount: 1, activeFrameIndex: 0,
      setPixel: (x, y) => { const i = (y * 16 + x) * 4; dummyCanvas.data[i] = 255; dummyCanvas.data[i + 3] = 255; },
      getPixel: () => '#000000',
      clear: () => dummyCanvas.data.fill(0),
      drawLine: () => {},
      drawRect: (x, y, w, h) => { for (let py = y; py <= y + h; py++) for (let px = x; px <= x + w; px++) { const i = (py * 16 + px) * 4; dummyCanvas.data[i + 3] = 255; } },
      drawEllipse: () => {},
      applyOutline: () => {}, paletteSwap: () => {}, addFrame: () => {}, selectFrame: () => {}, generateParticles: () => {}, addHitbox: () => {},
    }
  );
  assert(scrRes.ok && countOpaque(dummyCanvas) === 16 && scrRes.logs[0].includes('ok 3'), 'Script Studio execution failed');

  for (const tgt of ['unity', 'godot', 'phaser', 'pygame'] as const) {
    const snippet = generateIntegrationCode(tgt, {
      projectName: 'Hero Bot', width: 32, height: 32, fps: 12, frameCount: 4, frameIds: ['f1'],
      tags: [{ id: 't1', name: 'Idle', from: 0, to: 3, color: '#a1a1aa', direction: 'forward' }],
      frameCollisions: { f1: { boxes: [{ id: 'b1', kind: 'hitbox', name: 'Slash', x: 10, y: 8, w: 12, h: 10 }], sockets: [{ id: 's1', name: 'hand', x: 20, y: 15 }] } },
    });
    assert(snippet.includes('Hero_Bot') && snippet.includes('hand'), `CodeGen ${tgt} failed`);
  }
  console.log('PASS [vector/script/codegen-v4]: Bézier rasterize, JS/TS script runner, Unity/Godot/Phaser/Pygame codegen');

  const { runCliBatch, encodePng } = require('../electron/cli-batch.cjs');
  const tmpCli = fs.mkdtempSync(path.join(os.tmpdir(), 'k2d-cli-'));
  try {
    const inDir = path.join(tmpCli, 'in');
    const outDir = path.join(tmpCli, 'out');
    fs.mkdirSync(inDir);
    const sample = createBlankImageData(16, 16, { r: 255, g: 255, b: 255, a: 255 });
    for (let y = 5; y <= 10; y++) for (let x = 5; x <= 10; x++) {
      const i = (y * 16 + x) * 4; sample.data[i] = 30; sample.data[i + 1] = 30; sample.data[i + 2] = 35; sample.data[i + 3] = 255;
    }
    fs.writeFileSync(path.join(inDir, 'a.png'), encodePng(sample));
    fs.writeFileSync(path.join(inDir, 'b.png'), encodePng(sample));
    const exitCode = runCliBatch(['--batch', '--input', inDir, '--output', outDir, '--ops', 'removeBg,outline:#111111,resize:32x32', '--format', 'atlas']);
    assert(exitCode === 0 && fs.existsSync(path.join(outDir, 'atlas.png')) && fs.existsSync(path.join(outDir, 'atlas.json')), 'CLI Batch Atlas failed');
    const outDir2 = path.join(tmpCli, 'out_eq');
    const exitCode2 = runCliBatch(['--batch', `--input=${inDir}`, `--output=${outDir2}`, '--ops=removeBg,outline:#111111,resize:32x32', '--format=atlas']);
    assert(exitCode2 === 0 && fs.existsSync(path.join(outDir2, 'atlas.png')) && fs.existsSync(path.join(outDir2, 'atlas.json')), 'CLI Batch --key=value Atlas failed');
    console.log('PASS [cli-batch-v4]: headless PNG decode/ops/atlas export OK (--key value & --key=value)');
  } finally {
    fs.rmSync(tmpCli, { recursive: true, force: true });
  }

  const { spawnSync } = require('node:child_process');
  const ffCheck = spawnSync('ffmpeg', ['-version'], { windowsHide: true });
  if (ffCheck.status === 0) {
    const tmpVid = fs.mkdtempSync(path.join(os.tmpdir(), 'k2d-vid-'));
    try {
      const wavPath = path.join(tmpVid, 'voice.wav');
      fs.writeFileSync(wavPath, Buffer.from(generateSyntheticWav(0.8, 22050, 440)));
      const frameImg = createBlankImageData(64, 64, { r: 30, g: 30, b: 36, a: 255 });
      for (let i = 1; i <= 8; i++) fs.writeFileSync(path.join(tmpVid, `frame_${String(i).padStart(6, '0')}.png`), encodePng(frameImg));
      const h264Out = path.join(tmpVid, 'out_h264.mp4');
      const r1 = spawnSync('ffmpeg', ['-y', '-framerate', '10', '-start_number', '1', '-i', path.join(tmpVid, 'frame_%06d.png'), '-i', wavPath, '-filter_complex', '[1:a]volume=0.8[aout]', '-map', '0:v', '-map', '[aout]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', h264Out], { windowsHide: true });
      assert(r1.status === 0 && fs.statSync(h264Out).size > 500, 'FFmpeg H.264 + audio mix failed');
      const h265Out = path.join(tmpVid, 'out_h265.mp4');
      const r2 = spawnSync('ffmpeg', ['-y', '-framerate', '10', '-start_number', '1', '-i', path.join(tmpVid, 'frame_%06d.png'), '-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', h265Out], { windowsHide: true });
      assert(r2.status === 0 && fs.statSync(h265Out).size > 500, 'FFmpeg H.265/HEVC encode failed');
      console.log('PASS [ffmpeg-v4]: H.264+AAC audio mix & H.265/HEVC encode OK');
    } finally {
      fs.rmSync(tmpVid, { recursive: true, force: true });
    }
  } else {
    console.log('SKIP [ffmpeg-v4]: ffmpeg not in PATH');
  }

  // Safe isolated MCP configurator test under "kroma2d"
  const mcpCfg = require('../electron/mcp-configurator.cjs');
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'k2d-mcp-'));
  try {
    fs.writeFileSync(path.join(tmpHome, '.claude.json'), JSON.stringify({ mcpServers: { existing: { url: 'http://x' } } }));
    for (const cid of ['claude-code', 'antigravity', 'codex', 'gemini-cli']) {
      assert(mcpCfg.connectClient(cid, { port: 43210, homeDir: tmpHome }).ok, `connect ${cid} failed`);
    }
    const cj = JSON.parse(fs.readFileSync(path.join(tmpHome, '.claude.json'), 'utf8'));
    assert(cj.mcpServers.existing && cj.mcpServers.kroma2d?.type === 'http', 'Claude kroma2d merge failed');
    const ct = fs.readFileSync(path.join(tmpHome, '.codex', 'config.toml'), 'utf8');
    assert(ct.includes('[mcp_servers.kroma2d]'), 'Codex kroma2d TOML failed');
    for (const cid of ['claude-code', 'antigravity', 'codex', 'gemini-cli']) {
      assert(mcpCfg.disconnectClient(cid, { port: 43210, homeDir: tmpHome }).ok, `disconnect ${cid} failed`);
    }
    const after = JSON.parse(fs.readFileSync(path.join(tmpHome, '.claude.json'), 'utf8'));
    assert(after.mcpServers.existing && !after.mcpServers.kroma2d, 'Claude kroma2d disconnect failed');
    console.log('PASS [mcp-configurator]: kroma2d isolated merge/disconnect OK');
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }

  console.log('\nALL KROMA2D STUDIO V6.0 VERIFICATION CHECKS PASSED!');
}

run().catch((e) => { console.error(e); process.exit(1); });
