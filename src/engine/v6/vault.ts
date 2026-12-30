/** Accès au coffre hors-ligne (resources/ une fois installé, vendor/ en développement). */
const api = () => { if (!window.kromaAPI) throw new Error('Disponible uniquement dans l’application de bureau'); return window.kromaAPI; };
const lists = new Map<string, Promise<{ path: string; bytes: number }[]>>();

/** Liste paresseuse d'un dossier du coffre, mise en cache. */
export function vaultList(dir: string) {
  let p = lists.get(dir);
  if (!p) { p = api().vaultList(dir).then((l) => l.map((x) => ({ ...x, path: `${dir}/${x.path}` })).sort((a, b) => a.path.localeCompare(b.path))); lists.set(dir, p); p.catch(() => lists.delete(dir)); }
  return p;
}
export const vaultBytes = async (rel: string) => new Uint8Array(await api().vaultRead(rel));
export const vaultText = async (rel: string) => new TextDecoder().decode(await api().vaultRead(rel));
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', wav: 'audio/wav', ogg: 'audio/ogg', ttf: 'font/ttf', glb: 'model/gltf-binary' };
export async function vaultUrl(rel: string): Promise<string> {
  return URL.createObjectURL(new Blob([await vaultBytes(rel) as BlobPart], { type: MIME[rel.split('.').pop()!.toLowerCase()] || 'application/octet-stream' }));
}
export const rangeReader = async (rel: string) => ({ size: await api().vaultSize(rel), read: async (offset: number, length: number) => new Uint8Array(await api().vaultReadRange(rel, offset, offset + length)) });
export function toBase64(b: Uint8Array): string { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); }
export const pretty = (rel: string) => rel.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
export const fmtBytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} Go` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : `${Math.max(1, Math.round(n / 1e3))} Ko`);

const fonts = new Set<string>();
/** Charge une police du coffre et renvoie sa famille CSS. */
export async function vaultFont(rel: string): Promise<string> {
  const fam = `K2D ${pretty(rel)}`;
  if (!fonts.has(fam)) { const f = new FontFace(fam, (await vaultBytes(rel)).buffer as ArrayBuffer); await f.load(); document.fonts.add(f); fonts.add(fam); }
  return fam;
}
