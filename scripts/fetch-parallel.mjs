/** Télécharge les gros fichiers en plages parallèles, reprend un .part existant et vérifie taille + SHA-256 avant installation. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const V = path.resolve(import.meta.dirname, '../vendor'), B = 1 << 20;
const FILES = {
  anime: { to: 'ai-models/isnet-anime.onnx', url: 'https://huggingface.co/skytnt/anime-seg/resolve/main/isnetis.onnx', sha: 'f15622d853e8260172812b657053460e20806f04b9e05147d49af7bed31a6e99' },
  general: { to: 'ai-models/isnet-general-use.onnx', url: 'https://huggingface.co/tomjackson2023/rembg/resolve/main/isnet-general-use.onnx', sha: '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a' },
  sf2: { to: 'audio-vault/soundfonts/MuseScore_General.sf2', url: 'https://huggingface.co/datasets/mileslilly/soundfonts/resolve/main/MuseScore_General.sf2', size: 215614036, sha: 'ee51d2c4b1525e70f19a45909c4fd7a2e26d91d115fa89dbf5a6bc413d8b9bf3' },
};
const [name, conns = '24'] = process.argv.slice(2), f = FILES[name], dst = path.join(V, f.to), part = `${dst}.part`, mapF = `${part}.map`;
const head = await fetch(f.url, { headers: { Range: 'bytes=0-0' } }), size = Number(head.headers.get('content-range').split('/')[1]); await head.arrayBuffer();
if (f.size && f.size !== size) throw new Error('taille inattendue');
const n = Math.ceil(size / B), have = fs.existsSync(mapF) ? new Uint8Array(fs.readFileSync(mapF)) : new Uint8Array(n).fill(1, 0, Math.floor((fs.existsSync(part) ? fs.statSync(part).size : 0) / B));
const fd = fs.openSync(part, fs.existsSync(part) ? 'r+' : 'w+'); let next = 0, got = have.reduce((a, b) => a + b, 0); const t0 = Date.now(), g0 = got;
await Promise.all(Array.from({ length: Number(conns) }, async () => {
  for (;;) {
    while (next < n && have[next]) next++; if (next >= n) return; const i = next++, a = i * B, z = Math.min(size, a + B);
    for (let k = 0; ; k++) try {
      const r = await fetch(f.url, { headers: { Range: `bytes=${a}-${z - 1}` }, signal: AbortSignal.timeout(180000) }), b = Buffer.from(await r.arrayBuffer());
      if (r.status !== 206 || b.length !== z - a) throw new Error(`plage ${i} : ${r.status}`);
      fs.writeSync(fd, b, 0, b.length, a); have[i] = 1; fs.writeFileSync(mapF, have); if (++got % 20 === 0) console.log(`${name} ${got}/${n} Mio, ${Math.round(((got - g0) * 1024) / ((Date.now() - t0) / 1000))} Ko/s`); break;
    } catch (e) { if (k > 8) throw e; await new Promise((q) => setTimeout(q, 1500 * (k + 1))); }
  }
}));
fs.closeSync(fd); const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(part)) h.update(c); const sha = h.digest('hex');
if (f.sha && sha !== f.sha) { fs.unlinkSync(mapF); throw new Error(`SHA-256 incorrect : ${sha}`); }
if (name === 'sf2') { const b = Buffer.alloc(12), q = fs.openSync(part, 'r'); fs.readSync(q, b, 0, 12, 0); fs.closeSync(q); if (b.toString('latin1', 0, 4) !== 'RIFF' || b.readUInt32LE(4) + 8 !== size || b.toString('latin1', 8, 12) !== 'sfbk') throw new Error('SoundFont invalide'); }
fs.renameSync(part, dst); fs.unlinkSync(mapF); console.log(`OK ${f.to} ${size} ${sha}`);
