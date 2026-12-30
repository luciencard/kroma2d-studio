import { getMitAssetById, getMitAssets } from '../assets/mitAssetsData';
import { PALETTES } from '../assets/palettes';
import { generateAutoAnimation } from './animGenerators';
import { removeBgAutoCorners } from './bgRemover';
import { buildSpriteSheet, canvasToUint8Array, encodeGif, serializeProject } from './exportEngine';
import {
  applyAutoOutline,
  applyDropShadow,
  applyHslAdjust,
  applyOuterGlow,
  applyPaletteQuantize,
  applyPaletteRemapByLuminance,
  applyPaletteSwap,
  applyPixelateDownscale,
  cleanStrayPixels,
  generateNormalMap,
} from './filters';
import {
  autoTrimImageData,
  centerAlignImageData,
  cloneImageData,
  createBlankImageData,
  drawEllipsePixels,
  drawLinePixels,
  drawRectPixels,
  floodFill,
  hexToRgba,
  imageDataToCanvas,
  imageDataToDataURL,
} from './pixelOps';
import { generateParticleSpriteFrames, renderSceneToCanvas } from './sceneRenderer';
import { detectSpritesAuto, extractSlicedSprites } from './spriteSlicer';
import { exportAnimatedPixelSvg, exportCrispPixelSvg } from './svgExporter';
import { analyzeLipSync, extractPeaksFromSamples, generateSyntheticWav, parseWavPcmSamples } from './audioEngine';
import { executeKromaScript } from './scriptEngine';
import { exportVideo } from './exportEngine';
import { executeMcpV3 } from './v6/mcpV3';
import { executeMcpV4 } from './mcp/mcpV4';
import { executeMcpV5 } from './mcp/mcpV5';
import { directed } from '../store/useDirectorStore';
import { finalSceneRenderer } from './v6/sceneComp';
import { useStudioStore } from '../store/useStudioStore';
import { captureRegisteredViewport, useV5Store } from '../store/useV5Store';
import { Studio3DEngine, getCameraPresetAngles } from './renderer3d';
import { compileShaderGraphToGLSL, exportShaderCode } from './shaderGraph';
import { bakePhysicsSimulation } from './physics2d';
import { exportLevelToLDtk, exportLevelToTiledTMJ } from './levelPlaytest';
import { mutateSfxPatch } from './sfxLab';
import { sharedCollabClient } from './collab';
import { DEFAULT_GI_SETTINGS, McpToolCallResult } from '../types/studio';

function textOk(text: string): McpToolCallResult {
  return { content: [{ type: 'text', text }] };
}
function textErr(text: string): McpToolCallResult {
  return { content: [{ type: 'text', text }], isError: true };
}

export async function executeMcpToolLocal(
  name: string,
  args: Record<string, any> = {}
): Promise<McpToolCallResult> {
  const s = useStudioStore.getState();

  try {
    const v3 = await executeMcpV3(name, args);
    if (v3) return v3;
    const v4 = await executeMcpV4(name, args);
    if (v4) return v4;
    const v5 = await executeMcpV5(name, args);
    if (v5) return v5;
    const pro = await (await import('./mcp/mcpPro')).executeMcpPro(name, args);
    if (pro) return pro;
    switch (name) {
      case 'get_project_info':
        return textOk(
          JSON.stringify(
            {
              app: 'Kroma2D Studio v9.0.2',
              projectName: s.projectName,
              width: s.width,
              height: s.height,
              fps: s.fps,
              activeTabId: s.activeTabId,
              tabsCount: s.tabs.length,
              activeFrameIndex: s.activeFrameIndex,
              activeLayerId: s.activeLayerId,
              framesCount: s.frames.length,
              layers: s.layers.map((l) => ({
                id: l.id, name: l.name, isGroup: Boolean(l.isGroup), visible: l.visible,
                opacity: l.opacity, hasMask: Boolean(l.hasMask), hasEffects: Boolean(l.effects?.enabled),
              })),
              tags: s.tags,
              availableMitAssets: getMitAssets().map((a) => a.id),
              availablePalettes: PALETTES.map((p) => p.id),
            },
            null,
            2
          )
        );

      case 'create_project': {
        const w = Math.max(4, Math.min(1024, Math.round(args.width || 32)));
        const h = Math.max(4, Math.min(1024, Math.round(args.height || 32)));
        s.createNewTab(args.name || 'Projet IA', w, h, args.backgroundColor || null);
        return textOk(`Nouvel onglet "${args.name || 'Projet IA'}" (${w}×${h}) créé.`);
      }

      case 'draw_pixels': {
        if (typeof args.frameIndex === 'number') s.setActiveFrameIndex(args.frameIndex);
        if (args.layerId) s.setActiveLayerId(args.layerId);
        const st = useStudioStore.getState();
        const copy = cloneImageData(st.getActiveCel() || createBlankImageData(st.width, st.height));
        const list = Array.isArray(args.pixels) ? args.pixels : [];
        let drawn = 0;
        for (const p of list) {
          const px = Math.round(p.x), py = Math.round(p.y);
          if (px < 0 || py < 0 || px >= copy.width || py >= copy.height) continue;
          const i = (py * copy.width + px) * 4;
          if (!p.color || p.color === 'transparent') {
            copy.data[i] = 0; copy.data[i + 1] = 0; copy.data[i + 2] = 0; copy.data[i + 3] = 0;
          } else {
            const c = hexToRgba(p.color, 255);
            copy.data[i] = c.r; copy.data[i + 1] = c.g; copy.data[i + 2] = c.b; copy.data[i + 3] = c.a;
          }
          drawn++;
        }
        st.commitActiveCel(copy, `MCP: ${drawn} pixels`);
        return textOk(`${drawn} pixel(s) dessinés.`);
      }

      case 'draw_shape': {
        const copy = cloneImageData(s.getActiveCel() || createBlankImageData(s.width, s.height));
        const c = hexToRgba(args.color || s.primaryColor, 255);
        const opts = { size: Math.max(1, Math.round(args.size || 1)), shape: 'square' as const };
        const { x0, y0, x1, y1 } = args;
        if (args.shape === 'line') drawLinePixels(copy, x0, y0, x1, y1, c, opts);
        else if (args.shape === 'rect') drawRectPixels(copy, x0, y0, x1, y1, c, false, opts);
        else if (args.shape === 'filledRect') drawRectPixels(copy, x0, y0, x1, y1, c, true, opts);
        else if (args.shape === 'ellipse') drawEllipsePixels(copy, x0, y0, x1, y1, c, false, opts);
        else if (args.shape === 'filledEllipse') drawEllipsePixels(copy, x0, y0, x1, y1, c, true, opts);
        else return textErr(`Forme inconnue: ${args.shape}`);
        s.commitActiveCel(copy, `MCP: ${args.shape}`);
        return textOk(`Forme ${args.shape} dessinée.`);
      }

      case 'fill_region': {
        const copy = cloneImageData(s.getActiveCel() || createBlankImageData(s.width, s.height));
        floodFill(copy, Math.round(args.x), Math.round(args.y), hexToRgba(args.color || s.primaryColor, 255), args.tolerance ?? 12, args.contiguous !== false);
        s.commitActiveCel(copy, 'MCP: Remplissage');
        return textOk(`Zone remplie à (${args.x}, ${args.y}).`);
      }

      case 'apply_filter': {
        const all = Boolean(args.allFrames);
        const f = args.filter;
        if (f === 'outline') s.applyFilterToActiveCel((im) => applyAutoOutline(im, hexToRgba(args.color || '#0a0a0c'), args.thickness === 2 ? 2 : 1, 4, false), all, 'MCP: Contour');
        else if (f === 'glow') s.applyFilterToActiveCel((im) => applyOuterGlow(im, hexToRgba(args.color || '#e4e4e7', 200), 2), all, 'MCP: Lueur');
        else if (f === 'shadow') s.applyFilterToActiveCel((im) => applyDropShadow(im, 1, 2, { r: 0, g: 0, b: 0, a: 150 }), all, 'MCP: Ombre');
        else if (f === 'hsl') s.applyFilterToActiveCel((im) => applyHslAdjust(im, args.hue || 0, args.saturation || 0, args.lightness || 0), all, 'MCP: HSL');
        else if (f === 'pixelate') s.applyFilterToActiveCel((im) => applyPixelateDownscale(im, Math.max(8, Math.floor(s.width / 2)), Math.max(8, Math.floor(s.height / 2))), all, 'MCP: Pixelate');
        else if (f === 'clean') s.applyFilterToActiveCel((im) => cleanStrayPixels(im), all, 'MCP: Nettoyage');
        else if (f === 'quantize') {
          const pal = PALETTES.find((p) => p.id === args.paletteId) || PALETTES[0];
          s.applyFilterToActiveCel((im) => applyPaletteQuantize(im, pal.colors, 'bayer'), all, 'MCP: Quantize');
        } else if (f === 'remove_bg') s.applyFilterToActiveCel((im) => removeBgAutoCorners(im, args.tolerance ?? 30), all, 'MCP: Suppr. Fond');
        else return textErr(`Filtre inconnu: ${f}`);
        return textOk(`Filtre "${f}" appliqué.`);
      }

      case 'set_layer_effects': {
        const lid = args.layerId || s.activeLayerId;
        s.updateLayerEffects(lid, {
          enabled: args.enabled ?? true,
          outline: args.outline,
          dropShadow: args.dropShadow,
          glow: args.glow,
          hitFlash: args.hitFlash,
          motionBlur: args.motionBlur,
        });
        return textOk(`Effets de calque non-destructifs mis à jour sur ${lid}.`);
      }

      case 'palette_swap': {
        const all = args.allFrames !== false;
        if (args.targetPaletteId) {
          const pal = PALETTES.find((p) => p.id === args.targetPaletteId);
          if (!pal) return textErr(`Palette introuvable: ${args.targetPaletteId}`);
          s.applyFilterToActiveCel((im) => applyPaletteRemapByLuminance(im, pal.colors), all, `Skin: ${pal.name}`);
          return textOk(`Palette "${pal.name}" appliquée (skin variant) sur ${all ? 'toutes les frames' : 'la frame active'}.`);
        }
        if (args.fromColor && args.toColor) {
          s.applyFilterToActiveCel((im) => applyPaletteSwap(im, [{ from: args.fromColor, to: args.toColor }], args.tolerance ?? 12), all, 'Palette Swap');
          return textOk(`Couleur ${args.fromColor} → ${args.toColor} remplacée.`);
        }
        return textErr('Précisez targetPaletteId ou fromColor/toColor.');
      }

      case 'generate_particles': {
        const preset = args.preset || 'sparks';
        const seq = generateParticleSpriteFrames({
          preset,
          width: args.width || 32,
          height: args.height || 32,
          frames: args.frames || 8,
          color: args.color || '#e4e4e7',
          colorEnd: args.colorEnd || '#71717a',
          count: args.count || 24,
          speed: args.speed ?? 1,
          gravity: args.gravity ?? 0.25,
        });
        s.openFramesInNewTab(`FX_${preset}`, seq, 12, 'animate');
        return textOk(`Séquence particules "${preset}" générée (${seq.length} frames).`);
      }

      case 'export_atlas': {
        const frames = s.getAllCompositeFrames();
        const layout = args.layout || 'packed';
        const scale = Math.max(1, Math.round(args.scale || 1));
        const res = buildSpriteSheet(frames, {
          layout, padding: 2, scale,
          prefix: s.projectName.replace(/[^a-zA-Z0-9_-]/g, '_'),
          tags: s.tags, layers: s.layers, frameDurations: s.frames.map((f) => f.durationMs),
          frameIds: s.frames.map((f) => f.id),
          frameCollisions: s.frameCollisions,
        });
        const metaMap: Record<string, string> = {
          unity: res.unityJson,
          godot: res.godotTres,
          phaser3: res.phaser3Json,
          pixijs: res.pixiJson,
          unreal: res.unrealJson,
          aseprite: res.asepriteJson,
          typescript: res.typescriptDef,
          generic: res.genericJson,
        };
        const metaContent = metaMap[args.engine] || res.genericJson;
        if (window.kromaAPI && args.outputPngPath) {
          const pngBytes = await canvasToUint8Array(res.canvas, 'image/png');
          await window.kromaAPI.writeFile({ filePath: args.outputPngPath, data: pngBytes });
        }
        if (window.kromaAPI && args.outputMetaPath) {
          await window.kromaAPI.writeFile({ filePath: args.outputMetaPath, data: metaContent, encoding: 'utf8' });
        }
        if (window.kromaAPI && args.outputNormalPath) {
          const sheetImg = res.canvas.getContext('2d')!.getImageData(0, 0, res.canvas.width, res.canvas.height);
          const nm = generateNormalMap(sheetImg, 2.5);
          const nmUrl = imageDataToDataURL(nm, 1);
          await window.kromaAPI.writeFile({ filePath: args.outputNormalPath, data: nmUrl.split(',')[1], encoding: 'base64' });
        }
        return textOk(`Atlas ${args.engine.toUpperCase()} (${layout}, ${res.canvas.width}×${res.canvas.height}px) généré.`);
      }

      case 'manage_tabs': {
        if (args.action === 'list') {
          return textOk(JSON.stringify(s.tabs.map((t) => ({ id: t.id, name: t.projectName, w: t.width, h: t.height, active: t.id === s.activeTabId }))));
        }
        if (args.action === 'create') {
          s.createNewTab(args.name || 'Nouvel Onglet', args.width || 32, args.height || 32);
          return textOk(`Onglet créé.`);
        }
        if (args.action === 'switch' && args.tabId) {
          s.switchTab(args.tabId);
          return textOk(`Onglet activé: ${args.tabId}`);
        }
        if (args.action === 'close' && args.tabId) {
          s.closeTab(args.tabId);
          return textOk(`Onglet fermé: ${args.tabId}`);
        }
        return textErr('Action onglet invalide.');
      }

      // v4.0 MCP Tools
      case 'manage_rig': {
        if (args.action === 'list') return textOk(JSON.stringify(s.rig));
        if (args.action === 'add_bone') {
          const id = s.addBone({ name: args.name || 'Os', parentId: args.parentId || null, length: args.length || 32, angle: args.angle || 0 });
          return textOk(`Os créé: ${id}`);
        }
        if (args.action === 'pose_bone' && args.boneId) {
          s.updateBone(args.boneId, { angle: Number(args.angle ?? 0) });
          return textOk(`Os ${args.boneId} posé à ${args.angle}°.`);
        }
        if (args.action === 'set_ik_target' && args.boneId) {
          s.setBoneIkTarget(args.boneId, Number(args.targetX ?? 0), Number(args.targetY ?? 0));
          return textOk(`Cible IK définie sur ${args.boneId}.`);
        }
        if (args.action === 'add_keyframe' && args.boneId) {
          s.addBoneKeyframe(args.boneId, Number(args.angle ?? 0), args.time);
          return textOk(`Keyframe os ajoutée sur ${args.boneId}.`);
        }
        if (args.action === 'attach_layer' && args.boneId) {
          s.updateBone(args.boneId, { attachedLayerId: args.layerId || null });
          return textOk(`Calque attaché à ${args.boneId}.`);
        }
        if (args.action === 'bake_frames') {
          s.bakeRigToFrames(args.framesCount || 8);
          return textOk(`Rig baké en frames.`);
        }
        return textErr('Action rig invalide.');
      }

      case 'manage_hitboxes': {
        const fId = s.frames[s.activeFrameIndex]?.id;
        if (args.action === 'list') return textOk(JSON.stringify(fId ? (s.frameCollisions[fId] || { boxes: [], sockets: [] }) : { boxes: [], sockets: [] }));
        if (args.action === 'add_box') {
          const id = s.addCollisionBox({
            kind: args.kind || 'hitbox',
            name: args.name || 'Box',
            x: Math.round(args.x ?? 4),
            y: Math.round(args.y ?? 4),
            w: Math.max(1, Math.round(args.w ?? 12)),
            h: Math.max(1, Math.round(args.h ?? 12)),
          });
          return textOk(`Zone ${args.kind || 'hitbox'} ajoutée: ${id}`);
        }
        if (args.action === 'delete_box' && args.id) { s.deleteCollisionBox(args.id); return textOk('Zone supprimée.'); }
        if (args.action === 'add_socket') {
          const id = s.addSocket({ name: args.name || 'socket', x: Math.round(args.x ?? 16), y: Math.round(args.y ?? 16) });
          return textOk(`Socket ajouté: ${id}`);
        }
        if (args.action === 'delete_socket' && args.id) { s.deleteSocket(args.id); return textOk('Socket supprimé.'); }
        if (args.action === 'clear_frame') { s.clearFrameCollisions(); return textOk('Collisions de la frame effacées.'); }
        return textErr('Action hitbox invalide.');
      }

      case 'manage_audio_lipsync': {
        const tracks = s.sceneProject.audioTracks || [];
        if (args.action === 'list_tracks') return textOk(JSON.stringify(tracks.map(({ dataUrl: _, ...rest }) => rest)));
        if (args.action === 'add_synthetic_voice') {
          const dur = Math.max(0.4, Math.min(10, Number(args.durationSec || 2)));
          const wav = generateSyntheticWav(dur, 22050, 320);
          const parsed = parseWavPcmSamples(wav);
          const peaks = parsed ? extractPeaksFromSamples(parsed.samples, 120) : [];
          const id = s.addAudioTrack({
            name: args.name || 'Voix Synthétique',
            category: 'voice',
            durationSec: dur, startSec: 0, trimStartSec: 0, trimEndSec: dur,
            volume: 1, fadeInSec: 0.05, fadeOutSec: 0.1, muted: false, waveformPeaks: peaks,
          });
          return textOk(`Piste audio ajoutée: ${id}`);
        }
        if (args.action === 'run_lipsync') {
          const tr = tracks.find((t) => t.id === args.trackId) || tracks[0];
          if (!tr) return textErr('Aucune piste audio disponible.');
          const states = analyzeLipSync(tr.waveformPeaks, tr.durationSec, s.fps);
          s.applyLipSyncToProject(states, { closed: 0, half: 1, open: 2, o: 3 });
          return textOk(`Lip-Sync appliqué (${states.length} frames).`);
        }
        return textErr('Action audio invalide.');
      }

      case 'manage_cinema_shots': {
        if (args.action === 'list') return textOk(JSON.stringify({ shots: s.sceneProject.shots || [], lights: s.sceneProject.lights || [], subtitles: s.sceneProject.subtitles || [], grading: s.sceneProject.grading }));
        if (args.action === 'add_shot') {
          s.addCinemaShot({ name: args.name, durationSec: args.durationSec ?? 2, transition: args.transition || 'crossfade' });
          return textOk('Plan cinéma ajouté.');
        }
        if (args.action === 'delete_shot' && args.id) { s.deleteCinemaShot(args.id); return textOk('Plan supprimé.'); }
        if (args.action === 'add_light') {
          const id = s.addLight2D({ name: args.name || 'Lumière', kind: args.lightKind || 'point', x: args.x ?? 0, y: args.y ?? 0, z: 90, radius: 520, angle: 0, spread: 40, color: args.color || '#ffffff', intensity: args.intensity ?? 1.4, enabled: true });
          return textOk(`Lumière 2D ajoutée: ${id}`);
        }
        if (args.action === 'add_subtitle') {
          const id = s.addSubtitleCue({ text: args.text || 'Sous-titre', startSec: args.startSec ?? 0, endSec: args.endSec ?? 2, yPos: 0.86, fontSize: 38, style: 'outline' });
          return textOk(`Sous-titre ajouté: ${id}`);
        }
        if (args.action === 'set_grading') {
          s.updateColorGrading({ ...(args.lut ? { lut: args.lut } : {}), ...(typeof args.cinemascope219 === 'boolean' ? { cinemascope219: args.cinemascope219 } : {}) });
          return textOk('Étalonnage cinéma mis à jour.');
        }
        return textErr('Action cinéma invalide.');
      }

      case 'run_script': {
        const work = cloneImageData(s.getActiveCel() || createBlankImageData(s.width, s.height));
        const res = executeKromaScript(String(args.code || ''), {
          width: work.width, height: work.height,
          frameCount: s.frames.length, activeFrameIndex: s.activeFrameIndex,
          setPixel: (x, y, hex) => {
            const px = Math.floor(x), py = Math.floor(y);
            if (px < 0 || py < 0 || px >= work.width || py >= work.height) return;
            const i = (py * work.width + px) * 4;
            const c = hexToRgba(hex, 255);
            work.data[i] = c.r; work.data[i + 1] = c.g; work.data[i + 2] = c.b; work.data[i + 3] = c.a;
          },
          getPixel: (x, y) => {
            const px = Math.floor(x), py = Math.floor(y);
            if (px < 0 || py < 0 || px >= work.width || py >= work.height) return '#000000';
            const i = (py * work.width + px) * 4;
            return `#${work.data[i].toString(16).padStart(2, '0')}${work.data[i + 1].toString(16).padStart(2, '0')}${work.data[i + 2].toString(16).padStart(2, '0')}`;
          },
          clear: (hex) => {
            if (!hex) { work.data.fill(0); return; }
            const c = hexToRgba(hex, 255);
            for (let i = 0; i < work.data.length; i += 4) { work.data[i] = c.r; work.data[i + 1] = c.g; work.data[i + 2] = c.b; work.data[i + 3] = c.a; }
          },
          drawLine: (x0, y0, x1, y1, hex, sz = 1) => drawLinePixels(work, x0, y0, x1, y1, hexToRgba(hex, 255), { size: sz, shape: 'square' }),
          drawRect: (x, y, w, h, hex, filled = true) => drawRectPixels(work, x, y, x + w, y + h, hexToRgba(hex, 255), filled, { size: 1, shape: 'square' }),
          drawEllipse: (cx, cy, rx, ry, hex, filled = true) => drawEllipsePixels(work, cx - rx, cy - ry, cx + rx, cy + ry, hexToRgba(hex, 255), filled, { size: 1, shape: 'square' }),
          applyOutline: (hex = '#0a0a0c', th = 1) => {
            const out = applyAutoOutline(work, hexToRgba(hex, 255), th === 2 ? 2 : 1, 4, false);
            work.data.set(out.data);
          },
          paletteSwap: (fromHex, toHex, tol = 12) => {
            const out = applyPaletteSwap(work, [{ from: fromHex, to: toHex }], tol);
            work.data.set(out.data);
          },
          addFrame: (dup) => useStudioStore.getState().addFrame(dup),
          selectFrame: (idx) => useStudioStore.getState().setActiveFrameIndex(idx),
          generateParticles: (preset, color = '#e4e4e7', frames = 8) => {
            const seq = generateParticleSpriteFrames({ preset, width: work.width, height: work.height, frames, color });
            useStudioStore.getState().openFramesInNewTab(`FX_${preset}`, seq, 10, 'animate');
          },
          addHitbox: (nm, x, y, w, h) => useStudioStore.getState().addCollisionBox({ kind: 'hitbox', name: nm, x, y, w, h }),
        });
        if (!res.ok) return textErr(`Erreur script: ${res.error}`);
        s.commitActiveCel(work, 'MCP: Script');
        return textOk(`Script OK (${res.durationMs}ms). Logs: ${res.logs.join(' | ') || 'aucun'}`);
      }

      case 'render_cinema_video': {
        const resMap = { '720p': [1280, 720], '1080p': [1920, 1080], '4k': [3840, 2160] };
        const [rw, rh] = resMap[(args.resolution as '720p' | '1080p' | '4k') || '1080p'] || [1920, 1080];
        const fps = Number(args.fps || s.sceneProject.fps || 24);
        const fmt = args.format || 'mp4';
        const scene = { ...s.sceneProject, width: rw, height: rh, fps };
        const totalFrames = Math.max(1, Math.round(scene.duration * fps));
        const final = await finalSceneRenderer(scene);
        const audioInputs = (scene.audioTracks || [])
          .filter((a) => !a.muted)
          .map((a) => ({
            filePath: a.filePath,
            base64: a.dataUrl?.includes(',') ? a.dataUrl.split(',')[1] : undefined,
            ext: a.name.toLowerCase().endsWith('.mp3') ? '.mp3' : a.name.toLowerCase().endsWith('.ogg') ? '.ogg' : '.wav',
            startSec: a.startSec, trimStartSec: a.trimStartSec, trimEndSec: a.trimEndSec,
            volume: a.volume, fadeInSec: a.fadeInSec, fadeOutSec: a.fadeOutSec, muted: a.muted,
          }));
        const out = await exportVideo(
          (i) => final.render(i / fps),
          totalFrames, rw, rh, fps, fmt, 'high', args.outputPath, undefined,
          { codec: args.codec || (fmt === 'mov' ? 'prores4444' : fmt === 'webm' ? 'vp9' : 'h264'), audioTracks: audioInputs, durationSec: scene.duration }
        ).finally(() => final.dispose());
        if (!out.ok) return textErr(`Échec rendu cinéma: ${out.error}`);
        return textOk(`Film cinéma rendu -> ${out.outputPath || args.outputPath} (${Math.round((out.size || 0) / 1024)} KB)`);
      }

      // --- v5.0 "AI-Native" MCP v2 Tools ---
      case 'inspect_viewport': {
        const target = args.target || 'canvas';
        const captured = captureRegisteredViewport(target);
        if (captured) {
          return {
            content: [
              { type: 'image', data: captured.includes(',') ? captured.split(',')[1] : captured, mimeType: 'image/png' },
              { type: 'text', text: `Screenshot live du viewport "${target}" capturé.` },
            ],
          };
        }
        const scale = Math.max(1, Math.min(8, Math.round(args.scale || 4)));
        const comp = s.getCompositeFrame(s.activeFrameIndex);
        return {
          content: [
            { type: 'image', data: imageDataToDataURL(comp, scale).split(',')[1], mimeType: 'image/png' },
            { type: 'text', text: `Aperçu canvas actif (${comp.width * scale}×${comp.height * scale}px).` },
          ],
        };
      }

      case 'studio_3d_to_2d': {
        const v5 = useV5Store.getState();
        const patch: Record<string, any> = {};
        if (args.meshPreset) patch.meshPreset = args.meshPreset;
        if (args.cameraPreset) {
          const cam = getCameraPresetAngles(args.cameraPreset);
          patch.cameraPreset = args.cameraPreset;
          patch.yawDeg = cam.yawDeg;
          patch.pitchDeg = cam.pitchDeg;
          patch.cameraMode = cam.ortho ? 'ortho' : 'perspective';
        }
        if (args.renderStyle) patch.renderStyle = args.renderStyle;
        if (args.directions) patch.bakeDirections = args.directions;
        if (args.resolution) patch.targetResolution = args.resolution;
        if (typeof args.outlineEnabled === 'boolean') patch.outlineEnabled = args.outlineEnabled;
        v5.updateStudio3D(patch);

        if (args.action === 'bake_multidir') {
          const st3d = useV5Store.getState().studio3d;
          const eng = new Studio3DEngine(st3d.targetResolution, st3d.targetResolution);
          eng.loadPreset(st3d.meshPreset);
          const pal = PALETTES.find((p) => p.id === s.activePaletteId)?.colors;
          const baked = eng.bakeMultiPass(st3d, pal);
          eng.dispose();
          if (baked.albedo.length > 0) {
            s.openFramesInNewTab(`3D_${st3d.meshPreset}_${st3d.bakeDirections}dir`, baked.albedo, 8, 'animate');
          }
          return textOk(`Baking 3D→2D terminé: ${baked.albedo.length} frames (Albedo + Normal:${baked.normal.length} + Depth:${baked.depth.length}).`);
        }
        s.setWorkspace('studio3d');
        return textOk(`Studio 3D→2D configuré (${useV5Store.getState().studio3d.meshPreset}).`);
      }

      case 'manage_shader_graph': {
        const v5 = useV5Store.getState();
        if (args.action === 'load_preset' && args.preset) {
          v5.loadShaderPreset(args.preset);
          return textOk(`Preset Shader Graph "${args.preset}" chargé.`);
        }
        if (args.action === 'add_node' && args.nodeKind) {
          const id = v5.addShaderNode(args.nodeKind);
          return textOk(`Nœud shader "${args.nodeKind}" ajouté (${id}).`);
        }
        if (args.action === 'connect' && args.fromNode && args.toNode) {
          v5.connectShaderPorts(args.fromNode, args.fromPort || 'color', args.toNode, args.toPort || 'color');
          return textOk(`Connexion ${args.fromNode} → ${args.toNode} créée.`);
        }
        if (args.action === 'compile_glsl') {
          const out = compileShaderGraphToGLSL(useV5Store.getState().shaderGraph);
          return textOk(out.fragmentShader);
        }
        if (args.action === 'export_code') {
          return textOk(exportShaderCode(useV5Store.getState().shaderGraph, args.target || 'glsl'));
        }
        return textErr('Action Shader Graph invalide.');
      }

      case 'manage_physics_2d': {
        const v5 = useV5Store.getState();
        if (args.action === 'add_chain') {
          v5.addPhysicsChain(args.chainKind || 'cape', args.name);
          return textOk(`Chaîne Verlet "${args.chainKind || 'cape'}" ajoutée.`);
        }
        if (args.action === 'set_env') {
          v5.updatePhysicsSettings({
            ...(typeof args.gravityY === 'number' ? { gravityY: args.gravityY } : {}),
            ...(typeof args.windX === 'number' ? { windX: args.windX } : {}),
          });
          return textOk('Paramètres physique 2D mis à jour.');
        }
        if (args.action === 'reset') { v5.resetPhysicsWorld(); return textOk('Simulation physique réinitialisée.'); }
        if (args.action === 'bake_frames') {
          const baked = bakePhysicsSimulation(useV5Store.getState().physics, { frames: args.frames || 12, fps: 12, width: 64, height: 64 });
          s.openFramesInNewTab('Physics_Baked', baked.frames, 12, 'animate');
          return textOk(`Physique 2D bakée en ${baked.frames.length} frames.`);
        }
        return textErr('Action physique 2D invalide.');
      }

      case 'manage_gi_lighting': {
        const curGi = s.sceneProject.gi || { ...DEFAULT_GI_SETTINGS };
        const nextGi = {
          ...curGi,
          ...(typeof args.enabled === 'boolean' ? { enabled: args.enabled } : {}),
          ...(typeof args.raycastShadows === 'boolean' ? { raycastShadows: args.raycastShadows } : {}),
          ...(typeof args.giBounceEnabled === 'boolean' ? { giBounceEnabled: args.giBounceEnabled } : {}),
          ...(typeof args.giIntensity === 'number' ? { giIntensity: args.giIntensity } : {}),
          ...(typeof args.godRaysEnabled === 'boolean' ? { godRaysEnabled: args.godRaysEnabled } : {}),
          ...(typeof args.fogDensity === 'number' ? { fogDensity: args.fogDensity } : {}),
          ...(typeof args.timeOfDay === 'number' ? { timeOfDay: args.timeOfDay } : {}),
        };
        s.updateScene({ gi: nextGi });
        useV5Store.getState().updateGI(nextGi);
        if (args.trackId) {
          s.updateSceneTrack(args.trackId, {
            ...(typeof args.isOccluder === 'boolean' ? { isOccluder: args.isOccluder } : {}),
            ...(typeof args.isEmissive === 'boolean' ? { isEmissive: args.isEmissive } : {}),
          });
        }
        return textOk(`Éclairage global 2D mis à jour (Heure=${nextGi.timeOfDay}h, GI=${nextGi.giIntensity}).`);
      }

      case 'manage_level_playtest': {
        const v5 = useV5Store.getState();
        if (args.action === 'paint_rect') {
          const x0 = Math.round(args.x ?? 2), y0 = Math.round(args.y ?? 10);
          const w = Math.max(1, Math.round(args.w ?? 4)), h = Math.max(1, Math.round(args.h ?? 1));
          for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) v5.setLevelTile(x0 + dx, y0 + dy, args.tileVal ?? 1);
          return textOk(`Rectangle Auto-Tile (${x0},${y0} ${w}×${h}) peint.`);
        }
        if (args.action === 'add_entity') {
          v5.addLevelEntity({ kind: args.entityKind || 'coin', name: args.name || 'Entité', x: Math.round(args.x ?? 160), y: Math.round(args.y ?? 200), w: 24, h: 24 });
          return textOk(`Entité "${args.entityKind || 'coin'}" ajoutée au niveau.`);
        }
        if (args.action === 'set_mode' && args.playtestMode) {
          v5.updateLevel({ playtestMode: args.playtestMode });
          return textOk(`Mode Playtest défini sur ${args.playtestMode}.`);
        }
        if (args.action === 'export_tiled') return textOk(exportLevelToTiledTMJ(useV5Store.getState().level, s.projectName));
        if (args.action === 'export_ldtk') return textOk(exportLevelToLDtk(useV5Store.getState().level, s.projectName));
        if (args.action === 'reset') { v5.resetStarterLevel(); return textOk('Niveau réinitialisé.'); }
        return textErr('Action Level/Playtest invalide.');
      }

      case 'manage_sfx_lab': {
        const v5 = useV5Store.getState();
        if (args.action === 'list') return textOk(JSON.stringify({ patches: v5.sfxPatches.map((p) => ({ id: p.id, name: p.name, preset: p.preset })), markers: v5.soundMarkers }));
        if (args.action === 'create_preset') {
          const p = v5.addSfxFromPreset(args.preset || 'sword');
          return textOk(`SFX "${p.name}" créé (${p.id}).`);
        }
        if (args.action === 'mutate') {
          const base = v5.sfxPatches.find((p) => p.id === args.sfxId) || v5.sfxPatches[0];
          if (!base) return textErr('Aucun SFX à varier.');
          const vars = mutateSfxPatch(base, 5);
          v5.addSfxPatches(vars);
          return textOk(`5 variations générées pour "${base.name}".`);
        }
        if (args.action === 'attach_frame') {
          const id = args.sfxId || v5.activeSfxId;
          v5.addSoundMarker(Math.max(0, Math.round(args.frameIndex ?? s.activeFrameIndex)), id);
          return textOk(`Sound Marker attaché à la frame #${(args.frameIndex ?? s.activeFrameIndex) + 1}.`);
        }
        return textErr('Action SFX Lab invalide.');
      }

      case 'manage_collab': {
        if (args.action === 'status') {
          const st = window.kromaAPI ? await window.kromaAPI.collabStatus() : useV5Store.getState().collab;
          return textOk(JSON.stringify(st));
        }
        if (args.action === 'host' && window.kromaAPI) {
          const r = await window.kromaAPI.collabHost(args.port || 43211);
          useV5Store.getState().updateCollab({ role: 'host', running: r.ok, port: r.port, hostUrl: r.url, sessionCode: r.sessionCode });
          return textOk(`Session Co-op LAN démarrée: ${r.url} (Code: ${r.sessionCode})`);
        }
        if (args.action === 'stop' && window.kromaAPI) {
          await window.kromaAPI.collabStop();
          sharedCollabClient.disconnect();
          useV5Store.getState().updateCollab({ role: 'offline', running: false, peers: [] });
          return textOk('Session Co-op arrêtée.');
        }
        if (args.action === 'chat' && args.message) {
          sharedCollabClient.sendChat(args.message);
          return textOk('Message envoyé au chat collaboratif.');
        }
        return textErr('Action Collab invalide.');
      }

      case 'manage_layer': {
        const lid = args.layerId || s.activeLayerId;
        switch (args.action) {
          case 'add': s.addLayer(args.name); return textOk(`Calque créé.`);
          case 'add_group': s.addLayerGroup(args.name); return textOk(`Groupe créé.`);
          case 'delete': s.deleteLayer(lid); return textOk(`Calque supprimé.`);
          case 'duplicate': s.duplicateLayer(lid); return textOk(`Calque dupliqué.`);
          case 'visibility': s.updateLayer(lid, { visible: Boolean(args.visible) }); return textOk(`Visibilité mise à jour.`);
          case 'opacity': s.updateLayer(lid, { opacity: Math.max(0, Math.min(1, Number(args.opacity ?? 1))) }); return textOk(`Opacité mise à jour.`);
          case 'lock': s.updateLayer(lid, { locked: Boolean(args.locked) }); return textOk(`Verrouillage mis à jour.`);
          case 'add_mask': s.addLayerMask(lid); return textOk(`Masque ajouté.`);
          case 'select': s.setActiveLayerId(lid); return textOk(`Calque actif: ${lid}`);
          case 'rename': s.updateLayer(lid, { name: args.name || 'Calque' }); return textOk(`Calque renommé.`);
          case 'merge_down': s.mergeLayerDown(lid); return textOk(`Calque fusionné.`);
          default: return textErr(`Action calque inconnue: ${args.action}`);
        }
      }

      case 'manage_frame': {
        switch (args.action) {
          case 'add': s.addFrame(false); return textOk(`Frame ajoutée.`);
          case 'duplicate': s.duplicateFrame(args.frameIndex ?? s.activeFrameIndex); return textOk(`Frame dupliquée.`);
          case 'delete': s.deleteFrame(args.frameIndex ?? s.activeFrameIndex); return textOk(`Frame supprimée.`);
          case 'select': s.setActiveFrameIndex(args.frameIndex ?? 0); return textOk(`Frame sélectionnée.`);
          case 'set_fps': s.setFps(args.fps ?? 8); return textOk(`FPS défini.`);
          case 'set_duration': s.setFrameDuration(args.frameIndex ?? s.activeFrameIndex, args.durationMs ?? 125); return textOk(`Durée mise à jour.`);
          default: return textErr(`Action frame inconnue: ${args.action}`);
        }
      }

      case 'add_animation_tag': {
        s.addTag({ name: args.name || 'Clip', from: Math.max(0, Math.round(args.from ?? 0)), to: Math.min(s.frames.length - 1, Math.round(args.to ?? s.frames.length - 1)), color: args.color || '#71717A', direction: 'forward' });
        return textOk(`Tag "${args.name}" créé.`);
      }

      case 'auto_animate': {
        const seq = generateAutoAnimation(s.getCompositeFrame(s.activeFrameIndex), args.preset, { glowHex: args.glowColor || '#e4e4e7' });
        s.replaceFramesWithSequence(seq, `AI-${args.preset}`);
        return textOk(`Animation "${args.preset}" générée (${seq.length} frames).`);
      }

      case 'slice_sprite_sheet': {
        const src = s.slicerSourceImage || s.getCompositeFrame(s.activeFrameIndex);
        const boxes = detectSpritesAuto(src, { bgAutoDetect: true, bgTolerance: args.bgTolerance ?? 32, mergeGap: args.mergeGap ?? 5, minSize: args.minSize ?? 8 });
        const sprites = extractSlicedSprites(src, boxes, { removeBg: true, bgTolerance: args.bgTolerance ?? 32, trimEach: true, normalizeSize: args.normalizeSize !== false, anchor: 'bottom-center' });
        if (sprites.length === 0) return textErr('Aucun sprite détecté.');
        s.openFramesInNewTab(`${s.projectName}_sliced`, sprites.map((sp) => sp.imageData), s.fps, 'animate');
        return textOk(`${sprites.length} sprites séparés.`);
      }

      case 'load_mit_asset': {
        const asset = getMitAssetById(args.assetId);
        if (!asset) return textErr(`Asset MIT introuvable: ${args.assetId}`);
        if (args.mode === 'layer') s.addLayer(asset.name, asset.frames[0]);
        else if (args.mode === 'scene') s.addSceneTrack({ name: asset.name, kind: 'mitAsset', mitAssetId: asset.id, visible: true, locked: false, x: 0, y: 0, scaleX: 6, scaleY: 6, rotation: 0, opacity: 1, flipX: false, flipY: false, animSpeed: 1, pixelated: true, keyframes: [] });
        else s.openFramesInNewTab(asset.name, asset.frames, asset.fps, 'draw');
        return textOk(`Asset "${asset.name}" chargé.`);
      }

      case 'transform_canvas': {
        if (args.operation === 'flip_x') s.flipCanvas('x');
        else if (args.operation === 'flip_y') s.flipCanvas('y');
        else if (args.operation === 'rotate_90_cw') s.rotateCanvas90(true);
        else if (args.operation === 'rotate_90_ccw') s.rotateCanvas90(false);
        else if (args.operation === 'trim') {
          const trimmed = autoTrimImageData(s.getCompositeFrame(s.activeFrameIndex), 10);
          s.transformProjectCanvas(trimmed.width, trimmed.height, (im) => autoTrimImageData(im, 10), 'MCP: Trim');
        } else if (args.operation === 'center') {
          s.applyFilterToActiveCel((im) => centerAlignImageData(autoTrimImageData(im, 10), s.width, s.height, 'bottom-center'), false, 'MCP: Centrer');
        } else return textErr(`Opération inconnue: ${args.operation}`);
        return textOk(`Transformation "${args.operation}" appliquée.`);
      }

      case 'export_asset': {
        const format = args.format || 'png';
        const scale = Math.max(1, Math.round(args.scale || 4));
        const frames = s.getAllCompositeFrames();
        const active = frames[s.activeFrameIndex] || frames[0];
        let payload: Uint8Array | string;
        if (format === 'png') payload = await canvasToUint8Array(imageDataToCanvas(active, scale), 'image/png');
        else if (format === 'jpg') payload = await canvasToUint8Array(imageDataToCanvas(active, scale, '#18181a'), 'image/jpeg', 0.94);
        else if (format === 'svg') payload = exportCrispPixelSvg(active, scale);
        else if (format === 'svg-anim') payload = exportAnimatedPixelSvg(frames.map((img, i) => ({ img, durationMs: s.frames[i]?.durationMs || 125 })), scale);
        else if (format === 'gif') payload = encodeGif(frames, { scale, fps: args.fps || s.fps, loop: true, pingPong: false, transparent: args.transparent !== false, bgColor: '#18181a' });
        else if (format === 'p2d' || format === 'k2d') payload = serializeProject({ projectName: s.projectName, width: s.width, height: s.height, fps: s.fps, layers: s.layers, frames: s.frames, cels: s.cels, masks: s.masks, tags: s.tags });
        else return textErr(`Format non supporté: ${format}`);
        const size = typeof payload === 'string' ? payload.length : payload.byteLength;
        if (args.outputPath && window.kromaAPI) {
          await window.kromaAPI.writeFile({ filePath: args.outputPath, data: payload, encoding: typeof payload === 'string' ? 'utf8' : undefined });
          return textOk(`Export ${format.toUpperCase()} enregistré (${size} octets) -> ${args.outputPath}`);
        }
        return textOk(`Export ${format.toUpperCase()} prêt (${size} octets).`);
      }

      case 'get_frame_preview': {
        const idx = typeof args.frameIndex === 'number' ? args.frameIndex : s.activeFrameIndex;
        const scale = Math.max(1, Math.min(8, Math.round(args.scale || 4)));
        const comp = s.getCompositeFrame(Math.max(0, Math.min(s.frames.length - 1, idx)));
        return {
          content: [
            { type: 'image', data: imageDataToDataURL(comp, scale).split(',')[1], mimeType: 'image/png' },
            { type: 'text', text: `Aperçu frame #${idx + 1} (${comp.width * scale}×${comp.height * scale}px)` },
          ],
        };
      }

      case 'scene_add_track': {
        s.addSceneTrack({
          name: args.name || `Piste ${args.kind}`,
          kind: args.kind,
          visible: true, locked: false,
          x: args.x ?? 0, y: args.y ?? 0,
          scaleX: args.kind === 'text' || args.kind === 'particles' ? 1 : 6,
          scaleY: args.kind === 'text' || args.kind === 'particles' ? 1 : 6,
          rotation: 0, opacity: 1, flipX: false, flipY: false, animSpeed: 1,
          pixelated: args.kind !== 'text',
          text: args.text, textColor: '#e4e4e7', textOutline: '#18181a', fontSize: 52,
          mitAssetId: args.mitAssetId,
          particlePreset: args.particlePreset || 'sparks', particleColor: '#e4e4e7', particleCount: 45,
          keyframes: [],
        });
        return textOk(`Piste "${args.kind}" ajoutée.`);
      }

      default:
        return textErr(`Outil MCP inconnu: ${name}`);
    }
  } catch (err: any) {
    return textErr(String(err?.message || err));
  }
}

export function initMcpDispatcher(): () => void {
  const api = window.kromaAPI;
  if (!api) return () => {};

  const unsubCalls = api.onMcpToolCall(async (req) => {
    const result = await directed(req.name, req.args || {}, () => executeMcpToolLocal(req.name, req.args));
    api.sendMcpToolResult({ callId: req.callId, result });
  });
  const unsubLogs = api.onMcpLog((entry) => useStudioStore.getState().appendMcpLog(entry));

  Promise.all([api.mcpStatus(), api.mcpListClients()])
    .then(([status, clients]) => {
      useStudioStore.getState().setMcpState({
        mcpRunning: status.running,
        mcpPort: status.port,
        mcpUrl: status.url,
        mcpToolCount: status.toolCount,
        mcpBridgePath: status.bridgePath,
        mcpClients: clients,
      });
    })
    .catch(() => {});

  return () => {
    unsubCalls();
    unsubLogs();
  };
}
