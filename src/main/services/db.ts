import { diag } from './diagnostics';
import Database from 'better-sqlite3';
import { app } from 'electron';
import fs from 'fs';
import path from 'path';

function sqliteOptions(): Database.Options | undefined {
  if (!app.isPackaged) return undefined;
  const nativeBinding = path.join(
    process.resourcesPath,
    'node_modules/better-sqlite3/build/Release/better_sqlite3.node',
  );
  if (!fs.existsSync(nativeBinding)) {
    diag('data','sqlite-binding','error');
    throw new Error(`SQLite native module missing: ${nativeBinding}`);
  }
  return { nativeBinding };
}

let db: Database.Database | undefined;

const PROGRESS_SNAPSHOT_MIGRATIONS = [
  'wnx INTEGER NOT NULL DEFAULT 0',
  'account_id INTEGER NOT NULL DEFAULT 0',
  'raw_wins INTEGER NOT NULL DEFAULT 0',
  'raw_damage INTEGER NOT NULL DEFAULT 0',
  'raw_frags INTEGER NOT NULL DEFAULT 0',
  'raw_survived INTEGER NOT NULL DEFAULT 0',
  'raw_xp INTEGER NOT NULL DEFAULT 0',
  'raw_spotted INTEGER NOT NULL DEFAULT 0',
  'raw_dropped_cp INTEGER NOT NULL DEFAULT 0',
];

const BATTLES_MIGRATIONS = [
  'dropped_capture INTEGER NOT NULL DEFAULT 0',
  'damage_received INTEGER NOT NULL DEFAULT 0',
  'damage_blocked INTEGER NOT NULL DEFAULT 0',
  'repair_cost INTEGER NOT NULL DEFAULT 0',
  'net_credits INTEGER NOT NULL DEFAULT 0',
  'mark_of_mastery INTEGER NOT NULL DEFAULT 0',
  'marks_on_gun INTEGER NOT NULL DEFAULT 0',
  'life_time INTEGER NOT NULL DEFAULT 0',
  "achievements TEXT NOT NULL DEFAULT '[]'",
];

const BATTLES_MIGRATIONS_V3 = [
  'abandoned INTEGER NOT NULL DEFAULT 0',
  'stats_estimated INTEGER NOT NULL DEFAULT 0',
];

export function closeDb(): void {
  if (db) {
    db.close();
    db = undefined;
  }
}

export function getDb(): Database.Database {
  if (db) return db;
  let stage = 'sqlite-open';
  const start = Date.now();
  diag('data', stage, 'start');
  try {
    const dbPath = path.join(app.getPath('userData'), 'cache.db');
    db = new Database(dbPath, sqliteOptions());
    diag('data',stage,'ok',{durationMs:Date.now()-start});
    stage = 'sqlite-schema';
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL');
    db.exec(`
      CREATE TABLE IF NOT EXISTS tank_details (
        tank_id INTEGER PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS player_info (
        id INTEGER PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS progress_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        taken_at INTEGER NOT NULL,
        battles INTEGER NOT NULL,
        wn8 INTEGER NOT NULL,
        wnx INTEGER NOT NULL DEFAULT 0,
        win_rate REAL NOT NULL
      );
      CREATE TABLE IF NOT EXISTS battles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        arena_id TEXT NOT NULL,
        played_at INTEGER NOT NULL,
        tank_key TEXT NOT NULL,
        tank_name TEXT NOT NULL DEFAULT '',
        map_name TEXT NOT NULL,
        battle_type TEXT NOT NULL,
        result TEXT NOT NULL,
        damage INTEGER NOT NULL DEFAULT 0,
        assist INTEGER NOT NULL DEFAULT 0,
        kills INTEGER NOT NULL DEFAULT 0,
        shots INTEGER NOT NULL DEFAULT 0,
        hits INTEGER NOT NULL DEFAULT 0,
        pens INTEGER NOT NULL DEFAULT 0,
        spotted INTEGER NOT NULL DEFAULT 0,
        xp INTEGER NOT NULL DEFAULT 0,
        credits INTEGER NOT NULL DEFAULT 0,
        survived INTEGER NOT NULL DEFAULT 0,
        duration INTEGER NOT NULL DEFAULT 0,
        dropped_capture INTEGER NOT NULL DEFAULT 0,
        damage_received INTEGER NOT NULL DEFAULT 0,
        damage_blocked INTEGER NOT NULL DEFAULT 0,
        repair_cost INTEGER NOT NULL DEFAULT 0,
        net_credits INTEGER NOT NULL DEFAULT 0,
        mark_of_mastery INTEGER NOT NULL DEFAULT 0,
        marks_on_gun INTEGER NOT NULL DEFAULT 0,
        life_time INTEGER NOT NULL DEFAULT 0,
        achievements TEXT NOT NULL DEFAULT '[]',
        UNIQUE(account_id, arena_id)
      );
      CREATE TABLE IF NOT EXISTS scan_state (
        account_id INTEGER PRIMARY KEY,
        last_scan_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS dossier_snapshots (
        account_id INTEGER NOT NULL,
        tank_id INTEGER NOT NULL,
        captured_at INTEGER NOT NULL,
        counters TEXT NOT NULL,
        PRIMARY KEY(account_id, tank_id, captured_at)
      );
      CREATE TABLE IF NOT EXISTS expected_values (
        id INTEGER PRIMARY KEY,
        updated_at INTEGER NOT NULL,
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS wg_data_cache (
        account_id INTEGER PRIMARY KEY,
        tank_stats TEXT NOT NULL,
        encyclopedia TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS battle_debriefs (
        account_id INTEGER NOT NULL,
        arena_id TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (account_id, arena_id)
      );
      CREATE TABLE IF NOT EXISTS weekly_reports (
        account_id INTEGER NOT NULL,
        iso_week TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (account_id, iso_week)
      );
      CREATE TABLE IF NOT EXISTS tank_stat_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        tank_id INTEGER NOT NULL,
        captured_at INTEGER NOT NULL,
        battles INTEGER NOT NULL,
        wins INTEGER NOT NULL,
        losses INTEGER NOT NULL,
        draws INTEGER NOT NULL,
        survived_battles INTEGER NOT NULL,
        damage_dealt INTEGER NOT NULL,
        frags INTEGER NOT NULL,
        spotted INTEGER NOT NULL,
        dropped_capture_points INTEGER NOT NULL,
        xp INTEGER NOT NULL,
        assisted_damage INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_battle_debriefs_account ON battle_debriefs(account_id);
      CREATE INDEX IF NOT EXISTS idx_battles_account_played   ON battles(account_id, played_at DESC);
      CREATE INDEX IF NOT EXISTS idx_battles_account_tank     ON battles(account_id, tank_key);
      CREATE INDEX IF NOT EXISTS idx_battles_account_map      ON battles(account_id, map_name);
      CREATE INDEX IF NOT EXISTS idx_battles_account_arena_id ON battles(account_id, arena_id);
      CREATE INDEX IF NOT EXISTS idx_tank_snapshots_lookup    ON tank_stat_snapshots(account_id, tank_id, captured_at DESC);
    `);
    stage = 'sqlite-migration';
    runMigrations(db);
    // Expire old private readings even when the owner remains disconnected.
    db.prepare(`DELETE FROM credit_readings WHERE at < unixepoch('now','localtime','start of day','-29 days','utc') * 1000`).run();
    diag('data','sqlite-ready','ok',{schema:db.pragma('user_version', {simple:true}) as number, durationMs:Date.now()-start});
    return db;
  } catch (error) {
    diag('data',stage,'error');
    closeDb();
    throw error;
  }
}

/**
 * Numbered schema migrations, applied in order and tracked with
 * PRAGMA user_version. Each entry runs at most once per database;
 * bump the array with a new function to change the schema.
 *
 * Migrations 1–2 predate user_version tracking and therefore stay
 * idempotent (existing installs enter at version 0 regardless of
 * which legacy migrations already ran).
 */
const MIGRATIONS: Array<(db: Database.Database) => void> = [
  // v1 — add columns introduced after the initial release
  (db) => {
    addMissingColumns(db, 'progress_snapshots', PROGRESS_SNAPSHOT_MIGRATIONS);
    addMissingColumns(db, 'battles', BATTLES_MIGRATIONS);
  },
  // v2 — battle_debriefs composite (account_id, arena_id) primary key
  (db) => {
    migrateBattleDebriefsPk(db);
  },
  // v3 — abandoned/stats_estimated flags on battles, so previously-incomplete
  // battles resolved via WG API stat diffing can still be flagged "left early"
  // in the UI while showing real (estimated) numbers instead of blanks.
  (db) => {
    addMissingColumns(db, 'battles', BATTLES_MIGRATIONS_V3);
    db.exec("UPDATE battles SET abandoned = 1 WHERE result = 'incomplete' AND abandoned = 0");
  },
  // v4 — populate vehicle IDs and game modes from surviving files on the next scan.
  (db) => {
    addMissingColumns(db, 'battles', ['tank_id INTEGER', 'bonus_type INTEGER', 'source TEXT']);
    db.exec('UPDATE scan_state SET last_scan_at = 0');
  },
  // v5 — keep each player's saved advice when another player opens the same tank.
  (db) => {
    db.transaction(() => {
      const cols = db.prepare('PRAGMA table_info(tank_details)').all() as { name: string }[];
      if (!cols.some(c => c.name === 'account_id')) {
        db.exec(`
          CREATE TABLE tank_details_by_player (
            account_id INTEGER NOT NULL,
            region TEXT NOT NULL,
            tank_id INTEGER NOT NULL,
            data TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (account_id, region, tank_id)
          );
          INSERT INTO tank_details_by_player (account_id, region, tank_id, data, updated_at)
            SELECT COALESCE(CASE WHEN json_valid(data) THEN json_extract(data, '$.accountId') END, 0),
                   COALESCE(CASE WHEN json_valid(data) THEN json_extract(data, '$.region') END, ''),
                   tank_id, data, updated_at FROM tank_details;
          DROP TABLE tank_details;
          ALTER TABLE tank_details_by_player RENAME TO tank_details;
        `);
      }
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_random_reports_key ON battles(account_id, tank_key, played_at DESC, id DESC)
          WHERE bonus_type = 1 AND result != 'incomplete' AND stats_estimated = 0;
        CREATE INDEX IF NOT EXISTS idx_random_reports_tank ON battles(account_id, tank_id, played_at DESC, id DESC)
          WHERE bonus_type = 1 AND result != 'incomplete' AND stats_estimated = 0;
      `);
    })();
  },
  // v6 — the original pin is imported on first use. A finished set is a snapshot.
  (db) => db.exec(`
    CREATE TABLE IF NOT EXISTS training_drills (
      id INTEGER PRIMARY KEY,
      account_id INTEGER NOT NULL,
      region TEXT NOT NULL,
      since INTEGER NOT NULL,
      goal TEXT NOT NULL,
      baseline TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      finished INTEGER,
      attempts TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_training_active ON training_drills(account_id, region) WHERE active = 1;
    CREATE INDEX IF NOT EXISTS idx_training_history ON training_drills(account_id, region, finished DESC, id DESC);
  `),
  // v7 — old points have unknown coverage. Revisit saved files to repair
  // estimates, collapse duplicate partials and identify the replay region.
  (db) => db.transaction(() => {
    addMissingColumns(db, 'progress_snapshots', ['wn8_rated_battles INTEGER', 'region TEXT']);
    addMissingColumns(db, 'tank_stat_snapshots', ['region TEXT']);
    addMissingColumns(db, 'wg_data_cache', ['region TEXT']);
    addMissingColumns(db, 'battles', ['region TEXT', 'updated_at INTEGER']);
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS battle_result_updated
        AFTER UPDATE OF result, stats_estimated, source ON battles
        BEGIN
          UPDATE battles SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.id;
        END;
      CREATE INDEX IF NOT EXISTS idx_battles_account_time_tank ON battles(account_id, played_at, tank_key);
      UPDATE scan_state SET last_scan_at = 0;
    `);
  })(),
  // v8 — keep the opening vehicle key for matching files and mark combined
  // results so they cannot be attributed to one of the vehicles in the log.
  (db) => db.transaction(() => {
    addMissingColumns(db, 'battles', ['vehicle_count INTEGER NOT NULL DEFAULT 1']);
    db.exec('UPDATE scan_state SET last_scan_at = 0');
  })(),
  // v9 — keep inferred timing and earnings out of report and training columns.
  (db) => addMissingColumns(db, 'battles', ['local_details TEXT']),
  // v10 — the first scan in each process revisits existing replay files.
  (db) => addMissingColumns(db, 'battles', ['replay_evidence TEXT']),
  // v11 — legacy wnx contains WN8 + assist. Never display it as Tomato.gg WNX.
  (db) => db.transaction(() => {
    addMissingColumns(db, 'progress_snapshots', ['tomato_wnx INTEGER', 'wnx_rated_battles INTEGER']);
    addMissingColumns(db, 'battles', ['stun_assist INTEGER']);
  })(),
  // v12 — NULL preserves the distinction between an old total and a free refill.
  (db) => addMissingColumns(db, 'battles', ['ammo_cost INTEGER', 'consumable_cost INTEGER']),
  // v13 — a single balance checkpoint and optional Monitor selection per player.
  (db) => db.exec(`
    CREATE TABLE IF NOT EXISTS credit_balances (
      account_id INTEGER NOT NULL, region TEXT NOT NULL, opening INTEGER NOT NULL,
      since INTEGER NOT NULL, monitor INTEGER, PRIMARY KEY (account_id, region)
    );
    CREATE TABLE IF NOT EXISTS credit_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, region TEXT NOT NULL,
      name TEXT NOT NULL, target INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_credit_goals_owner ON credit_goals(account_id, region);
  `),
  // v14 — opt-in WG credit history, independent of manually tracked goals.
  (db) => db.exec(`
    CREATE TABLE IF NOT EXISTS credit_tracking (
      account_id INTEGER NOT NULL, region TEXT NOT NULL, enabled_at INTEGER NOT NULL,
      PRIMARY KEY (account_id, region)
    );
    CREATE TABLE IF NOT EXISTS credit_readings (
      account_id INTEGER NOT NULL, region TEXT NOT NULL, at INTEGER NOT NULL, credits INTEGER NOT NULL,
      PRIMARY KEY (account_id, region, at)
    );
  `),
];

function runMigrations(database: Database.Database): void {
  const current = database.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    diag('data','migration','detail',{from:v,to:v+1});
    MIGRATIONS[v](database);
    database.pragma(`user_version = ${v + 1}`);
  }
}

/**
 * Legacy battle_debriefs used arena_id as the sole PRIMARY KEY, which could
 * collide between accounts sharing a machine. Rebuild the table with a
 * composite (account_id, arena_id) key.
 */
function migrateBattleDebriefsPk(database: Database.Database): void {
  const cols = database.prepare('PRAGMA table_info(battle_debriefs)').all() as { name: string; pk: number }[];
  const accountIsPk = (cols.find(c => c.name === 'account_id')?.pk ?? 0) > 0;
  if (accountIsPk) return;
  database.exec(`
    BEGIN;
    CREATE TABLE battle_debriefs_new (
      account_id INTEGER NOT NULL,
      arena_id TEXT NOT NULL,
      json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (account_id, arena_id)
    );
    INSERT INTO battle_debriefs_new (account_id, arena_id, json, created_at)
      SELECT account_id, arena_id, json, created_at FROM battle_debriefs;
    DROP TABLE battle_debriefs;
    ALTER TABLE battle_debriefs_new RENAME TO battle_debriefs;
    COMMIT;
  `);
}

function addMissingColumns(database: Database.Database, table: string, columnDefs: string[]): void {
  const existing = (database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name);
  for (const colDef of columnDefs) {
    const colName = colDef.split(' ')[0];
    if (!existing.includes(colName)) {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${colDef}`);
    }
  }
}
