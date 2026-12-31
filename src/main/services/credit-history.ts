import type { CreditHistory, HistoryAction } from '../../shared/types/economy';
import type { WgSnapshot } from '../../shared/types/wg-account';
import { getDb } from './db';
import { localStart, matchWindow } from './review-window';

type Player = { accountId: number; region: string };
type Finished = { finished: number; net: number };
type Reading = { at: number; credits: number };
const scope = 'account_id = ? AND region = ?';

// Only accept a verified reading directly from the main-process WG sync.
export function recordBalance(player: Player, snapshot: Pick<WgSnapshot, 'syncedAt' | 'credits'>) {
  const db = getDb();
  const owner = [player.accountId, player.region];
  const { syncedAt, credits } = snapshot;
  db.transaction(() => {
    const { changes } = db.prepare(`
      INSERT OR IGNORE INTO credit_readings (account_id, region, at, credits)
      SELECT account_id, region, ?, ? FROM credit_tracking WHERE ${scope} AND enabled_at <= ?
    `).run(syncedAt, credits, ...owner, syncedAt);
    if (changes) db.prepare(`DELETE FROM credit_readings WHERE ${scope} AND at < ?`)
      .run(...owner, localStart(30, new Date(syncedAt)));
  })();
}

export function creditHistory(player: Player, action: HistoryAction, now = Date.now()): CreditHistory {
  const db = getDb();
  const owner = [player.accountId, player.region];
  if (action === 'erase') {
    db.transaction(() => {
      db.prepare(`DELETE FROM credit_readings WHERE ${scope}`).run(...owner);
      db.prepare(`DELETE FROM credit_tracking WHERE ${scope}`).run(...owner);
    })();
    return { enabled: false, readings: [] };
  }
  if (action === 'enable') db.prepare('INSERT OR IGNORE INTO credit_tracking VALUES (?, ?, ?)').run(...owner, now);
  if (!db.prepare(`SELECT 1 FROM credit_tracking WHERE ${scope}`).get(...owner)) return { enabled: false, readings: [] };

  const start = localStart(30, new Date(now));
  db.prepare(`DELETE FROM credit_readings WHERE ${scope} AND at < ?`).run(...owner, start);
  const samples = db.prepare(`SELECT at, credits FROM credit_readings WHERE ${scope} AND at <= ? ORDER BY at`)
    .all(...owner, now) as Reading[];
  // Reconcile at battle end, not at replay import. Rescans and corrections replace old amounts.
  let rows: Finished[] = [];
  if (samples.length > 1) {
    const first = samples[0].at, last = samples[samples.length - 1].at;
    const { where, params } = matchWindow({ ...player, first: 0, last }, undefined, true);
    rows = db.prepare(`SELECT played_at + duration * 1000 AS finished, net_credits AS net FROM battles
      WHERE ${where} AND duration > 0 AND finished > ? AND finished <= ? ORDER BY finished`)
      .all(...params, first, last) as Finished[];
  }
  let i = 0;
  const readings = samples.map(sample => {
    const from = i;
    let net = 0;
    while (i < rows.length && rows[i].finished <= sample.at) net += rows[i++].net;
    return { ...sample, battles: i - from, net };
  });
  return { enabled: true, readings };
}
