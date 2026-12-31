// Bundled only by the Windows test script. No provider or browser traffic leaves the machine.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { app, safeStorage } from 'electron';
import { wgAccount, closeWgSession } from '../../src/main/services/wg-account';
import { startDiagnostics, trace } from '../../src/main/services/diagnostics';
import { recordWgResult } from '../../src/main/services/wg-diagnostics';

const phase = app.commandLine.getSwitchValue('wg-phase');
const dir = app.getPath('userData');
const file = join(dir, 'wg-session.bin');
const token = 'qa-only-fake-grant-191735';
const player = { region: 'EU', accountId: 715003311 };
const ok = data => Response.json({ status: 'ok', data });
let logout = false;
let requests = 0;
const localFetch = globalThis.fetch;
let browserReturn;

// Fail closed. Only the exact loopback callback may use the real transport.
globalThis.fetch = async (url, init) => {
  requests++;
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  const body = init.body;
  assert.equal(body.get('application_id'), 'synthetic-only');
  const origin = 'https://api.worldoftanks.eu/wot/';
  if (url === origin + 'auth/login/') {
    const callback = body.get('redirect_uri');
    assert.match(callback, /^http:\/\/127\.0\.0\.1:\d+\/wg\/[a-f0-9]{64}$/);
    const target = 'https://api.worldoftanks.eu/id/complete/?' +
      new URLSearchParams({ application_id: 'synthetic-only', redirect_uri: callback });
    const location = 'https://eu.wargaming.net/id/openid/?' + new URLSearchParams({ 'openid.return_to': target });
    globalThis.simulateWgBrowser = async address => {
      assert.equal(address, location);
      const query = new URLSearchParams({ status: 'ok', access_token: token,
        account_id: String(player.accountId), expires_at: String(Math.floor(Date.now()/1000) + 3600) });
      browserReturn = localFetch(callback + '?' + query, { redirect: 'manual' });
      await browserReturn;
    };
    return ok({ location });
  }
  assert.equal(body.get('access_token'), token);
  if (url === origin + 'auth/logout/') {
    logout = true;
    return ok(null);
  }
  assert.equal(url, origin + 'account/info/');
  assert.equal(body.get('account_id'), String(player.accountId));
  if (logout) {
    assert.equal(body.get('fields'), 'account_id,private.credits');
    return Response.json({ status: 'error', error: { message: 'INVALID_ACCESS_TOKEN' } });
  }
  return ok({ [player.accountId]: { account_id: player.accountId, private: {
    credits: 990123457, garage: [], boosters: [],
  } } });
};

async function test() {
  assert.equal(process.platform, 'win32');
  assert.match(basename(dir), /^Hulldown-WG-Test-[0-9a-f]{32}$/);
  assert.equal(await safeStorage.isAsyncEncryptionAvailable(), true);
  const journal = startDiagnostics(dir, '1.0.0', 'test');
  const run = command => trace('wg:account', async () => {
    const result = await wgAccount(player, command, 'en');
    recordWgResult(command, result);
    return result;
  });
  const clean = () => assert.equal(readdirSync(dir).some(f => f.startsWith('wg-session.bin')), false);
  if (phase === 'save') {
    clean();
    const result = await run('connectSaved');
    assert.equal(result.temporary, false);
    assert.equal(result.snapshot?.credits, 990123457);
    assert.equal((await browserReturn).status, 303);
    await closeWgSession();
    assert.equal(logout, false);
    const bytes = readFileSync(file);
    assert(bytes.length > 0 && !bytes.includes(token) && !bytes.includes(Buffer.from(token, 'utf16le')));
    assert(!bytes.includes('EU:' + player.accountId));
  } else if (phase === 'restore') {
    const result = await run('restore');
    assert.equal(result.temporary, false);
    assert.equal(result.snapshot?.credits, 990123457);
    assert.equal(requests, 1);
    const disconnected = await run('disconnect');
    assert.equal(disconnected.linked, false);
    assert.equal(disconnected.issue, undefined);
    assert.equal(disconnected.snapshot, undefined);
    assert.equal(disconnected.revocation, 'confirmed');
    assert.equal(requests, 3);
    clean();
  } else if (phase === 'signed-out') {
    clean();
    assert.equal((await run('restore')).linked, false);
    assert.equal(requests, 0);
    writeFileSync(file, 'invalid synthetic session', { flag: 'wx' });
    assert.equal((await run('restore')).issue, 'storage');
    await run('disconnect');
    clean();
    const expired = await safeStorage.encryptStringAsync(JSON.stringify({ owner: 'EU:' + player.accountId, token, expires: 1 }));
    writeFileSync(file, expired, { flag: 'wx' });
    assert.equal((await run('restore')).issue, 'expired');
    assert.equal(requests, 0);
    clean();
    assert.equal((await run('connect')).temporary, true);
    assert.equal((await browserReturn).status, 303);
    await closeWgSession();
    assert(logout);
    clean();
  } else throw new Error('Unknown phase');
  await journal.flush();
  for (const data of [journal.report(), readFileSync(join(dir, 'diagnostics.jsonl'), 'utf8')]) {
    assert(!data.includes(token));
    assert.doesNotMatch(data, /access_token|redirect_uri|127\.0\.0\.1|715003311|990123457|synthetic-only/);
  }
  writeFileSync(join(dir, phase + '.passed'), 'ok', { flag: 'wx' });
}

app.whenReady().then(test).then(() => app.exit(0), error => {
  // Do not print exception messages, assertion values or raw requests.
  console.error('WG native check failed', phase, error?.name, error?.stack?.match(/wg-native\.cjs:\d+:\d+/)?.[0]);
  app.exit(1);
});
