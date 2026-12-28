// Run from the repository root with Node 22. Uses Electron's existing native
// better-sqlite3 build and a fresh fixture database. No real app profile.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const require = createRequire(import.meta.url);
if (!process.versions.electron) {
  const dir = mkdtempSync(join(tmpdir(), 'hulldown-coach-fixture-'));
  try {
    const stub = join(dir, 'electron.cjs');
    const outfile = join(dir, 'review.cjs');
    writeFileSync(stub, 'exports.app = { isPackaged: false, getPath: () => __dirname };');
    buildSync({
      stdin: {
        contents: `
          export { getSessionReview, getSessions } from './src/main/services/session-review';
          export { getDb, closeDb } from './src/main/services/db';
          export { saveWgDataCache } from './src/main/services/cache';
          export { restoreVehicleLookups } from './src/main/services/wg-data';
        `,
        resolveDir: process.cwd(),
      },
      bundle: true, platform: 'node', external: ['better-sqlite3'], alias: { electron: stub }, outfile,
    });
    const child = spawnSync(require('electron'), [fileURLToPath(import.meta.url), outfile], {
      stdio: 'inherit',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: join(process.cwd(), 'node_modules') },
    });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else {
  globalThis.fetch = () => { throw new Error('Review must work offline'); };
  const { getSessionReview, getSessions, getDb, closeDb, saveWgDataCache, restoreVehicleLookups } = require(process.argv[2]);
  const db = getDb();
  const now = new Date(2026, 11, 12, 21);
  const statement = db.prepare(`INSERT INTO battles
    (account_id, arena_id, played_at, tank_id, tank_key, tank_name, map_name, battle_type, result, damage, assist,
     kills, shots, hits, pens, spotted, xp, credits, survived, duration, life_time, bonus_type, source)
    VALUES (1, ?, ?, ?, ?, ?, ?, 'Standard', ?, ?, ?, 1, 12, 9, 7, 2, 450, 18000, 0, 490, ?, 1, 'replay')`);
  function add(i) {
    const key = i === -1 ? 1 : (i < 20 ? i % 5 : i % 100) + 1;
    const start = i === -1 ? now.getTime() : now.getTime() - ((i % 20 + 1) * 8 + Math.floor(i / 20) * 1440) * 60000;
    statement.run(String(i), start, key, 'key' + key, 'Tank ' + key, 'Map ' + i % 31, i % 3 ? 'win' : 'loss',
      2000 - i % 520, Math.abs(i) % 600, i % 4 ? 400 : 85);
  }
  db.transaction(() => { for (let i = 0; i < 50_000; i++) add(i); })();
  saveWgDataCache(1, [], Object.fromEntries(Array.from({ length: 100 }, (_, j) => [
    j + 1, { name: 'Tank ' + (j + 1), tank_id: j + 1, type: 'mediumTank', tier: 10, tag: 'key' + (j + 1) },
  ])));
  restoreVehicleLookups(1);

  function measure(period, refresh = false) {
    const times = [], heap = [], cpu = [];
    let review;
    const runs = period === 'all' ? 5 : 31;
    for (let i = 0; i < runs; i++) {
      if (refresh) {
        db.exec('SAVEPOINT next');
        add(-1);
      }
      const memory = process.memoryUsage().heapUsed;
      const usage = process.cpuUsage();
      const start = performance.now();
      review = getSessionReview(1, { period, limit: 10 }, now, 'EU');
      times.push(performance.now() - start);
      const elapsed = process.cpuUsage(usage);
      cpu.push((elapsed.user + elapsed.system) / 1000);
      heap.push((process.memoryUsage().heapUsed - memory) / 1024);
      if (refresh) db.exec('ROLLBACK TO next; RELEASE next');
    }
    const percentile = (values, p = .5) => Number(values.sort((a, b) => a - b)[Math.floor(runs * p)].toFixed(2));
    return {
      period: refresh ? 'refresh' : period, runs, games: review.total, firstMs: Number(times[0].toFixed(2)),
      medianMs: percentile(times), p95Ms: percentile(times, .95), cpuMs: percentile(cpu), heapKiB: percentile(heap),
      jsonBytes: Buffer.byteLength(JSON.stringify(review)),
    };
  }
  console.log(`Electron ${process.versions.electron}, Node ${process.version}, ${process.platform} ${process.arch}`);
  console.table([measure('last'), measure('last', true), measure(7), measure(30), measure('all')]);

  // Trends reads many sessions at once. Check totals against the fixture,
  // including pending battles with no vehicle ID and no matching counters.
  function history(sample, missing) {
    return [30, 100].map(limit => {
      const times = [];
      for (let run = 0; run < 5; run++) {
        const start = performance.now();
        const rows = getSessions(1, limit, now.getTime(), 'EU');
        times.push(performance.now() - start);
        assert.equal(rows.length, limit);
        for (const [day, row] of rows.entries()) {
          const games = Array.from({ length: 20 }, (_, i) => day * 20 + i).slice(missing);
          assert.equal(row.total, 20);
          assert.equal(row.battles, games.length);
          assert.equal(row.reports, games.length);
          assert.equal(row.wins, games.filter(i => i % 3).length);
          assert.equal(row.totalDamage, games.reduce((sum, i) => sum + 2000 - i % 520, 0));
          assert.equal(row.totalAssist, games.reduce((sum, i) => sum + i % 600, 0));
        }
      }
      return { sample, limit, medianMs: Number(times.sort((a, b) => a - b)[2].toFixed(2)) };
    });
  }
  db.exec(`UPDATE battles SET tank_id = (id - 1) % 100 + 1,
    tank_key = 'key' || ((id - 1) % 100 + 1), tank_name = 'Tank ' || ((id - 1) % 100 + 1) WHERE id <= 20`);
  const complete = history('Full reports', 0);
  db.exec(`UPDATE battles SET result = 'incomplete', tank_id = NULL, source = NULL, damage = 0,
    assist = 0, duration = 0, life_time = 0 WHERE id <= 2000 AND id % 20 = 1`);
  const distributed = history('100 gaps, 500 games per tank', 1);
  db.exec(`UPDATE battles SET tank_id = CASE WHEN result != 'incomplete' THEN 1 END,
    tank_key = 'key1', tank_name = 'Tank 1' WHERE id % 10 = 1`);
  console.table([...complete, ...distributed, ...history('100 gaps, 5000 games on one tank', 1)]);
  closeDb();
}
