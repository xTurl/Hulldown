// Exercise a real packaged window, preload and SQLite in an isolated profile.
// Node 22.13+ provides WebSocket and node:sqlite without extra test dependencies.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { checkDiagnostics } from './smoke-diagnostics.mjs';
import { checkGarage, checkSessionScan, checkViews } from './smoke-views.mjs';
import { arena, report } from '../src/__tests__/wot-fixture.ts';

const [exe, root, version, mode] = process.argv.slice(2);
assert(exe && root && version && ['fresh', 'baseline', 'upgrade', 'restart'].includes(mode));
const home = resolve(root);
const profile = join(home, 'profile');
const folder = join(home, 'steamapps', 'Replays with spaces');
const roaming = process.platform === 'win32' ? join(home, 'Roaming')
  : join(home, 'steamapps', 'compatdata', '1407200', 'pfx', 'drive_c', 'users', 'steamuser', 'AppData', 'Roaming');
// Never write synthetic reports to a real game profile.
if (process.platform === 'win32') process.env.APPDATA = roaming;
const source = join(folder, 'test.wotreplay');
const previous = mode === 'upgrade' || mode === 'restart';
const exerciseUI = process.argv.includes('--check-views');
const fromBaseline = process.argv.includes('--from-baseline');
const config = { accountId: 101, region: 'EU', username: 'TestPlayer', autoRefresh: false, replaysDir: folder };
function writeReplay(file, late = false, partial = false, header = {}) {
  const setup = { playerID: 101, playerName: config.username, playerVehicle: 'usa:M48A5',
    dateTime: late ? '15.03.2025 15:20:00' : '15.03.2025 15:10:00', gameplayID: 'ctf',
    serverName: 'EU1', mapDisplayName: late ? 'Lakeville' : 'Mines', battleType: 1, ...header };
  const battle = { arenaUniqueID: late ? '1234567890123456790' : '1234567890123456789', common: { winnerTeam: 1, duration: 300, bonusType: 1 },
    personal: { '1': { accountDBID: 101, team: 1, typeCompDescr: 1, health: 500, damageDealt: 2345,
      damageAssistedRadio: 150, damageAssistedTrack: 20, spotted: 1, kills: 2, shots: 9, directEnemyHits: 8,
      piercings: 7, droppedCapturePoints: 1, lifeTime: 300 } } };
  const roster = {};
  if (exerciseUI) {
    const player = battle.personal['1'];
    Object.assign(player, {
      originalCredits: 20000, appliedPremiumCreditsFactor100: 150, subtotalCredits: 30000,
      credits: 40000, autoRepairCost: 2000, autoLoadCost: [3000, 0], autoEquipCost: [500, 0, 0],
      maxHealth: 1500, damageReceived: 1000, damageReceivedFromInvisibles: 900, markOfMastery: 4,
      details: {
        '(16, 0)': { damageDealt: 1400, damageReceived: 0, directHits: 4, piercings: 4, directHitsReceived: 0 },
        '(17, 0)': { damageDealt: 945, damageReceived: 1000, directHits: 4, piercings: 3, directHitsReceived: 3 },
      },
    });
    battle.vehicles = {};
    for (let id = 1; id <= 30; id++) {
      const team = id <= 15 ? 1 : 2;
      const destroyed = id === 16 || id === 17;
      battle.vehicles[id] = [{ team, accountDBID: 100 + id, typeCompDescr: id, killerID: destroyed ? 1 : 0,
        health: destroyed ? 0 : 500, lifeTime: destroyed ? id * 10 : 300 }];
      roster[id] = { team, vehicleType: 'usa:A1_Demo_' + id,
        deathInfo: destroyed ? { victimID: id, killerID: 1 } : null,
        events: destroyed ? { deathOrder: id - 15 } : {} };
    }
  }
  const uint = n => { const buf = Buffer.alloc(4); buf.writeUInt32LE(n); return buf; };
  const block = value => { const buf = Buffer.from(JSON.stringify(value)); return [uint(buf.length), buf]; };
  writeFileSync(file, Buffer.concat([uint(0x11343212), uint(partial ? 1 : 2),
    ...block(setup), ...(partial ? [] : block([battle, roster]))]));
}
if (!previous) {
  mkdirSync(home);
  mkdirSync(profile);
  mkdirSync(folder, { recursive: true });
  mkdirSync(join(folder,'empty'));
  if (!exerciseUI) writeFileSync(join(profile, 'config.json'), JSON.stringify(config));
  writeReplay(source);
} else {
  assert(!existsSync(source) && existsSync(join(profile, 'cache.db')), 'Expected saved history without replay');
}

const launchArgs = [
  '--user-data-dir=' + profile,
  '--disable-gpu', '--no-first-run', '--disable-background-networking',
  ...(process.platform === 'linux' ? ['--ozone-platform=headless'] : []),
];
const child = spawn(resolve(exe), [...launchArgs, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'], { stdio: 'ignore' });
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
  async function command(method, params) {
    connection.send(JSON.stringify({ id: ++id, method, params }));
    for (;;) {
      const [event] = await once(connection, 'message');
      const reply = JSON.parse(event.data);
      if (reply.id !== id) continue;
      assert(!reply.error && !reply.result.exceptionDetails, JSON.stringify(reply));
      return reply.result;
    }
  }
  async function evaluate(expression) {
    const reply = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    return reply.result.value;
  }
  // Headless Electron can start with a 1×1 surface. Exercise the smallest supported view.
  if (mode === 'restart') {
    await command('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
  }
  for (let i = 0; i < 200; i++) {
    if (await evaluate('!!window.api && !!document.body?.innerText.trim()')) break;
    await delay(100);
  }
  assert(await evaluate('!!document.body?.innerText.trim()'), 'Blank renderer');
  assert.equal(await evaluate('window.api.getAppVersion()'), version);
  if (mode === 'baseline') await evaluate('window.api.markVersionSeen()');
  if (exerciseUI) {
    // Let the UI perform the initial scan. An explicit IPC scan here could mask a broken setup.
    const checked = await evaluate(`(${checkViews})(${JSON.stringify(folder)}, ${JSON.stringify(mode)}, ${fromBaseline})`);
    console.log(mode, 'UI OK', checked);
    assert.equal(await evaluate('window.api.getWhatsNew().then(info => info.show)'), false);
    if (mode !== 'restart') {
      const second = spawn(resolve(exe), launchArgs, { stdio: 'ignore' });
      assert.equal((await once(second, 'exit'))[0], 0);
      let received = false;
      for (let i = 0; i < 50 && !received; i++) {
        await delay(100);
        received = await evaluate("window.api.diagnostics({action:'preview'}).then(r => r.report.includes('second-instance'))");
      }
      assert(received, 'Primary window did not receive a second launch');
    }
  }
  const saved = await evaluate('window.api.getConfig()');
  for (const key of ['accountId', 'region', 'username', 'replaysDir']) assert.equal(saved[key], config[key]);
  if (fromBaseline) assert.equal(saved.autoRefresh, false);
  const scan = await evaluate('window.api.scanReplays()');
  assert.equal(scan.errors, 0);
  assert.equal(await evaluate('window.api.getBattlesCount()'), 1);
  if (mode !== 'baseline') {
    const review = await evaluate("window.api.getSessionReview({period:'library'})");
    assert.equal(review.rows[0].damage, 2345);
    assert.equal(review.rows[0].arenaId, '1234567890123456789');
  }
  if (mode !== 'baseline') await checkDiagnostics(evaluate, mode);
  console.log(mode, version, 'renderer, preload, profile, scan and history OK');
  if (mode === 'restart') {
    const late = join(folder, 'Łódź 2.wotreplay');
    let rowId;
    for (const partial of [true, false]) {
      writeReplay(late, true, partial);
      await evaluate(`(${checkSessionScan})(${partial}, ${fromBaseline})`);
      const sample = await evaluate("window.api.getSessionReview({period:'last'})");
      assert.equal(await evaluate('window.api.getBattlesCount()'), 2);
      assert.equal(sample.total, fromBaseline ? 1 : 2);
      assert.equal(sample.reports.battles, sample.total - Number(partial));
      if (partial) rowId = sample.rows[0].id;
      else assert.equal(sample.rows[0].id, rowId, 'The same row must gain the full result');
    }
    console.log(mode, 'pending → full replay → working Coach OK');
    if (exerciseUI) {
      const start = new Date(2025, 2, 15, 15, 30).getTime();
      writeReplay(join(folder, 'garage.wotreplay'), false, true, {
        dateTime: '15.03.2025 15:30:00', playerVehicle: 'test:T7', mapDisplayName: 'Steppes',
        vehicles: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [100 + i, {}])),
      });
      await evaluate(`(${checkGarage})(false)`);
      const review = () => evaluate("window.api.getSessionReview({period:'library'})");
      const pending = (await review()).rows[0];
      assert.equal(pending.result, 'incomplete');
      const dir = join(roaming, 'Wargaming.net', 'WorldOfTanks', 'battle_results');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, arena + '.dat'), report(undefined, start / 1000 + 25, config.accountId));
      await evaluate(`(${checkGarage})(true)`);
      const after = await review();
      assert.equal(after.total, 3);
      const [row] = after.rows;
      assert.deepEqual([row.id, row.arenaId, row.playedAt, row.mapName, row.tankKey, row.damage, row.result, row.source],
        [pending.id, String(arena), start, 'Steppes', 'test:T7', 1200, 'win', 'report']);
      const txt = await evaluate("window.api.diagnostics({action:'preview'}).then(r => r.report)");
      for (const code of ['saved-setup', 'saved-garage', 'modal=coach-help', 'modal=coach\n', 'scan-applied', 'session-view'])
        assert(txt.includes(code), 'Missing diagnostic code ' + code);
      console.log(mode, 'synthetic garage → same row, live dialog, Coach and diagnostics OK');
    }
  }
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
assert(mode === 'baseline' ? schema === 3 : schema >= 14, 'Unexpected schema ' + schema);
assert.equal(db.prepare('SELECT damage FROM battles').get().damage, 2345);
db.close();
if (!previous) renameSync(source, source + '.saved');
console.log(mode, 'SQLite schema', schema, 'integrity and damage OK');
