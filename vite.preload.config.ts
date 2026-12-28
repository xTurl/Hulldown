import { localCoachOnly } from './scripts/local-coach-only';
import { defineConfig } from 'vite';

// https://vitejs.dev/config
export default defineConfig({
  plugins: [localCoachOnly],
  build: {
    rolldownOptions: {
      output: { entryFileNames: 'preload.js' },
    },
  },
});
