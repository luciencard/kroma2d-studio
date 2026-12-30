import { defineConfig, Plugin } from 'vite';
import { build as bundle } from 'esbuild';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** `virtual:game-runtime` : le moteur de jeu réuni en un seul script, glissé dans chaque jeu exporté. */
const gameRuntime = (): Plugin => ({
  name: 'kroma-game-runtime', resolveId: (id) => (id === 'virtual:game-runtime' ? '\0game-runtime' : null),
  async load(id) { if (id !== '\0game-runtime') return null; const r = await bundle({ entryPoints: ['src/engine/gameBoot.ts'], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false, metafile: true, legalComments: 'none' }); for (const f of Object.keys(r.metafile!.inputs)) this.addWatchFile(`${process.cwd()}/${f}`); return `export default ${JSON.stringify(r.outputFiles[0].text)};`; },
});

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), gameRuntime()],
  server: {
    port: 5173,
    strictPort: true,
    // Les ressources hors-ligne pèsent plusieurs Go : ni surveillées ni analysées.
    watch: { ignored: ['**/vendor/**', '**/.cache/**', '**/release/**'] },
  },
  optimizeDeps: { entries: ['index.html'] },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2022',
    emptyOutDir: true,
  },
});
