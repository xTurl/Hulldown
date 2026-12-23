import { extractFile, listPackage } from '@electron/asar';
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
  for (const file of chunks) {
    const code = extractFile(target, file).toString('utf8');
    if (/\/v1\/(?:ai|usage|messages)|AI_PROXY_URL|hulldown-ai-proxy|@anthropic-ai\/sdk|api\.(?:anthropic|groq|openai)\.com|ai:usage|battle:debrief|coach:weekly-report|tanks:recommendations/.test(code)) {
      throw new Error('The packaged application contains an online analysis endpoint or client.');
    }
  }
  const main = extractFile(target, '.vite/build/main.js').toString('utf8');
  const analysis = [
    'coach:local-report', 'battle:local-debrief', 'tanks:local-tips', 'session:review',
    'coach:evidence', 'coach:wn8-lab', 'training:preview', 'training:current', 'training:history',
  ];
  if (!analysis.every(channel => main.includes(channel))) {
    throw new Error('The packaged application is missing local analysis.');
  }
  if (!main.includes(env.WG_API_KEY)) {
    throw new Error('The packaged application is missing the configured Wargaming application ID.');
  }
}
console.log(target === '--config' ? 'Windows build configuration OK' : 'Windows package configuration OK');
