import { extractFile, listPackage } from '@electron/asar';
import { normalize } from 'node:path';
import { loadEnv } from 'vite';

const env = loadEnv('production', process.cwd(), 'WG_API_KEY');
if (!env.WG_API_KEY?.trim() || env.WG_API_KEY.trim() === 'your_wargaming_application_id_here') {
  throw new Error('Set WG_API_KEY in GitHub Actions secrets.');
}

const target = process.argv[2];
if (target !== '--config') {
  // Inspect every bundled entry and lazy chunk. Never log configuration values.
  const files = listPackage(target).map(file => file.replaceAll('\\', '/').replace(/^\//, ''));
  if (files.some(file => /(?:^|\/)node_modules\/(?:@anthropic-ai\/sdk|openai|groq-sdk)(?:\/|$)/.test(file))) {
    throw new Error('The packaged application contains an online analysis SDK.');
  }
  const chunks = files.filter(file => file.startsWith('.vite/') && /\.[cm]?js$/.test(file));
  // Match archive names with POSIX slashes, but ASAR walks paths with the
  // host's path.sep. On Windows a slash-only name is treated as one filename.
  const readEntry = file => extractFile(target, normalize(file)).toString('utf8');
  for (const file of chunks) {
    const code = readEntry(file);
    if (/\/v1\/(?:ai|usage|messages)|AI_PROXY_URL|hulldown-ai-proxy|@anthropic-ai\/sdk|api\.(?:anthropic|groq|openai)\.com|ai:usage|battle:debrief|coach:weekly-report|tanks:recommendations/.test(code)) {
      throw new Error('The packaged application contains an online analysis endpoint or client.');
    }
  }
  const main = chunks.filter(file => file.startsWith('.vite/build/') && !/preload|map-worker/.test(file)).map(readEntry).join('\n');
  if (!files.includes('.vite/build/map-worker.cjs') || !files.includes('.vite/build/replay-reader.wasm')) {
    throw new Error('The packaged application is missing the replay map reader.');
  }
  const analysis = [
    'coach:local-report', 'battle:local-debrief', 'battle:map', 'tanks:local-tips', 'session:review',
    'coach:evidence', 'coach:wn8-lab', 'training:preview', 'training:current', 'training:history',
  ];
  if (!analysis.every(channel => main.includes(channel))) {
    throw new Error('The packaged application is missing local analysis.');
  }
  if (!main.includes(env.WG_API_KEY)) {
    throw new Error('The packaged application is missing the configured Wargaming application ID.');
  }
}
console.log(target === '--config' ? 'Desktop build configuration OK' : 'Desktop package configuration OK');
