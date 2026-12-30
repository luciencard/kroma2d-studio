import type { McpToolCallResult } from '../../types/studio';
import { useStudioStore } from '../../store/useStudioStore';
import { getPaint, newPaint, touchPaint, useV6Store } from '../../store/useV6Store';
import { deserializeProject, exportVideo } from '../exportEngine';
import { cleanStrayPixels } from '../filters';
import { aiDepth, aiInterpolate, aiRemoveBackground, aiRun, aiStatus, aiUpscale, toImageData } from './ai';
import { COMP_PRESETS, connectNodes, makeCompNode } from './compositor';
import { composeSong, DawNote, encodeMidi, encodeWav24, makeTrack, noteId, songSeconds } from './daw';
import { renderSongAsync } from './dawClient';
import { FLUID_PRESETS, FluidEngine, FluidLook } from './fluid';
import { encodePng16, smartDownscale } from './imaging';
import { drawBubble, drawPanels, drawTone, layoutPanels, speedLines, tracePoly } from './manga';
import { BRUSHES } from './paint';
import { addImportedLut, finalSceneRenderer } from './sceneComp';
import { makePanel, storyDuration } from './storyboard';
import { fmtBytes, toBase64, vaultList, vaultText } from './vault';

const ok = (v: unknown): McpToolCallResult => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }] });
const need = (v: unknown, n: string) => { if (v === undefined || v === null || v === '') throw new Error(`Paramètre « ${n} » requis`); return v as any; };
const canvas = (im: ImageData) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d')!.putImageData(im, 0, 0); return c; };
const png = async (c: HTMLCanvasElement) => new Uint8Array(await (await new Promise<Blob>((r, no) => c.toBlob((b) => (b ? r(b) : no(new Error('PNG impossible'))), 'image/png'))).arrayBuffer());
const write = async (filePath: string, data: Uint8Array) => { const r = await window.kromaAPI!.writeFile({ filePath, data }); if (!r.ok) throw new Error(`Écriture impossible : ${filePath}`); return `${filePath} (${fmtBytes(data.length)})`; };

/** Renvoie null si l'outil n'appartient pas à la v3. */
export async function executeMcpV3(name: string, a: Record<string, any>): Promise<McpToolCallResult | null> {
  const s = useStudioStore.getState(), v = useV6Store.getState();
  switch (name) {
    case 'ai_status':
      if (typeof a.gpu === 'boolean') await aiRun('setGpu', { enabled: a.gpu });
      if (a.benchmark) await aiRun('benchmark', { id: a.benchmark });
      return ok(await aiStatus());
    case 'ai_process': {
      const all = a.source === 'animation' || a.action === 'interpolate', src = all ? s.getAllCompositeFrames() : [s.getCompositeFrame(s.activeFrameIndex)], t0 = performance.now(); let out: ImageData[], fps = s.fps, extra = '';
      if (a.action === 'remove_background') out = await aiRemoveBackground(src, { model: a.model || 'isnet', threshold: a.hardEdges ? 0.5 : 0 });
      else if (a.action === 'upscale') out = await aiUpscale(src, a.scale === 2 ? 2 : 4);
      else if (a.action === 'pixel_clean') { const r = src.map((i) => smartDownscale(i, { step: a.gridStep, colors: a.colors || 24 })); out = r.map((x) => cleanStrayPixels(toImageData(x.image))); extra = `, grille ${r[0].step.toFixed(1)} px`; }
      else if (a.action === 'depth_normal') { const d = await aiDepth(src[0], a.strength ?? 4, 0.15); out = [d.depthImage, d.normalImage]; if (a.outputPath) return ok(`Depth 16 bits : ${await write(a.outputPath, await encodePng16(d.depth, src[0].width, src[0].height))} ; normal map : ${await write(a.outputPath.replace(/(\.png)?$/i, '_normal.png'), await png(canvas(d.normalImage)))}`); extra = ' (image 1 = depth, image 2 = normal map)'; }
      else if (a.action === 'interpolate') { fps = a.targetFps || 24; out = await aiInterpolate(src, s.fps, fps, Boolean(a.loop)); }
      else throw new Error(`Action inconnue : ${a.action}`);
      const info = `${a.action} : ${out.length} image(s) ${out[0].width}×${out[0].height} en ${Math.round(performance.now() - t0)} ms${extra}`;
      if (a.outputPath && out.length === 1) return ok(`${info} → ${await write(a.outputPath, await png(canvas(out[0])))}`);
      s.openFramesInNewTab(`${s.projectName}_${a.action}`, out, fps, out.length > 1 ? 'animate' : 'draw'); return ok(`${info}, ouvert dans un nouvel onglet.`);
    }
    case 'manage_fluid': {
      if (a.look) { const p = FLUID_PRESETS[a.look as FluidLook]; if (!p) throw new Error(`Matière inconnue : ${a.look}`); const { name: _n, ...f } = structuredClone(p); v.setFluid(f); }
      if (a.settings) v.setFluid(a.settings);
      const f = useV6Store.getState().fluid; if (a.action !== 'bake') return ok(f);
      const w = Math.min(1920, a.width || 256), h = Math.min(1080, a.height || 256), n = Math.min(240, a.frames || 16), fps = a.fps || 12, fmt = a.format || 'sprite', c = document.createElement('canvas'); c.width = w; c.height = h;
      const e = new FluidEngine(c, 160); let out: ImageData[]; try { out = await e.bake(f, n, fps, a.warmupSec ?? 1); } finally { e.dispose(); }
      if (fmt === 'sprite') { s.openFramesInNewTab(`Fluide_${f.look}`, out, fps, 'animate'); return ok(`Fluide « ${f.look} » : ${n} images ${w}×${h} ouvertes dans un onglet.`); }
      const cs = out.map(canvas), r = await exportVideo((i) => { if (fmt !== 'mp4') return cs[i]; const k = document.createElement('canvas'); k.width = w; k.height = h; const x = k.getContext('2d')!; x.fillRect(0, 0, w, h); x.drawImage(cs[i], 0, 0); return k; }, n, w, h, fps, fmt, 'high', need(a.outputPath, 'outputPath'), undefined, { codec: fmt === 'mov' ? 'prores4444' : 'h264' });
      if (!r.ok) throw new Error(r.error); return ok(`Fluide exporté → ${r.outputPath}`);
    }
    case 'manage_music': {
      const song = v.song;
      if (a.action === 'get') return ok({ ...song, seconds: songSeconds(song), soundFont: v.soundFont });
      if (a.action === 'compose') { const n = composeSong(a.style || 'orchestral', { bars: a.bars, bpm: a.bpm, root: a.root, seed: a.seed }); v.setSong(n); return ok(`« ${n.name} » : ${n.tracks.length} pistes, ${n.bars} mesures, ${n.bpm} BPM.`); }
      if (a.action === 'set_song') { const n = need(a.song, 'song'); v.setSong({ ...song, ...n, tracks: (n.tracks || song.tracks).map((t: any) => makeTrack({ ...t, notes: (t.notes || []).map((q: DawNote) => ({ ...q, id: noteId() })) })) }); return ok('Morceau remplacé.'); }
      if (a.action === 'add_track') { v.setSong({ ...song, tracks: [...song.tracks, makeTrack({ ...(a.track || {}), notes: (a.notes || []).map((q: DawNote) => ({ ...q, vel: q.vel ?? 100, id: noteId() })) })] }); return ok(`Piste ${song.tracks.length} ajoutée.`); }
      if (a.action === 'set_notes') { const i = a.trackIndex ?? 0; if (!song.tracks[i]) throw new Error(`Piste ${i} absente`); v.setSong({ ...song, tracks: song.tracks.map((t, k) => (k === i ? { ...t, notes: need(a.notes, 'notes').map((q: DawNote) => ({ ...q, vel: q.vel ?? 100, id: noteId() })) } : t)) }); return ok(`${a.notes.length} notes posées.`); }
      if (a.action === 'export' && a.format === 'mid') return ok(await write(need(a.outputPath, 'outputPath'), encodeMidi(song)));
      const r = await renderSongAsync(song, v.soundFont), wav = encodeWav24(r.mix);
      if (a.action === 'add_to_film') { const d = r.mix.L.length / 48000; s.addAudioTrack({ name: `${song.name}.wav`, category: 'music', dataUrl: `data:audio/wav;base64,${toBase64(wav)}`, durationSec: d, startSec: 0, trimStartSec: 0, trimEndSec: d, volume: 0.9, fadeInSec: 0, fadeOutSec: 0.4, muted: false, waveformPeaks: Array.from({ length: 140 }, (_, i) => Math.abs(r.mix.L[Math.floor((i / 140) * r.mix.L.length)])) }); return ok('Musique ajoutée au film.'); }
      if (a.action !== 'export') throw new Error(`Action inconnue : ${a.action}`);
      const out = need(a.outputPath, 'outputPath') as string, fmt = a.format || 'wav';
      if (fmt === 'stems') { await window.kromaAPI!.writeMultipleFiles({ folderPath: out, files: r.stems.map((t, i) => ({ name: `${i + 1}_${t.name.replace(/[^\w-]+/g, '_')}.wav`, data: encodeWav24(t.audio) })) }); return ok(`${r.stems.length} stems WAV 24 bits / 48 kHz → ${out}`); }
      return ok(await write(out, fmt === 'wav' ? wav : new Uint8Array(await window.kromaAPI!.audioEncode({ wav, format: fmt }))));
    }
    case 'manage_compositor': {
      const g = v.compGraph;
      switch (a.action) {
        case 'get': return ok({ enabled: v.compEnabled, plate: Boolean(v.compPlate), depth: Boolean(v.compDepth), graph: g });
        case 'load_preset': { const p = COMP_PRESETS[a.preset]; if (!p) throw new Error(`Modèle inconnu : ${a.preset}`); v.setComp({ compGraph: p.build() }); return ok(`Modèle « ${p.name} » chargé.`); }
        case 'add_node': { const n = makeCompNode(need(a.kind, 'kind'), 60 + (g.nodes.length % 6) * 170, 130, a.params); v.setComp({ compGraph: { ...g, nodes: [...g.nodes, n] } }); return ok({ nodeId: n.id }); }
        case 'set_params': { if (!g.nodes.some((n) => n.id === a.nodeId)) throw new Error(`Nœud absent : ${a.nodeId}`); v.setComp({ compGraph: { ...g, nodes: g.nodes.map((n) => (n.id === a.nodeId ? { ...n, params: { ...n.params, ...a.params } } : n)) } }); return ok('Réglages appliqués.'); }
        case 'connect': v.setComp({ compGraph: connectNodes(g, need(a.from, 'from'), need(a.to, 'to'), a.port || 'in') }); return ok('Nœuds reliés.');
        case 'delete_node': v.setComp({ compGraph: { nodes: g.nodes.filter((n) => n.id !== a.nodeId), edges: g.edges.filter((e) => e.from !== a.nodeId && e.to !== a.nodeId) } }); return ok('Nœud supprimé.');
        case 'enable': v.setComp({ compEnabled: a.enabled !== false }); return ok(`Compositeur ${a.enabled !== false ? 'activé' : 'désactivé'} pour les rendus.`);
        case 'list_luts': return ok((await vaultList('studio-vault/luts')).filter((x) => x.path.endsWith('.cube')).map((x) => x.path));
        case 'apply_lut': {
          let id = need(a.lut, 'lut') as string;
          if (/^([a-z]:)?[\\/]/i.test(id)) { if (!/\.cube$/i.test(id)) throw new Error('Un fichier .cube est attendu'); const r = await window.kromaAPI!.readImageBase64(id); if (!r.ok) throw new Error(r.error); id = addImportedLut(id.split(/[\\/]/).pop()!.replace(/\.cube$/i, ''), new TextDecoder().decode(Uint8Array.from(atob(r.base64!), (c) => c.charCodeAt(0)))); } else await vaultText(id);
          let graph = g, n = g.nodes.find((x) => x.kind === 'lut');
          if (!n) { const outN = g.nodes.find((x) => x.kind === 'output')!, e = g.edges.find((x) => x.to === outN.id)!; n = makeCompNode('lut', outN.x - 170, outN.y + 60); graph = connectNodes({ ...g, nodes: [...g.nodes, n] }, e.from, n.id, 'in'); graph = connectNodes(graph, n.id, outN.id, 'in'); }
          v.setComp({ compEnabled: true, compGraph: { ...graph, nodes: graph.nodes.map((x) => (x.id === n!.id ? { ...x, params: { ...x.params, lut: id, mix: a.mix ?? 1 } } : x)) } }); return ok(`LUT « ${id} » appliquée aux rendus.`);
        }
      }
      throw new Error(`Action inconnue : ${a.action}`);
    }
    case 'manage_storyboard': {
      const sb = v.storyboard, i = a.index ?? sb.panels.length - 1, upd = (p: object) => { if (!sb.panels[i]) throw new Error(`Case ${i} absente`); v.setStoryboard({ panels: sb.panels.map((q, k) => (k === i ? { ...q, ...p } : q)) }); };
      const { storyboardPdf, drawAnimatic, storyAudio } = await import('../../components/v6/StoryboardWorkspace');
      switch (a.action) {
        case 'get': return ok({ ...sb, seconds: storyDuration(sb), panels: sb.panels.map((p, k) => ({ index: k, ...p, image: Boolean(p.image), voice: p.voice?.name || null })) });
        case 'set': v.setStoryboard({ ...(a.title ? { title: a.title } : {}), ...(a.author ? { author: a.author } : {}), ...(a.panels ? { panels: a.panels.map((p: any, k: number) => makePanel(k + 1, p)) } : {}) }); return ok('Storyboard mis à jour.');
        case 'add_panel': v.setStoryboard({ panels: [...sb.panels, makePanel(sb.panels.length + 1, a.panel)] }); return ok(`Case ${sb.panels.length} ajoutée.`);
        case 'update_panel': upd(a.panel || {}); return ok('Case modifiée.');
        case 'delete_panel': v.setStoryboard({ panels: sb.panels.filter((_, k) => k !== i) }); return ok('Case supprimée.');
        case 'capture_scene': { const r = await finalSceneRenderer(s.sceneProject); try { upd({ image: r.render(a.time ?? s.sceneTime).toDataURL('image/jpeg', 0.9) }); } finally { r.dispose(); } return ok('Scène placée dans la case.'); }
        case 'capture_frame': { const im = s.getCompositeFrame(s.activeFrameIndex), k = Math.max(1, Math.floor(720 / im.height)), c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; const x = c.getContext('2d')!; x.imageSmoothingEnabled = false; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(canvas(im), 0, 0, c.width, c.height); upd({ image: c.toDataURL('image/png') }); return ok('Image active placée dans la case.'); }
        case 'export_pdf': return ok(await write(need(a.outputPath, 'outputPath'), await storyboardPdf(sb)));
        case 'export_animatic': { const m = new Map<string, HTMLImageElement>(); for (const p of sb.panels) if (p.image) { const im = new Image(); im.src = p.image; await im.decode(); m.set(p.id, im); } const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const d = storyDuration(sb), r = await exportVideo((k) => { drawAnimatic(c, sb, m, k / sb.fps); return c; }, Math.max(1, Math.round(d * sb.fps)), 1280, 720, sb.fps, 'mp4', 'high', need(a.outputPath, 'outputPath'), undefined, { codec: 'h264', audioTracks: storyAudio(sb), durationSec: d }); if (!r.ok) throw new Error(r.error); return ok(`Animatic → ${r.outputPath}`); }
      }
      throw new Error(`Action inconnue : ${a.action}`);
    }
    case 'manage_paint': {
      const d = a.action === 'new_canvas' ? newPaint(Math.min(6000, a.width || 1600), Math.min(6000, a.height || 1200)) : getPaint(), color = a.color || '#111113'; let msg = 'Fait.';
      switch (a.action) {
        case 'get': return ok({ width: d.w, height: d.h, layers: d.layers.map((l) => l.name), brushes: BRUSHES.map((b) => b.id) });
        case 'new_canvas': msg = `Toile ${d.w}×${d.h}.`; break;
        case 'stroke': { const b = BRUSHES.find((x) => x.id === (a.brush || 'ink')); if (!b) throw new Error(`Pinceau inconnu : ${a.brush}`); const p = need(a.points, 'points').map((q: any) => ({ x: q.x, y: q.y, pressure: q.pressure ?? 0.6, tiltX: 0, tiltY: 0 })); d.begin(b, a.size || 18, color, p[0]); p.slice(1).forEach((q: any) => d.move(q)); d.end(); msg = `Trait de ${p.length} points.`; break; }
        case 'add_layer': d.addLayer(a.name || 'Calque'); break;
        case 'panels': d.edit((c) => drawPanels(c, d.w, d.h, layoutPanels(d.w, d.h, a.rows || [1, 2, 2], 24, 60), Math.max(3, d.w / 350))); break;
        case 'tone': d.edit((c) => drawTone(c, need(a.box, 'box'), { kind: a.kind || 'dots', pitch: 9, angle: 45, density: a.density ?? 0.3, gradient: 0, color })); break;
        case 'bubble': { const b = need(a.box, 'box'); d.edit((c) => drawBubble(c, { kind: a.kind || 'speech', ...b, tailX: b.x + b.w * 0.25, tailY: b.y + b.h * 1.35, text: a.text || '', fontSize: a.size || Math.round(b.h / 5), font: 'system-ui' })); break; }
        case 'speed_lines': d.edit((c) => { c.fillStyle = color; for (const l of speedLines(d.w, d.h, { mode: a.kind === 'parallel' ? 'parallel' : 'radial', cx: d.w / 2, cy: d.h / 2, inner: d.h * 0.28, count: 120, angle: 0 })) { tracePoly(c, l); c.fill(); } }); break;
        case 'export_png': { const c = document.createElement('canvas'); d.composite(c); return ok(await write(need(a.outputPath, 'outputPath'), await png(c))); }
        default: throw new Error(`Action inconnue : ${a.action}`);
      }
      touchPaint(); return ok(msg);
    }
    case 'browse_vault': {
      if (a.action === 'summary') { const r = await window.kromaAPI!.vaultSummary(); return ok({ ...r, totalReadable: fmtBytes(r.total) }); }
      if (a.action === 'credits') return ok(await window.kromaAPI!.vaultCredits());
      if (a.action === 'list') { const l = (await vaultList(need(a.folder, 'folder'))).filter((x) => !a.query || x.path.toLowerCase().includes(String(a.query).toLowerCase())); return ok({ count: l.length, items: l.slice(0, a.limit || 100) }); }
      const p = need(a.path, 'path') as string;
      if (a.action === 'read_doc') return ok(await vaultText(p));
      if (a.action === 'open_demo') { s.loadProjectData(await deserializeProject(await vaultText(p))); return ok(`Projet « ${useStudioStore.getState().projectName} » ouvert.`); }
      if (a.action === 'open_model') { v.setModel3d({ name: p.split('/').pop()!, vault: p }); s.setWorkspace('studio3d'); return ok('Modèle ouvert dans 3D → 2D.'); }
      throw new Error(`Action inconnue : ${a.action}`);
    }
  }
  return null;
}
