/** Machine à états interactive. Le même moteur sert à l'aperçu, au Playtest et au bundle exporté. */
export type SmInputType = 'bool' | 'number' | 'trigger';
export interface SmInput { name: string; type: SmInputType; value: number | boolean }
export interface SmCondition { input: string; op: '==' | '!=' | '>' | '<' | '>=' | '<='; value: number | boolean }
export interface SmTransition { id: string; from: string; to: string; duration: number; exitTime?: number; conditions: SmCondition[] } // from '*' = depuis tout état
export interface SmState { id: string; name: string; clip: string; speed: number; loop: boolean; x: number; y: number }
export interface SmLayer { name: string; entry: string; weight: number; channels?: string[]; states: SmState[]; transitions: SmTransition[] } // channels : préfixes pilotés par la couche
export interface SmClip { duration: number; fps?: number; frames?: number[]; channels?: Record<string, { t: number; v: number }[]> }
export interface StateMachine { name: string; inputs: SmInput[]; layers: SmLayer[]; clips: Record<string, SmClip> }
export interface SmPose { frame: number; channels: Record<string, number>; frames: { frame: number; weight: number }[] }
export interface SmRuntime { set(name: string, v: number | boolean): void; fire(name: string): void; get(name: string): number | boolean; update(dt: number): SmPose; pose(): SmPose; state(layer?: number): string; progress(layer?: number): { from: string; to: string | null; t: number }; reset(): void; go(layer: number, state: string): void }

/** Autonome : aucune référence extérieure, car son code source est exporté tel quel. */
export function createStateMachine(def: StateMachine): SmRuntime {
  const inputs: Record<string, number | boolean> = {}, trig: Record<string, boolean> = {};
  let cur: { s: SmState; t: number; next: SmState | null; nt: number; k: number; dur: number }[] = [];
  const find = (l: SmLayer, id: string) => { const s = l.states.filter((q) => q.id === id)[0]; if (!s) throw new Error('État inconnu : ' + id); return s; };
  const reset = () => { def.inputs.forEach((i) => { if (i.type === 'trigger') trig[i.name] = false; else inputs[i.name] = i.value; }); cur = def.layers.map((l) => ({ s: find(l, l.entry), t: 0, next: null, nt: 0, k: 0, dur: 0 })); };
  const len = (s: SmState) => Math.max(1e-6, (def.clips[s.clip] || { duration: 1 }).duration);
  const test = (c: SmCondition) => { if (c.input in trig) return trig[c.input]; const a = Number(inputs[c.input]), b = Number(c.value); return c.op === '==' ? a === b : c.op === '!=' ? a !== b : c.op === '>' ? a > b : c.op === '<' ? a < b : c.op === '>=' ? a >= b : a <= b; };
  const local = (s: SmState, t: number) => { const d = len(s); return s.loop ? ((t % d) + d) % d : Math.min(t, d); };
  const eva = (s: SmState, t: number) => {
    const c = def.clips[s.clip], o: Record<string, number> = {}; let f = 0; if (!c) return { o, f }; const u = local(s, t);
    if (c.frames && c.frames.length) f = c.frames[Math.min(c.frames.length - 1, Math.floor(u * (c.fps || 12) + 1e-6))];
    for (const k in c.channels || {}) { const q = c.channels![k]; let i = 0; while (i < q.length - 1 && q[i + 1].t <= u) i++; const a = q[i], b = q[Math.min(q.length - 1, i + 1)], r = b.t > a.t ? Math.max(0, Math.min(1, (u - a.t) / (b.t - a.t))) : 0; o[k] = a.v + (b.v - a.v) * r; }
    return { o, f };
  };
  const pose = (): SmPose => {
    const channels: Record<string, number> = {}, frames: SmPose['frames'] = []; let frame = 0;
    def.layers.forEach((l, n) => {
      const c = cur[n], A = eva(c.s, c.t), B = c.next ? eva(c.next, c.nt) : null, k = c.k, keys: Record<string, number> = {}; for (const q in A.o) keys[q] = 1; if (B) for (const q in B.o) keys[q] = 1;
      for (const q in keys) { if (l.channels && l.channels.length && !l.channels.some((p) => q.indexOf(p) === 0)) continue; const a = q in A.o ? A.o[q] : B!.o[q], b = B ? (q in B.o ? B.o[q] : a) : a; let d = b - a; if (q.indexOf('angle') >= 0) d = ((d + 540) % 360 + 360) % 360 - 180; const v = a + d * k; channels[q] = q in channels ? channels[q] + (v - channels[q]) * l.weight : v; }
      if (n === 0) { frame = B && k >= 0.5 ? B.f : A.f; frames.push({ frame: A.f, weight: 1 - k }); if (B) frames.push({ frame: B.f, weight: k }); }
    });
    return { frame, channels, frames };
  };
  const update = (dt: number) => {
    const used: Record<string, boolean> = {};
    def.layers.forEach((l, n) => {
      const c = cur[n]; c.t += dt * c.s.speed;
      if (c.next) { c.nt += dt * c.next.speed; c.k = c.dur > 0 ? Math.min(1, c.k + dt / c.dur) : 1; if (c.k >= 1) { c.s = c.next; c.t = c.nt; c.next = null; c.k = 0; } }
      if (!c.next) for (const tr of l.transitions) {
        if (tr.from !== '*' && tr.from !== c.s.id) continue; if (tr.from === '*' && tr.to === c.s.id) continue;
        if (tr.exitTime !== undefined && tr.exitTime !== null && c.t < tr.exitTime * len(c.s)) continue; if (!tr.conditions.length && (tr.exitTime === undefined || tr.exitTime === null)) continue;
        if (!tr.conditions.every(test)) continue; tr.conditions.forEach((q) => { if (q.input in trig) used[q.input] = true; });
        c.next = find(l, tr.to); c.nt = 0; c.k = 0; c.dur = tr.duration; if (tr.duration <= 0) { c.s = c.next; c.t = 0; c.next = null; } break;
      }
    });
    for (const k in used) trig[k] = false; return pose();
  };
  reset();
  return { set: (n, v) => { if (n in trig) trig[n] = Boolean(v); else if (n in inputs) inputs[n] = v; else throw new Error('Entrée inconnue : ' + n); }, fire: (n) => { if (!(n in trig)) throw new Error('Déclencheur inconnu : ' + n); trig[n] = true; }, get: (n) => (n in trig ? trig[n] : inputs[n]), update, pose, state: (n = 0) => cur[n].s.name, progress: (n = 0) => ({ from: cur[n].s.id, to: cur[n].next ? cur[n].next!.id : null, t: cur[n].k }), reset, go: (n, id) => { const s = find(def.layers[n], id); cur[n] = { s, t: 0, next: null, nt: 0, k: 0, dur: 0 }; } };
}
/** Erreurs qui empêcheraient la machine de tourner, en clair. */
export function validateStateMachine(m: StateMachine): string[] {
  const e: string[] = [], ins = new Set(m.inputs.map((i) => i.name)); if (ins.size !== m.inputs.length) e.push('Deux entrées portent le même nom');
  m.layers.forEach((l) => { const ids = new Set(l.states.map((s) => s.id)); if (!ids.has(l.entry)) e.push(`${l.name} : état de départ absent`); l.states.forEach((s) => { if (!m.clips[s.clip]) e.push(`${s.name} : animation « ${s.clip} » absente`); }); l.transitions.forEach((t) => { if ((t.from !== '*' && !ids.has(t.from)) || !ids.has(t.to)) e.push(`${l.name} : transition vers un état absent`); t.conditions.forEach((c) => { if (!ins.has(c.input)) e.push(`${l.name} : entrée « ${c.input} » absente`); }); if (!t.conditions.length && t.exitTime == null) e.push(`${l.name} : une transition n'a ni condition ni temps de sortie`); }); });
  return e;
}
export const smUid = (p: string) => `${p}${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`;
/** Machine de personnage prête à jouer à partir des plages d'images disponibles. */
export function buildCharacterMachine(clips: Record<string, SmClip>, name = 'Personnage'): StateMachine {
  const names = Object.keys(clips), pick = (re: RegExp, i: number) => names.find((n) => re.test(n)) || names[Math.min(i, names.length - 1)];
  const S = (id: string, n: string, clip: string, x: number, y: number, loop = true): SmState => ({ id, name: n, clip, speed: 1, loop, x, y }), T = (from: string, to: string, duration: number, conditions: SmCondition[], exitTime?: number): SmTransition => ({ id: smUid('t'), from, to, duration, conditions, exitTime });
  return { name, clips, inputs: [{ name: 'vitesse', type: 'number', value: 0 }, { name: 'ausol', type: 'bool', value: true }, { name: 'attaque', type: 'trigger', value: false }],
    layers: [{ name: 'Corps', entry: 'idle', weight: 1, states: [S('idle', 'Idle', pick(/idle|repos/i, 0), 80, 120), S('run', 'Run', pick(/run|march|walk|cour/i, 0), 340, 60), S('jump', 'Jump', pick(/jump|saut/i, 1), 340, 210, false), S('attack', 'Attack', pick(/attack|slash|attaq/i, 1), 600, 120, false)],
      transitions: [T('idle', 'run', 0.12, [{ input: 'vitesse', op: '>', value: 0.1 }]), T('run', 'idle', 0.12, [{ input: 'vitesse', op: '<=', value: 0.1 }]), T('*', 'jump', 0.05, [{ input: 'ausol', op: '==', value: false }]), T('jump', 'idle', 0.08, [{ input: 'ausol', op: '==', value: true }]), T('*', 'attack', 0.04, [{ input: 'attaque', op: '==', value: true }]), T('attack', 'idle', 0.1, [], 1)] }] };
}

const js = (v: unknown) => JSON.stringify(v);
/** Bundle JS sans dépendance : moteur, données et lecteur Canvas. */
export function exportWebRuntime(m: StateMachine, sheet?: { file: string; frameWidth: number; frameHeight: number; columns: number }): Record<string, string> {
  const core = `const __name = (f) => f;\nexport const createStateMachine = ${createStateMachine.toString()};\n`;
  const files: Record<string, string> = {
    'kroma2d-runtime.js': `${core}
export class KromaPlayer {
  constructor(canvas, { machine, image, sheet, onPose }) { this.canvas = canvas; this.sm = createStateMachine(machine); this.image = image; this.sheet = sheet; this.onPose = onPose; this.last = 0; this.raf = 0; }
  draw(p) { if (this.onPose) this.onPose(p); if (!this.image || !this.sheet) return; const s = this.sheet, c = this.canvas.getContext('2d'); c.clearRect(0, 0, this.canvas.width, this.canvas.height); c.imageSmoothingEnabled = false; c.drawImage(this.image, (p.frame % s.columns) * s.frameWidth, Math.floor(p.frame / s.columns) * s.frameHeight, s.frameWidth, s.frameHeight, 0, 0, this.canvas.width, this.canvas.height); }
  start() { const tick = (n) => { const dt = this.last ? Math.min(0.1, (n - this.last) / 1000) : 0; this.last = n; this.draw(this.sm.update(dt)); this.raf = requestAnimationFrame(tick); }; this.raf = requestAnimationFrame(tick); return this; }
  stop() { cancelAnimationFrame(this.raf); this.last = 0; }
  set(name, value) { this.sm.set(name, value); } fire(name) { this.sm.fire(name); }
}
`,
    'machine.json': JSON.stringify({ machine: m, sheet: sheet || null }, null, 1),
    'kroma2d-runtime.d.ts': `export interface KromaPose { frame: number; channels: Record<string, number>; frames: { frame: number; weight: number }[] }\nexport interface KromaMachine { set(name: string, value: number | boolean): void; fire(name: string): void; update(dt: number): KromaPose; state(layer?: number): string; reset(): void }\nexport function createStateMachine(definition: unknown): KromaMachine;\nexport class KromaPlayer { constructor(canvas: HTMLCanvasElement, options: { machine: unknown; image?: CanvasImageSource; sheet?: { frameWidth: number; frameHeight: number; columns: number }; onPose?: (pose: KromaPose) => void }); start(): this; stop(): void; set(name: string, value: number | boolean): void; fire(name: string): void }\n`,
    'KromaAnimation.jsx': `import { useEffect, useRef } from 'react';\nimport { KromaPlayer } from './kroma2d-runtime.js';\nimport data from './machine.json';\nexport function KromaAnimation({ src = ${js(sheet?.file || 'sprites.png')}, size = 256, inputs = {}, playerRef }) {\n  const canvas = useRef(null), player = useRef(null);\n  useEffect(() => { const image = new Image(); image.src = src; image.onload = () => { player.current = new KromaPlayer(canvas.current, { ...data, image }).start(); if (playerRef) playerRef.current = player.current; }; return () => player.current?.stop(); }, [src]);\n  useEffect(() => { for (const [k, v] of Object.entries(inputs)) player.current?.set(k, v); }, [inputs]);\n  return <canvas ref={canvas} width={size} height={size} />;\n}\n`,
    'index.html': `<!doctype html><html lang="fr"><meta charset="utf-8"><title>${m.name.replace(/[<&]/g, '')}</title><body style="background:#18181a;color:#e4e4e7;font:14px system-ui;display:grid;place-items:center;gap:12px;min-height:100vh;margin:0"><canvas id="c" width="320" height="320"></canvas><div id="i"></div><script type="module">
import { KromaPlayer } from './kroma2d-runtime.js';
const data = await (await fetch('./machine.json')).json(), image = new Image(); image.src = ${js(sheet?.file || 'sprites.png')}; await image.decode();
const p = new KromaPlayer(document.getElementById('c'), { ...data, image }).start(), box = document.getElementById('i');
for (const i of data.machine.inputs) { const e = document.createElement(i.type === 'trigger' ? 'button' : 'input'); if (i.type === 'trigger') { e.textContent = i.name; e.onclick = () => p.fire(i.name); } else { e.type = i.type === 'bool' ? 'checkbox' : 'range'; if (i.type === 'bool') e.checked = i.value; else { e.max = 1; e.step = 0.01; e.value = i.value; } e.oninput = () => p.set(i.name, i.type === 'bool' ? e.checked : Number(e.value)); } const l = document.createElement('label'); l.append(i.type === 'trigger' ? '' : i.name + ' ', e); l.style.margin = '0 8px'; box.append(l); }
</script></body></html>`,
  };
  return files;
}
const id = (s: string) => { const c = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Kroma'; return /^\d/.test(c) ? `K${c}` : c; };
/** Unity : composant C# généré, sans dépendance JSON. Lit une planche découpée en Sprite[]. */
export function exportUnity(m: StateMachine): string {
  const f = (n: number) => `${Number(n.toFixed(5))}f`, q = js, num = (v: number | boolean) => f(Number(v));
  return `// Généré par Kroma2D Studio. Ajouter ce composant à un objet portant un SpriteRenderer, puis glisser les sprites dans « frames ».
using System;
using System.Collections.Generic;
using UnityEngine;

[RequireComponent(typeof(SpriteRenderer))]
public class ${id(m.name)}Machine : MonoBehaviour {
  struct Cond { public string input, op; public float value; public Cond(string i, string o, float v) { input = i; op = o; value = v; } }
  class Trans { public int from, to; public float duration, exitTime; public Cond[] conds; }
  class State { public string name; public int[] frames; public float fps, duration, speed; public bool loop; }
  class Layer { public int entry; public State[] states; public Trans[] trans; public int cur, next = -1; public float t, nt, k, dur; }
  public Sprite[] frames;
  public event Action<string> StateChanged;
  readonly Dictionary<string, float> inputs = new Dictionary<string, float> { ${m.inputs.filter((i) => i.type !== 'trigger').map((i) => `{ ${q(i.name)}, ${num(i.value)} }`).join(', ')} };
  readonly Dictionary<string, bool> triggers = new Dictionary<string, bool> { ${m.inputs.filter((i) => i.type === 'trigger').map((i) => `{ ${q(i.name)}, false }`).join(', ')} };
  readonly Layer[] layers = {
${m.layers.map((l) => `    new Layer { entry = ${l.states.findIndex((s) => s.id === l.entry)}, states = new[] { ${l.states.map((s) => { const c = m.clips[s.clip] || { duration: 1 }; return `new State { name = ${q(s.name)}, frames = new int[] { ${(c.frames || []).join(', ')} }, fps = ${f(c.fps || 12)}, duration = ${f(c.duration)}, speed = ${f(s.speed)}, loop = ${s.loop} }`; }).join(', ')} }, trans = new Trans[] { ${l.transitions.map((t) => `new Trans { from = ${t.from === '*' ? -1 : l.states.findIndex((s) => s.id === t.from)}, to = ${l.states.findIndex((s) => s.id === t.to)}, duration = ${f(t.duration)}, exitTime = ${t.exitTime == null ? '-1f' : f(t.exitTime)}, conds = new Cond[] { ${t.conditions.map((c) => `new Cond(${q(c.input)}, ${q(c.op)}, ${num(c.value)})`).join(', ')} } }`).join(', ')} } }`).join(',\n')}
  };
  SpriteRenderer sr;
  void Awake() { sr = GetComponent<SpriteRenderer>(); foreach (var l in layers) l.cur = l.entry; }
  public void SetNumber(string n, float v) { if (!inputs.ContainsKey(n)) throw new ArgumentException(n); inputs[n] = v; }
  public void SetBool(string n, bool v) => SetNumber(n, v ? 1f : 0f);
  public void Fire(string n) { if (!triggers.ContainsKey(n)) throw new ArgumentException(n); triggers[n] = true; }
  public string CurrentState(int layer = 0) => layers[layer].states[layers[layer].cur].name;
  bool Test(Cond c) {
    if (triggers.TryGetValue(c.input, out var on)) return on;
    float a = inputs[c.input], b = c.value;
    switch (c.op) { case "==": return a == b; case "!=": return a != b; case ">": return a > b; case "<": return a < b; case ">=": return a >= b; default: return a <= b; }
  }
  static int Frame(State s, float t) { if (s.frames.Length == 0) return -1; float u = s.loop ? Mathf.Repeat(t, s.duration) : Mathf.Min(t, s.duration); return s.frames[Mathf.Min(s.frames.Length - 1, Mathf.FloorToInt(u * s.fps + 1e-5f))]; }
  void Update() {
    float dt = Time.deltaTime; var used = new List<string>();
    foreach (var l in layers) {
      l.t += dt * l.states[l.cur].speed;
      if (l.next >= 0) { l.nt += dt * l.states[l.next].speed; l.k = l.dur > 0 ? Mathf.Min(1, l.k + dt / l.dur) : 1; if (l.k >= 1) { l.cur = l.next; l.t = l.nt; l.next = -1; l.k = 0; StateChanged?.Invoke(l.states[l.cur].name); } }
      if (l.next < 0) foreach (var t in l.trans) {
        if (t.from >= 0 ? t.from != l.cur : t.to == l.cur) continue;
        if (t.exitTime >= 0 ? l.t < t.exitTime * l.states[l.cur].duration : t.conds.Length == 0) continue;
        if (!Array.TrueForAll(t.conds, Test)) continue;
        foreach (var c in t.conds) if (triggers.ContainsKey(c.input)) used.Add(c.input);
        l.next = t.to; l.nt = 0; l.k = 0; l.dur = t.duration; break;
      }
    }
    foreach (var n in used) triggers[n] = false;
    var b = layers[0]; int f = b.next >= 0 && b.k >= 0.5f ? Frame(b.states[b.next], b.nt) : Frame(b.states[b.cur], b.t);
    if (f >= 0 && f < frames.Length) sr.sprite = frames[f];
  }
}
`;
}
/** Godot 4 : script Sprite2D autonome (hframes/vframes de la planche). */
export function exportGodot(m: StateMachine, sheet = { file: 'sprites.png', columns: 8, rows: 1 }): string {
  return `# Généré par Kroma2D Studio (Godot 4). À attacher à un Sprite2D dont la texture est ${sheet.file}.
extends Sprite2D
signal state_changed(name: String)
const MACHINE := ${JSON.stringify({ inputs: m.inputs, layers: m.layers.map((l) => ({ ...l, transitions: l.transitions.map((t) => ({ ...t, exitTime: t.exitTime ?? -1 })) })), clips: m.clips })}
var inputs := {}
var triggers := {}
var run := []

func _ready() -> void:
\thframes = ${sheet.columns}
\tvframes = ${sheet.rows}
\tfor i in MACHINE.inputs:
\t\tif i.type == "trigger": triggers[i.name] = false
\t\telse: inputs[i.name] = float(i.value)
\tfor l in MACHINE.layers:
\t\trun.append({"cur": _state(l, l.entry), "t": 0.0, "next": null, "nt": 0.0, "k": 0.0, "dur": 0.0})

func set_input(n: String, v) -> void:
\tassert(inputs.has(n), "Entrée inconnue : " + n)
\tinputs[n] = float(v)

func fire(n: String) -> void:
\tassert(triggers.has(n), "Déclencheur inconnu : " + n)
\ttriggers[n] = true

func current_state(layer := 0) -> String:
\treturn run[layer].cur.name

func _state(l: Dictionary, id: String) -> Dictionary:
\tfor s in l.states:
\t\tif s.id == id: return s
\treturn l.states[0]

func _test(c: Dictionary) -> bool:
\tif triggers.has(c.input): return triggers[c.input]
\tvar a: float = inputs[c.input]
\tvar b := float(c.value)
\tmatch c.op:
\t\t"==": return a == b
\t\t"!=": return a != b
\t\t">": return a > b
\t\t"<": return a < b
\t\t">=": return a >= b
\treturn a <= b

func _frame(s: Dictionary, t: float) -> int:
\tvar c: Dictionary = MACHINE.clips[s.clip]
\tvar f: Array = c.get("frames", [])
\tif f.is_empty(): return -1
\tvar u := fposmod(t, c.duration) if s.loop else minf(t, c.duration)
\treturn int(f[mini(f.size() - 1, int(u * c.get("fps", 12) + 0.00001))])

func _process(dt: float) -> void:
\tvar used := []
\tfor n in run.size():
\t\tvar l: Dictionary = MACHINE.layers[n]
\t\tvar r: Dictionary = run[n]
\t\tr.t += dt * r.cur.speed
\t\tif r.next != null:
\t\t\tr.nt += dt * r.next.speed
\t\t\tr.k = minf(1.0, r.k + dt / r.dur) if r.dur > 0.0 else 1.0
\t\t\tif r.k >= 1.0:
\t\t\t\tr.cur = r.next
\t\t\t\tr.t = r.nt
\t\t\t\tr.next = null
\t\t\t\tr.k = 0.0
\t\t\t\tstate_changed.emit(r.cur.name)
\t\tif r.next == null:
\t\t\tfor t in l.transitions:
\t\t\t\tif (t.from != "*" and t.from != r.cur.id) or (t.from == "*" and t.to == r.cur.id): continue
\t\t\t\tif t.exitTime >= 0.0 and r.t < t.exitTime * MACHINE.clips[r.cur.clip].duration: continue
\t\t\t\tif t.exitTime < 0.0 and t.conditions.is_empty(): continue
\t\t\t\tif not t.conditions.all(_test): continue
\t\t\t\tfor c in t.conditions:
\t\t\t\t\tif triggers.has(c.input): used.append(c.input)
\t\t\t\tr.next = _state(l, t.to)
\t\t\t\tr.nt = 0.0
\t\t\t\tr.k = 0.0
\t\t\t\tr.dur = t.duration
\t\t\t\tbreak
\tfor n in used: triggers[n] = false
\tvar b: Dictionary = run[0]
\tvar f := _frame(b.next, b.nt) if b.next != null and b.k >= 0.5 else _frame(b.cur, b.t)
\tif f >= 0: frame = f
`;
}
