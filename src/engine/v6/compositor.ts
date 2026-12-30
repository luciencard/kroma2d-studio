import { GLKit, Target } from './gl';
import { Lut3D } from './lut';
import { F_BLUR, F_BRIGHT, F_DUST, F_ENGRAVE, F_HALATION, F_HALFTONE, F_WEAVE, hex3, weaveAt } from '../filmLook';

export type CompKind = 'source' | 'plate' | 'depth' | 'chroma' | 'mask' | 'dof' | 'flare' | 'glow' | 'blur' | 'motion' | 'lut' | 'color' | 'merge' | 'grain' | 'vignette' | 'halation' | 'weave' | 'halftone' | 'engrave' | 'output';
export interface MaskPoint { x: number; y: number }
export interface MaskKey { time: number; points: MaskPoint[] }
export interface CompNode { id: string; kind: CompKind; x: number; y: number; params: Record<string, number | string>; mask?: MaskKey[] }
export interface CompEdge { from: string; to: string; port: string }
export interface CompGraph { nodes: CompNode[]; edges: CompEdge[] }
export type ParamDef = { key: string; label: string; def: number | string } & ({ min: number; max: number; step: number } | { options: [string, string][] } | { color: true } | { lut: true });
export interface CompDef { label: string; inputs: { id: string; label: string }[]; params: ParamDef[] }

const n = (key: string, label: string, def: number, min: number, max: number, step = 0.01): ParamDef => ({ key, label, def, min, max, step });
const IN = [{ id: 'in', label: 'Image' }];
export const COMP_DEFS: Record<CompKind, CompDef> = {
  source: { label: 'Rendu de la scène', inputs: [], params: [] },
  plate: { label: 'Image de fond', inputs: [], params: [] },
  depth: { label: 'Depth Map', inputs: [], params: [] },
  chroma: { label: 'Chroma Key', inputs: IN, params: [{ key: 'color', label: 'Couleur clé', def: '#00c840', color: true }, n('tol', 'Tolérance', 0.18, 0, 0.6), n('soft', 'Douceur', 0.1, 0.001, 0.5), n('spill', 'Anti-débordement', 0.8, 0, 1)] },
  mask: { label: 'Masque vectoriel', inputs: IN, params: [n('feather', 'Contour doux', 6, 0, 80, 1), { key: 'invert', label: 'Mode', def: 'in', options: [['in', 'Garder l’intérieur'], ['out', 'Garder l’extérieur']] }] },
  dof: { label: 'Profondeur de champ', inputs: [...IN, { id: 'depth', label: 'Profondeur' }], params: [n('focus', 'Mise au point', 0.7, 0, 1), n('range', 'Zone nette', 0.12, 0, 0.6), n('radius', 'Ouverture', 14, 0, 40, 0.5)] },
  flare: { label: 'Flare anamorphique', inputs: IN, params: [n('threshold', 'Seuil', 0.8, 0, 1), n('length', 'Longueur', 0.35, 0.02, 1), n('amount', 'Intensité', 0.8, 0, 3), { key: 'tint', label: 'Teinte', def: '#8fb4ff', color: true }] },
  glow: { label: 'Glow multi-passes', inputs: IN, params: [n('threshold', 'Seuil', 0.65, 0, 1), n('radius', 'Rayon', 0.6, 0, 1), n('amount', 'Intensité', 0.9, 0, 3)] },
  blur: { label: 'Flou gaussien', inputs: IN, params: [n('radius', 'Rayon', 6, 0, 60, 0.5)] },
  motion: { label: 'Motion Blur vectoriel', inputs: IN, params: [{ key: 'mode', label: 'Vecteurs', def: 'flow', options: [['flow', 'Flux optique (auto)'], ['dir', 'Direction fixe']] }, n('amount', 'Obturateur', 1, 0, 4), n('angle', 'Angle', 0, 0, 360, 1), n('dist', 'Distance', 20, 0, 120, 1)] },
  lut: { label: 'LUT cinéma .cube', inputs: IN, params: [{ key: 'lut', label: 'LUT', def: '', lut: true }, n('mix', 'Mélange', 1, 0, 1)] },
  color: { label: 'Étalonnage', inputs: IN, params: [n('exposure', 'Exposition', 0, -3, 3), n('contrast', 'Contraste', 1, 0, 2), n('sat', 'Saturation', 1, 0, 2), n('temp', 'Température', 0, -1, 1)] },
  merge: { label: 'Fusion', inputs: [{ id: 'in', label: 'Dessus' }, { id: 'bg', label: 'Dessous' }], params: [{ key: 'mode', label: 'Mode', def: '0', options: [['0', 'Normal'], ['1', 'Addition'], ['2', 'Écran'], ['3', 'Produit'], ['4', 'Incrustation']] }, n('mix', 'Opacité', 1, 0, 1)] },
  grain: { label: 'Grain pellicule', inputs: IN, params: [n('amount', 'Intensité', 0.08, 0, 0.5), n('size', 'Taille', 1.6, 1, 6, 0.1)] },
  vignette: { label: 'Vignettage', inputs: IN, params: [n('amount', 'Intensité', 0.5, 0, 1), n('radius', 'Rayon', 0.75, 0.2, 1.4)] },
  halation: { label: 'Halation pellicule', inputs: IN, params: [n('threshold', 'Seuil', 0.6, 0.1, 0.95), n('radius', 'Étendue', 0.5, 0, 1), n('amount', 'Intensité', 0.7, 0, 2)] },
  weave: { label: 'Tremblement de projection', inputs: IN, params: [n('amount', 'Amplitude', 0.6, 0, 4), n('speed', 'Vitesse', 1, 0.2, 3), n('dust', 'Poussières', 0.2, 0, 1)] },
  halftone: { label: 'Trame CMJN', inputs: IN, params: [n('dot', 'Taille du point', 6, 3, 40, 0.5), n('mix', 'Mélange', 1, 0, 1)] },
  engrave: { label: 'Gravure', inputs: IN, params: [n('lines', 'Écart des traits', 5, 3, 24, 0.5), n('angle', 'Angle', 35, 0, 90, 1), { key: 'ink', label: 'Encre', def: '#1c1a22', color: true }, { key: 'paper', label: 'Papier', def: '#f1ead8', color: true }, n('mix', 'Mélange', 1, 0, 1)] },
  output: { label: 'Sortie', inputs: IN, params: [] },
};
let cid = 0;
export const makeCompNode = (kind: CompKind, x: number, y: number, params: CompNode['params'] = {}, id?: string): CompNode => ({
  id: id || `c${Date.now().toString(36)}${cid++}`, kind, x, y, params: { ...Object.fromEntries(COMP_DEFS[kind].params.map((p) => [p.key, p.def])), ...params },
  ...(kind === 'mask' ? { mask: [{ time: 0, points: [{ x: 0.25, y: 0.15 }, { x: 0.75, y: 0.15 }, { x: 0.75, y: 0.85 }, { x: 0.25, y: 0.85 }] }] } : {}),
});
const chain = (kinds: [CompKind, CompNode['params']?][]): CompGraph => {
  const nodes = kinds.map(([k, p], i) => makeCompNode(k, 30 + i * 185, 60 + (i % 2) * 46, p, `n${i}`));
  return { nodes, edges: nodes.slice(1).map((nd, i) => ({ from: nodes[i].id, to: nd.id, port: 'in' })) };
};
export const COMP_PRESETS: Record<string, { name: string; build: () => CompGraph }> = {
  cinema: { name: 'Cinéma', build: () => chain([['source'], ['glow'], ['flare', { amount: 0.5 }], ['lut'], ['grain', { amount: 0.05 }], ['vignette'], ['output']]) },
  greenscreen: { name: 'Fond vert', build: () => { const g = chain([['source'], ['chroma'], ['merge'], ['color'], ['output']]); g.nodes.push(makeCompNode('plate', 215, 230, {}, 'bg')); g.edges.push({ from: 'bg', to: 'n2', port: 'bg' }); return g; } },
  dof: { name: 'Profondeur de champ', build: () => { const g = chain([['source'], ['dof'], ['vignette', { amount: 0.3 }], ['output']]); g.nodes.push(makeCompNode('depth', 30, 230, {}, 'z')); g.edges.push({ from: 'z', to: 'n1', port: 'depth' }); return g; } },
  speed: { name: 'Action rapide', build: () => chain([['source'], ['motion', { amount: 1.6 }], ['glow', { amount: 0.6 }], ['color', { contrast: 1.2, sat: 1.15 }], ['output']]) },
};

export function connectNodes(g: CompGraph, from: string, to: string, port: string): CompGraph {
  const t = g.nodes.find((x) => x.id === to), f = g.nodes.find((x) => x.id === from);
  if (!t || !f || f.kind === 'output' || !COMP_DEFS[t.kind].inputs.some((i) => i.id === port)) throw new Error('Connexion impossible');
  const seen = new Set<string>();
  const reaches = (id: string): boolean => id === to || (!seen.has(id) && (seen.add(id), g.edges.some((e) => e.to === id && reaches(e.from))));
  if (reaches(from)) throw new Error('Connexion refusée : elle créerait une boucle');
  return { ...g, edges: [...g.edges.filter((e) => !(e.to === to && e.port === port)), { from, to, port }] };
}
export function maskAt(keys: MaskKey[], t: number): MaskPoint[] {
  const k = [...keys].sort((a, b) => a.time - b.time);
  if (!k.length) return [];
  const i = k.findIndex((x) => x.time > t);
  if (i === 0) return k[0].points;
  if (i < 0) return k[k.length - 1].points;
  const a = k[i - 1], b = k[i], f = (t - a.time) / (b.time - a.time);
  if (a.points.length !== b.points.length) return a.points;
  return a.points.map((p, j) => ({ x: p.x + (b.points[j].x - p.x) * f, y: p.y + (b.points[j].y - p.y) * f }));
}

const rgb = (h: string | number) => { const v = parseInt(String(h).slice(1), 16); return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; };
const F = {
  copy: 'uniform sampler2D a; void main(){ o=texture(a,uv); }',
  chroma: `uniform sampler2D a; uniform vec3 key; uniform float tol,soft,spill;
vec2 cc(vec3 c){ return vec2(-.1687*c.r-.3313*c.g+.5*c.b, .5*c.r-.4187*c.g-.0813*c.b); }
void main(){ vec4 t=texture(a,uv); vec3 c=t.a>0.?t.rgb/t.a:vec3(0); float d=distance(cc(c),cc(key)); float m=smoothstep(tol,tol+soft,d);
 float hi=max(key.r,max(key.g,key.b)); if(key.g==hi) c.g=mix(c.g,min(c.g,(c.r+c.b)*.5),spill); else if(key.b==hi) c.b=mix(c.b,min(c.b,(c.r+c.g)*.5),spill); else c.r=mix(c.r,min(c.r,(c.g+c.b)*.5),spill);
 float al=t.a*m; o=vec4(c*al,al); }`,
  gauss: `uniform sampler2D a; uniform vec2 dir; uniform float r;
void main(){ if(r<.3){o=texture(a,uv);return;} float s=max(r*.5,.5); vec4 c=vec4(0); float w=0.; float st=max(1.,r/16.); for(int i=-16;i<=16;i++){ float x=float(i)*st; float g=exp(-x*x/(2.*s*s)); c+=texture(a,uv+dir*x)*g; w+=g; } o=c/w; }`,
  mask: 'uniform sampler2D a,m; uniform float inv; void main(){ float k=texture(m,uv).a; o=texture(a,uv)*mix(k,1.-k,inv); }',
  dof: `uniform sampler2D a,z; uniform float focus,range,radius,hasZ; uniform vec2 px;
float coc(vec2 p){ float d=hasZ>.5?texture(z,p).r:1.-abs(p.y-.5)*2.; return smoothstep(range,range+.35,abs(d-focus)); }
void main(){ float c0=coc(uv); vec4 s=texture(a,uv); float w=1.; for(int i=1;i<64;i++){ float f=float(i); float rr=sqrt(f/64.); float an=f*2.39996; vec2 q=uv+vec2(cos(an),sin(an))*rr*radius*px*max(c0,.02); float k=max(coc(q),step(rr*c0,.02)); k=c0>.01?max(k,.05):0.; s+=texture(a,q)*k; w+=k; } o=s/w; }`,
  bright: 'uniform sampler2D a; uniform float th; void main(){ vec4 c=texture(a,uv); float l=max(c.r,max(c.g,c.b)); o=c*smoothstep(th,min(1.,th+.2)+.001,l); }',
  down: 'uniform sampler2D a; uniform vec2 px; void main(){ o=(texture(a,uv)*4.+texture(a,uv+px)+texture(a,uv-px)+texture(a,uv+vec2(px.x,-px.y))+texture(a,uv+vec2(-px.x,px.y)))/8.; }',
  up: 'uniform sampler2D a,b; uniform vec2 px; uniform float k; void main(){ vec4 s=vec4(0); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ float w=(2.-abs(float(x)))*(2.-abs(float(y))); s+=texture(a,uv+vec2(x,y)*px)*w; } o=texture(b,uv)+s/16.*k; }',
  add: 'uniform sampler2D a,b; uniform float k; uniform vec3 tint; void main(){ vec4 c=texture(a,uv); vec3 g=texture(b,uv).rgb*tint*k; o=vec4(c.rgb+g,clamp(max(c.a,max(g.r,max(g.g,g.b))),0.,1.)); }',
  streak: 'uniform sampler2D a; uniform float len; void main(){ vec4 s=vec4(0); float w=0.; for(int i=-40;i<=40;i++){ float x=float(i)/40.; float g=exp(-abs(x)*4.); s+=texture(a,uv+vec2(x*len*.5,0.))*g; w+=g; } o=s/w*6.; }',
  flow: `uniform sampler2D a,b; uniform vec2 px; float L(sampler2D s,vec2 p){ return dot(texture(s,p).rgb,vec3(.299,.587,.114)); }
void main(){ float xx=.0005,yy=.0005,xy=0.,xt=0.,yt=0.; for(int j=-4;j<=4;j++)for(int i=-4;i<=4;i++){ vec2 p=uv+vec2(i,j)*px; float ix=(L(a,p+vec2(px.x,0.))-L(a,p-vec2(px.x,0.))+L(b,p+vec2(px.x,0.))-L(b,p-vec2(px.x,0.)))*.25; float iy=(L(a,p+vec2(0.,px.y))-L(a,p-vec2(0.,px.y))+L(b,p+vec2(0.,px.y))-L(b,p-vec2(0.,px.y)))*.25; float it=L(a,p)-L(b,p); xx+=ix*ix; yy+=iy*iy; xy+=ix*iy; xt+=ix*it; yt+=iy*it; }
 float d=xx*yy-xy*xy; vec2 v=vec2(-(yy*xt-xy*yt),-(xx*yt-xy*xt))/max(d,1e-7); float m=length(v); if(m>12.) v*=12./m; o=vec4(v*px,0.,1.); }`,
  vblur: 'uniform sampler2D a,v; uniform vec2 dir; uniform float k,fixedDir; void main(){ vec2 d=(fixedDir>.5?dir:texture(v,uv).xy)*k; vec4 s=vec4(0); for(int i=0;i<25;i++) s+=texture(a,uv+d*(float(i)/24.-.5)); o=s/25.; }',
  lut: 'uniform sampler2D a; uniform sampler3D l; uniform float mixv,n; void main(){ vec4 t=texture(a,uv); if(t.a<=0.){o=t;return;} vec3 c=clamp(t.rgb/t.a,0.,1.); vec3 g=texture(l,c*(n-1.)/n+.5/n).rgb; o=vec4(mix(c,g,mixv)*t.a,t.a); }',
  color: 'uniform sampler2D a; uniform float ex,co,sa,te; void main(){ vec4 t=texture(a,uv); if(t.a<=0.){o=t;return;} vec3 c=t.rgb/t.a*exp2(ex); c*=vec3(1.+te*.25,1.,1.-te*.25); c=(c-.5)*co+.5; float l=dot(c,vec3(.2126,.7152,.0722)); c=max(mix(vec3(l),c,sa),0.); o=vec4(c*t.a,t.a); }',
  merge: `uniform sampler2D a,b; uniform float mode,k; void main(){ vec4 s=texture(a,uv)*k,d=texture(b,uv); if(mode<.5){ o=s+d*(1.-s.a); return; } vec3 cs=s.a>0.?s.rgb/s.a:vec3(0), cd=d.a>0.?d.rgb/d.a:vec3(0); vec3 r=mode<1.5?cs+cd:mode<2.5?1.-(1.-cs)*(1.-cd):mode<3.5?cs*cd:mix(2.*cs*cd,1.-2.*(1.-cs)*(1.-cd),step(.5,cd)); o=vec4(s.rgb*(1.-d.a)+d.rgb*(1.-s.a)+r*s.a*d.a,s.a+d.a*(1.-s.a)); }`,
  grain: 'uniform sampler2D a; uniform float k,sz,t; uniform vec2 res; float h(vec2 p){ p=fract(p*vec2(123.34,456.21)+t*.137); p+=dot(p,p+45.32); return fract(p.x*p.y); } float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); } void main(){ vec4 c=texture(a,uv); vec2 p=uv*res/sz; float l=dot(c.rgb,vec3(.333)); float g=(vn(p)+vn(p*2.1+7.)-1.)*k*(1.2-l); o=vec4(max(c.rgb+g*c.a,0.),c.a); }',
  vignette: 'uniform sampler2D a; uniform float k,r,asp; void main(){ vec4 c=texture(a,uv); vec2 p=(uv-.5)*vec2(asp,1.)*2./max(asp,1.); o=vec4(c.rgb*(1.-k*smoothstep(r*.5,r+.5,length(p))),c.a); }',
};

export interface CompSources { main: TexImageSource; plate?: TexImageSource | null; depth?: TexImageSource | null }

export class CompositorEngine {
  kit: GLKit;
  private pool: Target[] = [];
  private used: Target[] = [];
  private tex = new Map<string, WebGLTexture>();
  private luts = new Map<string, { tex: WebGLTexture; n: number }>();
  private prev: Target | null = null;
  private mask2d = document.createElement('canvas');
  constructor(public canvas: HTMLCanvasElement = document.createElement('canvas')) { this.kit = new GLKit(canvas); }
  setLut(id: string, l: Lut3D) { if (!this.luts.has(id)) this.luts.set(id, { tex: this.kit.tex3d(l.size, l.data), n: l.size }); }
  hasLut(id: string) { return this.luts.has(id); }
  resetMotion() { if (this.prev) this.kit.free(this.prev); this.prev = null; }
  private rt(w = this.canvas.width, h = this.canvas.height): Target {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    const i = this.pool.findIndex((t) => t.w === w && t.h === h);
    const t = i >= 0 ? this.pool.splice(i, 1)[0] : this.kit.target(w, h);
    this.used.push(t); return t;
  }
  private load(k: string, s: TexImageSource) { const t = this.kit.upload(s, this.tex.get(k) || null); this.tex.set(k, t); return t; }

  render(g: CompGraph, src: CompSources, time = 0): void {
    const m = src.main as HTMLCanvasElement & HTMLVideoElement, W = m.videoWidth || m.width, H = m.videoHeight || m.height;
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; for (const t of this.pool) this.kit.free(t); this.pool = []; this.resetMotion(); }
    const K = this.kit, px = [1 / W, 1 / H], main = this.load('main', src.main);
    const plate = src.plate ? this.load('plate', src.plate) : null, depth = src.depth ? this.load('depth', src.depth) : null;
    const done = new Map<string, WebGLTexture>(), busy = new Set<string>();
    const blank = () => this.wipe(this.rt(4, 4)).tex;
    const input = (id: string, port: string) => { const e = g.edges.find((x) => x.to === id && x.port === port); return e ? ev(e.from) : null; };
    const ev = (id: string): WebGLTexture => {
      const hit = done.get(id); if (hit) return hit;
      const nd = g.nodes.find((x) => x.id === id);
      if (!nd || busy.has(id)) return blank();
      busy.add(id);
      const p = nd.params, N = (k: string) => Number(p[k] ?? 0);
      let r: WebGLTexture;
      if (nd.kind === 'source') r = main;
      else if (nd.kind === 'plate') r = plate || blank();
      else if (nd.kind === 'depth') r = depth || blank();
      else {
        const a = input(id, 'in') || blank(), out = this.rt(); r = out.tex;
        switch (nd.kind) {
          case 'chroma': K.pass(F.chroma, out, { a, key: rgb(p.color), tol: N('tol'), soft: N('soft'), spill: N('spill') }); break;
          case 'blur': this.gauss(a, out, N('radius'), px); break;
          case 'mask': {
            const c = this.mask2d, x = c.getContext('2d')!; c.width = W; c.height = H; const f = N('feather'); x.filter = f > 0 ? `blur(${f}px)` : 'none'; x.fillStyle = '#fff'; x.beginPath();
            maskAt(nd.mask || [], time).forEach((q, i) => (i ? x.lineTo(q.x * W, q.y * H) : x.moveTo(q.x * W, q.y * H))); x.closePath(); x.fill();
            K.pass(F.mask, out, { a, m: this.load(`mask-${id}`, c), inv: p.invert === 'out' ? 1 : 0 }); break;
          }
          case 'dof': { const hasInput = g.edges.some((e) => e.to === id && e.port === 'depth'), z = input(id, 'depth'); K.pass(F.dof, out, { a, z: z || blank(), hasZ: hasInput && depth ? 1 : 0, focus: N('focus'), range: N('range'), radius: N('radius'), px }); break; }
          case 'glow': {
            const lv: Target[] = []; let w = W / 2, h = H / 2; const b = this.rt(w, h); K.pass(F.bright, b, { a, th: N('threshold') }); lv.push(b);
            const cnt = 2 + Math.round(N('radius') * 5);
            for (let i = 1; i < cnt && Math.min(w, h) > 8; i++) { w /= 2; h /= 2; const t = this.rt(w, h), s = lv[i - 1]; K.pass(F.down, t, { a: s.tex, px: [1 / s.w, 1 / s.h] }); lv.push(t); }
            let u = lv[lv.length - 1]; for (let i = lv.length - 2; i >= 0; i--) { const t = this.rt(lv[i].w, lv[i].h); K.pass(F.up, t, { a: u.tex, b: lv[i].tex, px: [1 / u.w, 1 / u.h], k: 0.85 }); u = t; }
            K.pass(F.add, out, { a, b: u.tex, k: N('amount') * 0.6, tint: [1, 1, 1] }); break;
          }
          case 'flare': { const b = this.rt(W / 2, H / 4), s = this.rt(W / 2, H / 4); K.pass(F.bright, b, { a, th: N('threshold') }); K.pass(F.streak, s, { a: b.tex, len: N('length') }); K.pass(F.add, out, { a, b: s.tex, k: N('amount') * 0.35, tint: rgb(p.tint) }); break; }
          case 'motion': {
            if (p.mode === 'dir') { const an = (N('angle') * Math.PI) / 180; K.pass(F.vblur, out, { a, v: a, fixedDir: 1, k: N('amount'), dir: [(Math.cos(an) * N('dist')) / W, (Math.sin(an) * N('dist')) / H] }); break; }
            const w = W / 4, h = H / 4, cur = this.rt(w, h), sm = this.rt(w, h); K.pass(F.down, cur, { a, px }); this.gauss(cur.tex, sm, 3, [1 / cur.w, 1 / cur.h]);
            if (!this.prev || this.prev.w !== sm.w || this.prev.h !== sm.h) { this.resetMotion(); this.prev = K.target(sm.w, sm.h); K.pass(F.copy, this.prev, { a: sm.tex }); }
            const fl = this.rt(w, h), fs = this.rt(w, h); K.pass(F.flow, fl, { a: sm.tex, b: this.prev.tex, px: [1 / sm.w, 1 / sm.h] }); this.gauss(fl.tex, fs, 5, [1 / fl.w, 1 / fl.h]);
            K.pass(F.vblur, out, { a, v: fs.tex, fixedDir: 0, k: N('amount'), dir: [0, 0] }); K.pass(F.copy, this.prev, { a: sm.tex }); break;
          }
          case 'lut': { const l = this.luts.get(String(p.lut)); if (l) K.pass(F.lut, out, { a, l: { tex3d: l.tex }, n: l.n, mixv: N('mix') }); else K.pass(F.copy, out, { a }); break; }
          case 'color': K.pass(F.color, out, { a, ex: N('exposure'), co: N('contrast'), sa: N('sat'), te: N('temp') }); break;
          case 'merge': K.pass(F.merge, out, { a, b: input(id, 'bg') || blank(), mode: N('mode'), k: N('mix') }); break;
          case 'grain': K.pass(F.grain, out, { a, k: N('amount'), sz: N('size'), t: Math.floor(time * 24) % 97, res: [W, H] }); break;
          case 'vignette': K.pass(F.vignette, out, { a, k: N('amount'), r: N('radius'), asp: W / H }); break;
          case 'halation': { const b = this.rt(W / 2, H / 2), u = this.rt(W / 2, H / 2), d = this.rt(W / 2, H / 2), e = this.rt(W / 2, H / 2), q = 0.012 + N('radius') * 0.05, ar = H / W; K.pass(F_BRIGHT, b, { t: a, th: N('threshold') }); K.pass(F_BLUR, u, { t: b.tex, d: [q * ar, 0] }); K.pass(F_BLUR, d, { t: u.tex, d: [0, q] }); K.pass(F_BLUR, u, { t: b.tex, d: [q * 0.3 * ar, 0] }); K.pass(F_BLUR, e, { t: u.tex, d: [0, q * 0.3] }); K.pass(F_HALATION, out, { t: a, b: d.tex, b2: e.tex, k: N('amount') }); break; }
          case 'weave': { const w = weaveAt(time, N('amount'), N('speed')), u = this.rt(); K.pass(F_WEAVE, u, { t: a, w: [w.x, w.y, w.r], asp: W / H }); K.pass(F_DUST, out, { t: u.tex, k: N('dust'), f: Math.floor(time * 24) % 4096, px: [W, H] }); break; }
          case 'halftone': K.pass(F_HALFTONE, out, { t: a, px: [W, H], dot_: N('dot'), k: N('mix') }); break;
          case 'engrave': K.pass(F_ENGRAVE, out, { t: a, px: [W, H], sp: N('lines'), ang: (N('angle') * Math.PI) / 180, k: N('mix'), ink: hex3(String(p.ink)), paper: hex3(String(p.paper)) }); break;
          default: K.pass(F.copy, out, { a });
        }
      }
      busy.delete(id); done.set(id, r); return r;
    };
    const o = g.nodes.find((x) => x.kind === 'output');
    K.pass(F.copy, null, { a: o ? ev(o.id) : main });
    this.pool.push(...this.used); this.used = [];
  }
  private wipe(t: Target) { const gl = this.kit.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return t; }
  private gauss(a: WebGLTexture, out: Target, r: number, px: number[]) { const t = this.rt(out.w, out.h); this.kit.pass(F.gauss, t, { a, dir: [px[0], 0], r }); this.kit.pass(F.gauss, out, { a: t.tex, dir: [0, px[1]], r }); }
  dispose() { this.kit.dispose(); }
}
