import { creditHistory, recordBalance } from '../main/services/credit-history';
import { creditGoals } from '../main/services/credit-goals';
import { buildReplayBuffer } from './replay-fixture';
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getBattleDebrief, getLastScanTime } from '../main/services/cache';
import { closeDb, getDb } from '../main/services/db';
import { scanReplayDirectory } from '../main/services/replay-scan';
import { getSessionReview } from '../main/services/session-review';
import { readLocalCache, type LocalReport } from '../main/services/wot-cache';

let profile: string;
vi.mock('electron', () => ({ app: { getPath: () => profile, isPackaged: false } }));
vi.mock(import('../main/services/wot-cache'), async original => ({
  ...await original(), readLocalCache: vi.fn(() => ({ reports: [], dossiers: [] })),
}));
vi.mock('../main/services/wargaming', () => ({}));

beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(), 'hulldown upgrade '));
});
afterEach(() => {
  closeDb();
  rmSync(profile, { recursive: true, force: true });
});

const exactId = '1234567890123456789';
const roundedId = '1234567890123456800';
const playedAt = new Date(2025, 2, 15, 15, 10).getTime();

// Create the old file with node:sqlite, then let the real better-sqlite3
// binding migrate it and reopen the saved data after restart.
function oldProfile(version: 3 | 7, arenaId: string) {
  const db = new DatabaseSync(join(profile, 'cache.db'));
  try {
    db.exec(`
      PRAGMA user_version = ${version};
      CREATE TABLE scan_state (account_id INTEGER PRIMARY KEY, last_scan_at INTEGER NOT NULL);
      INSERT INTO scan_state VALUES (101, 1900000000000);
      CREATE TABLE battle_debriefs (account_id INTEGER, arena_id TEXT, json TEXT, created_at INTEGER,
        PRIMARY KEY(account_id, arena_id));
      CREATE TABLE battles (
        id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER, arena_id TEXT, played_at INTEGER,
        tank_key TEXT, tank_name TEXT, map_name TEXT, battle_type TEXT, result TEXT, damage INTEGER,
        assist INTEGER, kills INTEGER, shots INTEGER, hits INTEGER, pens INTEGER, spotted INTEGER,
        xp INTEGER, credits INTEGER, survived INTEGER, duration INTEGER, dropped_capture INTEGER,
        damage_received INTEGER, damage_blocked INTEGER, repair_cost INTEGER, net_credits INTEGER,
        mark_of_mastery INTEGER, marks_on_gun INTEGER, life_time INTEGER, achievements TEXT,
        abandoned INTEGER DEFAULT 0, stats_estimated INTEGER DEFAULT 0,
        ${version === 7 ? 'tank_id INTEGER DEFAULT 71, bonus_type INTEGER DEFAULT 27, source TEXT, region TEXT, updated_at INTEGER,' : ''}
        UNIQUE(account_id, arena_id));
    `);
    db.prepare(`INSERT INTO battles (id, account_id, arena_id, played_at, tank_key, map_name, battle_type, result, damage)
      VALUES (41, 101, ?, ?, 'usa:M48A5', 'Mines', 'Grand Battle', 'win', 1200)`).run(arenaId, playedAt);
    db.prepare('INSERT INTO battle_debriefs VALUES (101, ?, ?, 123)').run(arenaId, '{"summary":"Archived"}');
    db.prepare('INSERT INTO battle_debriefs VALUES (202, ?, ?, 456)').run(arenaId, '{"summary":"Other"}');
  } finally { db.close(); }
}

function frontlineFile({ serverName = 'EU1', partial = false } = {}) {
  const setup = { playerID: 101, playerName: 'Player', serverName, playerVehicle: 'usa:M48A5',
    dateTime: '15.03.2025 15:10:00', gameplayID: 'ctf', mapDisplayName: 'Mines', battleType: 27 };
  const stats = { accountDBID: 101, team: 1, health: 0, damageDealt: 1200, damageAssistedRadio: 150,
    damageAssistedTrack: 20, spotted: 1, kills: 2, shots: 9, directEnemyHits: 8, piercings: 7,
    droppedCapturePoints: 1, typeCompDescr: 71, lifeTime: 300 };
  const result = { arenaUniqueID: exactId, common: { winnerTeam: 1, duration: 700, bonusType: 27 },
    personal: { 71: stats, 72: { ...stats, typeCompDescr: 72, damageDealt: 3000 }, avatar: { damageDealt: 4200 } } };
  // WoT writes this uint64 without quotes.
  const raw = JSON.stringify([result]).replace('"' + exactId + '"', exactId);
  return buildReplayBuffer(setup, partial ? undefined : Buffer.from(raw), 0x11343212);
}

it.each([3, 7] as const)('repairs a schema %i Frontline result once and retains linked reports after restart', async version => {
  const arenaId = version === 3 ? roundedId : exactId;
  oldProfile(version, arenaId);
  const config = { replaysDir: profile, accountId: 101, username: 'Player', region: 'EU', autoRefresh: false };
  const source = join(profile, '20250315_1510_usa-M48A5_mines.wotreplay');
  writeFileSync(source, frontlineFile());
  expect(getLastScanTime(101)).toBe(0);
  expect(getDb().pragma('user_version', { simple: true })).toBe(14);
  expect(await scanReplayDirectory(config)).toMatchObject({ added: 0, backfilled: 1, errors: 0 });
  expect(await scanReplayDirectory(config, true)).toMatchObject({ added: 0, backfilled: 0, errors: 0 });
  const lastScan = getLastScanTime(101);
  expect(lastScan).toBeGreaterThan(0);
  closeDb();
  unlinkSync(source);

  expect(getLastScanTime(101)).toBe(lastScan);
  expect(await scanReplayDirectory(config)).toMatchObject({ added: 0, backfilled: 0, errors: 0 });
  const library = getSessionReview(101, { period: 'library' }, new Date(), 'EU');
  expect(library.rows).toMatchObject([{ id: 41, arenaId, damage: 4200, assist: 340, kills: 4,
    vehicleCount: 2, battleType: 'Frontline', source: 'replay' }]);
  expect(library.rows[0].tankId).toBeUndefined();
  expect(getSessionReview(101, { period: 'all' }).total).toBe(0);
  expect(getBattleDebrief(101, library.rows[0].arenaId)?.summary).toBe('Archived');
  expect(getBattleDebrief(202, arenaId)?.summary).toBe('Other');
  expect(getDb().prepare('PRAGMA integrity_check').get()).toMatchObject({ integrity_check: 'ok' });
});

it('upgrades a version 8 profile without rewriting battles or resetting the scan cursor', () => {
  oldProfile(7, exactId);
  const legacy = new DatabaseSync(join(profile, 'cache.db'));
  legacy.exec(`ALTER TABLE battles ADD COLUMN vehicle_count INTEGER NOT NULL DEFAULT 1;
    PRAGMA user_version = 8;`);
  legacy.close();
  for (let run = 0; run < 2; run++) {
    expect(getLastScanTime(101)).toBe(1900000000000);
    expect(getDb().pragma('user_version', { simple: true })).toBe(14);
    expect(getDb().prepare('SELECT id, arena_id, damage, local_details FROM battles').get())
      .toEqual({ id: 41, arena_id: exactId, damage: 1200, local_details: null });
    expect(getBattleDebrief(101, exactId)?.summary).toBe('Archived');
    closeDb();
  }
});

it('recovers a partial from temp.wotreplay only in the matching region and keeps the original row', async () => {
  const config = { replaysDir: profile, accountId: 101, username: 'Player', region: 'EU', autoRefresh: false };
  const temp = join(profile, 'temp.wotreplay');
  writeFileSync(join(profile, 'partial.wotreplay'), frontlineFile({ partial: true }));
  writeFileSync(temp, frontlineFile({ serverName: 'NA1' }));
  expect(await scanReplayDirectory(config)).toMatchObject({ added: 1, pending: 1, backfilled: 0 });
  const library = () => getSessionReview(101, { period: 'library' }).rows;
  const [pending] = library();
  expect(pending.result).toBe('incomplete');
  writeFileSync(temp, frontlineFile());
  expect(await scanReplayDirectory(config)).toMatchObject({ added: 0, backfilled: 1 });
  expect(await scanReplayDirectory(config, true)).toMatchObject({ added: 0, backfilled: 0 });
  expect(library()).toMatchObject([{ id: pending.id, arenaId: exactId, result: 'win', damage: 4200, vehicleCount: 2 }]);
});

it('matches a late garage report and a temporary Frontline result in the same scan', async () => {
  const config = { replaysDir: profile, accountId: 101, username: 'Player', region: 'EU', autoRefresh: false };
  const library = () => getSessionReview(101, { period: 'library' }, new Date(), 'EU').rows;
  writeFileSync(join(profile, '20250315_1510_usa-M48A5_mines.wotreplay'), buildReplayBuffer({
    playerID: 101, playerName: 'Player', serverName: 'EU1', playerVehicle: 'usa:M48A5',
    dateTime: '15.03.2025 15:10:00', gameplayID: 'ctf', mapDisplayName: 'Mines',
    battleType: 1, vehicles: { 10: {}, 20: {} },
  }));
  writeFileSync(join(profile, 'frontline.wotreplay'), frontlineFile({ partial: true }));
  expect(await scanReplayDirectory(config)).toMatchObject({ added: 2, pending: 2, backfilled: 0 });
  const ids = new Map(library().map(b => [b.bonusType, b.id]));
  const garage: LocalReport = {
    accountId: 101, vehicleIds: ['10', '20'], start: playedAt,
    stats: {
      arenaId: '321', tankId: 71, result: 'win', damage: 1700, assist: 10, kills: 1, shots: 4, hits: 4,
      pens: 4, spotted: 0, xp: 500, credits: 5000, survived: true, duration: 300, droppedCapture: 0,
      damageReceived: 0, damageBlocked: 0, repairCost: 0, netCredits: 4500, markOfMastery: 0,
      marksOnGun: 0, lifeTime: 300, achievements: [],
    },
  };
  vi.mocked(readLocalCache).mockReturnValueOnce({ dossiers: [], reports: [garage] });
  writeFileSync(join(profile, 'temp.wotreplay'), frontlineFile());
  expect(await scanReplayDirectory(config)).toMatchObject({ added: 0, backfilled: 2 });
  expect(await scanReplayDirectory(config, true)).toMatchObject({ added: 0, backfilled: 0 });
  const itemised = { ...garage, stats: { ...garage.stats, ammoCost: 400, consumableCost: 100 } };
  vi.mocked(readLocalCache).mockReturnValueOnce({ dossiers: [], reports: [itemised, itemised] });
  expect(await scanReplayDirectory(config, true)).toMatchObject({ added: 0, backfilled: 0 });
  vi.mocked(readLocalCache).mockReturnValueOnce({ dossiers: [], reports: [itemised] });
  expect(await scanReplayDirectory(config, true)).toMatchObject({ added: 0, backfilled: 1 });
  expect(library().sort((a, b) => a.bonusType! - b.bonusType!)).toMatchObject([
    { id: ids.get(1), arenaId: '321', source: 'report', damage: 1700, ammoCost: 400, consumableCost: 100 },
    { id: ids.get(27), arenaId: exactId, source: 'replay', damage: 4200 },
  ]);
});

it('runs a queued full scan after a failed poll and shares it between callers', async () => {
  const config = { replaysDir: profile, accountId: 101, username: 'Player', region: 'EU', autoRefresh: false };
  const file = join(profile, 'battle.wotreplay');
  writeFileSync(file, frontlineFile());
  const poll = scanReplayDirectory({ ...config, replaysDir: file });
  const retry = scanReplayDirectory(config, true);
  expect(scanReplayDirectory(config)).toBe(retry);
  expect(scanReplayDirectory(config, true)).toBe(retry);
  await expect(poll).rejects.toThrow(/folder/i);
  await expect(retry).resolves.toMatchObject({ added: 1, errors: 0 });
  await expect(scanReplayDirectory(config)).resolves.toMatchObject({ added: 0, errors: 0 });
});

it('upgrades a version 12 profile and retains the balance and Monitor goal after restart', () => {
  const owner = { accountId: 101, region: 'EU' };
  getDb().exec('DROP TABLE credit_balances; DROP TABLE credit_goals; PRAGMA user_version = 12');
  closeDb();
  const saved = creditGoals(owner, { type: 'add', name: 'IS-7', target: 6100000, balance: 4100000, monitor: true });
  closeDb();
  expect(creditGoals(owner, { type: 'status' })).toEqual(saved);
  expect(getDb().pragma('user_version', { simple: true })).toBe(14);
});

it('adds opt-in history to schema 13, preserves goals and keeps only consented readings across restarts', () => {
  const player = { accountId: 101, region: 'EU' };
  const saved = creditGoals(player, { type: 'add', name: 'IS-7', target: 6100000, balance: 4100000, monitor: true });
  getDb().exec('DROP TABLE credit_tracking; DROP TABLE credit_readings; PRAGMA user_version = 13');
  closeDb();
  const at = Date.now();
  expect(creditHistory(player, 'read')).toEqual({ enabled: false, readings: [] });
  creditHistory(player, 'enable', at);
  recordBalance(player, { syncedAt: at, credits: 0 });
  closeDb();
  expect(creditHistory(player, 'read').readings).toEqual([{ at, credits: 0, battles: 0, net: 0 }]);
  creditHistory(player, 'erase');
  closeDb();
  expect(creditHistory(player, 'read').enabled).toBe(false);
  expect(creditGoals(player, { type: 'status' })).toEqual(saved);
});
