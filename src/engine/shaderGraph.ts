import {
  ShaderEdge,
  ShaderExportTarget,
  ShaderGraphState,
  ShaderNode,
  ShaderNodeKind,
  ShaderNodePort,
  ShaderPortType,
} from '../types/v5';

export interface ShaderNodeCatalogEntry {
  kind: ShaderNodeKind;
  label: string;
  category: 'Entrée' | 'Math & UV' | 'Effets VFX' | 'Sortie';
  inputs: ShaderNodePort[];
  outputs: ShaderNodePort[];
  defaultParams: Record<string, any>;
}

export const PORT_COLORS: Record<ShaderPortType, string> = {
  float: '#a1a1aa',
  vec2: '#71717a',
  color: '#e4e4e7',
  texture: '#d4d4d8',
};

export const SHADER_NODE_CATALOG: ShaderNodeCatalogEntry[] = [
  { kind: 'spriteTex', label: 'Texture Sprite', category: 'Entrée', inputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], outputs: [{ id: 'color', name: 'RGBA', type: 'color' }], defaultParams: {} },
  { kind: 'uv', label: 'UV Coords', category: 'Entrée', inputs: [], outputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], defaultParams: {} },
  { kind: 'time', label: 'Temps (u_time)', category: 'Entrée', inputs: [], outputs: [{ id: 'val', name: 't', type: 'float' }], defaultParams: { speed: 1.0 } },
  { kind: 'mouse', label: 'Souris', category: 'Entrée', inputs: [], outputs: [{ id: 'uv', name: 'Pos', type: 'vec2' }], defaultParams: {} },
  { kind: 'noise', label: 'Bruit Procédural', category: 'Entrée', inputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], outputs: [{ id: 'val', name: 'Val', type: 'float' }, { id: 'color', name: 'RGBA', type: 'color' }], defaultParams: { mode: 'simplex', scale: 6.0, speed: 0.6 } },
  { kind: 'normalMap', label: 'Normal Map', category: 'Entrée', inputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], outputs: [{ id: 'color', name: 'Nrm', type: 'color' }], defaultParams: {} },
  { kind: 'depthMap', label: 'Depth Map', category: 'Entrée', inputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], outputs: [{ id: 'val', name: 'Depth', type: 'float' }], defaultParams: {} },
  { kind: 'colorConst', label: 'Couleur', category: 'Entrée', inputs: [], outputs: [{ id: 'color', name: 'RGBA', type: 'color' }], defaultParams: { color: '#ff6622' } },
  { kind: 'floatConst', label: 'Float', category: 'Entrée', inputs: [], outputs: [{ id: 'val', name: 'Val', type: 'float' }], defaultParams: { value: 0.5 } },
  { kind: 'math', label: 'Math / Sin / Lerp', category: 'Math & UV', inputs: [{ id: 'a', name: 'A', type: 'float' }, { id: 'b', name: 'B', type: 'float' }], outputs: [{ id: 'val', name: 'Out', type: 'float' }], defaultParams: { op: 'sin', b: 1.0 } },
  { kind: 'uvDistort', label: 'Distorsion UV', category: 'Math & UV', inputs: [{ id: 'uv', name: 'UV', type: 'vec2' }, { id: 'amount', name: 'Force', type: 'float' }], outputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], defaultParams: { strength: 0.04, scale: 8.0, speed: 1.8 } },
  { kind: 'wave', label: 'Vagues Eau/Vent', category: 'Math & UV', inputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], outputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], defaultParams: { freq: 14.0, amp: 0.025, speed: 3.0 } },
  { kind: 'pixelate', label: 'Pixelisation Dyn.', category: 'Math & UV', inputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], outputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], defaultParams: { pixels: 32 } },
  { kind: 'polar', label: 'Coord. Polaires', category: 'Math & UV', inputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], outputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], defaultParams: { swirl: 1.8 } },
  { kind: 'dissolve', label: 'Dissolution (Feu)', category: 'Effets VFX', inputs: [{ id: 'color', name: 'RGBA', type: 'color' }, { id: 'mask', name: 'Bruit', type: 'float' }], outputs: [{ id: 'color', name: 'RGBA', type: 'color' }], defaultParams: { threshold: 0.45, edgeWidth: 0.09, edgeColor: '#ff7722', animated: true } },
  { kind: 'hologram', label: 'Hologramme', category: 'Effets VFX', inputs: [{ id: 'color', name: 'RGBA', type: 'color' }], outputs: [{ id: 'color', name: 'RGBA', type: 'color' }], defaultParams: { tint: '#80e5ff', scanlines: 70, flicker: 0.25 } },
  { kind: 'glitch', label: 'Glitch / RGB Split', category: 'Effets VFX', inputs: [{ id: 'uv', name: 'UV', type: 'vec2' }], outputs: [{ id: 'color', name: 'RGBA', type: 'color' }], defaultParams: { intensity: 0.022, speed: 7.0 } },
  { kind: 'bloom', label: 'Lueur / Bloom HDR', category: 'Effets VFX', inputs: [{ id: 'color', name: 'RGBA', type: 'color' }], outputs: [{ id: 'color', name: 'RGBA', type: 'color' }], defaultParams: { threshold: 0.55, intensity: 1.15 } },
  { kind: 'waterReflect', label: 'Reflets Eau 2D', category: 'Effets VFX', inputs: [{ id: 'color', name: 'RGBA', type: 'color' }], outputs: [{ id: 'color', name: 'RGBA', type: 'color' }], defaultParams: { waterLine: 0.65, ripple: 0.02, tint: '#6ca8cc' } },
  { kind: 'aura', label: 'Aura / Énergie', category: 'Effets VFX', inputs: [{ id: 'color', name: 'RGBA', type: 'color' }], outputs: [{ id: 'color', name: 'RGBA', type: 'color' }], defaultParams: { color: '#d4d4ff', speed: 3.0, intensity: 0.9 } },
  { kind: 'glowOutline', label: 'Contour Lumineux', category: 'Effets VFX', inputs: [{ id: 'color', name: 'RGBA', type: 'color' }], outputs: [{ id: 'color', name: 'RGBA', type: 'color' }], defaultParams: { color: '#ffffff', radius: 2.0 } },
  { kind: 'paletteRemap', label: 'Remappage Palette', category: 'Effets VFX', inputs: [{ id: 'color', name: 'RGBA', type: 'color' }], outputs: [{ id: 'color', name: 'RGBA', type: 'color' }], defaultParams: { dark: '#10141f', mid: '#637896', light: '#e8f4ff' } },
  { kind: 'output', label: 'Sortie Finale', category: 'Sortie', inputs: [{ id: 'color', name: 'RGBA', type: 'color' }], outputs: [], defaultParams: {} },
];

export function getNodeDef(kind: ShaderNodeKind): ShaderNodeCatalogEntry {
  return SHADER_NODE_CATALOG.find((n) => n.kind === kind) || SHADER_NODE_CATALOG[0];
}

function hexToGlslVec3(hex: string): string {
  const c = (hex || '#ffffff').replace('#', '');
  const r = (parseInt(c.slice(0, 2) || 'ff', 16) / 255).toFixed(3);
  const g = (parseInt(c.slice(2, 4) || 'ff', 16) / 255).toFixed(3);
  const b = (parseInt(c.slice(4, 6) || 'ff', 16) / 255).toFixed(3);
  return `vec3(${r}, ${g}, ${b})`;
}

export const SHADER_PRESETS: Record<string, { name: string; graph: ShaderGraphState }> = {
  fire: {
    name: 'Feu Procédural',
    graph: {
      activePreset: 'fire',
      nodes: [
        { id: 'n1', kind: 'uv', label: 'UV Coords', x: 40, y: 120, params: {} },
        { id: 'n2', kind: 'uvDistort', label: 'Distorsion Flamme', x: 240, y: 110, params: { strength: 0.045, scale: 9.0, speed: 3.4 } },
        { id: 'n3', kind: 'spriteTex', label: 'Texture Sprite', x: 450, y: 90, params: {} },
        { id: 'n4', kind: 'aura', label: 'Aura Feu', x: 660, y: 110, params: { color: '#ff6622', speed: 4.0, intensity: 1.1 } },
        { id: 'out', kind: 'output', label: 'Sortie Finale', x: 880, y: 120, params: {} },
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', fromPort: 'uv', toNode: 'n2', toPort: 'uv' },
        { id: 'e2', fromNode: 'n2', fromPort: 'uv', toNode: 'n3', toPort: 'uv' },
        { id: 'e3', fromNode: 'n3', fromPort: 'color', toNode: 'n4', toPort: 'color' },
        { id: 'e4', fromNode: 'n4', fromPort: 'color', toNode: 'out', toPort: 'color' },
      ],
    },
  },
  water: {
    name: 'Eau avec Reflets',
    graph: {
      activePreset: 'water',
      nodes: [
        { id: 'n1', kind: 'uv', label: 'UV Coords', x: 40, y: 120, params: {} },
        { id: 'n2', kind: 'spriteTex', label: 'Texture Sprite', x: 260, y: 110, params: {} },
        { id: 'n3', kind: 'waterReflect', label: 'Reflets Eau 2D', x: 500, y: 110, params: { waterLine: 0.62, ripple: 0.022, tint: '#6ca8cc' } },
        { id: 'out', kind: 'output', label: 'Sortie Finale', x: 750, y: 120, params: {} },
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', fromPort: 'uv', toNode: 'n2', toPort: 'uv' },
        { id: 'e2', fromNode: 'n2', fromPort: 'color', toNode: 'n3', toPort: 'color' },
        { id: 'e3', fromNode: 'n3', fromPort: 'color', toNode: 'out', toPort: 'color' },
      ],
    },
  },
  portal: {
    name: 'Portail Magique',
    graph: {
      activePreset: 'portal',
      nodes: [
        { id: 'n1', kind: 'uv', label: 'UV Coords', x: 40, y: 120, params: {} },
        { id: 'n2', kind: 'polar', label: 'Vortex Polaire', x: 240, y: 110, params: { swirl: 2.4 } },
        { id: 'n3', kind: 'spriteTex', label: 'Texture Sprite', x: 450, y: 100, params: {} },
        { id: 'n4', kind: 'bloom', label: 'Bloom HDR', x: 660, y: 110, params: { threshold: 0.4, intensity: 1.3 } },
        { id: 'out', kind: 'output', label: 'Sortie Finale', x: 870, y: 120, params: {} },
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', fromPort: 'uv', toNode: 'n2', toPort: 'uv' },
        { id: 'e2', fromNode: 'n2', fromPort: 'uv', toNode: 'n3', toPort: 'uv' },
        { id: 'e3', fromNode: 'n3', fromPort: 'color', toNode: 'n4', toPort: 'color' },
        { id: 'e4', fromNode: 'n4', fromPort: 'color', toNode: 'out', toPort: 'color' },
      ],
    },
  },
  ice: {
    name: 'Effet Gel / Glace',
    graph: {
      activePreset: 'ice',
      nodes: [
        { id: 'n1', kind: 'spriteTex', label: 'Texture Sprite', x: 80, y: 110, params: {} },
        { id: 'n2', kind: 'paletteRemap', label: 'Teinte Glace', x: 320, y: 110, params: { dark: '#102238', mid: '#58b4e6', light: '#e8faff' } },
        { id: 'n3', kind: 'glowOutline', label: 'Contour Givre', x: 560, y: 110, params: { color: '#b8f0ff', radius: 2.0 } },
        { id: 'out', kind: 'output', label: 'Sortie Finale', x: 800, y: 120, params: {} },
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', fromPort: 'color', toNode: 'n2', toPort: 'color' },
        { id: 'e2', fromNode: 'n2', fromPort: 'color', toNode: 'n3', toPort: 'color' },
        { id: 'e3', fromNode: 'n3', fromPort: 'color', toNode: 'out', toPort: 'color' },
      ],
    },
  },
  teleport: {
    name: 'Téléportation (Dissolve)',
    graph: {
      activePreset: 'teleport',
      nodes: [
        { id: 'n1', kind: 'spriteTex', label: 'Texture Sprite', x: 60, y: 60, params: {} },
        { id: 'n2', kind: 'noise', label: 'Bruit Voronoi', x: 60, y: 210, params: { mode: 'voronoi', scale: 7.0, speed: 0.4 } },
        { id: 'n3', kind: 'dissolve', label: 'Dissolution', x: 360, y: 110, params: { threshold: 0.48, edgeWidth: 0.1, edgeColor: '#ff8833', animated: true } },
        { id: 'n4', kind: 'hologram', label: 'Hologramme', x: 600, y: 110, params: { tint: '#99e6ff', scanlines: 64, flicker: 0.18 } },
        { id: 'out', kind: 'output', label: 'Sortie Finale', x: 830, y: 120, params: {} },
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', fromPort: 'color', toNode: 'n3', toPort: 'color' },
        { id: 'e2', fromNode: 'n2', fromPort: 'val', toNode: 'n3', toPort: 'mask' },
        { id: 'e3', fromNode: 'n3', fromPort: 'color', toNode: 'n4', toPort: 'color' },
        { id: 'e4', fromNode: 'n4', fromPort: 'color', toNode: 'out', toPort: 'color' },
      ],
    },
  },
  wind: {
    name: 'Vent dans le Feuillage',
    graph: {
      activePreset: 'wind',
      nodes: [
        { id: 'n1', kind: 'uv', label: 'UV Coords', x: 40, y: 120, params: {} },
        { id: 'n2', kind: 'wave', label: 'Vent Sinus', x: 260, y: 110, params: { freq: 10.0, amp: 0.03, speed: 2.6 } },
        { id: 'n3', kind: 'spriteTex', label: 'Texture Sprite', x: 500, y: 110, params: {} },
        { id: 'out', kind: 'output', label: 'Sortie Finale', x: 750, y: 120, params: {} },
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', fromPort: 'uv', toNode: 'n2', toPort: 'uv' },
        { id: 'e2', fromNode: 'n2', fromPort: 'uv', toNode: 'n3', toPort: 'uv' },
        { id: 'e3', fromNode: 'n3', fromPort: 'color', toNode: 'out', toPort: 'color' },
      ],
    },
  },
};

const GLSL_NOISE_LIB = `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float voronoiNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float minD = 1.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 nb = vec2(float(x), float(y));
      vec2 pt = vec2(hash21(i + nb), hash21(i + nb + 17.3));
      minD = min(minD, length(nb + pt - f));
    }
  }
  return clamp(minD, 0.0, 1.0);
}
`;

/** Compile a visual ShaderGraphState into a complete WebGL2 GLSL ES 3.00 fragment shader */
export function compileShaderGraphToGLSL(graph: ShaderGraphState): {
  fragmentShader: string;
  vertexShader: string;
  nodeOrder: string[];
} {
  const nodeMap = new Map<string, ShaderNode>(graph.nodes.map((n) => [n.id, n]));
  const incoming = (nodeId: string, portId: string): ShaderEdge | undefined =>
    graph.edges.find((e) => e.toNode === nodeId && e.toPort === portId);

  const visited = new Set<string>();
  const order: ShaderNode[] = [];
  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    for (const e of graph.edges) {
      if (e.toNode === id && nodeMap.has(e.fromNode)) visit(e.fromNode);
    }
    const n = nodeMap.get(id);
    if (n) order.push(n);
  };

  const outNode = graph.nodes.find((n) => n.kind === 'output') || graph.nodes[graph.nodes.length - 1];
  if (outNode) visit(outNode.id);

  const lines: string[] = [];
  const varName = (id: string, port: string) => `v_${id.replace(/[^a-zA-Z0-9]/g, '_')}_${port}`;
  const getInput = (nodeId: string, portId: string, fallback: string) => {
    const e = incoming(nodeId, portId);
    return e ? varName(e.fromNode, e.fromPort) : fallback;
  };

  for (const n of order) {
    const p = n.params || {};
    const v = (port: string) => varName(n.id, port);

    switch (n.kind) {
      case 'uv':
        lines.push(`vec2 ${v('uv')} = v_uv;`);
        break;
      case 'time':
        lines.push(`float ${v('val')} = u_time * ${Number(p.speed ?? 1).toFixed(3)};`);
        break;
      case 'mouse':
        lines.push(`vec2 ${v('uv')} = u_mouse;`);
        break;
      case 'floatConst':
        lines.push(`float ${v('val')} = ${Number(p.value ?? 0.5).toFixed(3)};`);
        break;
      case 'colorConst':
        lines.push(`vec4 ${v('color')} = vec4(${hexToGlslVec3(p.color || '#ffffff')}, 1.0);`);
        break;
      case 'noise': {
        const uvIn = getInput(n.id, 'uv', 'v_uv');
        const sc = Number(p.scale ?? 6).toFixed(2);
        const sp = Number(p.speed ?? 0.5).toFixed(2);
        const fn = p.mode === 'voronoi' || p.mode === 'cellular' ? 'voronoiNoise' : 'valueNoise';
        lines.push(`float ${v('val')} = ${fn}(${uvIn} * ${sc} + vec2(0.0, u_time * ${sp}));`);
        lines.push(`vec4 ${v('color')} = vec4(vec3(${v('val')}), 1.0);`);
        break;
      }
      case 'spriteTex': {
        const uvIn = getInput(n.id, 'uv', 'v_uv');
        lines.push(`vec4 ${v('color')} = texture(u_sprite, clamp(${uvIn}, 0.0, 1.0));`);
        break;
      }
      case 'normalMap': {
        const uvIn = getInput(n.id, 'uv', 'v_uv');
        lines.push(`vec4 ${v('color')} = texture(u_normal, clamp(${uvIn}, 0.0, 1.0));`);
        break;
      }
      case 'depthMap': {
        const uvIn = getInput(n.id, 'uv', 'v_uv');
        lines.push(`float ${v('val')} = texture(u_sprite, clamp(${uvIn}, 0.0, 1.0)).a;`);
        break;
      }
      case 'math': {
        const a = getInput(n.id, 'a', 'u_time');
        const b = getInput(n.id, 'b', Number(p.b ?? 1).toFixed(3));
        const op = p.op || 'sin';
        const expr =
          op === 'add' ? `(${a} + ${b})`
          : op === 'sub' ? `(${a} - ${b})`
          : op === 'mul' ? `(${a} * ${b})`
          : op === 'cos' ? `(cos(${a}) * 0.5 + 0.5)`
          : op === 'clamp' ? `clamp(${a}, 0.0, 1.0)`
          : `(sin(${a}) * 0.5 + 0.5)`;
        lines.push(`float ${v('val')} = ${expr};`);
        break;
      }
      case 'uvDistort': {
        const uvIn = getInput(n.id, 'uv', 'v_uv');
        const amt = getInput(n.id, 'amount', Number(p.strength ?? 0.04).toFixed(4));
        const sc = Number(p.scale ?? 8).toFixed(2);
        const sp = Number(p.speed ?? 1.8).toFixed(2);
        lines.push(`vec2 ${v('uv')} = ${uvIn} + (vec2(valueNoise(${uvIn} * ${sc} + u_time * ${sp}), valueNoise(${uvIn} * ${sc} - u_time * ${sp})) - 0.5) * ${amt} * 2.0;`);
        break;
      }
      case 'wave': {
        const uvIn = getInput(n.id, 'uv', 'v_uv');
        const freq = Number(p.freq ?? 12).toFixed(2);
        const amp = Number(p.amp ?? 0.025).toFixed(4);
        const sp = Number(p.speed ?? 2.8).toFixed(2);
        lines.push(`vec2 ${v('uv')} = ${uvIn} + vec2(sin(${uvIn}.y * ${freq} + u_time * ${sp}) * ${amp} * (1.0 - ${uvIn}.y), 0.0);`);
        break;
      }
      case 'pixelate': {
        const uvIn = getInput(n.id, 'uv', 'v_uv');
        const px = Math.max(4, Number(p.pixels ?? 32)).toFixed(1);
        lines.push(`vec2 ${v('uv')} = floor(${uvIn} * ${px}) / ${px};`);
        break;
      }
      case 'polar': {
        const uvIn = getInput(n.id, 'uv', 'v_uv');
        const sw = Number(p.swirl ?? 1.8).toFixed(3);
        lines.push(`vec2 d_${n.id} = ${uvIn} - 0.5; float r_${n.id} = length(d_${n.id}); float a_${n.id} = atan(d_${n.id}.y, d_${n.id}.x) + (1.0 - r_${n.id}) * ${sw} * sin(u_time * 1.6); vec2 ${v('uv')} = vec2(cos(a_${n.id}), sin(a_${n.id})) * r_${n.id} + 0.5;`);
        break;
      }
      case 'dissolve': {
        const colIn = getInput(n.id, 'color', 'texture(u_sprite, v_uv)');
        const maskIn = getInput(n.id, 'mask', 'valueNoise(v_uv * 8.0)');
        const thr = p.animated ? `(0.5 + 0.42 * sin(u_time * 1.4))` : Number(p.threshold ?? 0.45).toFixed(3);
        const ew = Number(p.edgeWidth ?? 0.09).toFixed(3);
        const ec = hexToGlslVec3(p.edgeColor || '#ff7722');
        lines.push(`vec4 ${v('color')} = ${colIn}; float dt_${n.id} = ${thr}; if (${maskIn} < dt_${n.id}) { ${v('color')}.a = 0.0; } else if (${maskIn} < dt_${n.id} + ${ew} && ${v('color')}.a > 0.1) { ${v('color')}.rgb = mix(${ec}, ${v('color')}.rgb, (${maskIn} - dt_${n.id}) / ${ew}); }`);
        break;
      }
      case 'hologram': {
        const colIn = getInput(n.id, 'color', 'texture(u_sprite, v_uv)');
        const tint = hexToGlslVec3(p.tint || '#80e5ff');
        const sc = Number(p.scanlines ?? 70).toFixed(1);
        const fl = Number(p.flicker ?? 0.25).toFixed(3);
        lines.push(`vec4 ${v('color')} = ${colIn}; float hl_${n.id} = 0.72 + 0.28 * sin(v_uv.y * ${sc} + u_time * 8.0); float fk_${n.id} = 1.0 - ${fl} * hash21(vec2(floor(u_time * 18.0), 1.0)); ${v('color')}.rgb = mix(${v('color')}.rgb, ${tint}, 0.65) * hl_${n.id} * fk_${n.id}; ${v('color')}.a *= 0.85;`);
        break;
      }
      case 'glitch': {
        const uvIn = getInput(n.id, 'uv', 'v_uv');
        const inten = Number(p.intensity ?? 0.02).toFixed(4);
        const sp = Number(p.speed ?? 6).toFixed(2);
        lines.push(`float gl_${n.id} = step(0.75, hash21(vec2(floor(${uvIn}.y * 16.0), floor(u_time * ${sp})))) * ${inten}; vec4 ${v('color')} = vec4(texture(u_sprite, ${uvIn} + vec2(gl_${n.id}, 0.0)).r, texture(u_sprite, ${uvIn}).g, texture(u_sprite, ${uvIn} - vec2(gl_${n.id}, 0.0)).b, texture(u_sprite, ${uvIn}).a);`);
        break;
      }
      case 'bloom': {
        const colIn = getInput(n.id, 'color', 'texture(u_sprite, v_uv)');
        const thr = Number(p.threshold ?? 0.55).toFixed(3);
        const inten = Number(p.intensity ?? 1.15).toFixed(3);
        lines.push(`vec4 ${v('color')} = ${colIn}; vec3 bl_${n.id} = vec3(0.0); for (int bx = -1; bx <= 1; bx++) for (int by = -1; by <= 1; by++) { vec4 s = texture(u_sprite, v_uv + vec2(float(bx), float(by)) * 0.02); float lm = dot(s.rgb, vec3(0.299, 0.587, 0.114)); bl_${n.id} += s.rgb * step(${thr}, lm) * s.a; } ${v('color')}.rgb += (bl_${n.id} / 9.0) * ${inten};`);
        break;
      }
      case 'waterReflect': {
        const colIn = getInput(n.id, 'color', 'texture(u_sprite, v_uv)');
        const wl = Number(p.waterLine ?? 0.65).toFixed(3);
        const rp = Number(p.ripple ?? 0.02).toFixed(4);
        const tn = hexToGlslVec3(p.tint || '#6ca8cc');
        lines.push(`vec4 ${v('color')} = ${colIn}; if (v_uv.y > ${wl}) { vec2 ruv = vec2(v_uv.x + sin(v_uv.y * 50.0 + u_time * 5.0) * ${rp}, ${wl} - (v_uv.y - ${wl})); vec4 ref = texture(u_sprite, clamp(ruv, 0.0, 1.0)); ${v('color')} = vec4(mix(ref.rgb, ${tn}, 0.45), max(ref.a * 0.65, 0.25)); }`);
        break;
      }
      case 'aura': {
        const colIn = getInput(n.id, 'color', 'texture(u_sprite, v_uv)');
        const ac = hexToGlslVec3(p.color || '#d4d4ff');
        const sp = Number(p.speed ?? 3).toFixed(2);
        const inten = Number(p.intensity ?? 0.9).toFixed(3);
        lines.push(`vec4 ${v('color')} = ${colIn}; float an_${n.id} = valueNoise(v_uv * 10.0 - vec2(0.0, u_time * ${sp})); float edgeA_${n.id} = max(texture(u_sprite, v_uv + vec2(0.03,0.0)).a, max(texture(u_sprite, v_uv - vec2(0.03,0.0)).a, max(texture(u_sprite, v_uv + vec2(0.0,0.03)).a, texture(u_sprite, v_uv - vec2(0.0,0.03)).a))); float ring_${n.id} = clamp(edgeA_${n.id} - ${v('color')}.a, 0.0, 1.0); ${v('color')} = mix(${v('color')}, vec4(${ac} * (0.7 + 0.6 * an_${n.id}), ring_${n.id} * ${inten}), ring_${n.id});`);
        break;
      }
      case 'glowOutline': {
        const colIn = getInput(n.id, 'color', 'texture(u_sprite, v_uv)');
        const oc = hexToGlslVec3(p.color || '#ffffff');
        const r = (Number(p.radius ?? 2) * 0.014).toFixed(4);
        lines.push(`vec4 ${v('color')} = ${colIn}; float oa_${n.id} = max(max(texture(u_sprite, v_uv + vec2(${r}, 0.0)).a, texture(u_sprite, v_uv - vec2(${r}, 0.0)).a), max(texture(u_sprite, v_uv + vec2(0.0, ${r})).a, texture(u_sprite, v_uv - vec2(0.0, ${r})).a)); if (${v('color')}.a < 0.1 && oa_${n.id} > 0.2) { ${v('color')} = vec4(${oc}, oa_${n.id}); }`);
        break;
      }
      case 'paletteRemap': {
        const colIn = getInput(n.id, 'color', 'texture(u_sprite, v_uv)');
        const d = hexToGlslVec3(p.dark || '#10141f');
        const m = hexToGlslVec3(p.mid || '#637896');
        const l = hexToGlslVec3(p.light || '#e8f4ff');
        lines.push(`vec4 ${v('color')} = ${colIn}; float lum_${n.id} = dot(${v('color')}.rgb, vec3(0.299, 0.587, 0.114)); ${v('color')}.rgb = lum_${n.id} < 0.5 ? mix(${d}, ${m}, lum_${n.id} * 2.0) : mix(${m}, ${l}, (lum_${n.id} - 0.5) * 2.0);`);
        break;
      }
      case 'output': {
        const colIn = getInput(n.id, 'color', 'texture(u_sprite, v_uv)');
        lines.push(`fragColor = ${colIn};`);
        break;
      }
    }
  }

  if (!lines.some((l) => l.includes('fragColor ='))) {
    lines.push('fragColor = texture(u_sprite, v_uv);');
  }

  const vertexShader = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 1.0 - (a_pos.y * 0.5 + 0.5));
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

  const fragmentShader = `#version 300 es
precision highp float;
uniform sampler2D u_sprite;
uniform sampler2D u_normal;
uniform float u_time;
uniform vec2 u_mouse;
uniform vec2 u_resolution;
in vec2 v_uv;
out vec4 fragColor;
${GLSL_NOISE_LIB}
void main() {
  ${lines.join('\n  ')}
}`;

  return { fragmentShader, vertexShader, nodeOrder: order.map((n) => n.id) };
}

/** 1-Click Shader Code Exporter to GLSL, Godot (.gdshader), Unity (HLSL URP), or Pygame/ModernGL */
export function exportShaderCode(graph: ShaderGraphState, target: ShaderExportTarget): string {
  const { fragmentShader } = compileShaderGraphToGLSL(graph);
  const body = fragmentShader.slice(fragmentShader.indexOf('void main()'));

  if (target === 'glsl') return fragmentShader;

  if (target === 'godot') {
    const godotBody = body
      .replace(/void main\(\)/g, 'void fragment()')
      .replace(/u_sprite/g, 'TEXTURE')
      .replace(/v_uv/g, 'UV')
      .replace(/u_time/g, 'TIME')
      .replace(/fragColor/g, 'COLOR');
    return `// Généré par Kroma2D Studio v6.0 — Godot 4 CanvasItem Shader (.gdshader)\nshader_type canvas_item;\nuniform sampler2D u_normal;\nuniform vec2 u_mouse = vec2(0.5);\n${GLSL_NOISE_LIB}\n${godotBody}\n`;
  }

  if (target === 'unity') {
    const hlslBody = body
      .replace(/vec2/g, 'float2')
      .replace(/vec3/g, 'float3')
      .replace(/vec4/g, 'float4')
      .replace(/fract\(/g, 'frac(')
      .replace(/mix\(/g, 'lerp(')
      .replace(/texture\(u_sprite,\s*([^)]+)\)/g, 'SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, $1)')
      .replace(/texture\(u_normal,\s*([^)]+)\)/g, 'SAMPLE_TEXTURE2D(_NormalTex, sampler_MainTex, $1)')
      .replace(/u_time/g, '_Time.y')
      .replace(/v_uv/g, 'i.uv')
      .replace(/fragColor\s*=/g, 'return ');
    return `// Généré par Kroma2D Studio v6.0 — Unity URP 2D Sprite Shader (HLSL)\nShader "Kroma2D/CustomNodeGraph"\n{\n  Properties { _MainTex ("Sprite", 2D) = "white" {} _NormalTex ("Normal", 2D) = "bump" {} }\n  SubShader {\n    Tags { "RenderType"="Transparent" "Queue"="Transparent" }\n    Blend SrcAlpha OneMinusSrcAlpha\n    Pass {\n      HLSLPROGRAM\n      #pragma vertex vert\n      #pragma fragment frag\n      #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"\n      TEXTURE2D(_MainTex); SAMPLER(sampler_MainTex); TEXTURE2D(_NormalTex);\n      float2 u_mouse;\n      struct appdata { float4 pos : POSITION; float2 uv : TEXCOORD0; };\n      struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };\n      v2f vert(appdata v) { v2f o; o.pos = TransformObjectToHClip(v.pos.xyz); o.uv = v.uv; return o; }\n      ${GLSL_NOISE_LIB.replace(/vec2/g, 'float2').replace(/fract\(/g, 'frac(').replace(/mix\(/g, 'lerp(')}\n      float4 frag(v2f i) : SV_Target ${hlslBody.slice(hlslBody.indexOf('{'))}\n      ENDHLSL\n    }\n  }\n}\n`;
  }

  // Pygame + ModernGL
  const desktopGlsl = fragmentShader.replace('#version 300 es', '#version 330 core').replace('precision highp float;', '');
  return `# Généré par Kroma2D Studio v6.0 — Python Pygame + ModernGL\nFRAGMENT_SHADER = """\n${desktopGlsl}\n"""\n# Utilisation: prog = ctx.program(vertex_shader=VERT, fragment_shader=FRAGMENT_SHADER)\n`;
}

/** Real-Time WebGL2 GPU Shader Graph Renderer */
export class WebGL2ShaderRunner {
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private spriteTex: WebGLTexture | null = null;
  private normalTex: WebGLTexture | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  public lastError: string | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!this.gl) return;
    const gl = this.gl;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.spriteTex = this.createTexture(gl);
    this.normalTex = this.createTexture(gl);
  }

  private createTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  public uploadTextures(sprite: ImageData, normal?: ImageData): void {
    const gl = this.gl;
    if (!gl || !this.spriteTex || !this.normalTex) return;
    gl.bindTexture(gl.TEXTURE_2D, this.spriteTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sprite.width, sprite.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, sprite.data);
    const nImg = normal || sprite;
    gl.bindTexture(gl.TEXTURE_2D, this.normalTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, nImg.width, nImg.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, nImg.data);
  }

  public compile(graph: ShaderGraphState): boolean {
    const gl = this.gl;
    if (!gl) return false;
    const { vertexShader, fragmentShader } = compileShaderGraphToGLSL(graph);
    const compileOne = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        this.lastError = gl.getShaderInfoLog(sh) || 'Erreur compilation GLSL';
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };
    const vs = compileOne(gl.VERTEX_SHADER, vertexShader);
    const fs = compileOne(gl.FRAGMENT_SHADER, fragmentShader);
    if (!vs || !fs) return false;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'a_pos');
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      this.lastError = gl.getProgramInfoLog(prog) || 'Erreur link WebGL2';
      gl.deleteProgram(prog);
      return false;
    }
    if (this.program) gl.deleteProgram(this.program);
    this.program = prog;
    this.lastError = null;
    return true;
  }

  public render(timeSec: number, mouseX = 0.5, mouseY = 0.5): void {
    const gl = this.gl;
    if (!gl || !this.program) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.spriteTex);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_sprite'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.normalTex);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_normal'), 1);

    gl.uniform1f(gl.getUniformLocation(this.program, 'u_time'), timeSec);
    gl.uniform2f(gl.getUniformLocation(this.program, 'u_mouse'), mouseX, mouseY);
    gl.uniform2f(gl.getUniformLocation(this.program, 'u_resolution'), this.canvas.width, this.canvas.height);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  public captureToImageData(width: number, height: number): ImageData {
    const tmp = document.createElement('canvas');
    tmp.width = width;
    tmp.height = height;
    const ctx = tmp.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.canvas, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  }
}
