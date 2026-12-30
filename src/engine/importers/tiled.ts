/** Cartes Tiled (.tmj / .json) : calques de tuiles finis ou infinis, objets, propriétés. */
import { inflate } from 'pako';
import type { LevelEntity, LevelEntityKind, LevelProject } from '../../types/v5';
import { unb64 } from './doc';
import { hex2rgb, mkImg } from '../img';
import { BLOB47_BITMASK_TO_INDEX } from '../levelPlaytest';
const KINDS: [RegExp, LevelEntityKind][] = [[/spawn|start|player|d[ée]part|joueur/i, 'spawn'], [/platform|plate-?forme|mover/i, 'platform'], [/coin|pi[èe]ce|gem|pickup/i, 'coin'], [/hazard|spike|trap|enemy|danger|pi[èe]ge|ennemi/i, 'hazard'], [/light|torch|lamp|lumi[èe]re/i, 'light'], [/d[ée]cor|prop/i, 'decor']];
function data(l: any, w: number, h: number): number[] { let d = l.data; if (typeof d === 'string') { let u = unb64(d); if (l.compression === 'zlib' || l.compression === 'gzip') u = inflate(u); else if (l.compression) throw new Error(`Compression « ${l.compression} » non prise en charge : exportez la carte en zlib ou sans compression`); d = Array.from(new Uint32Array(u.slice().buffer)); } if (!Array.isArray(d) || d.length !== w * h) throw new Error(`Calque « ${l.name} » incomplet`); return d.map((g: number) => (g & 0x1fffffff) >>> 0); }
export function importTiled(text: string, base: LevelProject): { level: LevelProject; warnings: string[] } {
  const j = JSON.parse(text); if (!j.layers || !j.tilewidth) throw new Error('Ce JSON n’est pas une carte Tiled'); if (j.orientation && j.orientation !== 'orthogonal') throw new Error('Seules les cartes orthogonales sont prises en charge'); const warnings = new Set<string>(), flat: any[] = [], walk = (ls: any[], vis: boolean) => ls.forEach((l) => (l.type === 'group' ? walk(l.layers, vis && l.visible !== false) : flat.push({ ...l, visible: vis && l.visible !== false }))); walk(j.layers, true);
  let ox = 0, oy = 0, W = j.width, H = j.height; if (j.infinite) { let x1 = -Infinity, y1 = -Infinity; ox = Infinity; oy = Infinity; for (const l of flat) for (const c of l.chunks || []) { ox = Math.min(ox, c.x); oy = Math.min(oy, c.y); x1 = Math.max(x1, c.x + c.width); y1 = Math.max(y1, c.y + c.height); } if (ox === Infinity) throw new Error('Carte infinie vide'); W = x1 - ox; H = y1 - oy; } if (!(W > 0 && H > 0) || W * H > 1_000_000) throw new Error('Dimensions de carte invalides');
  const props = (p: any): Record<string, any> => Object.fromEntries((p?.properties || []).map((q: any) => [q.name, q.value])), oneWay = new Set<number>(), deco = new Set<number>(); for (const ts of j.tilesets || []) { if (ts.source) { warnings.add('Jeu de tuiles externe : seule la forme du niveau est importée'); continue; } for (const t of ts.tiles || []) { const p = props(t), k = String(t.type || t.class || p.kind || '').toLowerCase(); if (p.oneWay || /one.?way|plate/.test(k)) oneWay.add(ts.firstgid + t.id); if (/decor|brick/.test(k)) deco.add(ts.firstgid + t.id); } }
  const level: LevelProject = { ...base, cols: W, rows: H, tileSize: j.tilewidth, tiles: new Array(W * H).fill(0), decorTiles: new Array(W * H).fill(0), entities: [] };
  for (const l of flat) {
    if (l.type === 'tilelayer') { const p = props(l), back = /d[ée]cor|back|fond|bg/i.test(l.name) || p.decor === true, put = (x: number, y: number, g: number) => { if (!g) return; const i = y * W + x; if (back) level.decorTiles[i] = p.raw ? g : 3; else level.tiles[i] = oneWay.has(g) || /one.?way/i.test(l.name) ? 2 : deco.has(g) ? 3 : 1; }; if (l.chunks) for (const c of l.chunks) data({ ...l, data: c.data }, c.width, c.height).forEach((g, i) => put(c.x - ox + (i % c.width), c.y - oy + Math.floor(i / c.width), g)); else data(l, W, H).forEach((g, i) => put(i % W, Math.floor(i / W), g)); }
    else if (l.type === 'objectgroup') for (const o of l.objects || []) { const p = props(o), k = `${o.type || o.class || ''} ${o.name || ''} ${p.kind || ''}`, hit = KINDS.find(([r]) => r.test(k)); if (!hit) { warnings.add(`Objet « ${o.name || o.type || o.id} » sans équivalent`); continue; } const e: LevelEntity = { id: `tmj-${o.id}`, kind: hit[1], name: o.name || hit[1], x: o.x - ox * j.tilewidth, y: o.y - oy * j.tileheight - (o.gid ? o.height : 0), w: o.width || j.tilewidth, h: o.height || j.tileheight }; for (const q of ['patrolDx', 'patrolDy', 'speed'] as const) if (typeof p[q] === 'number') e[q] = p[q]; level.entities.push(e); }
    else if (l.type === 'imagelayer') warnings.add('Calque d’image ignoré');
  }
  return { level, warnings: [...warnings] };
}

/** Planche des 49 tuiles de l'export : 47 murs auto-raccordés, plateforme traversante, décor. */
export function tiledSheet(level: LevelProject): ImageData {
  const T = level.tileSize, im = mkImg(T * 8, T * 7), top = hex2rgb(level.tileTopColor), body = hex2rgb(level.tileColor), masks = Object.entries(BLOB47_BITMASK_TO_INDEX);
  const fill = (id: number, f: (x: number, y: number) => [number, number, number] | null) => { const X = (id % 8) * T, Y = Math.floor(id / 8) * T; for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const q = f(x, y); if (q) im.data.set([...q, 255], ((Y + y) * im.width + X + x) * 4); } }, e = Math.max(1, Math.round(T / 8));
  for (const [m, id] of masks) { const n = Number(m) & 1; fill(id, (_x, y) => (!n && y < e * 2 ? top : body)); }
  fill(47, (_x, y) => (y < e * 2 ? top : null)); fill(48, (x, y) => { const b = Math.floor(y / (T / 4)); return y % (T / 4) < 1 || (x + (b & 1 ? T / 4 : 0)) % (T / 2) < 1 ? body : (top.map((v) => v * 0.55) as [number, number, number]); }); return im;
}
