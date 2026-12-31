import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { request, Server } from 'node:http';
import { wgRequest } from '../main/services/wg-wallet';
import { tmpdir } from 'node:os';
import { wgAccount, changeWgPlayer, closeWgSession, checkWgExpiry } from '../main/services/wg-account';
import { loginLocation, waitForLogin } from '../main/services/wg-login';
import { wgAccountArgs } from '../main/ipc/validators';

const mocks = vi.hoisted(() => ({
  open: vi.fn(), store: vi.fn(), backend: vi.fn(), decrypt: vi.fn(), encrypt: vi.fn(), path: vi.fn(),
}));
vi.mock('electron', () => ({
  app: { getPath: mocks.path }, shell: { openExternal: mocks.open },
  safeStorage: {
    isAsyncEncryptionAvailable: mocks.store, getSelectedStorageBackend: mocks.backend,
    encryptStringAsync: mocks.encrypt, decryptStringAsync: mocks.decrypt,
  },
}));
vi.mock('../main/services/wg-mode', () => ({ configuredKey: 'test-app' }));
const player = { region: 'EU', accountId: 7 };
const run = (command: Parameters<typeof wgAccount>[1]) => wgAccount(player, command, 'pl');
const token = 'example-private-token';
const expires = Math.floor(Date.now() / 1000) + 3600;
const success = '?status=ok&access_token=' + token + '&account_id=7&expires_at=' + expires;
function location(redirect: string, realm = 'eu', suffix = 'eu') {
  const target = 'https://api.worldoftanks.' + suffix + '/id/complete/?' + new URLSearchParams({
    application_id: 'test-app', redirect_uri: redirect,
  });
  return 'https://' + realm + '.wargaming.net/id/openid/?' + new URLSearchParams({ 'openid.return_to': target });
}
const profile = {
  credits: 0, bonds: 150, gold: 13, free_xp: 7, is_premium: true, premium_expires_at: expires, garage: [10, 11, 10],
  boosters: { 15: { count: 3, state: 'ACTIVE', expiration_time: expires } }, unrelated: 'secret',
};
const ok = (data: unknown) => Response.json({ status: 'ok', data });
const refused = (message = 'INVALID_ACCESS_TOKEN', status = 200) =>
  Response.json({ status: 'error', error: { message } }, { status });
const api = vi.fn();
const browser = globalThis.fetch;
let dir: string, file: string, callback: string;
beforeEach(() => {
  vi.resetAllMocks();
  dir = mkdtempSync(join(tmpdir(), 'wg-account-'));
  file = join(dir, 'wg-session.bin');
  mocks.path.mockReturnValue(dir);
  mocks.store.mockResolvedValue(true);
  mocks.backend.mockReturnValue('gnome_libsecret');
  mocks.encrypt.mockResolvedValue(Buffer.from('protected'));
  mocks.decrypt.mockResolvedValue({ result: JSON.stringify({ owner: 'EU:7', token, expires: expires * 1000 }) });
  mocks.open.mockImplementation(async () => { await browser(callback + success); });
  api.mockImplementation(async (url: string, init: RequestInit) => {
    if (url.endsWith('auth/login/')) {
      callback = (init.body as URLSearchParams).get('redirect_uri')!;
      return ok({ location: location(callback) });
    }
    if (url.endsWith('auth/logout/')) return ok(null);
    if (url.endsWith('account/info/')) return ok({ 7: { account_id: 7, private: profile } });
    if (url.endsWith('vehicles/')) return ok({ 10: { name: 'Tank' } });
    if (url.endsWith('boosters/')) return ok({ 15: { name: 'Bonus', description: '+50%', resource: 'credits' } });
    throw new Error('Unrecognized request');
  });
  vi.stubGlobal('fetch', api);
});
afterEach(() => {
  vi.useRealTimers();
  changeWgPlayer();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

it('does nothing by default and rejects unexpected IPC values and untrusted redirects', async () => {
  expect(await run('restore')).toMatchObject({ linked: false });
  await run('sync');
  expect(api).not.toHaveBeenCalled();
  expect(mocks.store).not.toHaveBeenCalled();
  expect(mocks.open).not.toHaveBeenCalled();
  for (const args of [['EU:7', 'connect', 'pl', token], ['EU:7', 'connect', 'ru'], ['EU:7', 'setToken', 'en']])
    expect(wgAccountArgs.safeParse(args).success).toBe(false);
  const valid = location('loopback');
  for (const url of [null, 'http://eu.wargaming.net/id/openid/', valid.replace('.net', '.net.fake'),
    valid.replace('eu.', 'na.'), valid.replace('openid', 'other'), valid.replace('https:', 'http:'),
    valid.replace('eu.', 'user@eu.'), valid + '#fragment', valid + '&access_token=test', valid + '&openid.return_to=other',
    valid.replace('test-app', 'other'), location('other'), location('loopback', 'eu', 'com')])
    expect(() => loginLocation(url, 'EU', 'loopback', 'test-app')).toThrow();
  for (const [region, tld] of [['eu', 'eu'], ['na', 'com'], ['asia', 'asia']]) {
    const url = location('loopback', region, tld);
    expect(loginLocation(url, region.toUpperCase(), 'loopback', 'test-app')).toBe(url);
  }
});

it('accepts one loopback return and limits private data to the verified owner', async () => {
  const result = await run('connectSaved');
  expect(mocks.open).toHaveBeenCalledWith(location(callback));
  expect(callback).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/wg\/[a-f0-9]{64}$/);
  expect(result).toMatchObject({ linked: true, temporary: false, snapshot: {
    credits: 0, gold: 13, bonds: 150, freeXp: 7, isPremium: true, premiumUntil: expires * 1000,
    garage: [{ id: 10, name: 'Tank' }, { id: 11, name: null }],
    reserves: [{ id: 15, label: '+50%', credits: true, count: 3, expires: expires * 1000, state: 'ACTIVE' }],
  } });
  expect(JSON.stringify(result)).not.toMatch(/secret|token|test-app/);
  expect(readFileSync(file, 'utf8')).toBe('protected');
  expect(api.mock.calls[0][1].body.get('expires_at')).toBe('604800');
  if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
  api.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(refused());
  expect(await run('disconnect')).toEqual({ linked: false, revocation: 'confirmed' });
  expect(existsSync(file)).toBe(false);
  expect(api.mock.calls.at(-2)?.[0]).toContain('/auth/logout/');
  expect(api.mock.calls.at(-1)?.[0]).toContain('/account/info/');
  for (const [url, init] of api.mock.calls) {
    expect(url).toMatch(/^https:\/\/api\.worldoftanks\.eu\/wot\/[a-z]+\/[a-z]+\/$/);
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(init.body.has('access_token')).toBe(/account\/info|auth\/logout/.test(url));
  }
});

it('requests only the private fields disclosed before sign-in, including on refresh', async () => {
  await run('connect');
  await run('sync');
  const reads = api.mock.calls.filter(([url]) => url.endsWith('/account/info/'));
  expect(reads).toHaveLength(2);
  for (const [, init] of reads) {
    const body: URLSearchParams = init.body;
    expect([...body.keys()].sort()).toEqual(['access_token', 'account_id', 'application_id', 'extra', 'fields']);
    expect(body.get('extra')?.split(',').sort()).toEqual(['private.boosters', 'private.garage']);
    expect(body.get('fields')?.split(',').sort()).toEqual([
      'account_id', 'private.bonds', 'private.boosters.count', 'private.boosters.expiration_time',
      'private.boosters.state', 'private.credits', 'private.free_xp', 'private.garage', 'private.gold',
      'private.is_premium', 'private.premium_expires_at',
    ]);
  }
});

it('rejects a wrong account before attempting a profile read', async () => {
  mocks.open.mockImplementationOnce(async () => { await browser(callback + success.replace('account_id=7', 'account_id=9')); });
  expect(await run('connect')).toMatchObject({ linked: false, issue: 'wrongPlayer' });
  expect(api.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/wot/auth/login/', '/wot/auth/logout/']);
  expect(existsSync(file)).toBe(false);
});

it('ignores a different callback path, removes the token from the page and supports cancellation', async () => {
  let html = '';
  const session = await waitForLogin('EU', new AbortController().signal, 'en', async redirect => {
    expect((await browser(redirect + 'x' + success)).status).toBe(404);
    html = await (await browser(redirect + success)).text();
  });
  expect(session.token).toBe(token);
  await vi.waitFor(() => expect(html).toContain('Return to Hulldown'));
  expect(html).not.toContain(token);
  mocks.open.mockResolvedValueOnce(undefined);
  const signingIn = run('connect');
  await vi.waitFor(() => expect(mocks.open).toHaveBeenCalled());
  await run('cancel');
  expect(await signingIn).toMatchObject({ linked: false });
  expect(existsSync(file)).toBe(false);
});

it('keeps only an in-memory token without secure storage and preserves the last reading on network failure', async () => {
  mocks.store.mockResolvedValueOnce(false);
  const first = await run('connectSaved');
  expect(first).toMatchObject({ temporary: true, linked: true });
  expect(mocks.encrypt).not.toHaveBeenCalled();
  expect(existsSync(file)).toBe(false);
  api.mockRejectedValueOnce(new Error(token));
  expect(await run('sync')).toEqual({ ...first, issue: 'failed' });
  api.mockResolvedValueOnce(Response.json({ status: 'error', error: { message: 'INVALID_ACCESS_TOKEN' } }));
  expect(await run('sync')).toMatchObject({ linked: false, issue: 'expired' });
});

it('restores a protected session and drops a late response after switching players', async () => {
  writeFileSync(file, 'protected', { mode: 0o600 });
  expect(await run('restore')).toMatchObject({ linked: true });
  expect(mocks.open).not.toHaveBeenCalled();
  const late = Promise.withResolvers<Response>();
  api.mockReturnValueOnce(late.promise);
  const old = run('sync');
  changeWgPlayer();
  late.resolve(ok({ 7: { account_id: 7, private: profile } }));
  expect(await old).toMatchObject({ linked: false });
  expect(existsSync(file)).toBe(false);
  expect(await wgAccount({ ...player, region: 'NA' }, 'restore', 'en')).toEqual({ linked: false });
});

it('does not send credentials restored for a different region or an expired session', async () => {
  writeFileSync(file, 'protected', { mode: 0o600 });
  expect(await wgAccount({ ...player, region: 'ASIA' }, 'restore', 'en')).toMatchObject({ linked: false });
  writeFileSync(file, 'protected', { mode: 0o600 });
  mocks.decrypt.mockResolvedValueOnce({ result: JSON.stringify({ owner: 'EU:7', token, expires: 1 }) });
  expect(await run('restore')).toMatchObject({ linked: false, issue: 'expired' });
  expect(api).not.toHaveBeenCalled();
  expect(existsSync(file)).toBe(false);
});

it('distinguishes missing inventories from empty ones and rejects invalid credits', async () => {
  await run('connect');
  const reply = (data: unknown) => api.mockResolvedValueOnce(ok({ 7: { account_id: 7, private: data } }));
  reply({ credits: 100 });
  expect(await run('sync')).toMatchObject({ snapshot: { garage: null, reserves: null, credits: 100 } });
  reply({ credits: 120, is_premium: true, premium_expires_at: 0 });
  expect(await run('sync')).toMatchObject({ snapshot: { isPremium: true, premiumUntil: null } });
  reply({ credits: 130, is_premium: false, premium_expires_at: -1 });
  expect(await run('sync')).toMatchObject({ snapshot: { isPremium: false, premiumUntil: null } });
  reply({ credits: 200, garage: [], boosters: [] });
  expect(await run('sync')).toMatchObject({ snapshot: { garage: [], reserves: [], credits: 200 } });
  reply({ credits: -1 });
  expect(await run('sync')).toMatchObject({ issue: 'failed', snapshot: { credits: 200 } });
});

it('does not save a token with the Linux plaintext fallback', async () => {
  if (process.platform !== 'linux') return;
  mocks.backend.mockReturnValueOnce('basic_text');
  expect(await run('connectSaved')).toMatchObject({ linked: true, temporary: true });
  expect(mocks.encrypt).not.toHaveBeenCalled();
  expect(existsSync(file)).toBe(false);
});

it.each(['connect', 'connectSaved'] as const)('clears %s before logout returns and ignores a late wallet response', async command => {
  expect(await run(command)).toMatchObject({ linked: true, snapshot: { credits: 0 } });
  expect(readdirSync(dir)).toEqual(command === 'connect' ? [] : ['wg-session.bin']);
  const refresh = Promise.withResolvers<Response>();
  const logout = Promise.withResolvers<Response>();
  api.mockClear().mockReturnValueOnce(refresh.promise).mockReturnValueOnce(logout.promise);
  const reading = run('sync');
  const leaving = run('disconnect');
  expect(api.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/wot/account/info/', '/wot/auth/logout/']);
  expect(api.mock.calls[0][1].signal.aborted).toBe(true);
  expect(readdirSync(dir)).toEqual([]);
  expect(await run('sync')).toEqual({ linked: false });
  refresh.resolve(ok({ 7: { account_id: 7, private: profile } }));
  expect(await reading).toEqual({ linked: false });
  logout.resolve(ok(null));
  expect(await leaving).toEqual({ linked: false, revocation: 'active' });
  expect(await run('restore')).toEqual({ linked: false });
  expect(await run('sync')).toEqual({ linked: false });
  expect(api).toHaveBeenCalledTimes(3);
  expect(readdirSync(dir)).toEqual([]);
});

it.each([
  ['explicit refusal', () => refused(), 'confirmed'],
  ['explicit expiry on HTTP 401', () => refused('ACCESS_TOKEN_EXPIRED', 401), 'confirmed'],
  ['invalid token on HTTP 400', () => refused('INVALID_ACCESS_TOKEN', 400), 'confirmed'],
  ['bare HTTP 401', () => new Response(null, { status: 401 }), 'unconfirmed'],
  ['server failure', () => refused('INVALID_ACCESS_TOKEN', 503), 'unconfirmed'],
  ['unknown API error', () => refused('AUTH_EXPIRED'), 'unconfirmed'],
  ['unexpected envelope', () => Response.json({ error: { message: 'INVALID_ACCESS_TOKEN' } }), 'unconfirmed'],
  ['non-JSON reply', () => new Response('unavailable'), 'unconfirmed'],
  ['missing private data', () => ok({ 7: { account_id: 7, private: null } }), 'unconfirmed'],
  ['wrong account', () => ok({ 7: { account_id: 8, private: profile } }), 'unconfirmed'],
  ['private access including zero balance', () => ok({ 7: { account_id: 7, private: profile } }), 'active'],
  ['network failure', () => { throw new Error(token); }, 'unconfirmed'],
] as const)('checks the disconnected token once and keeps only the outcome for %s', async (_label, reply, expected) => {
  await run('connectSaved');
  api.mockClear().mockResolvedValueOnce(ok(null)).mockImplementationOnce(reply);
  expect(await run('disconnect')).toEqual({ linked: false, revocation: expected });
  expect(api.mock.calls.map(([url]) => url)).toEqual([
    'https://api.worldoftanks.eu/wot/auth/logout/', 'https://api.worldoftanks.eu/wot/account/info/',
  ]);
  const [, probe] = api.mock.calls[1];
  expect(probe).toMatchObject({ method: 'POST', redirect: 'error', cache: 'no-store' });
  expect(Object.fromEntries(probe.body)).toEqual({
    application_id: 'test-app', account_id: '7', access_token: token, fields: 'account_id,private.credits',
  });
  expect(api.mock.calls[0][1].body.get('access_token')).toBe(token);
  expect(readdirSync(dir)).toEqual([]);
  expect(await run('restore')).toEqual({ linked: false });
  expect(await run('sync')).toEqual({ linked: false });
  expect(api).toHaveBeenCalledTimes(2);
});

it('accepts a token-specific refusal at logout without probing a known invalid session', async () => {
  await run('connect');
  api.mockClear().mockResolvedValueOnce(refused());
  expect(await run('disconnect')).toEqual({ linked: false, revocation: 'confirmed' });
  expect(api).toHaveBeenCalledTimes(1);
  expect(api.mock.calls[0][0]).toContain('/auth/logout/');
});

it('reports failed local deletion independently of confirmed token invalidation', async () => {
  const { mkdirSync } = await import('node:fs');
  await run('connect');
  mkdirSync(file);
  try {
    api.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(refused());
    expect(await run('disconnect')).toEqual({ linked: false, issue: 'removal', revocation: 'confirmed' });
    expect(await run('sync')).toEqual({ linked: false });
  } finally { rmSync(file, { recursive: true }); }
});

it('removes the local session even if Wargaming cannot be reached for logout', async () => {
  await run('connectSaved');
  api.mockRejectedValueOnce(new Error('offline'));
  expect(await run('disconnect')).toEqual({ linked: false, revocation: 'unconfirmed' });
  expect(existsSync(file)).toBe(false);
  expect(await run('restore')).toEqual({ linked: false });
});

it('requests a short session by default and revokes it on quit without touching the keyring', async () => {
  expect(await run('connect')).toMatchObject({ temporary: true, expiresAt: expires * 1000 });
  expect(api.mock.calls[0][1].body.get('expires_at')).toBe('86400');
  expect(mocks.store).not.toHaveBeenCalled();
  await closeWgSession();
  expect(api.mock.calls.at(-1)?.[0]).toContain('/auth/logout/');
  expect((await run('sync')).linked).toBe(false);
  expect(existsSync(file)).toBe(false);
});

it('keeps an opted-in encrypted grant across normal shutdown', async () => {
  await run('connectSaved');
  await closeWgSession();
  expect(api.mock.calls.at(-1)?.[0]).not.toContain('/auth/logout/');
  expect(await run('restore')).toMatchObject({ linked: true, temporary: false });
});

it.each(['', '<html>Access denied</html>'])('clears local data on an ambiguous HTTP 401 without claiming expiry (%s)', async body => {
  await run('connectSaved');
  api.mockResolvedValueOnce(new Response(body, { status: 401 }));
  expect(await run('sync')).toEqual({ linked: false, issue: 'unauthorized' });
  expect(existsSync(file)).toBe(false);
});

it('refuses private data for an unexpected owner and clears the old snapshot', async () => {
  await run('connectSaved');
  api.mockResolvedValueOnce(ok({ 7: { account_id: 8, private: profile } }));
  expect(await run('sync')).toEqual({ linked: false, issue: 'wrongPlayer' });
  expect(existsSync(file)).toBe(false);
});

it('stops showing data on expiry, even without a new scan', async () => {
  await run('connectSaved');
  const clock = vi.spyOn(Date, 'now').mockReturnValue(expires * 1000);
  try {
    expect(checkWgExpiry()).toEqual({ linked: false, issue: 'expired' });
    expect((await run('sync')).linked).toBe(false);
    expect(existsSync(file)).toBe(false);
  } finally { clock.mockRestore(); }
});

it('checks expiry after a delayed response', async () => {
  await run('connectSaved');
  const pending = Promise.withResolvers<Response>();
  api.mockReturnValueOnce(pending.promise);
  const old = run('sync');
  const clock = vi.spyOn(Date, 'now').mockReturnValue(expires * 1000);
  try {
    pending.resolve(ok({ 7: { account_id: 7, private: profile } }));
    expect(await old).toEqual({ linked: false, issue: 'expired' });
    expect(existsSync(file)).toBe(false);
  } finally { clock.mockRestore(); }
});

it('never commits a cancelled asynchronous keyring write', async () => {
  const delayed = Promise.withResolvers<Buffer>();
  mocks.encrypt.mockReturnValueOnce(delayed.promise);
  const old = run('connectSaved');
  await vi.waitFor(() => expect(mocks.encrypt).toHaveBeenCalled());
  await run('cancel');
  delayed.resolve(Buffer.from('ciphertext'));
  expect(await old).toEqual({ linked: false });
  expect(existsSync(file)).toBe(false);
  expect(api.mock.calls.at(-1)?.[0]).toContain('/auth/logout/');
});

it('handles keyring and storage failures without leaking exceptions or overwriting credentials', async () => {
  mocks.encrypt.mockRejectedValueOnce(new Error(token));
  expect(await run('connectSaved')).toMatchObject({ linked: true, temporary: true });
  expect(existsSync(file)).toBe(false);
  await run('disconnect');
  writeFileSync(file, 'ciphertext', { mode: 0o600 });
  mocks.store.mockResolvedValueOnce(false);
  expect(await run('restore')).toEqual({ linked: false, issue: 'storage' });
  mocks.decrypt.mockResolvedValueOnce({ result: token });
  expect(await run('restore')).toEqual({ linked: false, issue: 'storage' });
  expect(await run('connect')).toEqual({ linked: false, issue: 'storage' });
  expect(readFileSync(file, 'utf8')).toBe('ciphertext');
});

it('returns a storage warning if a saved credential cannot be removed', async () => {
  const { mkdirSync } = await import('node:fs');
  mkdirSync(file);
  expect(await run('restore')).toEqual({ linked: false, issue: 'storage' });
  expect(await run('disconnect')).toEqual({ linked: false, issue: 'removal', revocation: 'unconfirmed' });
  expect(api).not.toHaveBeenCalled();
  rmSync(file, { recursive: true });
});

it('restricts authentication and refresh to supported WG regions', async () => {
  expect(await wgAccount({ ...player, region: 'invalid' }, 'connect', 'pl')).toEqual({ linked: false, issue: 'unavailable' });
  expect(api).not.toHaveBeenCalled();
});

it('reports a launch failure without exposing the URL, token or response', async () => {
  mocks.open.mockRejectedValueOnce(new Error(token));
  expect(await run('connect')).toEqual({ linked: false, issue: 'blocked' });
  api.mockResolvedValueOnce(ok({ location: 'https://unexpected.invalid/' + token }));
  expect(await run('connect')).toEqual({ linked: false, issue: 'blocked' });
  expect(mocks.open).toHaveBeenCalledTimes(1);
});

it('keeps the active grant on temporary failures and rejects an empty private profile', async () => {
  await run('connect');
  api.mockResolvedValueOnce(Response.json({ status: 'error', error: { message: token } }));
  expect(await run('sync')).toMatchObject({ linked: true, issue: 'failed' });
  api.mockResolvedValueOnce(ok({ 7: { account_id: 7, private: null } }));
  expect(await run('sync')).toEqual({ linked: false, issue: 'expired' });
});

it('handles failed public catalogues with anonymous IDs and never sends them credentials', async () => {
  await run('connect');
  api.mockResolvedValueOnce(ok({ 7: { account_id: 7, private: profile } }))
    .mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
  const r = await wgAccount(player, 'sync', 'en');
  expect(r.snapshot?.garage?.[0].name).toBeNull();
  expect(r.snapshot?.reserves?.[0].label).toBeNull();
  for (const [, init] of api.mock.calls.slice(-2)) expect(init.body.has('access_token')).toBe(false);
});

it('drops overlapping sign-ins and rejects cancellation before opening the browser', async () => {
  const controller = new AbortController();
  controller.abort();
  const launch = vi.fn();
  await expect(waitForLogin('EU', controller.signal, 'pl', launch)).rejects.toMatchObject({ reason: 'blocked' });
  expect(launch).not.toHaveBeenCalled();
  mocks.open.mockResolvedValueOnce(undefined);
  const first = run('connect');
  await vi.waitFor(() => expect(mocks.open).toHaveBeenCalled());
  expect((await run('connect')).linked).toBe(false);
  expect(mocks.open).toHaveBeenCalledTimes(1);
  await run('cancel');
  expect((await first).linked).toBe(false);
});

it('limits authorization to three minutes', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const launched = Promise.withResolvers<void>();
  const login = waitForLogin('EU', new AbortController().signal, 'en', async () => launched.resolve());
  await launched.promise;
  const rejected = expect(login).rejects.toMatchObject({ reason: 'timeout' });
  await vi.advanceTimersByTimeAsync(180000);
  await rejected;
});

it.each([
  success + '&account_id=9', success + '&status=error', success + '&access_token=second',
  success.replace('account_id=7', 'account_id=0'), success.replace(token, ''),
  success.replace(String(expires), 'NaN'), '?status=error', '?status=ok',
])('rejects invalid grant fields without echoing them', async query => {
  const returned = Promise.withResolvers<Response>();
  const login = waitForLogin('EU', new AbortController().signal, 'en', async redirect => {
    returned.resolve(await browser(redirect + query, { redirect: 'manual' }));
  });
  await expect(login).rejects.toMatchObject({ reason: 'blocked' });
  const response = await returned.promise;
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe('/complete');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
  expect(JSON.stringify([...response.headers])).not.toContain(token);
  expect(await response.text()).toBe('');
});

it('accepts a single GET for the exact path and serves a static landing page without scripts', async () => {
  const done = Promise.withResolvers<void>();
  const statuses: number[] = [];
  let page = '';
  const session = await waitForLogin('EU', new AbortController().signal, 'en', async redirect => {
    const url = redirect + success;
    statuses.push((await browser(url, { method: 'POST' })).status);
    for (const headers of [{ Host: 'wrong.invalid' }, { 'Content-Length': '1' }]) {
      const status = await new Promise<number>((resolve, reject) => {
        const req = request(url, { headers }, response => {
          response.resume();
          resolve(response.statusCode!);
        });
        req.on('error', reject);
        req.end(headers.Host ? undefined : 'x');
      });
      statuses.push(status);
    }
    statuses.push((await browser(url, { redirect: 'manual' })).status);
    statuses.push((await browser(url, { redirect: 'manual' })).status);
    page = await (await browser(new URL('/complete', url))).text();
    done.resolve();
  });
  await done.promise;
  expect(session.owner).toBe('EU:7');
  expect(statuses).toEqual([404, 404, 404, 303, 404]);
  expect(page).not.toMatch(/script|access_token|example-private-token/);
});

it('stays memory-only and removes partial writes when atomic session replacement fails', async () => {
  const { mkdirSync, readdirSync } = await import('node:fs');
  mocks.encrypt.mockImplementationOnce(async () => {
    mkdirSync(file);
    return Buffer.from('protected');
  });
  try {
    expect(await run('connectSaved')).toMatchObject({ linked: true, temporary: true });
    expect(readdirSync(dir)).toEqual(['wg-session.bin']);
  } finally { rmSync(file, { recursive: true, force: true }); }
});

it('treats a bare logout 401 as inconclusive and bounds restored lifetimes', async () => {
  await run('connect');
  api.mockResolvedValueOnce(new Response(null, { status: 401 }));
  expect(await run('disconnect')).toEqual({ linked: false, revocation: 'unconfirmed' });
  writeFileSync(file, 'protected', { mode: 0o600 });
  mocks.decrypt.mockResolvedValueOnce({ result: JSON.stringify({ owner: 'EU:7', token, expires: Date.now() + 30 * 86400000 }) });
  expect(await run('restore')).toEqual({ linked: false, issue: 'blocked' });
  expect(existsSync(file)).toBe(false);
});

it('does not send a previous grant to a new region', async () => {
  await run('connectSaved');
  const previous = api.mock.calls.length;
  expect(await wgAccount({ ...player, region: 'NA' }, 'restore', 'en')).toEqual({ linked: false });
  expect(api.mock.calls.slice(previous).map(([url]) => url)).toEqual(['https://api.worldoftanks.eu/wot/auth/logout/']);
  expect(existsSync(file)).toBe(false);
});

it('stops restoring when disconnect races a keyring prompt', async () => {
  writeFileSync(file, 'ciphertext', { mode: 0o600 });
  const locked = Promise.withResolvers<boolean>();
  mocks.store.mockReturnValueOnce(locked.promise);
  const old = run('restore');
  await run('disconnect');
  locked.resolve(true);
  expect(await old).toEqual({ linked: false });
  expect(mocks.decrypt).not.toHaveBeenCalled();
  expect(api).not.toHaveBeenCalled();
});

it('refuses to switch players when the prior grant cannot be removed', async () => {
  const { mkdirSync } = await import('node:fs');
  mkdirSync(file);
  try {
    expect(await run('connect')).toEqual({ linked: false, issue: 'storage' });
    expect(() => changeWgPlayer()).toThrow(/^Session removal failed$/);
  } finally { rmSync(file, { recursive: true }); }
});

it('handles expiry during a failing refresh', async () => {
  await run('connectSaved');
  const delayed = Promise.withResolvers<Response>();
  api.mockReturnValueOnce(delayed.promise);
  const refreshing = run('sync');
  const clock = vi.spyOn(Date, 'now').mockReturnValue(expires * 1000);
  try {
    delayed.reject(new Error('offline'));
    expect(await refreshing).toEqual({ linked: false, issue: 'expired' });
    expect(existsSync(file)).toBe(false);
  } finally { clock.mockRestore(); }
});

it('restricts the transport and rejects malformed catalogue labels', async () => {
  await expect(wgRequest('unsupported', 'auth/logout', {})).rejects.toMatchObject({ reason: 'blocked' });
  expect(api).not.toHaveBeenCalled();
  writeFileSync(file, 'protected', { mode: 0o600 });
  mocks.decrypt.mockResolvedValueOnce({ result: JSON.stringify({ owner: 'NA:7', token, expires: expires * 1000 }) });
  api.mockResolvedValueOnce(ok({ 7: { account_id: 7, private: profile } }))
    .mockResolvedValueOnce(ok({ 10: { name: null } })).mockResolvedValueOnce(ok({}));
  const r = await wgAccount({ ...player, region: 'NA' }, 'restore', 'en');
  expect(r.snapshot?.garage?.[0].name).toBeNull();
  expect(r.snapshot?.reserves?.[0].label).toBeNull();
});

it('contains server and malformed-client errors without logging raw request contents', async () => {
  const launch = vi.fn();
  const destroy = vi.fn();
  const listen = vi.spyOn(Server.prototype, 'listen').mockImplementationOnce(function(this: Server) {
    this.emit('clientError', new Error(token), { destroy });
    this.emit('error', new Error(token));
    this.emit('error', new Error('late'));
    return this;
  });
  try {
    await expect(waitForLogin('EU', new AbortController().signal, 'en', launch)).rejects.toThrow(/^blocked$/);
    expect(launch).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledWith();
  } finally { listen.mockRestore(); }
});

it('never launches after cancellation during bind', async () => {
  const c = new AbortController();
  const launch = vi.fn();
  const listen = vi.spyOn(Server.prototype, 'listen').mockImplementationOnce(function(this: Server, ...args: unknown[]) {
    c.abort();
    (args.at(-1) as () => void)();
    return this;
  });
  try {
    await expect(waitForLogin('EU', c.signal, 'pl', launch)).rejects.toThrow(/^blocked$/);
    expect(launch).not.toHaveBeenCalled();
  } finally { listen.mockRestore(); }
});

it('retires the landing page even if the browser does not follow the redirect', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const close = vi.spyOn(Server.prototype, 'closeAllConnections');
  try {
    const returned = Promise.withResolvers<Response>();
    const login = waitForLogin('EU', new AbortController().signal, 'pl', async redirect => {
      returned.resolve(await browser(redirect + success, { redirect: 'manual' }));
    });
    await login;
    expect((await returned.promise).status).toBe(303);
    await vi.advanceTimersByTimeAsync(5000);
    expect(close).toHaveBeenCalled();
  } finally { close.mockRestore(); }
});
