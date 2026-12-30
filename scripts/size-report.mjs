/** Taille exacte du dossier distribué, contrôle « zéro remplissage », puis archive avec --zip. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..'), out = path.resolve(root, process.argv.slice(2).find((a) => !a.startsWith('--')) || 'release/win-unpacked'), MIN = 1.9e9, ver = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const groups = {}, bySize = new Map(); let total = 0, empty = [], n = 0;
for (const f of walk(out)) { const r = path.relative(out, f).replaceAll('\\', '/'), s = fs.statSync(f).size, m = /^resources\/(ai-models|audio-vault|studio-vault|bin|sdk-docs|licenses)\//.exec(r), k = m ? m[1] : 'app'; groups[k] ??= { files: 0, bytes: 0 }; groups[k].files++; groups[k].bytes += s; total += s; n++; if (!s) empty.push(r); if (m && s) bySize.set(s, [...(bySize.get(s) || []), f]); }
let dup = 0, dupN = 0; for (const [s, fs2] of bySize) if (fs2.length > 1) { const seen = new Set(); for (const f of fs2) { const h = crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); if (seen.has(h)) { dup += s; dupN++; } seen.add(h); } }
for (const [k, g] of Object.entries(groups).sort((a, b) => b[1].bytes - a[1].bytes)) console.log(`${k.padEnd(13)} ${(g.bytes / 1e6).toFixed(1).padStart(8)} Mo  ${String(g.files).padStart(5)} fichiers`);
console.log(`TOTAL         ${(total / 1e6).toFixed(1).padStart(8)} Mo  ${String(n).padStart(5)} fichiers = ${(total / 1e9).toFixed(2)} Go (${(total / 2 ** 30).toFixed(2)} Gio, ${total} octets)`);
console.log(`Doublons exacts dans les ressources : ${dupN} (${(dup / 1e6).toFixed(1)} Mo) ; fichiers vides : ${empty.length}`, empty.slice(0, 5));
const ok = total - dup > MIN && fs.existsSync(path.join(out, 'Kroma2D-Studio.exe')); console.log(ok ? 'OBJECTIF > 1,9 Go ATTEINT (hors doublons)' : 'OBJECTIF NON ATTEINT'); if (!ok) process.exitCode = 1;
if (process.argv.includes('--zip') && ok) { const zip = path.join(root, `release/Kroma2D-Studio-${ver}-win-x64.zip`); fs.rmSync(zip, { force: true }); const tar = path.join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe'); let r = spawnSync(tar, ['-a', '-cf', zip, '-C', path.dirname(out), 'win-unpacked'], { stdio: 'inherit' }); if (r.status) throw new Error('Archive impossible'); r = spawnSync(tar, ['-tf', zip], { encoding: 'utf8', maxBuffer: 1e8 }); const c = r.stdout.split('\n').filter((l) => l.trim() && !l.trim().endsWith('/')).length; console.log(`Archive ${zip} : ${(fs.statSync(zip).size / 1e9).toFixed(2)} Go, ${c}/${n} fichiers`); if (c !== n) process.exitCode = 1; }
