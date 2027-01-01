import { createPackage } from '@electron/asar';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const root = mkdtempSync(join(tmpdir(), 'hulldown-windows-'));
const appId = 'test-wg-application-id';
const channels = [
  'coach:local-report', 'battle:local-debrief', 'battle:map', 'tanks:local-tips', 'session:review',
  'coach:evidence', 'coach:wn8-lab', 'training:preview', 'training:current', 'training:history',
];
afterAll(() => rmSync(root, { recursive: true, force: true }));

function check(target: string, id = appId, proxy = '', release = false) {
  return spawnSync(process.execPath, [resolve('scripts/check-windows-build.mjs'), target], {
    cwd: root,
    env: { ...process.env, AI_PROXY_URL: proxy, WG_API_KEY: id, HULLDOWN_RELEASE: String(release) },
    encoding: 'utf8',
  });
}

async function makePackage(name: string, main: string[], extra = '', includeSdk = false, includeMap = true, extraFile = 'chunk.js') {
  const dir = join(root, name);
  const build = join(dir, '.vite/build');
  const archive = join(root, name + '.asar');
  mkdirSync(build, { recursive: true });
  if (includeSdk) {
    const sdk = join(dir, 'node_modules', '@anthropic-ai', 'sdk');
    mkdirSync(sdk, { recursive: true });
    writeFileSync(join(sdk, 'index.js'), '');
  }
  writeFileSync(join(build, 'main.js'), JSON.stringify(main));
  writeFileSync(join(build, extraFile), extra);
  if (includeMap) {
    writeFileSync(join(build, 'map-worker.cjs'), '');
    writeFileSync(join(build, 'replay-reader.wasm'), '');
  }
  await createPackage(dir, archive);
  return archive;
}

describe('official Windows builds', () => {
  it('distinguishes official builds from offline QA', () => {
    expect(check('--config', 'offline-qa').status).toBe(0);
    expect(check('--config', 'offline-qa', '', true).status).not.toBe(0);
    expect(check('--config', 'a'.repeat(32), '', true).status).toBe(0);
  });

  it.each(['.env.production', 'wg-session.bin.tmp', 'config.json.bak', 'client.pfx', 'chunk.js.map'])(
    'rejects private files in the archive (%s)', async file => {
      const archive = await makePackage('private-' + file, [...channels, appId], '', false, true, file);
      expect(check(archive).stderr).toContain('private file');
    },
  );

  it('fails without logging the ID if a second copy reaches preload', async () => {
    const archive = await makePackage('preload', [...channels, appId], appId, false, true, 'preload.js');
    const result = check(archive);
    expect(result.stderr).toContain('outside the main entry');
    expect(result.stdout + result.stderr).not.toContain(appId);
  });

  it('requires a Wargaming ID and ignores any legacy proxy configuration', () => {
    expect(check('--config', '').stderr).toContain('WG_API_KEY');
    expect(check('--config').status).toBe(0);
    const old = check('--config', appId, 'https://user:private-value@proxy.example.org');
    expect(old.status).toBe(0);
    expect(old.stdout + old.stderr).not.toContain('private-value');
  });

  it('requires local analysis and the configured ID in the packaged main process', async () => {
    const archive = await makePackage('complete', [...channels, appId]);
    expect(check(archive).status).toBe(0);
    const missingMap = await makePackage('missing-map', [...channels, appId], '', false, false);
    expect(check(missingMap).stderr).toContain('missing the replay map reader');
    expect(check(archive, 'another-id').status).not.toBe(0);
    expect(check(await makePackage('missing', [appId])).status).not.toBe(0);
    const incomplete = await makePackage('missing-history', [...channels.slice(0, -1), appId]);
    expect(check(incomplete).stderr).toContain('missing local analysis');
  });

  it('rejects a provider SDK even if it is only shipped as a dependency', async () => {
    const archive = await makePackage('with-sdk', [...channels, appId], '', true);
    expect(check(archive).stderr).toContain('online analysis SDK');
  });

  it.each(['/v1/ai', '/v1/usage', 'api.anthropic.com', 'api.groq.com', 'api.openai.com', 'hulldown-ai-proxy', 'battle:debrief'])(
    'blocks an online client in a lazy chunk (%s)', async endpoint => {
      const archive = await makePackage(endpoint.replace(/\W/g, '-'), [...channels, appId], endpoint);
      expect(check(archive).stderr).toContain('online analysis');
    },
  );
});
