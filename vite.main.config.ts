import { randomUUID } from "node:crypto";
import { localCoachOnly } from './scripts/local-coach-only';
import { defineConfig, loadEnv } from 'vite';
import path from 'path';
import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'WG_API_KEY');
  return {
    plugins: [localCoachOnly, {
      name: 'replay-map-worker',
      buildStart() {
        const worker = buildSync({
          entryPoints: ['src/main/services/spatial/worker.ts'],
          bundle: true, write: false, platform: 'node', format: 'cjs', metafile: true,
        });
        for (const file of Object.keys(worker.metafile.inputs)) this.addWatchFile(file);
        this.addWatchFile('assets/replay-reader.wasm');
        this.emitFile({ type: 'asset', fileName: 'map-worker.cjs', source: worker.outputFiles[0].contents });
        this.emitFile({ type: 'asset', fileName: 'replay-reader.wasm', source: readFileSync('assets/replay-reader.wasm') });
      },
    }],
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
    define: {
      __UPDATE_PUBLIC_KEY__: JSON.stringify(process.env.HULLDOWN_UPDATE_PUBLIC_KEY || ''),
      __HULLDOWN_BUILD__: JSON.stringify(randomUUID()),
      'process.env.WG_API_KEY': JSON.stringify(env.WG_API_KEY || ''),
    },
    build: {
      rolldownOptions: {
        external: ['better-sqlite3', 'electron'],
        output: { entryFileNames: 'main.js' },
      },
    },
  };
});
