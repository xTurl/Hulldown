import type { CreditAction, CreditOverview, CreditPlan, CreditVehicle } from '../../shared/types/economy';
import { getReplayEvidence } from './repos/battles-repo';
import { resolveTankId } from './wg-data';
import { getDb } from './db';
import { localStart, matchWindow } from './review-window';

type Account = { accountId: number; region: string };
type Balance = Pick<CreditPlan, 'opening' | 'since' | 'monitor'>;

// The wallet is shared by this player's goals. Recompute from the last
// explicit balance so a correction replaces the old result exactly once.
export function creditGoals({ accountId, region }: Account, action: CreditAction, now = Date.now()): CreditPlan | null {
  const db = getDb();
  const owner = [accountId, region];
  const scope = 'account_id = ? AND region = ?';
  const wallet = db.prepare(`SELECT opening, since, monitor FROM credit_balances WHERE ${scope}`);
  const read = () => wallet.get(...owner) as Balance | undefined;

  function update() {
    const current = read();
    if (action.type === 'add') {
      if (!current) {
        if (action.balance === undefined) throw new Error('Enter your current balance.');
        db.prepare('INSERT INTO credit_balances (account_id, region, opening, since) VALUES (?, ?, ?, ?)')
          // A linked-only goal has no local balance. Never copy a WG reading to SQLite.
          .run(...owner, action.balance ?? 0, action.balance === null ? 0 : now);
      } else if (action.balance !== undefined) throw new Error('Balance already set.');
      const { lastInsertRowid } = db.prepare('INSERT INTO credit_goals (account_id, region, name, target) VALUES (?, ?, ?, ?)')
        .run(...owner, action.name, action.target);
      if (action.monitor) db.prepare(`UPDATE credit_balances SET monitor = ? WHERE ${scope}`).run(lastInsertRowid, ...owner);
      return;
    }
    if (!current || ('id' in action && action.id != null &&
      !db.prepare(`SELECT 1 FROM credit_goals WHERE ${scope} AND id = ?`).get(...owner, action.id))) {
      throw new Error('Credit goal unavailable.');
    }
    if (action.type === 'balance') {
      db.prepare(`UPDATE credit_balances SET opening = ?, since = ? WHERE ${scope}`).run(action.balance, now, ...owner);
    } else if (action.type === 'monitor') {
      db.prepare(`UPDATE credit_balances SET monitor = ? WHERE ${scope}`).run(action.id, ...owner);
    } else if (action.type === 'edit') {
      db.prepare(`UPDATE credit_goals SET name = ?, target = ? WHERE ${scope} AND id = ?`)
        .run(action.name, action.target, ...owner, action.id);
    } else if (action.type === 'remove') {
      db.prepare(`DELETE FROM credit_goals WHERE ${scope} AND id = ?`).run(...owner, action.id);
      if (current.monitor === action.id) db.prepare(`UPDATE credit_balances SET monitor = NULL WHERE ${scope}`).run(...owner);
      if (!db.prepare(`SELECT 1 FROM credit_goals WHERE ${scope}`).get(...owner)) {
        db.prepare(`DELETE FROM credit_balances WHERE ${scope}`).run(...owner);
      }
    }
  }

  return db.transaction(() => {
    if (action.type !== 'status') update();
    const base = read();
    if (!base) return null;
    const goals = db.prepare(`SELECT id, name, target FROM credit_goals WHERE ${scope} ORDER BY id`)
      .all(...owner) as CreditPlan['goals'];
    const after = matchWindow({ accountId, region, first: base.since ? base.since + 1 : now + 1, last: now }, undefined, true);
    const { net, battles } = db.prepare(`
      SELECT COALESCE(SUM(net_credits), 0) AS net, COUNT(*) AS battles FROM battles WHERE ${after.where}
    `).get(...after.params) as Pick<CreditPlan, 'net' | 'battles'>;
    return { ...base, goals, net, battles, balance: base.opening + net };
  })();
}

// Return all candidates before the in-memory garage filter, even without a goal.
export function creditOverview(owner: Account, action: CreditAction, now = Date.now()): CreditOverview {
  const recent = matchWindow({ ...owner, first: localStart(30, new Date(now)), last: now }, undefined, true);
  const vehicles = getDb().prepare(`
    SELECT tank_key AS key, MAX(tank_id) AS tankId, MAX(tank_name) AS name,
      COUNT(*) AS battles, SUM(net_credits) AS net,
      SUM(CASE WHEN duration > 0 THEN 1 ELSE 0 END) AS timed,
      SUM(CASE WHEN duration > 0 THEN net_credits ELSE 0 END) AS timedNet,
      SUM(CASE WHEN duration > 0 THEN duration ELSE 0 END) AS seconds
    FROM battles WHERE ${recent.where}
    GROUP BY tank_key HAVING COUNT(DISTINCT tank_id) <= 1
    ORDER BY AVG(net_credits) DESC, COUNT(*) DESC, tank_key
  `).all(...recent.params) as CreditVehicle[];
  for (const tank of vehicles) {
    tank.name = tank.name.replace(/ v\d+$/, '');
    tank.tankId ??= resolveTankId(tank.key, tank.name) ?? null;
  }
  // Check only the latest full replay, never search backwards for a positive signal.
  const last = getDb().prepare(`
    SELECT id, played_at AS at, source FROM battles WHERE ${recent.where} AND source = 'replay'
    ORDER BY played_at DESC, id DESC LIMIT 1
  `).get(...recent.params) as { id: number; at: number; source: 'replay' } | undefined;
  const bonus = last && getReplayEvidence(owner.accountId, [last], owner.region).get(last.id)?.premiumCredits;
  return { plan: creditGoals(owner, action, now), vehicles, premiumBattleAt: last && bonus ? last.at : null };
}
