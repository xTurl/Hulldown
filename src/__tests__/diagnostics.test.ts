import { appendFileSync, mkdtempSync, readFileSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { diag, diagnostics, saveReport, startDiagnostics, trace } from '../main/services/diagnostics';
import { eventSchema, policy, commandSchema } from '../main/services/diagnostic-policy';
import { routes } from '../shared/diagnostics';
import { markProblem } from '../renderer/diagnostics';
import { getPlayerInfo } from '../main/services/wargaming';
import { wgMode } from '../main/services/wg-mode';

vi.mock('node:fs/promises', async (importOriginal) => ({ ...(await importOriginal<typeof fs>()) }));
let dir: string;
const start = () => startDiagnostics(dir, '1.2.3', 'package');
const secret = 'NICK_secret999';
const local = () =>
  readdirSync(dir)
    .map((name) => readFileSync(join(dir, name), 'utf8'))
    .join('\n');
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'Hulldown Żółć '));
});
afterEach(async () => {
  await diagnostics()?.flush();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

it('derives all IPC registrations, the bridge and all routes from current code', () => {
  const sources = ['src/main/ipc/handlers.ts', 'src/preload/index.ts', 'src/renderer/router/index.ts'].map((p) =>
    readFileSync(p, 'utf8'),
  );
  const [main, preload, router] = sources;
  const names = (code: string, pattern: RegExp) => Array.from(code.matchAll(pattern), (m) => m[1]).sort();
  const channels = Object.keys(policy).sort();
  expect(names(main, /\bhandle\('([^']+)'/g)).toEqual(channels);
  expect(names(preload, /\binvoke\('([^']+)'/g)).toEqual(channels);
  expect(main.match(/ipcMain\.handle\(/g)).toHaveLength(1);
  expect(preload.match(/ipcRenderer\.invoke\(channel/g)).toHaveLength(1);
  expect(
    Object.entries(policy)
      .filter(([, v]) => !v)
      .map(([k]) => k)
      .sort(),
  ).toEqual(['diagnostics:control', 'diagnostics:event']);
  expect(names(router, /^\s*\{ path: '([^']+)'/gm)).toEqual([...routes].sort());
});

it.each([
  ['.coach-availability', '', 'coach-help'],
  ['', '[data-battle-report]', 'stats'],
  ['.coach-report', '[data-battle-report]', 'coach'],
  ['', '[data-drill]', 'training'],
])('distinguishes problem markers in %s %s as %s without exposing dialog text', async (content, marker, modal) => {
  const log = start();
  const dialog = {
    textContent: secret,
    matches: (selector: string) => selector === marker,
    querySelector: (selector: string) => selector === content,
  };
  vi.stubGlobal('document', {
    documentElement: { lang: 'pl', dataset: { theme: 'dark' } },
    querySelectorAll: () => [dialog],
  });
  vi.stubGlobal('innerWidth', 960);
  vi.stubGlobal('innerHeight', 540);
  vi.stubGlobal('devicePixelRatio', 1.25);
  vi.stubGlobal('window', { api: { diagnosticEvent: async (...args: unknown[]) => {
    const [code, outcome, fields] = eventSchema.parse(args);
    return log.record('ui', code, outcome, fields);
  } } });
  expect(await markProblem('/')).toBe(true);
  expect(log.report()).toContain('modal=' + modal + '\n');
  expect(log.report()).not.toContain(secret);
});

it('rejects free text and output paths at the bridge, drops private fields both in RAM and on disk', async () => {
  const log = start();
  const privateData = {
    accountId: 45678,
    path: 'C:\\Users\\' + secret + '\\battle.wotreplay',
    player: secret,
    token: secret,
  };
  expect(eventSchema.safeParse(['problem', 'warn', { ...privateData }]).success).toBe(false);
  expect(eventSchema.safeParse([secret, 'ok', {}]).success).toBe(false);
  expect(eventSchema.safeParse(['route', 'ok', { route: '/tanks/45678' }]).success).toBe(false);
  expect(commandSchema.safeParse({ action: 'export', path: secret }).success).toBe(false);
  diag('data', 'saved', 'ok', { count: 1, ...privateData, game: secret, time: secret });
  await expect(
    trace('session:review', () => {
      throw Object.assign(new Error(secret), { code: 'SQLITE_BUSY' });
    }),
  ).rejects.toThrow();
  await log.flush();
  const report = log.report();
  expect(report).toContain('failure-sqlite-busy');
  expect(await saveReport(join(dir, 'report.txt'), report)).toBe('saved');
  expect(readFileSync(join(dir, 'report.txt'), 'utf8')).toBe(report);
  expect(local()).not.toMatch(/NICK_|wotreplay|45678|Users/);
});

it('captures slow operations before they finish and emits a single resolution after timeout', async () => {
  vi.useFakeTimers();
  const log = start();
  let resolve!: () => void;
  const pending = trace('replays:scan', async () => {
    await new Promise<void>((r) => {
      resolve = r;
    });
    diag('scan', 'saved-replay', 'ok', { count: 1 });
  });
  vi.advanceTimersByTime(16000);
  expect(log.report()).toMatch(/W toku .*replays:scan start/);
  expect(log.report()).toContain('slow-operation timeout');
  resolve();
  await pending;
  expect(log.report().match(/replays:scan ok/g)).toHaveLength(1);
  expect(log.report()).toMatch(/R1\/O1 .*saved-replay ok scan=1/);
  await Promise.all([log.flush(), log.flush()]);
  expect(local()).toContain('saved-replay');
});

it('scopes detail, expires it and consumes the optional next launch once', async () => {
  vi.useFakeTimers();
  const log = start();
  log.rendererReady('vue');
  await log.control({ action: 'verbose', area: 'recovery', next: true });
  diag('data', 'other-area', 'detail');
  diag('recovery', 'matched', 'detail');
  vi.advanceTimersByTime(900001);
  diag('recovery', 'after-timer', 'detail');
  await log.flush();
  const resumed = start();
  expect(resumed.settings.until).toBeGreaterThan(Date.now());
  expect(resumed.report()).toContain('matched detail');
  expect(resumed.report()).not.toMatch(/other-area|after-timer/);
  expect(resumed.report()).toContain('unconfirmed-vue');
  await resumed.control({ action: 'stop' });
  resumed.checkpoint('closed');
  await resumed.flush();
  expect(start().settings.until).toBe(0);
});

it('bounds floods, preserves incident context through rotation and rejects a corrupt tail', async () => {
  vi.useFakeTimers();
  const log = start();
  diag('scan', 'before-mark', 'ok');
  diag('ui', 'problem', 'warn');
  diag('scan', 'after-mark', 'ok');
  for (let i = 0; i < 500; i++) diag('scan', 'repeat', 'empty');
  vi.setSystemTime(Date.now() + 31000);
  for (let i = 0; i < 2100; i++) {
    if (i % 200 === 0) vi.setSystemTime(Date.now() + 1000);
    diag('data', 'tick', 'ok', { count: i });
  }
  await log.flush();
  expect(local().length).toBeLessThan(2_000_000);
  appendFileSync(join(dir, 'diagnostics.jsonl'), '{bad tail ' + secret);
  const resumed = start();
  const report = resumed.report();
  expect(report).toMatch(/before-mark[\s\S]*>>> PROBLEM[\s\S]*after-mark/);
  expect(report).toMatch(/nadmiar: \d+ \/ 0 \/ [1-9]\d* \/ [1-9]\d* \/ 1 \/ [1-9]/);
  expect(report).not.toContain(secret);
  vi.setSystemTime(Date.now() + 8 * 86400000);
  expect(resumed.report()).not.toContain('before-mark');
});

it.each(['ENOSPC', 'EACCES'])(
  'exports from memory after %s and preserves the previous TXT on interruption',
  async (code) => {
    const log = start();
    const error = Object.assign(new Error(secret), { code });
    vi.spyOn(fs, 'writeFile').mockRejectedValueOnce(error);
    diag('ui', 'problem', 'warn');
    await log.flush();
    expect(log.report()).toContain(code);
    const file = join(dir, 'copy.txt');
    expect(await saveReport(file, log.report())).toBe('saved');
    vi.spyOn(fs, 'rename').mockRejectedValueOnce(error);
    expect(await saveReport(file, 'unfinished')).toBe('error');
    expect(readFileSync(file, 'utf8')).toContain('>>> PROBLEM');
    expect(readdirSync(dir).some((f) => f.endsWith('.tmp'))).toBe(false);
    expect(local()).not.toContain(secret);
  },
);

it('clears incidents and discards late callbacks after switching profile and disabling', async () => {
  const log = start();
  diag('ui', 'problem', 'warn');
  let done!: () => void;
  const pending = trace('player:info', async () => {
    await new Promise<void>((resolve) => {
      done = resolve;
    });
    diag('network', 'old-profile', 'ok');
  });
  const flush = log.flush();
  await log.reset(true);
  await flush;
  done();
  await pending;
  log.profileChange(true, true);
  expect(log.report()).toContain('profile-change');
  expect(local() + log.report()).not.toMatch(/problem warn|old-profile|player:info/);
  await log.control({ action: 'off' });
  expect(start().settings.enabled).toBe(false);
  diag('ui', 'problem', 'warn');
  expect(local() + diagnostics()!.report()).not.toMatch(/problem warn|profile-change/);
});

it('separates offline QA, a missing key, HTTP status, WG rejection and a confirmed response', async () => {
  const log = start();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ status: 'error', error: { code: 402, message: secret } }))
    .mockResolvedValueOnce(Response.json({ status: 'ok', data: { 1: { account_id: 1, statistics: { all: {} } } } }));
  vi.stubGlobal('fetch', fetch);
  for (const key of ['', 'offline-qa']) await expect(getPlayerInfo(1, key, 'EU')).rejects.toThrow();
  expect(wgMode('')).toBe('missing');
  expect(wgMode('offline-qa')).toBe('offline-qa');
  expect(wgMode(secret)).toBe('configured');
  expect(fetch).not.toHaveBeenCalled();
  await expect(getPlayerInfo(1, secret, 'EU')).rejects.toThrow();
  expect(log.report()).toContain('wg-profile-http ok status=200');
  expect(log.report()).toContain('wg-profile-api error');
  expect(log.report()).not.toContain('wg-confirmed');
  await getPlayerInfo(1, secret, 'EU');
  expect(log.report()).toContain('wg-confirmed');
  await log.flush();
  expect(log.report() + local()).not.toContain(secret);
});

it('does not trust arbitrary state and event metadata after restart', async () => {
  writeFileSync(join(dir, 'diagnostics-state.json'), JSON.stringify({ stage: secret, next: true, area: secret }));
  writeFileSync(
    join(dir, 'diagnostics.jsonl'),
    '{}\n' +
      JSON.stringify({
        at: Date.now(),
        last: Date.now(),
        run: 1,
        times: 1,
        op: 1,
        area: 'ui',
        code: 'problem',
        result: 'warn',
        data: { secret },
        secret,
      }),
  );
  const log = start();
  await log.flush();
  expect(log.report() + local()).not.toContain(secret);
});

it('groups identical idle scan cycles and reports the last UI receipt', async () => {
  const journal = start();
  for (let i = 1; i <= 3; i++) {
    diag('scan', 'scan-request', 'start', { auto: true });
    await trace('replays:scan', () => diag('scan', 'scan-complete', 'ok', { added: 0 }));
    diag('scan', 'scan-unchanged', 'ok', { auto: true, op: i });
  }
  expect(journal.report()).toContain('×3');
  expect(journal.report()).toContain('Odbiór skanu: scan-unchanged');
  await trace('replays:scan', () => diag('scan', 'scan-complete', 'ok', { added: 1 }));
  expect(journal.report()).toContain('Odbiór skanu: niepotwierdzony');
  diag('scan', 'scan-applied', 'ok', { op: 4, version: 2 });
  diag('ui', 'session-view', 'ok', { version: 2 });
  expect(journal.report()).toContain('widok: session-view ok');
});

it('does not overwrite a different file when adding the TXT extension', async () => {
  const file = join(dir, 'incident');
  writeFileSync(file + '.txt', 'original');
  expect(await saveReport(file, 'replacement')).toBe('error');
  expect(readFileSync(file + '.txt', 'utf8')).toBe('original');
});

it('links the view receipt to the shared scan when a renderer reloads in flight', async () => {
  const log = start();
  await trace('replays:scan', async owner => {
    await trace('replays:scan', () => diag('scan', 'scan-shared', 'skip', { sourceOp: owner }));
    diag('scan', 'scan-complete', 'ok', { backfilled: 1 });
  });
  diag('scan', 'scan-applied', 'ok', { op: 2, version: 3 });
  diag('ui', 'session-view', 'ok', { version: 3 });
  expect(log.report()).toContain('Odbiór skanu: scan-applied · widok: session-view ok');
});
