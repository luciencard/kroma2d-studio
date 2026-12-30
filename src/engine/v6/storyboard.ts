export interface StoryPanel { id: string; shot: string; camera: string; action: string; dialogue: string; durationSec: number; image: string | null; voice?: { name: string; base64: string; ext: string; durationSec: number } | null }
export interface Storyboard { title: string; author: string; fps: number; panels: StoryPanel[] }
let k = 0;
export const makePanel = (n: number, p: Partial<StoryPanel> = {}): StoryPanel => ({ id: `sb${Date.now().toString(36)}${k++}`, shot: `Plan ${n}`, camera: 'Plan moyen, fixe', action: '', dialogue: '', durationSec: 2, image: null, voice: null, ...p });
export const storyDuration = (s: Storyboard) => s.panels.reduce((a, p) => a + Math.max(0.1, p.durationSec), 0);
export function panelAtTime(s: Storyboard, t: number): { index: number; local: number } {
  let a = 0; for (let i = 0; i < s.panels.length; i++) { const d = Math.max(0.1, s.panels[i].durationSec); if (t < a + d || i === s.panels.length - 1) return { index: i, local: Math.min(d, t - a) }; a += d; } return { index: -1, local: 0 };
}
export const timecode = (sec: number, fps: number) => { const f = Math.round(sec * fps), p = (n: number) => String(n).padStart(2, '0'); return `${p(Math.floor(f / fps / 60))}:${p(Math.floor(f / fps) % 60)}:${p(f % fps)}`; };

const CP: Record<string, number> = { '€': 128, '‚': 130, '„': 132, '…': 133, 'Š': 138, 'Œ': 140, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, 'œ': 156, 'Ÿ': 159 };
const winAnsi = (s: string) => { let o = ''; for (const c of s) { const n = CP[c] ?? c.charCodeAt(0); if (n > 255 || c.length > 1) o += '?'; else if (c === '(' || c === ')' || c === '\\') o += `\\${c}`; else if (n < 32) o += ' '; else if (n > 126) o += `\\${n.toString(8).padStart(3, '0')}`; else o += c; } return o; };
// Largeurs Helvetica (unités/1000), ASCII 32..126 ; lettres accentuées ramenées à leur base
const HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
export const textWidth = (s: string, size: number) => [...s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')].reduce((a, c) => a + (HW[c.charCodeAt(0) - 32] ?? 600), 0) * size / 1000;
function wrap(s: string, size: number, max: number, lines: number): string[] {
  const o: string[] = []; for (const para of s.split('\n')) { let l = ''; for (let w of para.split(/\s+/)) { while (textWidth(w, size) > max && w.length > 1) { let n = w.length - 1; while (n > 1 && textWidth(w.slice(0, n), size) > max) n--; if (l) { o.push(l); l = ''; } o.push(w.slice(0, n)); w = w.slice(n); } const t = l ? `${l} ${w}` : w; if (l && textWidth(t, size) > max) { o.push(l); l = w; } else l = t; } o.push(l); }
  if (o.length > lines) { o.length = lines; o[lines - 1] = `${o[lines - 1].slice(0, -1)}…`; } return o;
}
/** PDF A4 paysage, 6 cases par page. `jpegs` : une image JPEG (octets) par case, ou null. */
export function buildStoryboardPdf(sb: Storyboard, jpegs: ({ bytes: Uint8Array; w: number; h: number } | null)[]): Uint8Array {
  const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255), parts: Uint8Array[] = [], off: number[] = []; let len = 0;
  const put = (b: Uint8Array | string) => { const u = typeof b === 'string' ? enc(b) : b; parts.push(u); len += u.length; };
  const obj = (n: number, body: () => void) => { off[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
  const W = 842, H = 595, M = 28, per = 6, pages = Math.max(1, Math.ceil(sb.panels.length / per)), CW = (W - M * 2 - 28) / 3, CH = 246, IW = CW, IH = (CW * 9) / 16;
  const imgIds = new Map<number, number>(); let next = 5 + pages * 2; jpegs.forEach((j, i) => { if (j) imgIds.set(i, next++); });
  put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`));
  for (const [n, f] of [[3, 'Helvetica'], [4, 'Helvetica-Bold']] as const) obj(n, () => put(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`));
  let tc = 0;
  for (let p = 0; p < pages; p++) {
    let s = ''; const T = (x: number, y: number, size: number, t: string, bold = false, gray = 0.1) => { s += `BT ${gray} g /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${(H - y).toFixed(2)} Td (${winAnsi(t)}) Tj ET\n`; };
    T(M, 34, 14, sb.title, true); const right = `${sb.author ? `${sb.author}  •  ` : ''}Durée ${timecode(storyDuration(sb), sb.fps)}  •  Page ${p + 1}/${pages}`; T(W - M - textWidth(right, 8.5), 33, 8.5, right, false, 0.4);
    const xo: string[] = [];
    for (let i = p * per; i < Math.min(sb.panels.length, (p + 1) * per); i++) {
      const pn = sb.panels[i], c = (i % per) % 3, r = Math.floor((i % per) / 3), x = M + c * (CW + 14), y = 48 + r * (CH + 18), id = imgIds.get(i), j = jpegs[i];
      if (id && j) { const sc = Math.min(IW / j.w, IH / j.h), w = j.w * sc, h = j.h * sc; xo.push(`/I${i} ${id} 0 R`); s += `0.93 g ${x.toFixed(2)} ${(H - y - IH).toFixed(2)} ${IW.toFixed(2)} ${IH.toFixed(2)} re f q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${(x + (IW - w) / 2).toFixed(2)} ${(H - y - IH + (IH - h) / 2).toFixed(2)} cm /I${i} Do Q\n`; }
      s += `0.25 G 0.8 w ${x.toFixed(2)} ${(H - y - IH).toFixed(2)} ${IW.toFixed(2)} ${IH.toFixed(2)} re S\n`;
      let ty = y + IH + 13; T(x, ty, 9.5, wrap(`${i + 1}. ${pn.shot}`, 9.5, CW - 74, 1)[0], true); const d = `${timecode(tc, sb.fps)}  ${pn.durationSec.toFixed(1)} s`; T(x + CW - textWidth(d, 7.5), ty, 7.5, d, false, 0.4); tc += Math.max(0.1, pn.durationSec);
      for (const [lab, tx, n] of [['Caméra', pn.camera, 1], ['Action', pn.action, 3], ['Dialogue', pn.dialogue, 3]] as const) { if (!tx) continue; ty += 12; T(x, ty, 7.5, lab, true, 0.35); const ls = wrap(tx, 8, CW - 44, n); ls.forEach((l, q) => { if (q) ty += 9.6; T(x + 44, ty, 8, l); }); }
    }
    obj(5 + p * 2, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${6 + p * 2} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xo.join(' ')} >> >> >>`));
    obj(6 + p * 2, () => put(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`));
  }
  jpegs.forEach((j, i) => { if (j) obj(imgIds.get(i)!, () => { put(`<< /Type /XObject /Subtype /Image /Width ${j.w} /Height ${j.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.bytes.length} >>\nstream\n`); put(j.bytes); put('\nendstream'); }); });
  const x0 = len; put(`xref\n0 ${next}\n0000000000 65535 f \n`); for (let i = 1; i < next; i++) put(`${String(off[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${x0}\n%%EOF\n`);
  const out = new Uint8Array(len); let o = 0; for (const b of parts) { out.set(b, o); o += b.length; } return out;
}
