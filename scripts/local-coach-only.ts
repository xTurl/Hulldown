import type { Plugin } from 'vite';

// Check every desktop entry, including lazy chunks. Reject provider imports
// before resolution, even when a dependency is missing or marked external.
export const localCoachOnly: Plugin = {
  name: 'local-coach-only',
  enforce: 'pre',
  resolveId(source) {
    if (/^(?:@anthropic-ai\/sdk|openai|groq-sdk)(?:\/|$)/.test(source)) {
      this.error('Online analysis clients cannot be included in the Hulldown desktop app.');
    }
  },
  transform(code, id) {
    const file = id.replaceAll('\\', '/').split('?')[0];
    if (/\/src\/main\/(?:services\/(?:ai-gateway|claude|free-ai|device-id)|ai\/online-coach)\.ts$/.test(file)
      || /\/node_modules\/(?:@anthropic-ai\/sdk|openai|groq-sdk)\//.test(file)
      || (file.includes('/src/') && /AI_PROXY_URL|hulldown-ai-proxy|api\.(?:anthropic|groq|openai)\.com/.test(code))) {
      this.error('Online analysis clients cannot be included in the Hulldown desktop app.');
    }
  },
};
