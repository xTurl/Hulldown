// Exercise a real packaged window, preload and SQLite in an isolated profile.
// Node 22.13+ provides WebSocket and node:sqlite without extra test dependencies.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

const [exe, root, version, mode] = process.argv.slice(2);
assert(exe && root && version && ['fresh', 'baseline', 'upgrade', 'restart'].includes(mode));
const home = resolve(root);
const profile = join(home, 'profile');
const folder = join(home, 'Replays with spaces');
const source = join(folder, 'test.wotreplay');
const previous = mode === 'upgrade' || mode === 'restart';
const config = { accountId: 101, region: 'EU', username: 'TestPlayer', autoRefresh: false, replaysDir: folder };
if (!previous) {
  mkdirSync(home);
  mkdirSync(profile);
  mkdirSync(folder);
  writeFileSync(join(profile, 'config.json'), JSON.stringify(config));
  const setup = { playerID: 101, playerName: config.username, playerVehicle: 'usa:M48A5',
    dateTime: '15.03.2025 15:10:00', gameplayID: 'ctf', serverName: 'EU1', mapDisplayName: 'Mines', battleType: 1 };
  const battle = { arenaUniqueID: '1234567890123456789', common: { winnerTeam: 1, duration: 300, bonusType: 1 },
    personal: { '1': { accountDBID: 101, team: 1, typeCompDescr: 1, health: 500, damageDealt: 2345,
      damageAssistedRadio: 150, damageAssistedTrack: 20, spotted: 1, kills: 2, shots: 9, directEnemyHits: 8,
      piercings: 7, droppedCapturePoints: 1, lifeTime: 300 } } };
  const uint = n => { const buf = Buffer.alloc(4); buf.writeUInt32LE(n); return buf; };
  const block = value => { const buf = Buffer.from(JSON.stringify(value)); return [uint(buf.length), buf]; };
  writeFileSync(source, Buffer.concat([uint(0x11343212), uint(2), ...block(setup), ...block([battle])]));
} else {
  assert(!existsSync(source) && existsSync(join(profile, 'cache.db')), 'Expected saved history without replay');
}

const child = spawn(resolve(exe), [
  '--user-data-dir=' + profile, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
  '--disable-gpu', '--no-first-run', '--disable-background-networking',
  ...(process.platform === 'linux' ? ['--ozone-platform=headless'] : []),
], { stdio: 'ignore' });
const exited = once(child, 'exit');
let connection;
const timeout = setTimeout(() => { child.kill(); throw new Error('Packaged desktop timed out'); }, 90000);
try {
  let target;
  for (let i = 0; i < 250 && !target; i++) {
    // Squirrel's root launcher can exit as soon as the versioned app starts.
    if (process.platform !== 'win32' || child.exitCode !== 0) {
      assert.equal(child.exitCode, null, 'Application exited before startup');
    }
    await delay(120);
    try {
      const port = Number.parseInt(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8'));
      const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      target = pages.find(p => p.type === 'page' && p.url.startsWith('file:'));
    } catch { /* Wait for Chromium to open the loopback socket. */ }
  }
  assert(target, 'Missing packaged renderer');
  connection = new WebSocket(target.webSocketDebuggerUrl);
  await once(connection, 'open');
  let id = 0;
  async function evaluate(expression) {
    connection.send(JSON.stringify({ id: ++id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    for (;;) {
      const [event] = await once(connection, 'message');
      const reply = JSON.parse(event.data);
      if (reply.id !== id) continue;
      assert(!reply.error && !reply.result.exceptionDetails, JSON.stringify(reply));
      return reply.result.result.value;
    }
  }
  for (let i = 0; i < 200; i++) {
    if (await evaluate('!!window.api && !!document.body?.innerText.trim()')) break;
    await delay(100);
  }
  assert(await evaluate('!!document.body?.innerText.trim()'), 'Blank renderer');
  assert.equal(await evaluate('window.api.getAppVersion()'), version);
  assert.equal(await evaluate('(async()=> (await window.api.getConfig()).accountId)()'), config.accountId);
  const scan = await evaluate('window.api.scanReplays()');
  assert.equal(scan.errors, 0);
  assert.equal(await evaluate('window.api.getBattlesCount()'), 1);
  if (mode !== 'baseline') {
    const review = await evaluate("window.api.getSessionReview({period:'library'})");
    assert.equal(review.rows[0].damage, 2345);
    assert.equal(review.rows[0].arenaId, '1234567890123456789');
  }
  console.log(mode, version, 'renderer, preload, profile, scan and history OK');
  const disconnected = once(connection, 'close');
  connection.send(JSON.stringify({ id: ++id, method: 'Browser.close' }));
  await disconnected;
  const [code] = await exited;
  assert.equal(code, 0);
} finally {
  clearTimeout(timeout);
  connection?.close();
  if (child.exitCode === null) child.kill();
}
const db = new DatabaseSync(join(profile, 'cache.db'), { readOnly: true });
assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
const schema = db.prepare('PRAGMA user_version').get().user_version;
assert(mode === 'baseline' ? schema === 3 : schema >= 8, 'Unexpected schema ' + schema);
assert.equal(db.prepare('SELECT damage FROM battles').get().damage, 2345);
db.close();
if (!previous) renameSync(source, source + '.saved');
console.log(mode, 'SQLite schema', schema, 'integrity and damage OK');
