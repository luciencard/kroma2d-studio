import { ParticlePreset } from '../types/studio';

export interface ScriptPresetDef {
  id: string;
  name: string;
  description: string;
  code: string;
}

export interface KromaScriptAPI {
  width: number;
  height: number;
  frameCount: number;
  activeFrameIndex: number;
  setPixel: (x: number, y: number, hexColor: string) => void;
  getPixel: (x: number, y: number) => string;
  clear: (hexColor?: string) => void;
  drawLine: (x0: number, y0: number, x1: number, y1: number, hexColor: string, size?: number) => void;
  drawRect: (x: number, y: number, w: number, h: number, hexColor: string, filled?: boolean) => void;
  drawEllipse: (cx: number, cy: number, rx: number, ry: number, hexColor: string, filled?: boolean) => void;
  noise2D: (x: number, y: number, seed?: number) => number;
  fbm2D: (x: number, y: number, octaves?: number, seed?: number) => number;
  applyOutline: (hexColor?: string, thickness?: 1 | 2) => void;
  paletteSwap: (fromHex: string, toHex: string, tolerance?: number) => void;
  addFrame: (duplicate?: boolean) => void;
  selectFrame: (idx: number) => void;
  generateParticles: (preset: ParticlePreset, color?: string, frames?: number) => void;
  addHitbox: (name: string, x: number, y: number, w: number, h: number) => void;
  log: (...args: any[]) => void;
}

export interface ScriptExecutionResult {
  ok: boolean;
  logs: string[];
  error?: string;
  durationMs: number;
}

/** Deterministic 2D value noise (0..1) */
export function valueNoise2D(x: number, y: number, seed = 42): number {
  const hash = (ix: number, iy: number) => {
    const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Fractal Brownian Motion noise (0..1) */
export function fbm2D(x: number, y: number, octaves = 4, seed = 42): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += valueNoise2D(x * freq, y * freq, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return val / Math.max(1e-5, norm);
}

/** Lightweight TypeScript syntax stripper for Script Studio */
export function stripBasicTypeScript(code: string): string {
  return code
    .replace(/\binterface\s+\w+\s*\{[\s\S]*?\}/g, '')
    .replace(/\btype\s+\w+\s*=\s*[^;]+;/g, '')
    .replace(/\bas\s+[A-Za-z0-9_<>\[\]| ]+/g, '')
    .replace(/:\s*(number|string|boolean|void|any|unknown|string\[\]|number\[\])(?=\s*[,)=;])/g, '');
}

/** Execute user JS/TS script safely against the Kroma2D Scripting API */
export function executeKromaScript(
  code: string,
  api: Omit<KromaScriptAPI, 'log' | 'noise2D' | 'fbm2D'>
): ScriptExecutionResult {
  const logs: string[] = [];
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const fullApi: KromaScriptAPI = {
    ...api,
    noise2D: valueNoise2D,
    fbm2D,
    log: (...args: any[]) => {
      logs.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '));
    },
  };

  try {
    const jsCode = stripBasicTypeScript(code);
    const fn = new Function('kroma', 'Math', `"use strict";\n${jsCode}`);
    fn(fullApi, Math);
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return { ok: true, logs, durationMs: Number((t1 - t0).toFixed(2)) };
  } catch (err: any) {
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      ok: false,
      logs,
      error: String(err?.message || err),
      durationMs: Number((t1 - t0).toFixed(2)),
    };
  }
}

export const BUILTIN_SCRIPTS: ScriptPresetDef[] = [
  {
    id: 'preset-fbm-clouds',
    name: 'Nuages / Bruit FBM',
    description: 'Génère une texture seamless en bruit fractal monochrome.',
    code: `// Texture procédurale FBM (JS / TS léger)
const w: number = kroma.width;
const h: number = kroma.height;
kroma.clear('#18181a');

for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const n = kroma.fbm2D(x * 0.14, y * 0.14, 4, 12);
    if (n > 0.62) kroma.setPixel(x, y, '#f4f4f5');
    else if (n > 0.50) kroma.setPixel(x, y, '#a1a1aa');
    else if (n > 0.38) kroma.setPixel(x, y, '#52525b');
  }
}
kroma.log('Texture FBM générée:', w + 'x' + h);`,
  },
  {
    id: 'preset-fire-loop',
    name: 'Boucle Feu Pixel (4f)',
    description: 'Crée 4 frames d’étincelles/flammes procédurales.',
    code: `// Flamme procédurale simple
const cx = Math.floor(kroma.width / 2);
for (let f = 0; f < 4; f++) {
  if (f > 0) kroma.addFrame(false);
  kroma.selectFrame(kroma.activeFrameIndex);
  kroma.clear();
  for (let y = 4; y < kroma.height - 2; y++) {
    const t = 1 - y / kroma.height;
    for (let x = 2; x < kroma.width - 2; x++) {
      const dist = Math.abs(x - cx) / (kroma.width * 0.35);
      const n = kroma.noise2D(x * 0.25, (y + f * 3) * 0.22, 99);
      const heat = (1 - dist) * (1 - t * 0.7) * 0.8 + n * 0.5;
      if (heat > 0.92) kroma.setPixel(x, y, '#fafafa');
      else if (heat > 0.76) kroma.setPixel(x, y, '#d4d4d8');
      else if (heat > 0.58) kroma.setPixel(x, y, '#71717a');
    }
  }
}
kroma.log('4 frames flamme générées.');`,
  },
  {
    id: 'preset-outline-hitbox',
    name: 'Contour + Hitbox Auto',
    description: 'Ajoute un contour 1px et une hitbox centrée sur la frame active.',
    code: `// Automation Game Dev
kroma.applyOutline('#0a0a0c', 1);
const pad = Math.max(2, Math.floor(kroma.width * 0.2));
kroma.addHitbox('AttackBox', pad, pad, kroma.width - pad * 2, kroma.height - pad * 2);
kroma.log('Contour 1px et Hitbox ajoutés!');`,
  },
  {
    id: 'preset-checker-tile',
    name: 'Tuile Damier RPG',
    description: 'Génère une tuile de sol propre avec bordure.',
    code: `const s = 4;
for (let y = 0; y < kroma.height; y++) {
  for (let x = 0; x < kroma.width; x++) {
    const odd = (Math.floor(x / s) + Math.floor(y / s)) % 2 === 0;
    kroma.setPixel(x, y, odd ? '#3f3f46' : '#27272a');
  }
}
kroma.drawRect(0, 0, kroma.width - 1, kroma.height - 1, '#71717a', false);
kroma.log('Tuile RPG prête.');`,
  },
];
