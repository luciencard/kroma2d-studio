import type { AnimationTag, BlendMode, FrameData, LayerMeta, VectorShape } from '../../types/studio';
/** Document commun à tous les importeurs ; se charge tel quel dans un nouvel onglet. */
export interface ImportedDoc { projectName: string; width: number; height: number; fps: number; layers: LayerMeta[]; frames: FrameData[]; cels: Record<string, ImageData>; masks?: Record<string, ImageData>; tags: AnimationTag[]; vectorShapes?: Record<string, VectorShape[]>; palette?: string[]; warnings: string[] }
export const key = (frame: string, layer: string) => `${frame}:${layer}`;
export const layer = (id: string, name: string, p: Partial<LayerMeta> = {}): LayerMeta => ({ id, name, visible: true, locked: false, opacity: 1, blendMode: 'normal' as BlendMode, alphaLock: false, parentId: null, ...p });
export const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = (s: string) => { const b = atob(s.replace(/^data:[^,]*,/, '').replace(/\s/g, '')), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
/** Couches dans l'ordre d'un arbre : chaque groupe juste avant ses enfants, du bas vers le haut. */
export function treeOrder(layers: LayerMeta[]): { l: LayerMeta; depth: number }[] { const ids = new Set(layers.map((l) => l.id)), o: { l: LayerMeta; depth: number }[] = [], go = (p: string | null, depth: number) => layers.filter((l) => (l.parentId && ids.has(l.parentId) ? l.parentId : null) === p).forEach((l) => { o.push({ l, depth }); if (l.isGroup && depth < 32) go(l.id, depth + 1); }); go(null, 0); return o; }
