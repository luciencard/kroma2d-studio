import React, { useEffect, useRef, useState } from 'react';
import { Camera, Circle, Film, Layers, Square, Upload, Video } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { registerViewportCapture } from '../store/useV5Store';
import { analyzeOpticalMocapFrame, extractRotoscopeSilhouette, simplifyMocapToKeyframes } from '../engine/mocap';
import { resizeImageData } from '../engine/pixelOps';
import { evaluateRigAtTime } from '../engine/rigEngine';
import { aiMocap, aiRemoveBackground, FaceResult, JOINT_LABELS, JointId, jointAngles, POSE_BONES, PoseResult, toImageData } from '../engine/v6/ai';
import { MocapPoseFrame } from '../types/v5';
import { Bone2D } from '../types/studio';
import { BlenderSlider, ProButton, ProSection, ProSegmented, ProSelect, ProToggle } from './ui/ProControls';

const JOINTS = Object.keys(JOINT_LABELS) as JointId[];
const GUESS: [RegExp, JointId][] = [
  [/(avant|fore|lower).*(g|l|left|gauche)\b|(avant|fore).*(gauche|left)/i, 'foreL'], [/(avant|fore|lower ?arm)/i, 'foreR'], [/(tibia|shin|mollet|calf).*(gauche|left|\bg\b|\bl\b)/i, 'shinL'], [/(tibia|shin|mollet|calf)/i, 'shinR'],
  [/(bras|arm).*(gauche|left|\bg\b|\bl\b)/i, 'armL'], [/(bras|arm)/i, 'armR'], [/(jambe|cuisse|thigh|leg).*(gauche|left|\bg\b|\bl\b)/i, 'thighL'], [/(jambe|cuisse|thigh|leg)/i, 'thighR'], [/(t[eê]te|head|cou|neck)/i, 'head'], [/(buste|torse|torso|spine|colonne|corps|body|root)/i, 'torso'],
];
export const guessJoint = (b: Bone2D): JointId | '' => GUESS.find(([r]) => r.test(b.name))?.[1] || '';

/** Convertit les angles absolus mesurés en angles locaux de la hiérarchie du rig. */
export function rigAnglesFromJoints(bones: Bone2D[], map: Record<string, JointId | ''>, joints: Partial<Record<JointId, number>>): Record<string, number> {
  const world: Record<string, number> = {}, local: Record<string, number> = {}, wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
  const visit = (b: Bone2D) => {
    const parent = b.parentId ? world[b.parentId] ?? 0 : 0, j = map[b.id] ? joints[map[b.id] as JointId] : undefined;
    const l = j === undefined ? b.angle : Math.max(b.minAngle, Math.min(b.maxAngle, wrap(j - parent)));
    if (j !== undefined) local[b.id] = Math.round(l * 10) / 10;
    world[b.id] = parent + l; bones.filter((c) => c.parentId === b.id).forEach(visit);
  };
  bones.filter((b) => !b.parentId).forEach(visit);
  return local;
}
const EMPTY: MocapPoseFrame = { time: 0, headX: 0, headY: 0, headTiltDeg: 0, leftArmDeg: 25, rightArmDeg: -25, mouthOpen: 0, eyeBlink: 0 };

function aiPose(p: PoseResult, f: FaceResult, aspect: number, time: number, prev: MocapPoseFrame | null, smoothing: number): MocapPoseFrame {
  const k = prev ? 1 - smoothing : 1, mix = (a: number, b: number) => a + (b - a) * k, turn = (a: number, b: number) => a + ((((b - a + 540) % 360) + 360) % 360 - 180) * k;
  const j = p.found && p.landmarks ? jointAngles(p.landmarks, aspect) : {}, joints: MocapPoseFrame['joints'] = { ...prev?.joints };
  for (const id of JOINTS) if (j[id] !== undefined) joints[id] = prev?.joints?.[id] !== undefined ? turn(prev.joints[id]!, j[id]!) : j[id];
  const b = f.blendshapes || {}, q = prev || EMPTY, nose = p.landmarks?.[0], r = (v: number, d = 2) => Number(v.toFixed(d));
  return { time: r(time, 3), headX: r(nose ? mix(q.headX, nose[0] - 0.5) : q.headX, 3), headY: r(nose ? mix(q.headY, nose[1] - 0.5) : q.headY, 3), headTiltDeg: r(f.found ? mix(q.headTiltDeg, f.rollDeg!) : joints.head !== undefined ? joints.head + 90 : q.headTiltDeg, 1), leftArmDeg: r(joints.armL ?? q.leftArmDeg, 1), rightArmDeg: r(joints.armR ?? q.rightArmDeg, 1), mouthOpen: r(f.found ? mix(q.mouthOpen, Math.min(1, (b.jawOpen || 0) * 1.6)) : q.mouthOpen), eyeBlink: r(f.found ? mix(q.eyeBlink, ((b.eyeBlinkLeft || 0) + (b.eyeBlinkRight || 0)) / 2) : q.eyeBlink), joints, blendshapes: f.blendshapes };
}
function drawOverlay(c: HTMLCanvasElement, w: number, h: number, p: PoseResult | null, f: FaceResult | null) {
  c.width = w; c.height = h; const x = c.getContext('2d')!; x.clearRect(0, 0, w, h);
  if (p?.landmarks) { const l = p.landmarks; x.lineWidth = Math.max(2, w / 240); x.strokeStyle = '#e4e4e7'; for (const [a, b] of POSE_BONES) if (Math.min(l[a][3], l[b][3]) > 0.35) { x.beginPath(); x.moveTo(l[a][0] * w, l[a][1] * h); x.lineTo(l[b][0] * w, l[b][1] * h); x.stroke(); } x.fillStyle = '#4ade80'; for (const q of l) if (q[3] > 0.35) { x.beginPath(); x.arc(q[0] * w, q[1] * h, Math.max(2.5, w / 200), 0, 7); x.fill(); } }
  if (f?.landmarks) { x.fillStyle = 'rgba(228,228,231,.75)'; const s = Math.max(1, w / 640); for (const q of f.landmarks) x.fillRect(q[0] * w, q[1] * h, s, s); }
}

export const MocapWorkspace: React.FC = () => {
  const s = useStudioStore();
  const videoRef = useRef<HTMLVideoElement>(null), workCanvasRef = useRef<HTMLCanvasElement>(null), rotoCanvasRef = useRef<HTMLCanvasElement>(null), overlayRef = useRef<HTMLCanvasElement>(null);
  const prevFrameRef = useRef<ImageData | null>(null), poseRef = useRef<MocapPoseFrame | null>(null), recordedRef = useRef<MocapPoseFrame[]>([]), streamRef = useRef<MediaStream | null>(null), mapRef = useRef<Record<string, JointId | ''>>({});
  const [sourceActive, setSourceActive] = useState<'none' | 'webcam' | 'video'>('none'), [recording, setRecording] = useState(false), [driveRigLive, setDriveRigLive] = useState(true), [showRotoOverlay, setShowRotoOverlay] = useState(false);
  const [engine, setEngine] = useState<'ai' | 'optical'>(window.kromaAPI ? 'ai' : 'optical'), [face, setFace] = useState(true), [smoothing, setSmoothing] = useState(0.45), [rotoThreshold, setRotoThreshold] = useState(48);
  const [livePose, setLivePose] = useState<MocapPoseFrame>(EMPTY), [stats, setStats] = useState({ ms: 0, body: false, face: false }), [busy, setBusy] = useState(''), [map, setMap] = useState<Record<string, JointId | ''>>({});
  mapRef.current = Object.fromEntries(s.rig.bones.map((b) => [b.id, map[b.id] ?? guessJoint(b)]));

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null;
    if (videoRef.current) { videoRef.current.pause(); videoRef.current.srcObject = null; }
    setSourceActive('none'); setRecording(false);
  };
  useEffect(() => { const un = registerViewportCapture('mocap', () => overlayRef.current?.toDataURL('image/png') || null); return () => { un(); stopCamera(); }; }, []);

  const startWebcam = async () => {
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      setSourceActive('webcam'); s.addToast('Webcam active : rien ne quitte votre ordinateur', 'success');
    } catch (err: any) { s.addToast(`Webcam indisponible : ${err.message || err}`, 'warning'); }
  };
  const handleImportVideo = async () => {
    stopCamera(); let url = '';
    if (window.kromaAPI) { const r = await window.kromaAPI.openVideo(); if (r.canceled || !r.base64) return; url = `data:${r.mimeType || 'video/mp4'};base64,${r.base64}`; }
    else { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'video/*'; const f = await new Promise<File | null>((r) => { inp.onchange = () => r(inp.files?.[0] || null); inp.click(); }); if (!f) return; url = URL.createObjectURL(f); }
    if (videoRef.current) { videoRef.current.src = url; videoRef.current.loop = true; await videoRef.current.play().catch(() => {}); setSourceActive('video'); s.addToast('Vidéo chargée', 'success'); }
  };
  const drive = (p: MocapPoseFrame) => {
    const st = useStudioStore.getState();
    if (p.joints) { const a = rigAnglesFromJoints(st.rig.bones, mapRef.current, p.joints); if (Object.keys(a).length) st.updateRig({ bones: st.rig.bones.map((b) => (a[b.id] !== undefined ? { ...b, angle: a[b.id] } : b)) }); return; }
    const [b0, b1, b2] = st.rig.bones;
    if (b0) st.updateBone(b0.id, { angle: Math.round(-90 + p.headTiltDeg) }); if (b1) st.updateBone(b1.id, { angle: Math.round(p.leftArmDeg) }); if (b2) st.updateBone(b2.id, { angle: Math.round(p.rightArmDeg) });
  };

  useEffect(() => {
    if (sourceActive === 'none') return;
    let raf = 0, alive = true, first = true; const t0 = performance.now();
    const tick = async () => {
      const vid = videoRef.current, wc = workCanvasRef.current, rc = rotoCanvasRef.current;
      if (vid && wc && vid.readyState >= 2) {
        const k = (engine === 'ai' ? 640 : 160) / Math.max(vid.videoWidth, vid.videoHeight); wc.width = Math.max(2, Math.round(vid.videoWidth * k)); wc.height = Math.max(2, Math.round(vid.videoHeight * k));
        const ctx = wc.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(vid, 0, 0, wc.width, wc.height);
        const frame = ctx.getImageData(0, 0, wc.width, wc.height), t = (performance.now() - t0) / 1000; let pose: MocapPoseFrame;
        try {
          if (engine === 'ai') {
            const r = await aiMocap(frame, { reset: first, face }); first = false; if (!alive) return;
            pose = aiPose(r.pose, r.face, frame.width / frame.height, t, poseRef.current, smoothing);
            setStats({ ms: Math.round(r.ms), body: r.pose.found, face: r.face.found }); if (overlayRef.current) drawOverlay(overlayRef.current, frame.width, frame.height, r.pose, r.face);
          } else { pose = analyzeOpticalMocapFrame(frame, prevFrameRef.current, t, poseRef.current, smoothing); if (overlayRef.current) drawOverlay(overlayRef.current, 2, 2, null, null); }
          prevFrameRef.current = frame; poseRef.current = pose; setLivePose(pose);
          if (recording) recordedRef.current.push(pose); if (driveRigLive) drive(pose);
        } catch (e: any) { s.addToast(`Mocap IA : ${e.message}. Passage au suivi optique.`, 'error'); setEngine('optical'); return; }
        if (rc && showRotoOverlay) { const sil = extractRotoscopeSilhouette(frame, rotoThreshold); rc.width = sil.width; rc.height = sil.height; rc.getContext('2d')!.putImageData(sil, 0, 0); }
      }
      if (alive) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [sourceActive, recording, driveRigLive, showRotoOverlay, smoothing, rotoThreshold, engine, face]);

  const toRig = (samples: MocapPoseFrame[]) => {
    if (samples.length < 2) { s.addToast('Capture trop courte', 'warning'); return; }
    const t0 = samples[0].time, norm = samples.map((p) => ({ ...p, time: Number((p.time - t0).toFixed(3)) })), st = useStudioStore.getState(), bones = st.rig.bones; let kfs;
    if (norm.some((p) => p.joints)) {
      const mapped = bones.filter((b) => mapRef.current[b.id]);
      if (!mapped.length) { s.addToast('Associez au moins un os à une partie du corps', 'warning'); return; }
      // Continuité : jamais de saut de 360° entre deux images.
      const last: Record<string, number> = {}, rows = norm.map((p) => { const a = rigAnglesFromJoints(bones, mapRef.current, p.joints || {}); for (const k in a) { if (last[k] !== undefined) a[k] = last[k] + ((((a[k] - last[k] + 540) % 360) + 360) % 360 - 180); last[k] = a[k]; } return a; });
      kfs = mapped.flatMap((b) => simplifyMocapToKeyframes(norm.map((p, i) => ({ ...p, headTiltDeg: rows[i][b.id] ?? b.angle })), b.id, 'headTiltDeg', 2.5));
    } else kfs = [...(bones[0] ? simplifyMocapToKeyframes(norm, bones[0].id, 'headTiltDeg', 3.5) : []), ...(bones[1] ? simplifyMocapToKeyframes(norm, bones[1].id, 'leftArmDeg', 4.5) : [])];
    const ids = new Set(kfs.map((k) => k.boneId));
    st.updateRig({ keyframes: [...st.rig.keyframes.filter((k) => !ids.has(k.boneId)), ...kfs], duration: norm[norm.length - 1].time });
    s.addToast(`${kfs.length} keyframes Bézier posées sur ${ids.size} os`, 'success');
  };
  const toggleRec = () => { if (!recording) { recordedRef.current = []; setRecording(true); } else { setRecording(false); toRig(recordedRef.current); } };

  /** Analyse image par image d'un fichier : aucune image sautée, contrairement au direct. */
  const analyzeFile = async () => {
    stopCamera(); setBusy('Lecture…');
    try {
      const r = await window.kromaAPI!.videoPickFrames({ maxSize: 640, maxFrames: 600 }); if (r.canceled || !r.frames?.length) return;
      const out: MocapPoseFrame[] = []; let prev: MocapPoseFrame | null = null, seen = 0;
      for (let i = 0; i < r.frames.length; i++) {
        const im = toImageData({ data: new Uint8ClampedArray(r.frames[i]), width: r.width!, height: r.height! }), a = await aiMocap(im, { reset: i === 0, face });
        if (a.pose.found) seen++; prev = aiPose(a.pose, a.face, im.width / im.height, i / r.fps!, prev, smoothing * 0.6); out.push(prev);
        if (i % 3 === 0) { setBusy(`Analyse ${i + 1}/${r.frames.length}`); setLivePose(prev); const wc = workCanvasRef.current; if (wc) { wc.width = im.width; wc.height = im.height; wc.getContext('2d')!.putImageData(im, 0, 0); } if (overlayRef.current) drawOverlay(overlayRef.current, im.width, im.height, a.pose, a.face); }
      }
      if (!seen) { s.addToast('Aucune personne détectée dans cette vidéo', 'warning'); return; }
      toRig(out);
    } catch (e: any) { s.addToast(`Analyse : ${e.message}`, 'error'); } finally { setBusy(''); }
  };
  const sendRotoscopeFrameToCanvas = async () => {
    const wc = workCanvasRef.current; if (!wc) return;
    const frame = wc.getContext('2d')!.getImageData(0, 0, wc.width, wc.height); let img: ImageData, label = 'Rotoscopie silhouette';
    if (engine === 'ai') { try { [img] = await aiRemoveBackground([frame], { model: 'isnet' }); label = 'Rotoscopie IA'; } catch (e: any) { s.addToast(`Rotoscopie : ${e.message}`, 'error'); return; } } else img = extractRotoscopeSilhouette(frame, rotoThreshold);
    s.addLayer(label, resizeImageData(img, s.width, s.height, 'nearest')); s.setWorkspace('draw');
  };
  const bs = livePose.blendshapes ? Object.entries(livePose.blendshapes).filter(([k, v]) => k !== '_neutral' && v > 0.12).sort((a, b) => b[1] - a[1]).slice(0, 8) : [];
  const evaluated = evaluateRigAtTime(s.rig, s.rigTime);

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      <div className="h-[34px] bg-[#222225] border-b border-[#333338] px-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Camera size={13} className="text-[#a1a1aa]" />
          <span className="text-[11px] font-semibold text-[#e4e4e7]">Capture de mouvement</span>
          {window.kromaAPI && <ProSegmented compact value={engine} options={[{ value: 'ai', label: 'IA : corps 33 pts + visage' }, { value: 'optical', label: 'Optique simple' }]} onChange={setEngine} />}
          <ProButton compact onClick={startWebcam}><Video size={11} /> Webcam</ProButton>
          <ProButton compact onClick={handleImportVideo}><Upload size={11} /> Vidéo en direct</ProButton>
          {window.kromaAPI && <ProButton compact disabled={Boolean(busy)} onClick={analyzeFile}><Film size={11} /> {busy || 'Analyser une vidéo → Rig'}</ProButton>}
          {sourceActive !== 'none' && <ProButton compact onClick={stopCamera}><Square size={10} /> Stop</ProButton>}
        </div>
        <div className="flex items-center gap-1.5">
          <ProButton compact variant={recording ? 'danger' : 'primary'} disabled={sourceActive === 'none'} onClick={toggleRec}><Circle size={9} fill={recording ? '#f87171' : 'currentColor'} /> {recording ? 'Arrêter → Rig' : 'Enregistrer'}</ProButton>
          <ProButton compact disabled={sourceActive === 'none'} onClick={sendRotoscopeFrameToCanvas}><Layers size={11} /> Rotoscopie → Dessin</ProButton>
        </div>
      </div>
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 bg-[#141416] flex items-center justify-center p-4 gap-4 min-w-0">
          <div className="relative bg-[#1b1b1e] border border-[#333338] rounded-[3px] overflow-hidden flex-1 h-full max-h-[560px] flex items-center justify-center">
            <video ref={videoRef} muted playsInline className={`absolute inset-0 w-full h-full object-contain ${sourceActive === 'none' ? 'hidden' : ''}`} />
            <canvas ref={workCanvasRef} width={160} height={120} className={`absolute inset-0 w-full h-full object-contain ${busy ? '' : 'invisible'}`} />
            <canvas ref={overlayRef} width={2} height={2} className="absolute inset-0 w-full h-full object-contain" />
            {showRotoOverlay && <canvas ref={rotoCanvasRef} className="absolute inset-0 w-full h-full object-contain" />}
            {sourceActive === 'none' && !busy && <div className="text-center p-4 space-y-2 text-[11px] text-[#71717a]"><Film size={24} className="mx-auto opacity-50" /><div>Lancez la webcam ou une vidéo. Le squelette et le visage s’affichent ici et pilotent votre rig.</div></div>}
          </div>
          <div className="bg-[#1b1b1e] border border-[#333338] rounded-[3px] w-[260px] h-full max-h-[560px] flex flex-col shrink-0">
            <div className="h-[22px] px-2 border-b border-[#333338] text-[10px] text-[#a1a1aa] flex items-center">Rig du projet</div>
            <svg className="flex-1 min-h-0" viewBox="-110 -130 220 260">{evaluated.map((b) => <g key={b.id}><line x1={b.worldStartX} y1={b.worldStartY} x2={b.worldEndX} y2={b.worldEndY} stroke={mapRef.current[b.id] ? '#e4e4e7' : '#52525b'} strokeWidth={4} strokeLinecap="round" /><circle cx={b.worldStartX} cy={b.worldStartY} r={3.4} fill="#a1a1aa" /></g>)}</svg>
          </div>
        </div>
        <aside className="w-[274px] bg-[#1e1e21] border-l border-[#333338] overflow-y-auto shrink-0">
          <ProSection title="Suivi">
            <ProToggle compact checked={driveRigLive} onChange={setDriveRigLive} label="Piloter le rig en direct" />
            {engine === 'ai' && <ProToggle compact checked={face} onChange={setFace} label="Suivre le visage (478 points)" />}
            <ProToggle compact checked={showRotoOverlay} onChange={setShowRotoOverlay} label="Afficher les contours" />
            <BlenderSlider compact label="Lissage" value={Number(smoothing.toFixed(2))} min={0} max={0.92} step={0.02} onChange={setSmoothing} />
            {showRotoOverlay && <BlenderSlider compact label="Seuil contours" value={rotoThreshold} min={15} max={140} onChange={setRotoThreshold} />}
          </ProSection>
          <ProSection title="Mesures">
            <div className="bg-[#151517] border border-[#333338] rounded-[2px] p-2 font-mono text-[10px] space-y-1 text-[#d4d4d8]">
              {engine === 'ai' && <div>Inférence : {stats.ms} ms · corps {stats.body ? 'oui' : 'non'} · visage {stats.face ? 'oui' : 'non'}</div>}
              <div>Tête {livePose.headTiltDeg}° · Bras G {livePose.leftArmDeg}° · Bras D {livePose.rightArmDeg}°</div>
              <div>Bouche {Math.round(livePose.mouthOpen * 100)} % · Clignement {Math.round(livePose.eyeBlink * 100)} %</div>
              {bs.map(([k, v]) => <div key={k} className="flex justify-between text-[#a1a1aa]"><span>{k}</span><span>{Math.round(v * 100)} %</span></div>)}
            </div>
          </ProSection>
          {engine === 'ai' && <ProSection title="Os du rig ↔ corps">
            {s.rig.bones.map((b) => <div key={b.id} className="flex items-center gap-1.5"><span className="w-[92px] truncate text-[10px] text-[#a1a1aa]" title={b.name}>{b.name}</span><ProSelect compact className="flex-1" value={mapRef.current[b.id]} options={[{ value: '' as JointId | '', label: 'Aucun' }, ...JOINTS.map((j) => ({ value: j as JointId | '', label: JOINT_LABELS[j] }))]} onChange={(v) => setMap({ ...map, [b.id]: v })} /></div>)}
          </ProSection>}
        </aside>
      </div>
    </div>
  );
};
