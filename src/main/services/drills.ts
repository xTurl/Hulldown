import { isDeepStrictEqual } from 'node:util';
import type { AppConfig } from '../../shared/types';
import type { DrillAction, DrillRun, Goal, Reference } from '../../shared/types/drill';
import { summarizeAttempts } from '../../shared/utils/training';
import { getDb } from './db';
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

function readRun(row: Row): DrillRun {
  return {
    id: row.id,
    goal: JSON.parse(row.goal),
    since: row.since,
    reference: row.baseline && JSON.parse(row.baseline),
    battles: row.attempts ? JSON.parse(row.attempts) : [],
    finished: row.finished,
  };
}

// Prefer the latest session. When the vehicle was absent, use its latest 30 full reports.
export function previewDrill({ accountId, region }: Owner, goal: Goal, now = Date.now()): Reference | null {
  const [session] = sessionWindows(accountId, 1, now, undefined, region);
  const rows = getPreviousReports(accountId, goal.key, now + 1, 30, goal.mode, region);
  const recent = session ? rows.filter((b) => b.playedAt >= session.first) : [];
  const reference = summarizeAttempts((recent.length ? recent : rows).map(enrichBattle), goal);
  if (!reference) return null;
  reference.basis = recent.length ? 'session' : 'recent';
  const previous = getDb()
    .prepare(
      `
    SELECT * FROM training_drills WHERE account_id = ? AND region = ? AND finished <= ?
      AND json_extract(goal, '$.key') = ? AND json_extract(goal, '$.kind') = ?
      AND json_extract(goal, '$.target') = ? AND json_extract(goal, '$.mode') IS ?
    ORDER BY finished DESC, id DESC LIMIT 1
  `,
    )
    .get(accountId, region, now, goal.key, goal.kind, goal.target, goal.mode ?? null) as Row | undefined;
  if (previous?.finished) {
    const score = summarizeAttempts(readRun(previous).battles, goal);
    if (score) reference.previous = { finished: score.last, met: score.met, known: score.known };
  }
  return reference;
}

export function drillHistory({ accountId, region }: Owner, offset: number) {
  const rows = getDb()
    .prepare(
      `
    SELECT * FROM training_drills WHERE account_id = ? AND region = ? AND finished IS NOT NULL
    ORDER BY finished DESC, id DESC LIMIT 6 OFFSET ?
  `,
    )
    .all(accountId, region, offset) as Row[];
  return { runs: rows.slice(0, 5).map(readRun), more: rows.length > 5 };
}

function updateAttempts({ accountId, region }: Owner, row: Row, now: number): DrillRun {
  const run = readRun(row);
  if (run.finished != null) return run;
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
    return display(updateAttempts({ accountId, region }, current()!, now), false);
  })();
  // Reject the stale intent after committing any fifth report discovered above.
  if (result === 'changed') throw new Error('Your reports changed. Review the current drill and try again.');
  return result;
}
