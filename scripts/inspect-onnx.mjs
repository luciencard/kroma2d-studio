// Affiche les entrées/sorties réelles des modèles : node scripts/inspect-onnx.mjs [filtre]
import ort from 'onnxruntime-node'; import fs from 'node:fs';
const dir = new URL('../vendor/ai-models/', import.meta.url);
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.onnx') && x.includes(process.argv[2] || ''))) {
  try { const s = await ort.InferenceSession.create(new URL(f, dir).pathname.slice(1).replaceAll('%20', ' '), { graphOptimizationLevel: 'disabled' });
    const d = (m) => m.map((x) => `${x.name}:${x.type}[${x.shape}]`).join(' '); console.log(`${f}\n  in  ${d(s.inputMetadata)}\n  out ${d(s.outputMetadata)}`); await s.release(); } catch (e) { console.log(f, 'ERREUR', e.message.slice(0, 200)); }
}
