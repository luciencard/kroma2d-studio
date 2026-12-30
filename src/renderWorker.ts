/** Fenêtre cachée de la file de rendu : charge la photo du projet, calcule les images manquantes, puis s'arrête. */
import { useStudioStore } from './store/useStudioStore';
import './store/useV6Store';
import './store/useApexStore';
import './store/useOmegaStore';
import { buildSpriteSheet, canvasToUint8Array, deserializeProject } from './engine/exportEngine';
import { finalSceneRenderer } from './engine/v6/sceneComp';
import { LookRenderer } from './engine/filmLook';
import { PngPool } from './engine/v6/pngPool';
import { frameAt, RenderJob } from './engine/renderQueue';

export async function runRenderWorker(id: string) {
  const api = window.kromaAPI!, must = <T extends { ok: boolean; error?: string }>(r: T): T => { if (!r.ok) throw new Error(r.error); return r; };
  try {
    const { job, have, project } = must(await api.rqJob(id)) as unknown as { job: RenderJob; have: number[]; project: string }; const doc = await deserializeProject(project); useStudioStore.getState().loadProjectData(doc); await document.fonts.ready; const s = useStudioStore.getState(), done = new Set(have), { w, h } = job;
    if (job.kind === 'sheet') { const p = job.params, r = buildSpriteSheet(s.getAllCompositeFrames(), { layout: 'packed', scale: 1, padding: 1, prefix: 'frame', tags: s.tags, frameDurations: s.frames.map((f) => f.durationMs), frameIds: s.frames.map((f) => f.id), frameCollisions: s.frameCollisions, ...p } as Parameters<typeof buildSpriteSheet>[1]); must(await api.rqFile({ id, suffix: '.png', data: await canvasToUint8Array(r.canvas, 'image/png') })); must(await api.rqFile({ id, suffix: '.json', data: r.genericJson })); must(await api.rqFile({ id, suffix: '.phaser.json', data: r.phaser3Json })); must(await api.rqDone(id)); return; }
    let render: (i: number) => HTMLCanvasElement;
    if (job.kind === 'scene') { const f = await finalSceneRenderer(s.sceneProject, h / s.sceneProject.height); render = (i) => f.render(i / job.fps); }
    else { const frames = s.getAllCompositeFrames().map((im) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d')!.putImageData(im, 0, 0); return c; }), ms = s.frames.map((f) => f.durationMs || 1000 / job.fps); if (job.kind === 'look') { const L = new LookRenderer(); render = (i) => L.render(frames[frameAt(ms, i / job.fps)], job.params.look, i / job.fps, w, h); } else { const o = document.createElement('canvas'), x = o.getContext('2d')!; render = (i) => { x.imageSmoothingEnabled = w < s.width; x.clearRect(0, 0, w, h); x.drawImage(frames[frameAt(ms, i / job.fps)], 0, 0, w, h); return o; }; o.width = w; o.height = h; } }
    // MP4 n'a pas de transparence : le fond est posé ici plutôt que laissé au hasard de l'encodeur.
    const flat = document.createElement('canvas'), fx = flat.getContext('2d')!; flat.width = w; flat.height = h; const pool = await PngPool.create(2);
    for (let i = 0; i < job.total; i++) { if (done.has(i)) continue; const c = render(i); let out = c; if (job.fmt === 'mp4' || c.width !== w || c.height !== h) { fx.clearRect(0, 0, w, h); if (job.fmt === 'mp4') { fx.fillStyle = String(job.params.bg || '#000000'); fx.fillRect(0, 0, w, h); } fx.drawImage(c, 0, 0, w, h); out = flat; } await pool.push(out, async (png) => { must(await api.rqFrame({ id, i, png })); }); await new Promise((r) => setTimeout(r, 0)); }
    await pool.flush(); must(await api.rqDone(id));
  } catch (e: any) { await api.rqFail({ id, error: String(e?.message || e) }); }
}
