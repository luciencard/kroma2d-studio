/** Compare le contenu reconstruit (vendor/) aux manifestes de référence (dossier en argument). */
import fs from 'node:fs';
import path from 'node:path';
const ref = process.argv[2]; let bad = 0, n = 0, soft = 0;
for (const g of ['ai', 'audio', 'sounds', 'ir', 'brushes', 'fonts', 'luts', 'models', 'overlays', 'textures', 'tilesets']) {
  const now = new Map(JSON.parse(fs.readFileSync(`vendor/manifest-${g}.json`)).map((e) => [e.file, e])), old = JSON.parse(fs.readFileSync(path.join(ref, `manifest-${g}.json`)));
  if (now.size !== old.length) { console.log(`${g} : ${now.size} fichiers au lieu de ${old.length}`); for (const f of now.keys()) if (!old.some((o) => o.file === f)) console.log('  en trop', f); }
  for (const o of old) {
    n++; const e = now.get(o.file);
    if (!e || !fs.existsSync(`vendor/${o.file}`)) { bad++; console.log('ABSENT', o.file); continue; }
    if (g === 'ai' && e.sha256 !== o.sha256) { bad++; console.log('SHA DIFFÉRENT', o.file); }
    if (e.bytes !== o.bytes) { const r = Math.abs(e.bytes - o.bytes) / o.bytes; if (r > 0.02) { bad++; console.log('TAILLE', o.file, o.bytes, e.bytes); } else soft++; }
  }
}
console.log(`${n} fichiers comparés, ${bad} problème(s), ${soft} écart(s) de moins de 2 %`); process.exitCode = bad ? 1 : 0;
