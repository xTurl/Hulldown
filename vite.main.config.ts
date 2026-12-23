import { localCoachOnly } from './scripts/local-coach-only';
import { defineConfig, loadEnv } from 'vite';
import path from 'path';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'WG_API_KEY');
  return {
    plugins: [localCoachOnly],
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
    define: {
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
