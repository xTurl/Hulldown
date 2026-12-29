import { isDeepStrictEqual } from 'node:util';
import type { AppConfig, BattleRecord } from '../../shared/types';
import type { DrillAction, DrillRun, Goal, Reference } from '../../shared/types/drill';
import { hasBattleCoach, summarizeAttempts } from '../../shared/utils/training';
import { referenceSchema, storedGoalSchema } from '../ipc/validators';
import { diag } from './diagnostics';
import { getDb } from './db';
import { safeJsonParse } from './repos/json';
import { getPreviousReports, getReviewPage } from './repos/battles-repo';
import { sessionWindows } from './review-window';
import { enrichBattle } from './session-review';

type Owner = Pick<AppConfig, 'accountId' | 'region'>;
interface Row {
  id: number;
  goal: string;
  baseline: string | null;
  since: number;
  finished: number | null;
  attempts: string | null;
}

function validTime(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && Number.isFinite(new Date(value).getTime());
}

function validAttempts(battles: BattleRecord[] | null, accountId: number, goal: Goal, finished: number | null): battles is BattleRecord[] {
  if (!Array.isArray(battles)) return false;
  if (finished == null) return battles.length === 0;
  // Completed sets are frozen. Never replace a missing attempt with a newer report.
  return validTime(finished) && battles.length === 5 && battles.every(b =>
    b?.accountId === accountId && b.tankKey === goal.key && (!goal.mode || b.battleType === goal.mode) &&
    b.statsEstimated === false && hasBattleCoach(b) && ['win', 'loss', 'draw'].includes(b.result) &&
    typeof b.arenaId === 'string' && !!b.arenaId && typeof b.mapName === 'string' && typeof b.survived === 'boolean' &&
    validTime(b.playedAt) && [b.damage, b.assist, b.shots, b.hits, b.pens, b.lifeTime, b.duration]
      .every(n => Number.isSafeInteger(n) && n >= 0));
}

function readRun(row: Row, accountId: number): DrillRun | null {
  const goal = storedGoalSchema.safeParse(safeJsonParse(row.goal, 'drill-goal')).data;
  const battles = row.attempts == null ? [] : safeJsonParse<BattleRecord[]>(row.attempts, 'drill-attempts');
  if (!goal || !validTime(row.since) || !validAttempts(battles, accountId, goal, row.finished)) {
    diag('training', 'drill-invalid', 'warn');
    return null;
  }
  const raw = row.baseline == null ? null : safeJsonParse(row.baseline, 'drill-baseline');
  let reference = referenceSchema.safeParse(raw).data ?? null;
  if (raw != null && (!reference || !validTime(reference.first) || !validTime(reference.last) ||
      reference.first > reference.last || reference.met > reference.known || reference.known > reference.count)) {
    diag('training', 'drill-baseline-invalid', 'warn');
    reference = null;
  }
  return { id: row.id, goal, since: row.since, reference, battles, finished: row.finished };
}

function* completedRuns(accountId: number, region: string, through: number, goal?: Goal) {
  // Keep the preview query selective. CASE guards json_extract even on malformed legacy rows.
  const filter = goal ? `AND CASE WHEN json_valid(goal) THEN
    json_extract(goal, '$.key') = ? AND json_extract(goal, '$.kind') = ?
    AND json_extract(goal, '$.target') = ? AND json_extract(goal, '$.mode') IS ? END` : '';
  const params = goal ? [goal.key, goal.kind, goal.target, goal.mode ?? null] : [];
  const rows = getDb().prepare(`SELECT * FROM training_drills WHERE account_id = ? AND region = ?
    AND finished <= ? ${filter} ORDER BY finished DESC, id DESC`)
    .iterate(accountId, region, through, ...params) as Iterable<Row>;
  for (const row of rows) {
    const run = readRun(row, accountId);
    if (run) yield run;
  }
}

// Prefer the latest session. When the vehicle was absent, use its latest 30 full reports.
export function previewDrill({ accountId, region }: Owner, goal: Goal, now = Date.now()): Reference | null {
  const [session] = sessionWindows(accountId, 1, now, undefined, region);
  const rows = getPreviousReports(accountId, goal.key, now + 1, 30, goal.mode, region);
  const recent = session ? rows.filter((b) => b.playedAt >= session.first) : [];
  const reference = summarizeAttempts((recent.length ? recent : rows).map(enrichBattle), goal);
  if (!reference) return null;
  reference.basis = recent.length ? 'session' : 'recent';
  for (const previous of completedRuns(accountId, region, now, goal)) {
    const score = summarizeAttempts(previous.battles, goal);
    if (score) reference.previous = { finished: score.last, met: score.met, known: score.known };
    break;
  }
  return reference;
}

export function drillHistory({ accountId, region }: Owner, offset: number) {
  const runs: DrillRun[] = [];
  for (const run of completedRuns(accountId, region, Number.MAX_SAFE_INTEGER)) {
    if (offset > 0) { offset--; continue; }
    if (runs.length === 5) return { runs, more: true };
    runs.push(run);
  }
  return { runs, more: false };
}

function updateAttempts({ accountId, region }: Owner, row: Row, now: number): DrillRun | null {
  const run = readRun(row, accountId);
  if (!run || run.finished != null) return run;
  const window = { accountId, region, first: run.since, last: now };
  const page = getReviewPage(
    window,
    {
      period: 'all',
      tankKey: run.goal.key,
      reportsOnly: true,
      ascending: true,
      limit: 5,
    },
    5,
    run.goal.mode,
  );
  run.battles = page.rows.map(enrichBattle);
  if (run.battles.length === 5) {
    run.finished = now;
    getDb()
      .prepare('UPDATE training_drills SET finished = ?, attempts = ? WHERE id = ? AND finished IS NULL')
      .run(now, JSON.stringify(run.battles), row.id);
  }
  return run;
}

export function training({ accountId, region }: Owner, action: DrillAction, now = Date.now()): DrillRun | null {
  const db = getDb();
  const current = () =>
    db
      .prepare('SELECT * FROM training_drills WHERE account_id = ? AND region = ? AND active = 1')
      .get(accountId, region) as Row | undefined;
  function display(run: DrillRun, wasFinished: boolean): DrillRun | null {
    if (!run.finished) return run;
    // The scan time can be days after the battle. Use the same boundary as Monitor,
    // including other tanks and pending reports, even across local midnight.
    const [session] = sessionWindows(accountId, 1, now, undefined, region);
    if (!session || run.battles.at(-1)!.playedAt >= session.first) return run;
    db.prepare('UPDATE training_drills SET active = 0 WHERE id = ?').run(run.id);
    return wasFinished ? null : { ...run, archived: true };
  }
  const result = db.transaction(() => {
    const row = current();
    // Finalize a set that finished on another screen even if the player immediately replaces it.
    const run = row ? updateAttempts({ accountId, region }, row, now) : null;
    if (action.type === 'status') {
      if (run) return display(run, row!.finished != null);
      if (!action.legacy) return null;
      // Inactive rows are retained as well. If the renderer was interrupted
      // before deleting its old pin, never resurrect or import it twice.
      if (db.prepare('SELECT 1 FROM training_drills WHERE account_id = ? AND region = ? LIMIT 1')
        .get(accountId, region)) return null;
    } else {
      const { confirmed } = action;
      if (confirmed ? confirmed.id !== run?.id || confirmed.attempts !== run.battles.length : run && !run.finished) {
        return 'changed' as const;
      }
    }
    if (row) db.prepare('UPDATE training_drills SET active = 0 WHERE id = ?').run(row.id);
    if (action.type === 'clear') return null;

    let goal: Goal, reference: Reference | null, since: number;
    if (action.type === 'start') {
      goal = action.goal;
      reference = previewDrill({ accountId, region }, goal, now);
      if (!isDeepStrictEqual(reference, action.reference))
        throw new Error('Your reports changed. Check the updated comparison and confirm again.');
      since = now + 1;
    } else {
      const { since: start, ...legacy } = action.legacy!;
      since = start;
      goal = legacy;
      reference = previewDrill({ accountId, region }, goal, since - 1);
    }
    db.prepare(
      `INSERT INTO training_drills (account_id, region, since, goal, baseline) VALUES (?, ?, ?, ?, ?)`,
    ).run(accountId, region, since, JSON.stringify(goal), JSON.stringify(reference));
    const created = updateAttempts({ accountId, region }, current()!, now);
    if (!created) throw new Error('Could not read the new drill.');
    return display(created, false);
  })();
  // Reject the stale intent after committing any fifth report discovered above.
  if (result === 'changed') throw new Error('Your reports changed. Review the current drill and try again.');
  return result;
}
