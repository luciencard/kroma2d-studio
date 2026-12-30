/**
 * Aquarelle et encre humides. Chaque pixel porte de l'eau, du pigment en suspension et du pigment déposé.
 * Les pigments sont stockés en K/S (Kubelka-Munk) : ils s'additionnent, donc bleu + jaune donne du vert et rien ne se perd.
 */
import { GLKit, Target } from './v6/gl';
export interface WetOpts { flow: number; diffuse: number; evaporate: number; edge: number; settle: number; lift: number; grain: number }
export const WET_PRESETS: Record<string, { label: string; water: number; pigment: number; o: WetOpts }> = {
  aquarelle: { label: 'Aquarelle', water: 0.55, pigment: 0.35, o: { flow: 0.2, diffuse: 0.04, evaporate: 0.0011, edge: 8, settle: 0.003, lift: 0.002, grain: 0.7 } },
  mouille: { label: 'Mouillé sur mouillé', water: 1, pigment: 0.4, o: { flow: 0.24, diffuse: 0.2, evaporate: 0.0007, edge: 0.8, settle: 0.003, lift: 0.005, grain: 0.4 } },
  encre: { label: 'Encre', water: 0.4, pigment: 0.9, o: { flow: 0.16, diffuse: 0.08, evaporate: 0.0022, edge: 0.5, settle: 0.02, lift: 0, grain: 0.35 } },
  granuleux: { label: 'Pigment granuleux', water: 0.7, pigment: 0.4, o: { flow: 0.2, diffuse: 0.05, evaporate: 0.001, edge: 6, settle: 0.006, lift: 0.001, grain: 1.6 } },
};
export const toKS = (t: number) => { const r = Math.max(0.02, Math.min(1, t)); return ((1 - r) * (1 - r)) / (2 * r); };
export const fromKS = (k: number) => 1 + k - Math.sqrt(k * k + 2 * k);
export const hexKS = (hex: string): [number, number, number] => { const v = parseInt(hex.slice(1), 16); return [toKS((v >> 16) / 255), toKS(((v >> 8) & 255) / 255), toKS((v & 255) / 255)]; };
const DRY = 0.02;

/** Version processeur, mêmes équations que la carte graphique : référence des tests. */
export class WetField {
  w: Float32Array; p: Float32Array; d: Float32Array; damp: Float32Array; h: Float32Array;
  constructor(readonly W: number, readonly H: number, paper: (x: number, y: number) => number = () => 0.5) { const n = W * H; this.w = new Float32Array(n); this.damp = new Float32Array(n); this.p = new Float32Array(n * 3); this.d = new Float32Array(n * 3); this.h = Float32Array.from({ length: n }, (_, i) => paper(i % W, Math.floor(i / W))); }
  dab(cx: number, cy: number, r: number, ks: number[], pigment: number, water: number) { for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(this.H - 1, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(this.W - 1, cx + r); x++) { const m = Math.max(0, Math.min(1, (r - Math.hypot(x - cx, y - cy)) / Math.max(1, r * 0.25))), i = y * this.W + x; this.w[i] = Math.min(1.5, this.w[i] + water * m); for (let k = 0; k < 3; k++) this.p[i * 3 + k] += ks[k] * pigment * m; } }
  step(o: WetOpts) {
    const { W, H, w, p, d, damp, h } = this, n = W * H, nw = new Float32Array(n), np = new Float32Array(n * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; let dw = 0, dry = 0; const dp = [0, 0, 0]; for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + ox, Y = y + oy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const j = Y * W + X, wc = w[i], wn = w[j]; if (wn < DRY) dry++; let f = o.flow * (wc + h[i] * 0.3 - wn - h[j] * 0.3); const giver = f > 0 ? i : j, taker = f > 0 ? j : i; if (w[giver] < DRY || (w[taker] < DRY && w[giver] < (damp[taker] > 0.15 ? 0.06 : 0.22 + 0.5 * h[taker]))) f = 0; f = Math.max(-wn / 5, Math.min(wc / 5, f)); dw -= f; const mix = o.diffuse * Math.min(wc, wn); for (let k = 0; k < 3; k++) { const cc = wc > 1e-5 ? p[i * 3 + k] / wc : 0, cn = wn > 1e-5 ? p[j * 3 + k] / wn : 0; dp[k] -= f > 0 ? cc * f : cn * f; dp[k] -= mix * (cc - cn); } } nw[i] = Math.max(0, w[i] + dw - (w[i] > 0 ? o.evaporate * (1 + (o.edge * dry) / 2) : 0)); for (let k = 0; k < 3; k++) np[i * 3 + k] = p[i * 3 + k] + dp[k]; }
    for (let i = 0; i < n; i++) { const W1 = nw[i], a = W1 < 1e-3 ? 1 : Math.min(1, Math.max(0, o.settle * (1 + o.grain * (1 - 2 * h[i])) * (1.3 - Math.min(1, W1)))), l = W1 < 1e-3 ? 0 : o.lift * Math.min(1, W1); for (let k = 0; k < 3; k++) { const q = i * 3 + k, s = np[q] * a, u = d[q] * l; p[q] = np[q] - s + u; d[q] += s - u; } w[i] = W1 < 1e-3 ? 0 : W1; damp[i] = Math.max(damp[i] * 0.997, Math.min(1, W1 * 2)); }
  }
  total(k = 0) { let s = 0; for (let i = 0; i < this.W * this.H; i++) s += this.p[i * 3 + k] + this.d[i * 3 + k]; return s; }
  color(x: number, y: number): number[] { const i = (y * this.W + x) * 3; return [0, 1, 2].map((k) => Math.round(255 * fromKS(this.p[i + k] + this.d[i + k]))); }
}

const PAPER = `float hs(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y); }
float paper(ivec2 c){ vec2 p=vec2(c); return clamp(vn(p/2.1)*.55+vn(p/5.3+9.)*.45,0.,1.); }`;
const GET = 'uniform sampler2D A,B; vec4 fa(ivec2 c){ return texelFetch(A,clamp(c,ivec2(0),textureSize(A,0)-1),0); } vec4 fb(ivec2 c){ return texelFetch(B,clamp(c,ivec2(0),textureSize(B,0)-1),0); }';
const FLOW = `${PAPER}\n${GET}\nuniform float flow,diffuse_,evap,edge;
void main(){ ivec2 c=ivec2(gl_FragCoord.xy),S=textureSize(A,0); vec4 a=fa(c); float hc=paper(c),dw=0.,dry=0.; vec3 dp=vec3(0.),cc=a.w>1e-5?a.rgb/a.w:vec3(0.);
 for(int i=0;i<4;i++){ ivec2 n=c+(i==0?ivec2(1,0):i==1?ivec2(-1,0):i==2?ivec2(0,1):ivec2(0,-1)); if(n.x<0||n.y<0||n.x>=S.x||n.y>=S.y) continue; vec4 b=fa(n); if(b.w<${DRY}) dry++; float hn=paper(n),f=flow*(a.w+hc*.3-b.w-hn*.3); bool g=f>0.; float gw=g?a.w:b.w,tw=g?b.w:a.w,td=g?fb(n).a:fb(c).a,th=g?hn:hc; if(gw<${DRY}||(tw<${DRY}&&gw<(td>.15?.06:.22+.5*th))) f=0.; f=clamp(f,-b.w/5.,a.w/5.); dw-=f; vec3 cn=b.w>1e-5?b.rgb/b.w:vec3(0.); dp-=(g?cc:cn)*f; dp-=diffuse_*min(a.w,b.w)*(cc-cn); }
 o=vec4(a.rgb+dp,max(0.,a.w+dw-(a.w>0.?evap*(1.+edge*dry/2.):0.))); }`;
const EXCH = `${PAPER}\n${GET}\nuniform float settle,lift_,grain,which;
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 t=fa(c),b=fb(c); bool z=t.w<1e-3; float a=z?1.:clamp(settle*(1.+grain*(1.-2.*paper(c)))*(1.3-min(1.,t.w)),0.,1.),l=z?0.:lift_*min(1.,t.w); vec3 s=t.rgb*a,u=b.rgb*l; o=which<.5?vec4(t.rgb-s+u,z?0.:t.w):vec4(b.rgb+s-u,max(b.a*.997,min(1.,t.w*2.))); }`;
const INIT = 'uniform sampler2D L; void main(){ vec4 q=texture(L,uv); vec3 t=clamp(q.rgb+1.-q.a,.02,1.); o=vec4((1.-t)*(1.-t)/(2.*t),0.); }';
const ADD = `${GET}\nuniform sampler2D M; uniform vec3 ks; uniform float pigment,water; void main(){ vec4 a=fa(ivec2(gl_FragCoord.xy)); float m=texture(M,uv).a; o=vec4(a.rgb+ks*pigment*m,min(1.5,a.w+water*m)); }`;
const SHOW = `uniform sampler2D A,B,I,L; uniform float gloss; void main(){ vec4 a=texture(A,uv); vec3 k=a.rgb+texture(B,uv).rgb; float ch=smoothstep(.002,.02,dot(abs(k-texture(I,uv).rgb),vec3(1.))); vec3 t=1.+k-sqrt(k*k+2.*k); t*=1.-gloss*.06*smoothstep(.05,.6,a.w); float al=1.-min(t.r,min(t.g,t.b)); vec4 n=vec4(max(vec3(0.),t-(1.-al)),al); o=mix(texture(L,uv),n,ch); }`;
const COPY = 'uniform sampler2D A; void main(){ o=texelFetch(A,ivec2(gl_FragCoord.xy),0); }';
/** Une séance humide sur un calque : la toile rendue remplace le calque pendant qu'elle vit. */
export class WetSession {
  readonly canvas = document.createElement('canvas'); readonly kit: GLKit; private a: Target; private b: Target; private t: Target; private init: Target; private layer: WebGLTexture; private mask = document.createElement('canvas'); private mtex: WebGLTexture | null = null; private dirty = false; private saved: [Target, Target][] = []; readonly scale: number; steps = 0; wet = 0;
  constructor(readonly src: HTMLCanvasElement, public o: WetOpts, max = 1100) { this.canvas.width = src.width; this.canvas.height = src.height; this.kit = new GLKit(this.canvas); this.scale = Math.min(1, max / Math.max(src.width, src.height)); const w = Math.max(2, Math.round(src.width * this.scale)), h = Math.max(2, Math.round(src.height * this.scale)), k = this.kit; this.a = k.target(w, h, true); this.b = k.target(w, h, true); this.t = k.target(w, h, true); this.init = k.target(w, h, true); this.tiles = k.target(Math.ceil(w / 16), Math.ceil(h / 16), true); this.layer = k.upload(src); k.pass(INIT, this.init, { L: this.layer }); k.pass(COPY, this.b, { A: this.init.tex }); this.extra = k.target(w, h, true); k.pass(COPY, this.extra, { A: this.init.tex }); this.mask.width = w; this.mask.height = h; }
  /** Empreinte douce en coordonnées du document ; elle part vers la carte graphique au prochain pas. */
  dab(x: number, y: number, r: number, strength = 1) { const g = this.mask.getContext('2d')!, s = this.scale, R = Math.max(1, r * s), q = g.createRadialGradient(x * s, y * s, 0, x * s, y * s, R); q.addColorStop(0, `rgba(0,0,0,${strength})`); q.addColorStop(0.75, `rgba(0,0,0,${strength * 0.95})`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.beginPath(); g.arc(x * s, y * s, R, 0, 7); g.fill(); const Y = this.mask.height - y * s; this.grow(Math.floor(x * s - R) - 34, Math.floor(Y - R) - 34, Math.ceil(x * s + R) + 34, Math.ceil(Y + R) + 34); this.since = Math.min(this.since, 0); this.dirty = true; this.wet = 1; }
  pour(hex: string, pigment: number, water: number) { if (!this.dirty) return; const k = this.kit; this.mtex = k.upload(this.mask, this.mtex); k.pass(ADD, this.t, { A: this.a.tex, B: this.b.tex, M: this.mtex, ks: hexKS(hex), pigment, water }); [this.a, this.t] = [this.t, this.a]; this.mask.getContext('2d')!.clearRect(0, 0, this.mask.width, this.mask.height); this.dirty = false; }
  step(n = 1) { const k = this.kit, o = this.o; for (let i = 0; i < n; i++) { if (this.since >= 32) { this.clip(false); this.survey(); } if (!this.box) { this.steps++; continue; } this.clip(true); this.since++; k.pass(FLOW, this.t, { A: this.a.tex, B: this.b.tex, flow: o.flow, diffuse_: o.diffuse, evap: o.evaporate, edge: o.edge }); const u = { settle: o.settle, lift_: o.lift, grain: o.grain }; const nb = this.spare(); k.pass(EXCH, this.a, { A: this.t.tex, B: this.b.tex, ...u, which: 0 }); k.pass(EXCH, nb, { A: this.t.tex, B: this.b.tex, ...u, which: 1 }); this.extra = this.b; this.b = nb; this.steps++; } this.clip(false); }
  private extra: Target | null = null; private tiles: Target; private box: number[] | null = null; private since = 0;
  private spare() { const e = this.extra!; this.extra = null; return e; }
  /** Limite le calcul à la zone humide : hors d'elle rien ne bouge. */
  private clip(on: boolean) { const g = this.kit.gl, b = this.box; if (on && b) { g.enable(g.SCISSOR_TEST); g.scissor(b[0], b[1], b[2] - b[0], b[3] - b[1]); } else g.disable(g.SCISSOR_TEST); }
  private grow(l: number, t: number, r: number, b: number) { const { w, h } = this.a, q = this.box || [w, h, 0, 0]; this.box = [Math.max(0, Math.min(q[0], l)), Math.max(0, Math.min(q[1], t)), Math.min(w, Math.max(q[2], r)), Math.min(h, Math.max(q[3], b))]; }
  /** Toutes les 32 étapes : où reste-t-il de l'eau ? (un point par carré de 16 pixels). */
  private survey() { const k = this.kit, g = k.gl, T = this.tiles; k.pass('uniform sampler2D A; void main(){ ivec2 c=ivec2(gl_FragCoord.xy)*16,S=textureSize(A,0); float m=0.; for(int y=0;y<16;y++) for(int x=0;x<16;x++){ ivec2 q=c+ivec2(x,y); if(q.x<S.x&&q.y<S.y) m=max(m,texelFetch(A,q,0).a); } o=vec4(m); }', T, { A: this.a.tex }); const d = new Float32Array(T.w * T.h * 4); g.bindFramebuffer(g.FRAMEBUFFER, T.fbo); g.readPixels(0, 0, T.w, T.h, g.RGBA, g.FLOAT, d); this.box = null; let m = 0; for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) { const v = d[(y * T.w + x) * 4]; if (v > 0) { m = Math.max(m, v); this.grow(x * 16 - 33, y * 16 - 33, x * 16 + 49, y * 16 + 49); } } this.wet = m; this.since = 0; }
  show(gloss = 1) { this.kit.pass(SHOW, null, { A: this.a.tex, B: this.b.tex, I: this.init.tex, L: this.layer, gloss }); }
  mark() { const k = this.kit, c = (t: Target) => { const n = k.target(t.w, t.h, true); k.pass(COPY, n, { A: t.tex }); return n; }; this.saved.push([c(this.a), c(this.b)]); if (this.saved.length > 3) this.saved.shift()!.forEach((t) => k.free(t)); }
  undo() { const s = this.saved.pop(); if (!s) return false; this.kit.free(this.a); this.kit.free(this.b); [this.a, this.b] = s; this.kit.pass('void main(){ o=vec4(0.); }', this.t, {}); this.kit.pass(COPY, this.extra!, { A: this.b.tex }); this.survey(); return true; }
  /** Eau restante (maximum) et somme des pigments, lues sur la carte. */
  measure() { const g = this.kit.gl, r = (t: Target) => { const d = new Float32Array(t.w * t.h * 4); g.bindFramebuffer(g.FRAMEBUFFER, t.fbo); g.readPixels(0, 0, t.w, t.h, g.RGBA, g.FLOAT, d); return d; }, A = r(this.a), B = r(this.b); let water = 0, ks = 0; for (let i = 0; i < A.length; i += 4) { water = Math.max(water, A[i + 3]); ks += A[i] + A[i + 1] + A[i + 2] + B[i] + B[i + 1] + B[i + 2]; } this.wet = water; return { water, ks }; }
  /** Fige : toute l'eau s'évapore, le pigment reste où il est. */
  dry() { const n = this.spare(), k = this.kit; k.pass('uniform sampler2D A,B; void main(){ ivec2 c=ivec2(gl_FragCoord.xy); o=vec4(texelFetch(A,c,0).rgb+texelFetch(B,c,0).rgb,0.); }', n, { A: this.a.tex, B: this.b.tex }); this.extra = this.b; this.b = n; k.pass('void main(){ o=vec4(0.); }', this.a, {}); this.wet = 0; this.show(0); }
  dispose() { this.kit.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
