import { GLKit, Target } from './gl';

export type FluidLook = 'fire' | 'smoke' | 'explosion' | 'magic' | 'cloud' | 'water';
export interface FluidEmitter { x: number; y: number; radius: number; vx: number; vy: number; density: number; heat: number; burst?: boolean }
export interface FluidSettings { look: FluidLook; buoyancy: number; vorticity: number; dissipation: number; velocityDamping: number; windX: number; colorA: string; colorB: string; pixelSteps: number; emitters: FluidEmitter[] }

const E0 = { x: 0.5, y: 0.1, radius: 0.05, vx: 0, vy: 0.5, density: 1, heat: 1 };
export const FLUID_PRESETS: Record<FluidLook, { name: string } & FluidSettings> = {
  fire: { name: 'Feu', look: 'fire', buoyancy: 1.5, vorticity: 0.35, dissipation: 1.5, velocityDamping: 0.3, windX: 0, colorA: '#ffd257', colorB: '#d8330a', pixelSteps: 0, emitters: [E0] },
  smoke: { name: 'Fumée volumétrique', look: 'smoke', buoyancy: 0.7, vorticity: 0.3, dissipation: 0.35, velocityDamping: 0.2, windX: 0.05, colorA: '#d8d8dc', colorB: '#3a3a40', pixelSteps: 0, emitters: [{ ...E0, heat: 0.7, density: 0.8 }] },
  explosion: { name: 'Explosion', look: 'explosion', buoyancy: 0.9, vorticity: 0.5, dissipation: 1.1, velocityDamping: 0.8, windX: 0, colorA: '#ffe9a8', colorB: '#a82a08', pixelSteps: 0, emitters: [{ x: 0.5, y: 0.4, radius: 0.09, vx: 0, vy: 0, density: 3, heat: 3, burst: true }] },
  magic: { name: 'Magie liquide', look: 'magic', buoyancy: 0.15, vorticity: 0.8, dissipation: 0.6, velocityDamping: 0.15, windX: 0, colorA: '#c6f7ff', colorB: '#5b2bd6', pixelSteps: 0, emitters: [{ x: 0.3, y: 0.5, radius: 0.04, vx: 0.7, vy: 0.25, density: 1, heat: 0.4 }, { x: 0.7, y: 0.5, radius: 0.04, vx: -0.7, vy: -0.25, density: 1, heat: 0.4 }] },
  cloud: { name: 'Nuages', look: 'cloud', buoyancy: 0.08, vorticity: 0.2, dissipation: 0.55, velocityDamping: 0.12, windX: 0.14, colorA: '#ffffff', colorB: '#8b98ad', pixelSteps: 0, emitters: [{ x: 0.22, y: 0.42, radius: 0.09, vx: 0.35, vy: 0.12, density: 0.3, heat: 0.25 }, { x: 0.5, y: 0.5, radius: 0.11, vx: 0.25, vy: 0.16, density: 0.3, heat: 0.25 }] },
  water: { name: 'Éclaboussure', look: 'water', buoyancy: -1.7, vorticity: 0.1, dissipation: 0.5, velocityDamping: 0.05, windX: 0, colorA: '#e6fbff', colorB: '#1c6fb8', pixelSteps: 0, emitters: [{ x: 0.5, y: 0.12, radius: 0.045, vx: 0, vy: 1.6, density: 1.2, heat: 1 }] },
};

const S = {
  advect: 'uniform sampler2D v,s,ob; uniform float dt,diss,asp; void main(){ vec2 p=uv-dt*texture(v,uv).xy*vec2(1./asp,1.); o=texture(s,p)/(1.+diss*dt)*(1.-texture(ob,uv).a); }',
  force: `uniform sampler2D v,d; uniform float dt,buoy,wind; void main(){ vec4 q=texture(d,uv); vec2 u=texture(v,uv).xy; u.y+=dt*buoy*(q.y-.12*q.x*sign(buoy)); u.x+=dt*wind; o=vec4(u,0.,1.); }`,
  splat: 'uniform sampler2D s; uniform vec2 c; uniform float r,asp,add; uniform vec4 val; void main(){ vec2 p=(uv-c)*vec2(asp,1.); float g=exp(-dot(p,p)/(r*r)); vec4 b=texture(s,uv); o=add>.5?b+val*g:vec4(mix(b.xy,val.xy,g*.6),0.,1.); }',
  blast: 'uniform sampler2D s; uniform vec2 c; uniform float r,asp,k; void main(){ vec2 p=(uv-c)*vec2(asp,1.); float l=length(p); float g=exp(-l*l/(r*r*4.)); float a=atan(p.y,p.x); o=vec4(texture(s,uv).xy+p/max(l,.001)*g*k*(1.+.35*sin(a*7.)+.25*sin(a*13.+1.7)),0.,1.); }',
  curl: 'uniform sampler2D v; uniform vec2 px; void main(){ o=vec4(texture(v,uv+vec2(px.x,0)).y-texture(v,uv-vec2(px.x,0)).y-texture(v,uv+vec2(0,px.y)).x+texture(v,uv-vec2(0,px.y)).x,0.,0.,1.)*.5; }',
  vort: 'uniform sampler2D v,c; uniform vec2 px; uniform float k,dt; void main(){ float l=texture(c,uv-vec2(px.x,0)).x,r=texture(c,uv+vec2(px.x,0)).x,b=texture(c,uv-vec2(0,px.y)).x,t=texture(c,uv+vec2(0,px.y)).x,m=texture(c,uv).x; vec2 n=vec2(abs(r)-abs(l),abs(t)-abs(b)); n/=length(n)+1e-4; o=vec4(texture(v,uv).xy+vec2(n.y,-n.x)*m*k*dt*60.,0.,1.); }',
  div: 'uniform sampler2D v,ob; uniform vec2 px; vec2 V(vec2 p){ return texture(ob,p).a>.5||p.x<0.||p.x>1.||p.y<0.?vec2(0):texture(v,p).xy; } void main(){ o=vec4(.5*(V(uv+vec2(px.x,0)).x-V(uv-vec2(px.x,0)).x+V(uv+vec2(0,px.y)).y-V(uv-vec2(0,px.y)).y),0.,0.,1.); }',
  press: 'uniform sampler2D p,d,ob; uniform vec2 px; float P(vec2 q,float c){ return texture(ob,q).a>.5?c:texture(p,q).x; } void main(){ float c=texture(p,uv).x; o=vec4((P(uv+vec2(px.x,0),c)+P(uv-vec2(px.x,0),c)+P(uv+vec2(0,px.y),c)+P(uv-vec2(0,px.y),c)-texture(d,uv).x)*.25,0.,0.,1.); }',
  grad: 'uniform sampler2D v,p,ob; uniform vec2 px; float P(vec2 q,float c){ return texture(ob,q).a>.5?c:texture(p,q).x; } void main(){ float c=texture(p,uv).x; vec2 g=vec2(P(uv+vec2(px.x,0),c)-P(uv-vec2(px.x,0),c),P(uv+vec2(0,px.y),c)-P(uv-vec2(0,px.y),c))*.5; o=vec4((texture(v,uv).xy-g)*(1.-texture(ob,uv).a),0.,1.); }',
  show: `uniform sampler2D d; uniform float look,steps; uniform vec3 A,B; uniform vec2 px;
void main(){ vec4 q=texture(d,uv); float n=max(q.x,0.),h=max(q.y,0.); vec3 c; float a;
 if(look<.5){ float t=clamp(h*1.25,0.,1.); a=smoothstep(.04,.45,h); c=mix(B*.55,B,smoothstep(.05,.4,t)); c=mix(c,A,smoothstep(.35,.8,t)); c=mix(c,vec3(1.,.98,.9),smoothstep(.85,1.25,h)); }
 else if(look<1.5){ float g=texture(d,uv+px*2.).x-texture(d,uv-px*2.).x; a=1.-exp(-n*2.2); c=mix(B,A,clamp(.45-g*1.6+.25*(1.-a),0.,1.)); }
 else if(look<2.5){ float s=1.-exp(-n*1.8); float f=smoothstep(.12,1.1,h); a=max(s*.9,f); vec3 sm=mix(vec3(.09,.085,.09),vec3(.3,.28,.27),clamp(texture(d,uv-px*2.).x-n+.4,0.,1.)); c=mix(sm,mix(B,A,smoothstep(.3,1.4,h)),f); }
 else if(look>3.5&&look<4.5){ float g=texture(d,uv+px*3.).x-texture(d,uv-px*3.).x; a=1.-exp(-n*1.3); c=mix(B,A,clamp(.72-g*2.2-n*.12,0.,1.)); }
 else { a=smoothstep(look>4.5?.18:.02,look>4.5?.4:.7,n); c=mix(B,A,smoothstep(.25,1.1,n)); if(look>4.5){ float g=texture(d,uv+px*1.5).x-texture(d,uv-px*1.5).x; c+=clamp(-g*2.,0.,.5); } }
 if(steps>1.){ c=floor(c*steps+.5)/steps; a=step(.45,a); } a=clamp(a,0.,1.); o=vec4(clamp(c,0.,1.)*a,a); }`,
};
const LOOKS: FluidLook[] = ['fire', 'smoke', 'explosion', 'magic', 'cloud', 'water'];
const rgb = (h: string) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; };

/** Navier-Stokes incompressible (stable fluids + confinement de vorticité) sur GPU, à pas fixe donc reproductible. */
export class FluidEngine {
  kit: GLKit;
  time = 0;
  private a!: Record<'v' | 'd' | 'p', [Target, Target]>;
  private c!: Target; private dv!: Target;
  private ob: WebGLTexture;
  constructor(public canvas: HTMLCanvasElement, public simH = 160) {
    this.kit = new GLKit(canvas);
    this.ob = this.kit.upload(new ImageData(2, 2));
    this.reset();
  }
  reset() {
    const w = Math.round((this.simH * this.canvas.width) / this.canvas.height), h = this.simH, k = this.kit;
    if (this.a) { Object.values(this.a).flat().forEach((t) => k.free(t)); k.free(this.c); k.free(this.dv); }
    const pr = (s = 1): [Target, Target] => [k.target(w * s, h * s), k.target(w * s, h * s)];
    this.a = { v: pr(), d: pr(2), p: pr() }; this.c = k.target(w, h); this.dv = k.target(w, h); this.time = 0;
  }
  /** L'alpha de l'image devient un obstacle solide. */
  setObstacle(src: TexImageSource | null) { this.ob = this.kit.upload(src || new ImageData(2, 2), this.ob); }
  private run(k: 'v' | 'd' | 'p', f: string, u: Parameters<GLKit['pass']>[2]) { const x = this.a[k]; this.kit.pass(f, x[1], u); x.reverse(); }
  splat(x: number, y: number, vx: number, vy: number, r: number, density: number, heat: number) {
    const asp = this.canvas.width / this.canvas.height, c = [x, y];
    if (vx || vy) this.run('v', S.splat, { s: this.a.v[0].tex, c, r, asp, add: 0, val: [vx, vy, 0, 1] });
    this.run('d', S.splat, { s: this.a.d[0].tex, c, r, asp, add: 1, val: [density, heat, 0, 0] });
  }
  step(s: FluidSettings, dt = 1 / 60) {
    const { v, d } = this.a, asp = this.canvas.width / this.canvas.height, px = [1 / v[0].w, 1 / v[0].h], ob = this.ob;
    for (const e of s.emitters) {
      if (e.burst) { if (this.time === 0) { this.splat(e.x, e.y, 0, 0, e.radius, e.density, e.heat); this.run('v', S.blast, { s: v[0].tex, c: [e.x, e.y], r: e.radius, asp, k: 1.6 }); } }
      else { const w = Math.sin(this.time * 9.1) * 0.12 + Math.sin(this.time * 23.7) * 0.07; this.splat(e.x, e.y, e.vx + w, e.vy, e.radius, e.density * dt * 14, e.heat * dt * 14); }
    }
    this.run('v', S.force, { v: v[0].tex, d: d[0].tex, dt, buoy: s.buoyancy, wind: s.windX });
    this.kit.pass(S.curl, this.c, { v: v[0].tex, px });
    this.run('v', S.vort, { v: v[0].tex, c: this.c.tex, px, k: s.vorticity, dt });
    this.kit.pass(S.div, this.dv, { v: v[0].tex, ob, px });
    for (let i = 0; i < 36; i++) this.run('p', S.press, { p: this.a.p[0].tex, d: this.dv.tex, ob, px });
    this.run('v', S.grad, { v: v[0].tex, p: this.a.p[0].tex, ob, px });
    this.run('v', S.advect, { v: v[0].tex, s: v[0].tex, ob, dt, diss: s.velocityDamping, asp });
    this.run('d', S.advect, { v: v[0].tex, s: d[0].tex, ob, dt, diss: s.dissipation, asp });
    this.time += dt;
  }
  draw(s: FluidSettings) { const d = this.a.d[0]; this.kit.pass(S.show, null, { d: d.tex, look: LOOKS.indexOf(s.look), steps: s.pixelSteps, A: rgb(s.colorA), B: rgb(s.colorB), px: [1 / d.w, 1 / d.h] }); }
  /** Rejoue la simulation depuis zéro et capture `frames` images. */
  async bake(s: FluidSettings, frames: number, fps: number, warmupSec = 0, onProgress?: (p: number) => void, onStep?: (time: number) => void): Promise<ImageData[]> {
    this.reset(); const out: ImageData[] = [], sub = Math.max(1, Math.round(60 / fps));
    for (let i = 0; i < Math.round(warmupSec * 60); i++) { onStep?.(this.time); this.step(s); }
    for (let f = 0; f < frames; f++) {
      for (let i = 0; i < sub; i++) { onStep?.(this.time); this.step(s, 1 / fps / sub); }
      this.draw(s); out.push(this.kit.read()); onProgress?.((f + 1) / frames);
      if (f % 4 === 3) await new Promise((r) => setTimeout(r, 0));
    }
    return out;
  }
  dispose() { this.kit.dispose(); }
}
