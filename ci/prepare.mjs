/** Rassemble le contenu lourd avant la construction : sons, ressources, FFmpeg. Les paquets viennent de la release « contenu-v6 ». */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
const BASE = 'https://github.com/luciencard/kroma2d-studio/releases/download/contenu-v6/', P = process.platform, V = path.resolve('vendor'), T = path.resolve('.tmp');
fs.mkdirSync(T, { recursive: true });
const run = (c, a) => execFileSync(c, a, { stdio: ['ignore', 'inherit', 'inherit'] });
const get = (url, name) => { const f = path.join(T, name); run('curl', ['-fsSL', '--retry', '4', '-o', f, url]); return f; };
const unzip = (f, to) => { fs.mkdirSync(to, { recursive: true }); if (P === 'win32') run('7z', ['x', '-y', '-bso0', `-o${to}`, f]); else run('unzip', ['-q', '-o', f, '-d', to]); fs.rmSync(f); };
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

for (const n of ['kroma2d-audio-vault.zip', 'kroma2d-studio-vault.zip']) unzip(get(BASE + n, n), V);
const bin = path.join(V, 'bin'), MB = path.join(V, 'manifest-bin.json'), VOIX = JSON.parse(fs.readFileSync(MB, 'utf8')).filter((e) => e.file.startsWith('bin/espeak/')); fs.mkdirSync(bin, { recursive: true }); unzip(get(BASE + 'kroma2d-espeak.zip', 'espeak.zip'), V);
if (P === 'win32') unzip(get(BASE + 'kroma2d-ffmpeg-win-x64.zip', 'ff.zip'), V);
else {
  let source;
  if (P === 'linux') {
    // Dernière construction datée de FFmpeg 9.1 : l'adresse « latest » disparaît par moments.
    const liste = JSON.parse(execFileSync('gh', ['api', 'repos/BtbN/FFmpeg-Builds/releases?per_page=5'], { maxBuffer: 5e7 }).toString()), a = liste.flatMap((r) => r.assets).find((x) => /^ffmpeg-n9\.1-\d.*-linux64-gpl-9\.1\.tar\.xz$/.test(x.name) && x.digest);
    if (!a) throw new Error('FFmpeg 9.1 pour Linux introuvable'); source = a.browser_download_url;
    const f = get(source, 'ff.tar.xz'); if (`sha256:${sha(f)}` !== a.digest) throw new Error('FFmpeg : empreinte différente');
    run('tar', ['-xJf', f, '-C', T]);
    const d = path.join(T, fs.readdirSync(T).find((x) => x.startsWith('ffmpeg-') && !x.endsWith('.xz')));
    for (const x of ['ffmpeg', 'ffprobe']) fs.copyFileSync(path.join(d, 'bin', x), path.join(bin, x));
    fs.copyFileSync(path.join(d, 'LICENSE.txt'), path.join(bin, 'FFMPEG-LICENSE.txt'));
  } else {
    source = 'https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/';
    for (const x of ['ffmpeg', 'ffprobe']) unzip(get(`${source}${x}.zip`, `${x}.zip`), bin);
    fs.copyFileSync(get('https://www.gnu.org/licenses/gpl-3.0.txt', 'gpl.txt'), path.join(bin, 'FFMPEG-LICENSE.txt'));
  }
  for (const x of ['ffmpeg', 'ffprobe']) fs.chmodSync(path.join(bin, x), 0o755);
  fs.writeFileSync(path.join(V, 'manifest-bin.json'), JSON.stringify(['ffmpeg', 'ffprobe', 'FFMPEG-LICENSE.txt'].map((x) => ({ file: `bin/${x}`, bytes: fs.statSync(path.join(bin, x)).size, sha256: sha(path.join(bin, x)), source: x.includes('LICENSE') ? 'https://ffmpeg.org/legal.html' : source, license: 'GPL-3.0', author: P === 'linux' ? 'FFmpeg / BtbN' : 'FFmpeg / Martin Riedl' })), null, 1));
}
const ff = path.join(bin, P === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'), enc = execFileSync(ff, ['-hide_banner', '-encoders']).toString();
for (const e of ['libx264', 'libx265', 'libsvtav1', 'libvpx-vp9', 'prores_ks', 'libvorbis', 'libmp3lame', 'flac', 'aac']) if (!enc.includes(` ${e} `)) throw new Error(`FFmpeg sans ${e}`);

if (P !== 'win32') fs.writeFileSync(MB, JSON.stringify([...JSON.parse(fs.readFileSync(MB, 'utf8')), ...VOIX], null, 1));
// Le contenu extrait doit correspondre, fichier par fichier, aux manifestes.
let n = 0;
for (const e of VOIX) { const f = path.join(V, e.file); if (!fs.existsSync(f) || sha(f) !== e.sha256) throw new Error(`Prononciation manquante ou différente : ${e.file}`); n++; }
for (const m of ['audio', 'sounds', 'ir', 'brushes', 'fonts', 'luts', 'models', 'overlays', 'textures', 'tilesets']) for (const e of JSON.parse(fs.readFileSync(path.join(V, `manifest-${m}.json`), 'utf8'))) { const f = path.join(V, e.file); if (!fs.existsSync(f) || fs.statSync(f).size !== e.bytes) throw new Error(`Contenu manquant ou différent : ${e.file}`); n++; }
console.log(`${n} fichiers de contenu vérifiés`);

// Le moteur IA est livré pour tous les systèmes : on ne garde que celui de cette machine.
const ort = path.resolve('node_modules/onnxruntime-node/bin'), arch = P === 'darwin' ? 'arm64' : 'x64';
for (const a of fs.readdirSync(ort)) for (const o of fs.readdirSync(path.join(ort, a))) for (const c of fs.readdirSync(path.join(ort, a, o))) if (o !== P || c !== arch) fs.rmSync(path.join(ort, a, o, c), { recursive: true });
fs.rmSync(T, { recursive: true, force: true });
