/** Lecture et écriture natives du format Aseprite (.ase / .aseprite). */
import { deflate, inflate } from 'pako';
import { mkImg, rgb2hex } from '../img';
import type { AnimationTag, BlendMode, LayerMeta } from '../../types/studio';
import { ImportedDoc, key, layer, treeOrder } from './doc';
const BLEND: Record<number, BlendMode> = { 0: 'normal', 1: 'multiply', 2: 'screen', 3: 'overlay', 4: 'darken', 5: 'lighten', 16: 'add' };
const NAMES = ['', '', '', '', '', '', 'Densité couleur -', 'Densité couleur +', 'Lumière crue', 'Lumière tamisée', 'Différence', 'Exclusion', 'Teinte', 'Saturation', 'Couleur', 'Luminosité', '', 'Soustraction', 'Division'];
interface Cel { layer: number; x: number; y: number; opacity: number; z: number; w: number; h: number; px: Uint8Array | null; link: number; tiles?: Uint32Array }

export function readAseprite(bytes: Uint8Array, name = 'Aseprite'): ImportedDoc {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), u8 = (o: number) => v.getUint8(o), u16 = (o: number) => v.getUint16(o, true), i16 = (o: number) => v.getInt16(o, true), u32 = (o: number) => v.getUint32(o, true), str = (o: number) => new TextDecoder().decode(bytes.subarray(o + 2, o + 2 + u16(o)));
  if (bytes.length < 128 || u16(4) !== 0xa5e0) throw new Error('Ce fichier n’est pas un document Aseprite');
  const nf = u16(6), W = u16(8), H = u16(10), depth = u16(12), flags = u32(14), speed = u16(18), trans = u8(28), bpp = depth / 8, pal: number[][] = [], layers: LayerMeta[] = [], kinds: number[] = [], tilesets = new Map<number, { w: number; h: number; px: Uint8Array }>(), tsOf: number[] = [], durations: number[] = [], cels: Cel[][] = [], tags: AnimationTag[] = [], warnings = new Set<string>(), stack: (string | null)[] = []; let newPal = false;
  if (!W || !H || ![8, 16, 32].includes(depth)) throw new Error('En-tête Aseprite invalide');
  let p = 128;
  for (let f = 0; f < nf; f++) {
    if (p + 16 > bytes.length || u16(p + 4) !== 0xf1fa) throw new Error(`Image ${f + 1} illisible : fichier tronqué ?`); const end = p + u32(p), n = u32(p + 12) || u16(p + 6); durations.push(u16(p + 8) || speed || 100); cels.push([]); let q = p + 16;
    for (let c = 0; c < n && q + 6 <= end; c++) {
      const size = u32(q), type = u16(q + 4), o = q + 6, stop = q + size; if (size < 6) break;
      if (type === 0x2004) { const lf = u16(o), t = u16(o + 2), lvl = u16(o + 4), bm = u16(o + 10), id = `ase-l${layers.length}`; if (!(bm in BLEND)) warnings.add(`Mode de fusion « ${NAMES[bm] || bm} » remplacé par Normal`); const m = layer(id, str(o + 16), { visible: Boolean(lf & 1), locked: !(lf & 2), opacity: flags & 1 ? u8(o + 12) / 255 : 1, blendMode: BLEND[bm] || 'normal', isGroup: t === 1 || undefined, collapsed: t === 1 ? Boolean(lf & 32) : undefined, parentId: lvl ? stack[lvl - 1] ?? null : null }); if (t === 1 && !(flags & 2)) m.opacity = 1; layers.push(m); kinds.push(t); tsOf.push(t === 2 ? u32(o + 18 + u16(o + 16)) : -1); stack[lvl] = id; }
      else if (type === 0x2005) { const cel: Cel = { layer: u16(o), x: i16(o + 2), y: i16(o + 4), opacity: u8(o + 6) / 255, z: i16(o + 9), w: 0, h: 0, px: null, link: -1 }, ct = u16(o + 7), d = o + 16; if (ct === 1) cel.link = u16(d); else { cel.w = u16(d); cel.h = u16(d + 2); if (ct === 0) cel.px = bytes.subarray(d + 4, d + 4 + cel.w * cel.h * bpp); else if (ct === 2) cel.px = inflate(bytes.subarray(d + 4, stop)); else if (ct === 3) { const bits = u16(d + 4), mask = u32(d + 6), raw = inflate(bytes.subarray(d + 32, stop)); if (bits !== 32) warnings.add('Tuiles non 32 bits ignorées'); else { cel.tiles = new Uint32Array(raw.slice().buffer).map((t) => t & mask); if ([...new Uint32Array(raw.slice().buffer)].some((t) => t & ~mask)) warnings.add('Miroirs de tuiles ignorés'); } } } cels[f].push(cel); }
      else if (type === 0x2018) { const nt = u16(o); let t = o + 10; for (let i = 0; i < nt; i++) { const dir = u8(t + 4); tags.push({ id: `ase-t${tags.length}`, from: u16(t), to: Math.min(nf - 1, u16(t + 2)), direction: dir === 1 ? 'reverse' : dir >= 2 ? 'pingpong' : 'forward', color: rgb2hex(u8(t + 13), u8(t + 14), u8(t + 15)), name: str(t + 17) }); t += 19 + u16(t + 17); } }
      else if (type === 0x2019) { if (!newPal) { newPal = true; pal.length = 0; } const a = u32(o + 4), b = u32(o + 8); let t = o + 20; for (let i = a; i <= b; i++) { const fl = u16(t); pal[i] = [u8(t + 2), u8(t + 3), u8(t + 4), u8(t + 5)]; t += 6; if (fl & 1) t += 2 + u16(t); } }
      else if ((type === 4 || type === 0x11) && !newPal) { const k = type === 4 ? 1 : 255 / 63; let t = o + 2, i = 0; for (let j = 0; j < u16(o); j++) { i += u8(t); const m = u8(t + 1) || 256; t += 2; for (let z = 0; z < m; z++, i++, t += 3) pal[i] = [u8(t) * k, u8(t + 1) * k, u8(t + 2) * k, 255]; } }
      else if (type === 0x2023) { const id = u32(o), fl = u32(o + 4), w = u16(o + 12), h = u16(o + 14); let t = o + 32 + 2 + u16(o + 32); if (fl & 1) { t += 8; warnings.add('Jeu de tuiles externe non chargé'); } if (fl & 2) tilesets.set(id, { w, h, px: inflate(bytes.subarray(t + 4, t + 4 + u32(t))) }); }
      q = stop;
    }
    p = end;
  }
  const conv = (d: Uint8Array, i: number, bg: boolean): number[] => { if (depth === 32) return [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3]]; if (depth === 16) return [d[i * 2], d[i * 2], d[i * 2], d[i * 2 + 1]]; return d[i] === trans && !bg ? [0, 0, 0, 0] : pal[d[i]] || [0, 0, 0, 255]; };
  const doc: ImportedDoc = { projectName: name, width: W, height: H, fps: Math.max(1, Math.min(60, Math.round(1000 / (durations[0] || 100)))), layers, frames: durations.map((durationMs, i) => ({ id: `ase-f${i}`, durationMs })), cels: {}, tags, palette: pal.filter(Boolean).map((c) => rgb2hex(c[0], c[1], c[2])), warnings: [] };
  if (cels.some((f) => f.some((c) => c.z))) warnings.add('Ordre Z par image ignoré');
  cels.forEach((list, f) => { for (let c of list) { if (!layers[c.layer]) continue; const own = c; if (c.link >= 0) { const s = cels[c.link]?.find((k) => k.layer === own.layer); if (!s) continue; c = { ...s, x: own.x, y: own.y, opacity: own.opacity }; } const im = mkImg(W, H), bg = kinds[c.layer] === 0 && c.layer === 0 && depth === 8 && !layers[0].isGroup && false; let ts: { w: number; h: number; px: Uint8Array } | undefined; if (c.tiles) { ts = tilesets.get(tsOf[c.layer]); if (!ts) continue; }
    const put = (x: number, y: number, q: number[]) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const o = (y * W + x) * 4; im.data[o] = q[0]; im.data[o + 1] = q[1]; im.data[o + 2] = q[2]; im.data[o + 3] = q[3] * c.opacity; };
    if (c.tiles && ts) for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) { const t = c.tiles[j * c.w + i]; if (t) for (let y = 0; y < ts.h; y++) for (let x = 0; x < ts.w; x++) put(c.x + i * ts.w + x, c.y + j * ts.h + y, conv(ts.px, (t * ts.h + y) * ts.w + x, false)); }
    else if (c.px) for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) put(c.x + x, c.y + y, conv(c.px, y * c.w + x, bg)); doc.cels[key(doc.frames[f].id, layers[c.layer].id)] = im; } });
  doc.warnings = [...warnings]; return doc;
}

class Out { private a: Uint8Array[] = []; n = 0; raw(b: Uint8Array) { this.a.push(b); this.n += b.length; return this; } num(...q: [number, 1 | 2 | 4][]) { for (const [v, s] of q) { const b = new Uint8Array(s); for (let i = 0; i < s; i++) b[i] = (v >>> (8 * i)) & 255; this.raw(b); } return this; } pad(n: number) { return this.raw(new Uint8Array(n)); } str(s: string) { const b = new TextEncoder().encode(s); return this.num([b.length, 2]).raw(b); } done() { const o = new Uint8Array(this.n); let p = 0; for (const b of this.a) { o.set(b, p); p += b.length; } return o; } }
/** Écrit un vrai .aseprite RVBA : groupes, opacités, modes, étiquettes, palette et durées. */
export function writeAseprite(d: Pick<ImportedDoc, 'width' | 'height' | 'layers' | 'frames' | 'cels' | 'tags'> & { palette?: string[] }): Uint8Array {
  const tree = treeOrder(d.layers), modes = Object.fromEntries(Object.entries(BLEND).map(([k, v]) => [v, Number(k)])), chunk = (type: number, o: Out) => new Out().num([o.n + 6, 4], [type, 2]).raw(o.done()).done(), body: Uint8Array[] = [];
  d.frames.forEach((f, fi) => {
    const cs: Uint8Array[] = []; if (!fi) {
      const pal = (d.palette?.length ? d.palette : ['#000000', '#ffffff']).slice(0, 256), P = new Out().num([pal.length, 4], [0, 4], [pal.length - 1, 4]).pad(8); pal.forEach((h) => P.num([0, 2]).raw(Uint8Array.from([1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(255)))); cs.push(chunk(0x2019, P));
      tree.forEach(({ l, depth }) => cs.push(chunk(0x2004, new Out().num([(l.visible ? 1 : 0) | (l.locked ? 0 : 2) | (l.collapsed ? 32 : 0), 2], [l.isGroup ? 1 : 0, 2], [depth, 2], [0, 2], [0, 2], [modes[l.blendMode] ?? 0, 2], [Math.round(l.opacity * 255), 1]).pad(3).str(l.name))));
      if (d.tags.length) { const T = new Out().num([d.tags.length, 2]).pad(8); d.tags.forEach((t) => T.num([t.from, 2], [t.to, 2], [t.direction === 'reverse' ? 1 : t.direction === 'pingpong' ? 2 : 0, 1], [0, 2]).pad(6).raw(Uint8Array.from([1, 3, 5].map((i) => parseInt(t.color.slice(i, i + 2), 16) || 0).concat(0))).str(t.name)); cs.push(chunk(0x2018, T)); }
    }
    tree.forEach(({ l }, li) => { const im = d.cels[key(f.id, l.id)]; if (!im || l.isGroup) return; let x0 = im.width, y0 = im.height, x1 = -1, y1 = -1; for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) if (im.data[(y * im.width + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } if (x1 < 0) return; const w = x1 - x0 + 1, h = y1 - y0 + 1, px = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) px.set(im.data.subarray(((y0 + y) * im.width + x0) * 4, ((y0 + y) * im.width + x0 + w) * 4), y * w * 4); cs.push(chunk(0x2005, new Out().num([li, 2], [x0, 2], [y0, 2], [255, 1], [2, 2], [0, 2]).pad(5).num([w, 2], [h, 2]).raw(deflate(px)))); });
    const size = cs.reduce((a, c) => a + c.length, 16), F = new Out().num([size, 4], [0xf1fa, 2], [Math.min(0xffff, cs.length), 2], [f.durationMs, 2]).pad(2).num([cs.length, 4]); cs.forEach((c) => F.raw(c)); body.push(F.done());
  });
  const total = body.reduce((a, b) => a + b.length, 128), H = new Out().num([total, 4], [0xa5e0, 2], [d.frames.length, 2], [d.width, 2], [d.height, 2], [32, 2], [3, 4], [100, 2]).pad(8).num([0, 1]).pad(3).num([d.palette?.length || 2, 2], [1, 1], [1, 1], [0, 2], [0, 2], [16, 2], [16, 2]); H.pad(128 - H.n); body.forEach((b) => H.raw(b)); return H.done();
}
