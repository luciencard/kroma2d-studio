/**
 * Kroma2D Studio — télécharge les vraies ressources hors-ligne dans vendor/.
 * Reprend là où il s'est arrêté, vérifie la taille et le SHA-256, et écrit vendor/manifest-<groupe>.json
 * avec la source et la licence de chaque fichier.
 *   node scripts/fetch-vault.mjs [ai|bin|audio|textures|models|fonts ...]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const V = path.join(ROOT, 'vendor');
const want = process.argv.slice(2);
const has = (g) => want.length === 0 || want.includes(g);
const UA = { 'User-Agent': 'kroma2d-vault-fetcher' };

const sha256 = async (f) => {
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(f), h);
  return h.digest('hex');
};
const json = async (u) => {
  const r = await fetch(u, { headers: { ...UA, ...(u.startsWith('https://api.github.com/') && process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${u}`);
  return r.json();
};

async function get(item) {
  const out = path.join(V, item.to);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (!(fs.existsSync(out) && (!item.size || fs.statSync(out).size === item.size))) {
    let err;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const r = await fetch(item.url, { headers: UA });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(`${out}.part`));
        fs.renameSync(`${out}.part`, out);
        err = null;
        break;
      } catch (e) { err = e; await new Promise((s) => setTimeout(s, 1500 * (attempt + 1))); }
    }
    if (err) throw new Error(`${item.to}: ${err.message}`);
  }
  const size = fs.statSync(out).size;
  if (item.size && size !== item.size) throw new Error(`${item.to}: taille ${size} != ${item.size}`);
  const sum = await sha256(out);
  if (item.sha256 && item.sha256 !== sum) { fs.unlinkSync(out); throw new Error(`${item.to}: SHA-256 invalide`); }
  if (item.md5) {
    const h = crypto.createHash('md5'); await pipeline(fs.createReadStream(out), h);
    if (h.digest('hex') !== item.md5) { fs.unlinkSync(out); throw new Error(`${item.to}: MD5 invalide`); }
  }
  return { file: item.to, bytes: size, sha256: sum, source: item.url, license: item.license, author: item.author };
}

async function runGroup(name, items, conc = 6) {
  const done = [], failed = [];
  let i = 0;
  await Promise.all(Array.from({ length: conc }, async () => {
    while (i < items.length) {
      const it = items[i++];
      try { done.push(await get(it)); console.log(`OK ${name} ${it.to}`); } catch (e) { failed.push(String(e.message)); console.log(`ECHEC ${e.message}`); }
    }
  }));
  done.sort((a, b) => a.file.localeCompare(b.file));
  fs.mkdirSync(V, { recursive: true });
  fs.writeFileSync(path.join(V, `manifest-${name}.json`), JSON.stringify(done, null, 1));
  console.log(`== ${name}: ${done.length} fichiers, ${(done.reduce((a, b) => a + b.bytes, 0) / 1e6).toFixed(1)} Mo, ${failed.length} échec(s)`);
  return failed.length;
}

const hfRepo = async (repo, files, license, author, dir = 'ai-models') => {
  const m = await json(`https://huggingface.co/api/models/${repo}?blobs=true`);
  return files.map(([f, to]) => {
    const s = m.siblings.find((x) => x.rfilename === f);
    if (!s) throw new Error(`${repo}: ${f} absent`);
    return { to: `${dir}/${to}`, url: `https://huggingface.co/${repo}/resolve/${m.sha}/${f}`, size: s.size, sha256: s.lfs?.sha256, license, author };
  });
};

const groups = {
  ai: async () => {
    const rel = await json('https://api.github.com/repos/danielgatis/rembg/releases/tags/v0.0.0');
    const gh = (n, lic, a) => { const x = rel.assets.find((q) => q.name === n); return { to: `ai-models/${n}`, url: x.browser_download_url, size: x.size, sha256: x.digest?.replace('sha256:', ''), license: lic, author: a }; };
    return [
      ...(await hfRepo('onnx-community/BiRefNet_lite-ONNX', [['onnx/model.onnx', 'birefnet-lite.onnx'], ['onnx/model_fp16.onnx', 'birefnet-lite-fp16.onnx']], 'MIT', 'ZhengPeng7 / BiRefNet')),
      gh('isnet-general-use.onnx', 'Apache-2.0', 'Xuebin Qin / DIS'),
      gh('isnet-anime.onnx', 'Apache-2.0', 'SkyTNT / anime-segmentation'),
      ...(await hfRepo('SceneWorks/real-esrgan-onnx', [['real_esrgan_x2.onnx', 'realesrgan-x2.onnx'], ['real_esrgan_x4.onnx', 'realesrgan-x4.onnx']], 'BSD-3-Clause', 'Xintao Wang / Real-ESRGAN')),
      ...(await hfRepo('onnx-community/depth-anything-v2-small', [['onnx/model.onnx', 'depth-anything-v2-small.onnx']], 'Apache-2.0', 'Depth-Anything V2 (Small)')),
      ...(await hfRepo('t9749/rife-4.25-lite-onnx', [['rife_v425lite.onnx', 'rife-4.25-lite.onnx']], 'MIT', 'hzwer / Practical-RIFE')),
      ...(await hfRepo('Xenova/movenet-singlepose-thunder', [['onnx/model.onnx', 'movenet-thunder.onnx']], 'Apache-2.0', 'Google / MoveNet')),
      ...(await hfRepo('michele-xilo/blazepose-onnx', [['blazepose_detector.onnx', 'blazepose-detector.onnx'], ['blazepose_pose_estimator_heavy.onnx', 'blazepose-heavy.onnx']], 'Apache-2.0', 'Google / MediaPipe BlazePose')),
      ...(await hfRepo('t9749/mediapipe-face-landmarker-onnx', [['face_detector.onnx', 'face-detector.onnx'], ['face_landmarks_detector.onnx', 'face-landmarks.onnx'], ['face_blendshapes.onnx', 'face-blendshapes.onnx']], 'Apache-2.0', 'Google / MediaPipe Face Landmarker')),
    ];
  },
  audio: async () => [
    { to: 'audio-vault/soundfonts/MuseScore_General.sf2', url: 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf2', size: 215614036, license: 'MIT', author: 'S. Christian Collins, Frank Wen et al.' },
    { to: 'audio-vault/soundfonts/MuseScore_General_License.md', url: 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General_License.md', license: 'MIT', author: 'MuseScore' },
    { to: 'audio-vault/soundfonts/GeneralUser-GS.sf2', url: 'https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/main/GeneralUser-GS.sf2', size: 32319396, license: 'GeneralUser GS License v2.0', author: 'S. Christian Collins' },
  ],
  textures: async () => {
    const ids = ['red_brick_03', 'medieval_blocks_03', 'rock_face_03', 'forrest_ground_01', 'aerial_grass_rock', 'snow_02', 'coast_sand_rocks_02', 'brown_mud_leaves_01', 'wood_floor_deck', 'weathered_planks', 'dark_wood', 'metal_plate', 'rusty_metal_02', 'green_metal_rust', 'concrete_floor_worn_001', 'asphalt_02', 'marble_01', 'painted_plaster_wall', 'leather_red_02', 'denmin_fabric_02', 'bark_brown_02', 'floor_tiles_06', 'book_pattern', 'granite_tile'];
    const all = await Promise.all(ids.map(async (id) => {
      const f = await json(`https://api.polyhaven.com/files/${id}`);
      const pick = (k, res, tag) => { const x = f[k]?.[res]?.jpg; return x ? [{ to: `studio-vault/textures/${id}_${tag}.jpg`, url: x.url, size: x.size, md5: x.md5, license: 'CC0-1.0', author: 'Poly Haven' }] : []; };
      return [...pick('Diffuse', '4k', 'color_4k'), ...pick('nor_gl', '2k', 'normal_2k')];
    }));
    return all.flat();
  },
  models: async () => {
    const kay = ['Character-Pack-Adventures-1.0', 'Character-Pack-Skeletons-1.0', 'Dungeon-Remastered-1.0', 'City-Builder-Bits-1.0', 'Furniture-Bits-1.0', 'Halloween-Bits-1.0', 'Medieval-Hexagon-Pack-1.0', 'Prototype-Bits-1.0', 'Restaurant-Bits-1.0', 'Space-Base-Bits-1.0'];
    return kay.map((k) => ({ to: `../.cache/zips/KayKit-${k}.zip`, url: `https://codeload.github.com/KayKit-Game-Assets/KayKit-${k}/zip/refs/heads/main`, license: 'CC0-1.0', author: 'Kay Lousberg (KayKit)' }));
  },
};

if (has('bin')) {
  // Réutilise le FFmpeg "full build" Gyan (GPLv3) installé par winget sur cette machine.
  const base = path.join(process.env.LOCALAPPDATA || '', 'Microsoft/WinGet/Packages');
  const pkg = fs.readdirSync(base).find((d) => /^Gyan\.FFmpeg/i.test(d));
  if (!pkg) throw new Error('FFmpeg introuvable : winget install Gyan.FFmpeg');
  const dir = path.join(base, pkg, fs.readdirSync(path.join(base, pkg)).find((d) => /ffmpeg/i.test(d)));
  fs.mkdirSync(path.join(V, 'bin'), { recursive: true });
  const rows = [];
  for (const [from, to] of [['bin/ffmpeg.exe', 'ffmpeg.exe'], ['bin/ffprobe.exe', 'ffprobe.exe'], ['LICENSE', 'FFMPEG-LICENSE.txt'], ['README.txt', 'FFMPEG-README.txt']]) {
    const dst = path.join(V, 'bin', to);
    fs.copyFileSync(path.join(dir, from), dst);
    rows.push({ file: `bin/${to}`, bytes: fs.statSync(dst).size, sha256: await sha256(dst), source: 'https://www.gyan.dev/ffmpeg/builds/', license: 'GPL-3.0', author: 'FFmpeg / Gyan Doshi' });
  }
  fs.writeFileSync(path.join(V, 'manifest-bin.json'), JSON.stringify(rows, null, 1));
  console.log(execFileSync(path.join(V, 'bin/ffmpeg.exe'), ['-version']).toString().split('\n')[0]);
}
let bad = 0;
await Promise.all(Object.entries(groups).filter(([g]) => has(g)).map(async ([g, f]) => { bad += await runGroup(g, await f(), g === 'textures' ? 5 : 4); }));
process.exitCode = bad ? 1 : 0;
