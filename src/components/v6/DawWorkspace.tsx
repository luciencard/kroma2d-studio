import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, FileMusic, Music2, Play, Plus, Redo2, Repeat, Square, Trash2, Undo2, Wand2 } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { useV6Store } from '../../store/useV6Store';
import { registerViewportCapture } from '../../store/useV5Store';
import { ChipWave, composeSong, DawNote, DawSong, DawTrack, encodeMidi, encodeWav24, EQ_BANDS, makeTrack, noteId, songSeconds, SongStyle, Stereo, TrackFx } from '../../engine/v6/daw';
import { audioCtx, IR_DIR, listPresets, previewNote, renderSongAsync, SongRender, SOUNDFONTS, toBuffer } from '../../engine/v6/dawClient';
import { pretty, toBase64, vaultList } from '../../engine/v6/vault';
import { saveBytesSmart } from '../../engine/exportEngine';
import { BlenderSlider, ProButton, ProIconButton, ProSection, ProSegmented, ProSelect, ProToggle } from '../ui/ProControls';
import { Header, Hint, Progress, TextField, useJob } from './shared';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], nm = (k: number) => `${NAMES[k % 12]}${Math.floor(k / 12) - 1}`, black = (k: number) => [1, 3, 6, 8, 10].includes(k % 12);
const LO = 24, HI = 108, KH = 13, KW = 46, RULER = 22, VEL = 46;
const WAVES: { value: ChipWave; label: string }[] = [{ value: 'pulse12', label: 'Pulse 12,5 %' }, { value: 'pulse25', label: 'Pulse 25 %' }, { value: 'pulse50', label: 'Carré' }, { value: 'triangle', label: 'Triangle' }, { value: 'saw', label: 'Dent de scie' }, { value: 'noise', label: 'Bruit' }];
const STYLES: { value: SongStyle; label: string }[] = [{ value: 'orchestral', label: 'Orchestral' }, { value: 'chiptune', label: 'Chiptune' }, { value: 'electro', label: 'Électro' }, { value: 'ambient', label: 'Ambiance' }];
const audible = (s: DawSong) => JSON.stringify({ ...s, name: '', tracks: s.tracks.map((t) => ({ ...t, name: '' })) });

export const DawWorkspace: React.FC = () => {
  const s = useStudioStore(), v = useV6Store(), song = v.song, { job, run } = useJob();
  const [tid, setTid] = useState(song.tracks[0]?.id || ''), [mode, setMode] = useState<'roll' | 'tracker'>('roll'), [snap, setSnap] = useState('0.25'), [zoom, setZoom] = useState(44), [loop, setLoop] = useState(true), [sync, setSync] = useState(false), [playing, setPlaying] = useState(false), [beat, setBeat] = useState(0), [sel, setSel] = useState<Set<string>>(new Set());
  const [presets, setPresets] = useState<{ name: string; bank: number; program: number }[]>([]), [irs, setIrs] = useState<string[]>([]), [cell, setCell] = useState<{ row: number; ch: number }>({ row: 0, ch: 0 }), [oct, setOct] = useState(4), [style, setStyle] = useState<SongStyle>('orchestral');
  const roll = useRef<HTMLCanvasElement>(null), scroll = useRef<HTMLDivElement>(null), cache = useRef<{ key: string; r: SongRender } | null>(null), node = useRef<AudioBufferSourceNode | null>(null), start = useRef(0), seek = useRef(0);
  const drag = useRef<{ kind: 'move' | 'size' | 'vel' | 'box'; x: number; y: number; orig: DawSong; ids: Set<string>; moved: boolean } | null>(null);
  const track = song.tracks.find((t) => t.id === tid) || song.tracks[0], beats = song.bars * song.beatsPerBar, fpb = (s.fps * 60) / song.bpm, step = snap === 'img' ? 1 / fpb : Number(snap), secs = songSeconds(song);
  const setSong = (n: DawSong, undo = true) => v.setSong(n, undo), patchT = (id: string, p: Partial<DawTrack>) => setSong({ ...song, tracks: song.tracks.map((t) => (t.id === id ? { ...t, ...p } : t)) }), setFx = (p: Partial<TrackFx>) => track && patchT(track.id, { fx: { ...track.fx, ...p } });
  const setNotes = (notes: DawNote[], undo = true) => track && setSong({ ...useV6Store.getState().song, tracks: useV6Store.getState().song.tracks.map((t) => (t.id === track.id ? { ...t, notes } : t)) }, undo);

  useEffect(() => { listPresets(v.soundFont).then((p) => setPresets(p.sort((a, b) => a.bank - b.bank || a.program - b.program))).catch((e) => s.addToast(`SoundFont : ${e.message}`, 'error')); }, [v.soundFont]);
  useEffect(() => { vaultList(IR_DIR).then((l) => setIrs(l.filter((x) => x.path.endsWith('.wav')).map((x) => x.path.split('/').pop()!.replace('.wav', '')))).catch(() => {}); const un = registerViewportCapture('daw', () => roll.current?.toDataURL('image/png') || null); return () => { un(); stop(); }; }, []);
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = (HI - 76) * KH; }, []);

  const render = async (p?: (x: number) => void) => { const key = v.soundFont + audible(song); if (cache.current?.key !== key) cache.current = { key, r: await renderSongAsync(song, v.soundFont, p) }; return cache.current.r; };
  const stop = () => { if (node.current) { node.current.onended = null; try { node.current.stop(); } catch { /* déjà arrêté */ } node.current = null; } setPlaying(false); };
  const play = () => run('Mixage', async (p) => {
    const r = await render(p); stop(); const c = audioCtx(), n = c.createBufferSource(); n.buffer = toBuffer(r.mix); n.connect(c.destination); n.loop = loop; n.loopEnd = secs; const at = seek.current >= secs - 0.02 ? 0 : seek.current;
    n.onended = () => stop(); n.start(0, at); node.current = n; start.current = c.currentTime - at; setPlaying(true);
  });
  useEffect(() => {
    if (!playing) return; let raf = 0;
    const tick = () => { let t = audioCtx().currentTime - start.current; t = loop ? t % secs : Math.min(t, secs); setBeat((t * song.bpm) / 60); if (sync) { const st = useStudioStore.getState(); st.setSceneTime(t % st.sceneProject.duration); if (st.frames.length > 1) { const i = Math.floor(t * st.fps) % st.frames.length; if (i !== st.activeFrameIndex) st.setActiveFrameIndex(i); } } raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [playing, loop, sync, secs, song.bpm]);
  const goTo = (b: number) => { const t = Math.max(0, Math.min(secs, (b * 60) / song.bpm)); seek.current = t; setBeat((t * song.bpm) / 60); if (playing) play(); };

  // ---- Piano roll ----
  const W = KW + beats * zoom + 20, H = RULER + (HI - LO + 1) * KH + VEL;
  useEffect(() => {
    if (mode !== 'roll') return; const c = roll.current; if (!c || !track) return; const d = window.devicePixelRatio || 1; if (c.width !== W * d || c.height !== H * d) { c.width = W * d; c.height = H * d; }
    const x = c.getContext('2d')!; x.setTransform(d, 0, 0, d, 0, 0); x.fillStyle = '#18181a'; x.fillRect(0, 0, W, H); x.font = '9px ui-monospace, monospace'; x.textBaseline = 'middle';
    for (let k = LO; k <= HI; k++) { const y = RULER + (HI - k) * KH; x.fillStyle = black(k) ? '#1b1b1e' : '#222225'; x.fillRect(KW, y, W, KH - 1); x.fillStyle = black(k) ? '#2e2e32' : '#c9c9cf'; x.fillRect(0, y, black(k) ? KW * 0.62 : KW - 2, KH - 1); if (k % 12 === 0) { x.fillStyle = '#18181a'; x.fillText(nm(k), KW - 22, y + KH / 2); } }
    for (let b = 0; b <= beats + 1e-6; b += Math.max(step, 6 / zoom)) { x.fillStyle = Math.abs(b % song.beatsPerBar) < 1e-4 ? '#52525b' : Math.abs(b % 1) < 1e-4 ? '#38383e' : '#28282c'; x.fillRect(KW + b * zoom, RULER, 1, H - RULER); }
    x.fillStyle = '#222225'; x.fillRect(0, 0, W, RULER); x.fillStyle = '#8b8b94'; for (let b = 0; b < beats; b += song.beatsPerBar) x.fillText(snap === 'img' ? `img ${Math.round(b * fpb) + 1}` : String(b / song.beatsPerBar + 1), KW + b * zoom + 4, RULER / 2);
    for (const t of song.tracks) { if (t === track) continue; x.fillStyle = 'rgba(161,161,170,.16)'; for (const n of t.notes) x.fillRect(KW + n.start * zoom, RULER + (HI - n.key) * KH + 2, Math.max(2, n.dur * zoom - 1), KH - 5); }
    const vy = H - VEL; x.fillStyle = '#1b1b1e'; x.fillRect(KW, vy, W, VEL); x.fillStyle = '#38383e'; x.fillRect(0, vy, W, 1);
    for (const n of track.notes) { const on = sel.has(n.id), a = 0.35 + (n.vel / 127) * 0.6; x.fillStyle = on ? '#ffffff' : `rgba(212,212,216,${a})`; x.fillRect(KW + n.start * zoom + 1, RULER + (HI - n.key) * KH + 1, Math.max(3, n.dur * zoom - 2), KH - 3); const h = (n.vel / 127) * (VEL - 6); x.fillStyle = on ? '#fff' : '#8b8b94'; x.fillRect(KW + n.start * zoom + 1, H - h, 4, h); }
    x.fillStyle = '#4ade80'; x.fillRect(KW + beat * zoom, 0, 1.5, H);
  });
  const hit = (px: number, py: number) => { const b = (px - KW) / zoom, k = HI - Math.floor((py - RULER) / KH); return { b, k, note: track?.notes.find((n) => n.key === k && b >= n.start && b < n.start + n.dur) }; };
  const xy = (e: React.PointerEvent) => { const r = roll.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const down = (e: React.PointerEvent) => {
    if (!track) return; const [x, y] = xy(e); e.currentTarget.setPointerCapture(e.pointerId); (e.currentTarget as HTMLElement).focus();
    if (y < RULER) { goTo((x - KW) / zoom); return; }
    if (y > H - VEL) { const n = [...track.notes].reverse().find((q) => Math.abs(KW + q.start * zoom + 3 - x) < 6); if (n) drag.current = { kind: 'vel', x, y, orig: song, ids: sel.has(n.id) ? sel : new Set([n.id]), moved: false }; return; }
    const { b, k, note } = hit(x, y); if (x < KW) { void previewNote(track, k, v.soundFont); return; } if (k < LO || k > HI) return;
    if (e.button === 2) { if (note) { setNotes(track.notes.filter((n) => n !== note)); } return; }
    if (e.shiftKey && !note) { drag.current = { kind: 'box', x, y, orig: song, ids: new Set(), moved: false }; return; }
    let ids = sel, target = note;
    if (!note) { target = { id: noteId(), start: Math.max(0, Math.min(beats - step, Math.floor(b / step) * step)), dur: Math.max(step, snap === 'img' ? step : 0.25), key: k, vel: 100 }; setNotes([...track.notes, target]); ids = new Set([target.id]); setSel(ids); void previewNote(track, k, v.soundFont); }
    else if (!sel.has(note.id)) { ids = e.ctrlKey ? new Set([...sel, note.id]) : new Set([note.id]); setSel(ids); }
    const edge = target!.start + target!.dur - b < 7 / zoom || !note; drag.current = { kind: edge ? 'size' : 'move', x, y, orig: useV6Store.getState().song, ids, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d || !track) return; const [x, y] = xy(e), dx = Math.round((x - d.x) / zoom / step) * step, dk = -Math.round((y - d.y) / KH), src = d.orig.tracks.find((t) => t.id === track.id)!;
    if (d.kind === 'box') { const a = hit(Math.min(x, d.x), Math.min(y, d.y)), b = hit(Math.max(x, d.x), Math.max(y, d.y)); setSel(new Set(track.notes.filter((n) => n.start < b.b && n.start + n.dur > a.b && n.key <= a.k && n.key >= b.k).map((n) => n.id))); return; }
    if (!dx && !dk && d.kind !== 'vel') return;
    if (!d.moved) { d.moved = true; useV6Store.setState((q) => ({ songUndo: [...q.songUndo, d.orig], songRedo: [] })); }
    setNotes(src.notes.map((n) => (!d.ids.has(n.id) ? n : d.kind === 'move' ? { ...n, start: Math.max(0, Math.min(beats - n.dur, n.start + dx)), key: Math.max(LO, Math.min(HI, n.key + dk)) } : d.kind === 'size' ? { ...n, dur: Math.max(step, Math.min(beats - n.start, n.dur + dx)) } : { ...n, vel: Math.max(1, Math.min(127, Math.round(((H - y) / (VEL - 6)) * 127))) })), false);
  };
  const key = (e: React.KeyboardEvent) => {
    if (!track) return; const c = e.ctrlKey || e.metaKey;
    if (e.key === 'Delete' || e.key === 'Backspace') { setNotes(track.notes.filter((n) => !sel.has(n.id))); setSel(new Set()); }
    else if (c && e.key === 'z') v.undoSong(); else if (c && e.key === 'y') v.redoSong(); else if (c && e.key === 'a') setSel(new Set(track.notes.map((n) => n.id)));
    else if (c && e.key === 'd') { const a = track.notes.filter((n) => sel.has(n.id)); if (!a.length) return; const len = Math.max(...a.map((n) => n.start + n.dur)) - Math.min(...a.map((n) => n.start)), q = Math.ceil(len / step) * step, copy = a.map((n) => ({ ...n, id: noteId(), start: n.start + q })).filter((n) => n.start < beats); setNotes([...track.notes, ...copy]); setSel(new Set(copy.map((n) => n.id))); }
    else if (e.key === ' ') { if (playing) stop(); else play(); } else return;
    e.preventDefault(); e.stopPropagation();
  };

  // ---- Tracker ----
  const ROW = 0.25, rows = Math.round(beats / ROW), KB: Record<string, number> = Object.fromEntries(['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM', 'KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU'].map((k, i) => [k, i]));
  const at = (t: DawTrack, r: number) => t.notes.find((n) => Math.abs(n.start - r * ROW) < ROW / 2);
  const tkey = (e: React.KeyboardEvent) => {
    const t = song.tracks[cell.ch]; if (!t) return; const go = (dr: number, dc = 0) => setCell({ row: Math.max(0, Math.min(rows - 1, cell.row + dr)), ch: Math.max(0, Math.min(song.tracks.length - 1, cell.ch + dc)) });
    const put = (notes: DawNote[]) => patchT(t.id, { notes }), cur = at(t, cell.row), rest = t.notes.filter((n) => n !== cur);
    if (e.key === 'ArrowDown') go(1); else if (e.key === 'ArrowUp') go(-1); else if (e.key === 'ArrowLeft') go(0, -1); else if (e.key === 'ArrowRight') go(0, 1); else if (e.key === 'PageDown') go(16); else if (e.key === 'PageUp') go(-16);
    else if (e.key === 'Delete' || e.key === 'Backspace') { put(rest); go(1); } else if (e.key === ' ') { if (playing) stop(); else play(); } else if (e.key === '+') setOct(Math.min(8, oct + 1)); else if (e.key === '-') setOct(Math.max(1, oct - 1));
    else if (e.key === 'Enter') { const st = cell.row * ROW; put(t.notes.map((n) => (n.start < st && n.start + n.dur > st ? { ...n, dur: st - n.start } : n))); go(1); }
    else if ((e.ctrlKey || e.metaKey) && e.key === 'z') v.undoSong(); else if ((e.ctrlKey || e.metaKey) && e.key === 'y') v.redoSong();
    else if (KB[e.code] !== undefined && !e.ctrlKey) { const k = Math.min(HI, (oct + 1) * 12 + KB[e.code]), st = cell.row * ROW, nx = t.notes.filter((n) => n.start > st).sort((a, b) => a.start - b.start)[0]; put([...rest.map((n) => (n.start < st && n.start + n.dur > st ? { ...n, dur: st - n.start } : n)), { id: noteId(), start: st, dur: Math.min(1, (nx?.start ?? beats) - st), key: k, vel: 100 }]); void previewNote(t, k, v.soundFont); go(1); } else return;
    e.preventDefault(); e.stopPropagation();
  };
  const rowNow = Math.floor(beat / ROW), top = Math.max(0, Math.min(rows - 40, (playing ? rowNow : cell.row) - 14));

  const trimmed = (a: Stereo) => { const n = Math.round((secs + 2) * 48000); return a.L.length > n ? { L: a.L.slice(0, n), R: a.R.slice(0, n) } : a; };
  const name = song.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'musique';
  const exportAs = (fmt: 'wav' | 'ogg' | 'mp3' | 'flac' | 'mid' | 'stems') => run(fmt === 'stems' ? 'Export des stems' : `Export ${fmt.toUpperCase()}`, async (p) => {
    if (fmt === 'mid') { const r = await saveBytesSmart(encodeMidi(song), `${name}.mid`, [{ name: 'MIDI', extensions: ['mid'] }], 'audio/midi'); if (r.saved) s.addToast('MIDI enregistré', 'success', r.filePath); return; }
    const r = await render(p);
    if (fmt === 'stems') { const d = await window.kromaAPI!.selectFolder({ title: 'Dossier des stems WAV 24 bits' }); if (d.canceled) return; await window.kromaAPI!.writeMultipleFiles({ folderPath: d.folderPath!, files: [...r.stems.map((t, i) => ({ name: `${name}_${String(i + 1).padStart(2, '0')}_${t.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}.wav`, data: encodeWav24(trimmed(t.audio)) })), { name: `${name}_mix.wav`, data: encodeWav24(trimmed(r.mix)) }] }); s.addToast(`${r.stems.length} stems + mix en WAV 24 bits / 48 kHz`, 'success', d.folderPath); return; }
    const wav = encodeWav24(trimmed(r.mix)); let data = wav; if (fmt !== 'wav') { const o = await window.kromaAPI!.audioEncode({ wav, format: fmt }); data = new Uint8Array(o); }
    const f = await saveBytesSmart(data, `${name}.${fmt}`, [{ name: fmt.toUpperCase(), extensions: [fmt] }], `audio/${fmt}`); if (f.saved) s.addToast(`${fmt.toUpperCase()} enregistré`, 'success', f.filePath);
  });
  const toScene = () => run('Envoi au film', async (p) => {
    const r = await render(p), a = trimmed(r.mix), peaks = Array.from({ length: 140 }, (_, i) => { let m = 0; const q = a.L.length / 140; for (let k = Math.floor(i * q); k < (i + 1) * q; k += 16) m = Math.max(m, Math.abs(a.L[k])); return m; }), old = (s.sceneProject.audioTracks || []).filter((t) => t.name === `${name}.wav`); old.forEach((t) => s.deleteAudioTrack(t.id));
    s.addAudioTrack({ name: `${name}.wav`, category: 'music', dataUrl: `data:audio/wav;base64,${toBase64(encodeWav24(a))}`, durationSec: a.L.length / 48000, startSec: 0, trimStartSec: 0, trimEndSec: a.L.length / 48000, volume: 0.9, fadeInSec: 0, fadeOutSec: 0.4, muted: false, waveformPeaks: peaks }); s.addToast('Musique ajoutée à la timeline : elle sera mixée dans le MP4 / ProRes', 'success');
  });
  const opts = useMemo(() => presets.map((p) => ({ value: `${p.bank}:${p.program}`, label: `${p.bank === 128 ? 'Batterie' : p.program + 1} ${p.name}` })), [presets]);

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      <Header icon={<Music2 size={13} />} title="Studio musical">
        <ProButton compact variant="primary" disabled={Boolean(job)} onClick={() => (playing ? stop() : play())}>{playing ? <Square size={10} /> : <Play size={10} />} {playing ? 'Stop' : 'Lecture'}</ProButton>
        <ProIconButton active={loop} title="Boucle" onClick={() => setLoop(!loop)}><Repeat size={12} /></ProIconButton>
        <ProIconButton title="Annuler" onClick={v.undoSong}><Undo2 size={12} /></ProIconButton><ProIconButton title="Rétablir" onClick={v.redoSong}><Redo2 size={12} /></ProIconButton>
        <div className="w-24"><BlenderSlider compact label="BPM" value={song.bpm} min={40} max={240} onChange={(bpm) => setSong({ ...song, bpm })} /></div>
        <div className="w-24"><BlenderSlider compact label="Mesures" value={song.bars} min={1} max={64} onChange={(bars) => setSong({ ...song, bars })} /></div>
        <ProSegmented compact value={mode} options={[{ value: 'roll', label: 'Piano Roll' }, { value: 'tracker', label: 'Tracker' }]} onChange={setMode} />
        <ProSelect compact className="w-28" value={snap} options={[{ value: '1', label: 'Grille : noire' }, { value: '0.5', label: 'Grille : croche' }, { value: '0.25', label: 'Grille : 1/16' }, { value: '0.125', label: 'Grille : 1/32' }, { value: String(1 / 3), label: 'Grille : triolet' }, { value: 'img', label: `Images (${s.fps} FPS)` }]} onChange={setSnap} />
        <ProToggle compact checked={sync} onChange={setSync} label="Animer en rythme" />
        <ProSelect compact className="w-24" value="" placeholder="Exporter…" options={[{ value: 'wav', label: 'WAV 24 bits' }, { value: 'stems', label: 'Stems WAV' }, { value: 'ogg', label: 'OGG' }, { value: 'mp3', label: 'MP3' }, { value: 'flac', label: 'FLAC' }, { value: 'mid', label: 'MIDI' }]} onChange={(x) => exportAs(x as any)} />
        <ProButton compact onClick={toScene}><FileMusic size={11} /> Vers le film</ProButton>
      </Header>
      {job && <div className="px-3 py-1 bg-[#1e1e21] border-b border-[#333338]"><Progress value={job.p} label={job.label} /></div>}
      <div className="flex flex-1 min-h-0">
        <aside className="w-[236px] bg-[#1e1e21] border-r border-[#333338] overflow-y-auto shrink-0">
          <div className="p-2 space-y-1.5 border-b border-[#333338]">
            <TextField value={song.name} onChange={(n) => setSong({ ...song, name: n })} />
            <ProSelect value={v.soundFont} options={SOUNDFONTS.map((f) => ({ value: f.id, label: f.name }))} onChange={v.setSoundFont} />
            <div className="flex gap-1"><ProSelect compact className="flex-1" value={style} options={STYLES} onChange={setStyle} /><ProButton compact title="Composer un nouveau morceau (annulable)" onClick={() => { const n = composeSong(style, { bars: song.bars, seed: Date.now() % 1e6 }); setSong(n); setTid(n.tracks[0].id); setSel(new Set()); }}><Wand2 size={11} /> Composer</ProButton></div>
          </div>
          {song.tracks.map((t, i) => (
            <div key={t.id} onClick={() => { setTid(t.id); setSel(new Set()); }} className={`px-2 py-1.5 border-b border-[#2a2a2e] cursor-pointer space-y-1 ${t === track ? 'bg-[#2e2e32]' : 'hover:bg-[#242427]'}`}>
              <div className="flex items-center gap-1"><span className="text-[11px] text-[#e4e4e7] truncate flex-1">{i + 1}. {t.name}</span>
                {([['M', 'muted'], ['S', 'solo']] as const).map(([l, k]) => <button key={k} type="button" title={k === 'muted' ? 'Muet' : 'Solo'} onClick={(e) => { e.stopPropagation(); patchT(t.id, { [k]: !t[k] }); }} className={`w-[17px] h-[17px] rounded-[2px] text-[9px] font-bold cursor-pointer ${t[k] ? 'bg-[#e4e4e7] text-[#18181a]' : 'bg-[#18181a] text-[#8b8b94]'}`}>{l}</button>)}
                <ProIconButton size="sm" title="Dupliquer" onClick={(e) => { e.stopPropagation(); setSong({ ...song, tracks: [...song.tracks, makeTrack({ ...t, id: `t${noteId()}`, name: `${t.name} 2` })] }); }}><Copy size={10} /></ProIconButton>
                <ProIconButton size="sm" title="Supprimer" onClick={(e) => { e.stopPropagation(); setSong({ ...song, tracks: song.tracks.filter((q) => q !== t) }); }}><Trash2 size={10} /></ProIconButton></div>
              <BlenderSlider compact label="Vol." value={t.volume} min={0} max={1.5} step={0.01} onChange={(volume) => patchT(t.id, { volume })} />
            </div>))}
          <div className="p-2"><ProButton compact className="w-full" onClick={() => { const t = makeTrack({ name: `Piste ${song.tracks.length + 1}` }); setSong({ ...song, tracks: [...song.tracks, t] }); setTid(t.id); }}><Plus size={11} /> Ajouter une piste</ProButton></div>
        </aside>
        <div className="flex-1 min-w-0 flex flex-col">
          {mode === 'roll' ? <>
            <div ref={scroll} className="flex-1 min-h-0 overflow-auto bg-[#141416]"><canvas ref={roll} tabIndex={0} style={{ width: W, height: H }} className="outline-none block touch-none" onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onKeyDown={key} onContextMenu={(e) => e.preventDefault()} /></div>
            <div className="h-[26px] px-2 bg-[#222225] border-t border-[#333338] flex items-center gap-3 shrink-0"><div className="w-32"><BlenderSlider compact label="Zoom" value={zoom} min={12} max={160} onChange={setZoom} /></div><Hint>Clic : ajouter. Bord droit : durée. Clic droit : effacer. Maj + glisser : sélection. Ctrl+D : dupliquer.</Hint></div>
          </> : <>
            <div tabIndex={0} onKeyDown={tkey} onWheel={(e) => setCell({ ...cell, row: Math.max(0, Math.min(rows - 1, cell.row + Math.sign(e.deltaY) * 4)) })} className="flex-1 min-h-0 overflow-hidden outline-none font-mono text-[11px] bg-[#141416]">
              <div className="flex h-[22px] bg-[#222225] text-[10px] text-[#a1a1aa]"><span className="w-10 px-1.5 leading-[22px]">Rang</span>{song.tracks.map((t) => <span key={t.id} className="w-[96px] px-1.5 leading-[22px] truncate border-l border-[#333338]">{t.name}</span>)}</div>
              {Array.from({ length: Math.min(40, rows) }, (_, i) => top + i).map((r) => <div key={r} className={`flex h-[17px] ${playing && r === rowNow ? 'bg-[#3a3a40]' : r % (song.beatsPerBar * 4) === 0 ? 'bg-[#26262a]' : r % 4 === 0 ? 'bg-[#1e1e21]' : ''}`}><span className="w-10 px-1.5 text-[#71717a]">{r.toString(16).toUpperCase().padStart(2, '0')}</span>
                {song.tracks.map((t, ch) => { const n = at(t, r), on = cell.row === r && cell.ch === ch; return <span key={t.id} onPointerDown={() => { setCell({ row: r, ch }); setTid(t.id); }} className={`w-[96px] px-1.5 border-l border-[#26262a] cursor-pointer ${on ? 'bg-[#e4e4e7] text-[#18181a]' : n ? 'text-[#e4e4e7]' : 'text-[#46464e]'}`}>{n ? `${nm(n.key).padEnd(3, '-')} ${n.vel.toString(16).toUpperCase().padStart(2, '0')}` : '--- --'}</span>; })}</div>)}
            </div>
            <div className="h-[26px] px-2 bg-[#222225] border-t border-[#333338] flex items-center gap-3 shrink-0"><div className="w-32"><BlenderSlider compact label="Octave" value={oct} min={1} max={8} onChange={setOct} /></div><Hint>Deux rangées du clavier = deux octaves. Entrée : couper la note. Suppr : effacer. Espace : lecture.</Hint></div>
          </>}
        </div>
        {track && <aside className="w-[250px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          <ProSection title="Instrument">
            <TextField value={track.name} onChange={(n) => patchT(track.id, { name: n })} />
            <ProSegmented className="w-full" value={track.engine} options={[{ value: 'sf2', label: 'SoundFont' }, { value: 'chip', label: 'Chiptune' }]} onChange={(engine) => patchT(track.id, { engine })} />
            {track.engine === 'sf2' ? <ProSelect value={`${track.bank}:${track.program}`} options={opts} placeholder="Chargement…" onChange={(x) => { const [bank, program] = x.split(':').map(Number); patchT(track.id, { bank, program }); void previewNote({ ...track, bank, program }, bank === 128 ? 38 : 60, v.soundFont); }} /> : <ProSelect value={track.wave} options={WAVES} onChange={(wave) => patchT(track.id, { wave })} />}
            <BlenderSlider label="Panoramique" value={track.pan} min={-1} max={1} step={0.01} onChange={(pan) => patchT(track.id, { pan })} />
          </ProSection>
          <ProSection title="Égaliseur 5 bandes">{EQ_BANDS.map((f, i) => <BlenderSlider compact key={f} label={f < 1000 ? `${f} Hz` : `${f / 1000} kHz`} unit=" dB" value={track.fx.eq[i]} min={-18} max={18} step={0.5} onChange={(x) => { const eq = [...track.fx.eq] as TrackFx['eq']; eq[i] = x; setFx({ eq }); }} />)}</ProSection>
          <ProSection title="Compresseur"><BlenderSlider compact label="Seuil" unit=" dB" value={track.fx.compThreshold} min={-48} max={0} step={0.5} onChange={(compThreshold) => setFx({ compThreshold })} /><BlenderSlider compact label="Ratio" unit=":1" value={track.fx.compRatio} min={1} max={20} step={0.5} onChange={(compRatio) => setFx({ compRatio })} /></ProSection>
          <ProSection title="Distorsion et bitcrusher"><BlenderSlider compact label="Distorsion" value={track.fx.drive} min={0} max={1} step={0.01} onChange={(drive) => setFx({ drive })} /><BlenderSlider compact label="Résolution" unit=" bits" value={track.fx.bits} min={2} max={16} onChange={(bits) => setFx({ bits })} /></ProSection>
          <ProSection title="Delay"><BlenderSlider compact label="Temps" unit=" noire" value={track.fx.delayBeats} min={0.125} max={2} step={0.125} onChange={(delayBeats) => setFx({ delayBeats })} /><BlenderSlider compact label="Mélange" value={track.fx.delayMix} min={0} max={1} step={0.01} onChange={(delayMix) => setFx({ delayMix })} /></ProSection>
          <ProSection title="Réverbe à convolution"><ProSelect value={song.reverbIr} placeholder="Aucune" options={[{ value: '', label: 'Aucune' }, ...irs.map((i) => ({ value: i, label: pretty(i) }))]} onChange={(reverbIr) => setSong({ ...song, reverbIr })} /><BlenderSlider compact label="Envoi" value={track.fx.reverbMix} min={0} max={1} step={0.01} onChange={(reverbMix) => setFx({ reverbMix })} /></ProSection>
          <div className="p-2.5"><Hint>1 temps = {fpb.toFixed(2)} images à {s.fps} FPS.</Hint><ProButton compact className="w-full mt-1.5" onClick={() => setSong({ ...song, bpm: Math.max(40, Math.min(240, (s.fps * 60) / Math.max(1, Math.round(fpb)))) })}>Caler le BPM sur les images</ProButton></div>
        </aside>}
      </div>
    </div>
  );
};
