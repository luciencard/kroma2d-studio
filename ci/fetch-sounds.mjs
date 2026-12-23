/**
 * Télécharge les bruitages et ambiances CC0 (lavenderdotpet/CC0-Public-Domain-Sounds, flreey/sfxmint) dans .cache/sounds/.
 * La conversion en WAV 24 bits rangés par catégorie est faite par build-vault.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve(import.meta.dirname, '../.cache/sounds'), UA = { 'User-Agent': 'vault-builder' };
const get = async (u) => { for (let i = 0; ; i++) { try { const r = await fetch(u, { headers: { ...UA, ...(u.startsWith('https://api.github.com/') && process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) }, signal: AbortSignal.timeout(180000) }); if (!r.ok) throw new Error(`${r.status} ${u}`); return Buffer.from(await r.arrayBuffer()); } catch (e) { if (i >= 5) throw e; await new Promise((k) => setTimeout(k, 2000 * (i + 1))); } } };
const treeFile = path.join(out, 'tree.json'); fs.mkdirSync(out, { recursive: true });
if (!fs.existsSync(treeFile)) fs.writeFileSync(treeFile, await get('https://api.github.com/repos/lavenderdotpet/CC0-Public-Domain-Sounds/git/trees/main?recursive=1'));
const KEEP = /^(100-CC0-SFX|100-CC0-wood-metal-SFX|100-cc0-sfx-2|25-CC0-bang-sfx|25-CC0-mud-sfx|40-cc0-water-splash-slime-sfx|50-CC0-retro-synth-SFX|50-cc0-sci-fi-sfx|60-sci-fi-sfx|75-cc0-breaking-falling-hit-sfx|80-CC0-[^/]+|kenney_(impactsounds|interfacesounds|rpgaudio|uiaudio|digitalaudio|musicjingles)|sci-fi-sounds|Micro Pack - Organic Wooshes|Maximiliano-Stradex-Ambient|30-cc0-sfx-loops)\//;
const gh = JSON.parse(fs.readFileSync(treeFile)).tree.filter((f) => f.type === 'blob' && KEEP.test(f.path) && /\.(ogg|wav|mp3)$/i.test(f.path) && !/preview/i.test(f.path)).map((f) => ({ to: f.path, size: f.size, url: `https://raw.githubusercontent.com/lavenderdotpet/CC0-Public-Domain-Sounds/main/${f.path.split('/').map(encodeURIComponent).join('/')}` }));
const hf = JSON.parse(await get('https://huggingface.co/api/datasets/flreey/sfxmint-cc0-sound-effects/tree/main/sample?recursive=1')).filter((f) => /\.mp3$/.test(f.path)).map((f) => ({ to: `sfxmint/${path.basename(f.path)}`, size: f.size, url: `https://huggingface.co/datasets/flreey/sfxmint-cc0-sound-effects/resolve/main/${f.path}` }));
const todo = [...hf, ...gh]; console.log(`${todo.length} fichiers, ${(todo.reduce((a, b) => a + b.size, 0) / 1e6).toFixed(0)} Mo`);
let i = 0, ok = 0; const bad = [];
await Promise.all(Array.from({ length: 12 }, async () => { while (i < todo.length) { const f = todo[i++], p = path.join(out, f.to); if (fs.existsSync(p) && fs.statSync(p).size === f.size) { ok++; continue; } try { const b = await get(f.url); if (b.length !== f.size) throw new Error(`taille ${f.to}`); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); if (++ok % 100 === 0) console.log(`${ok}/${todo.length}`); } catch (e) { bad.push(e.message); } } }));
fs.writeFileSync(path.join(out, 'files.json'), JSON.stringify(todo)); console.log(`Terminé : ${ok}/${todo.length}`, bad.slice(0, 5)); process.exitCode = bad.length ? 1 : 0;
