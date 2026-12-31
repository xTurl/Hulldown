import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { startDiagnostics } from '../main/services/diagnostics';
import { closeDb } from '../main/services/db';
import { registerHandlers } from '../main/ipc/handlers';
import { changeWgPlayer } from '../main/services/wg-account';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
const native = vi.hoisted(() => ({ save: vi.fn(), open: vi.fn(), root: vi.fn() }));
const config = vi.hoisted(() => ({ accountId: 780123456, region: 'EU' }));
vi.mock('electron', () => ({
  ipcMain: { handle: handlers.set.bind(handlers) }, dialog: { showSaveDialog: native.save },
  shell: { openExternal: native.open }, app: { getPath: native.root, isPackaged: false },
}));
vi.mock('better-sqlite3', () => import('./sqlite'));
vi.mock('../main/services/config', () => ({ getConfig: () => config }));
vi.mock('../main/services/wg-mode', () => ({ configuredKey: 'canary-app', wgConfiguration: 'configured' }));

it('checks sender and owner across IPC and omits credentials and wallet data from every diagnostic output', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hd-wg-bridge-'));
  native.root.mockReturnValue(dir);
  const log = startDiagnostics(dir, '1.2.3', 'test');
  const event = {};
  registerHandlers(e => e === event);
  const invoke = handlers.get('wg:account')!;
  const history = handlers.get('economy:history')!;
  const control = handlers.get('diagnostics:control')!;
  const owner = 'EU:780123456';
  const token = 'canary-secret-never-log';
  const browser = globalThis.fetch;
  const output = join(dir, 'report.txt');
  const api = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('auth/login/')) {
      const callback = (init.body as URLSearchParams).get('redirect_uri')!;
      native.open.mockImplementationOnce(async () => {
        await browser(callback + '?status=ok&access_token=' + token +
          '&account_id=780123456&expires_at=' + (Math.floor(Date.now() / 1000) + 3600));
      });
      const target = 'https://api.worldoftanks.eu/id/complete/?' +
        new URLSearchParams({ application_id: 'canary-app', redirect_uri: callback });
      const location = 'https://eu.wargaming.net/id/openid/?' + new URLSearchParams({ 'openid.return_to': target });
      return Response.json({ status: 'ok', data: { location } });
    }
    return Response.json({ status: 'ok', data: { 780123456: {
      account_id: 780123456, private: { credits: 990123457, unrelated: token, gold: 890123458 },
    } } });
  });
  vi.stubGlobal('fetch', api);
  try {
    for (const fn of handlers.values()) await expect(fn({}, token)).rejects.toThrow('Untrusted application frame.');
    await expect(invoke(event, owner, token, 'pl')).rejects.toThrow(/^Invalid WG request\.$/);
    await expect(invoke(event, 'NA:780123456', 'restore', 'en')).rejects.toThrow('player changed');
    expect(api).not.toHaveBeenCalled();
    api.mockRejectedValueOnce(new Error(token));
    expect(await invoke(event, owner, 'connect', 'pl')).toMatchObject({ issue: 'blocked' });
    expect(log.report()).toContain('wg-auth-login-request error');
    api.mockResolvedValueOnce(Response.json({ status: 'ok', data: { location: 'https://example.invalid/' + token } }));
    expect(await invoke(event, owner, 'connect', 'pl')).toMatchObject({ issue: 'blocked' });
    expect(log.report()).toContain('wg-auth-location error');
    const result = await invoke(event, owner, 'connect', 'pl', { hdRequest: true });
    expect(result).toMatchObject({ value: { linked: true, snapshot: { credits: 990123457 } } });
    expect(JSON.stringify(result)).not.toMatch(/canary|access_token|redirect_uri|127\.0\.0\.1/);
    expect(await history(event, owner, 'read')).toEqual({ enabled: false, readings: [] });
    expect(await history(event, owner, 'enable')).toEqual({ enabled: true, readings: [] });
    api.mockRejectedValueOnce(new Error(token));
    const failed = await invoke(event, owner, 'sync', 'pl');
    expect(failed).toMatchObject({ issue: 'failed' });
    expect(JSON.stringify(failed)).not.toContain(token);
    const stale = invoke(event, owner, 'sync', 'en');
    config.accountId++;
    await expect(stale).rejects.toThrow('player changed');
    config.accountId--;
    expect(await invoke(event, owner, 'disconnect', 'pl')).toEqual({ linked: false, revocation: 'active' });
    expect(await history(event, owner, 'read')).toEqual({ enabled: true, readings: [] });
    await invoke(event, owner, 'connect', 'pl');
    const saved = await history(event, owner, 'read');
    expect(saved).toEqual({ enabled: true, readings: [{ at: expect.any(Number), credits: 990123457, battles: 0, net: 0 }] });
    api.mockResolvedValueOnce(Response.json({ status: 'ok', data: null }))
      .mockResolvedValueOnce(Response.json({ status: 'error', error: { message: 'INVALID_ACCESS_TOKEN', value: token } }));
    expect(await invoke(event, owner, 'disconnect', 'pl')).toEqual({ linked: false, revocation: 'confirmed' });
    expect(await history(event, owner, 'read')).toEqual(saved);
    expect(await history(event, owner, 'erase')).toEqual({ enabled: false, readings: [] });
    mkdirSync(join(dir, 'wg-session.bin'));
    expect(await invoke(event, owner, 'disconnect', 'pl')).toMatchObject({ issue: 'removal', revocation: 'unconfirmed' });
    rmSync(join(dir, 'wg-session.bin'), { recursive: true });
    native.save.mockResolvedValueOnce({ filePath: output });
    await expect(control(event, { action: 'export' })).resolves.toMatchObject({ export: 'saved' });
    await log.flush();
    const contents = readdirSync(dir).map(name => readFileSync(join(dir, name), 'utf8'));
    expect(contents.join('')).toContain('wg:account');
    expect(log.report()).toContain('Ostatni problem z kontem WG');
    expect(log.report()).toContain('wg-auth-request-failed error');
    expect(log.report()).toContain('wg-sync error');
    expect(log.report()).toContain('wg-link ok');
    const records = readFileSync(join(dir, 'diagnostics.jsonl'), 'utf8').trim().split('\n').slice(1).map(line => JSON.parse(line));
    expect(records.filter(r => r.code.startsWith('wg-revocation-') || r.code === 'wg-removal-failed')
      .map(r => [r.code, r.result, r.data])).toEqual([
      ['wg-revocation-active', 'error', {}],
      ['wg-revocation-confirmed', 'ok', {}],
      ['wg-removal-failed', 'error', {}],
      ['wg-revocation-unconfirmed', 'warn', {}],
    ]);
    for (const text of [log.report(), ...contents]) {
      expect(text).not.toMatch(/canary|access_token|redirect_uri|127\.0\.0\.1|780123456|990123457|890123458|openid|wg-session/);
    }
  } finally {
    changeWgPlayer();
    closeDb();
    await log.flush();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  }
});
