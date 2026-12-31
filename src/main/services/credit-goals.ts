import type { CreditAction, CreditPlan } from '../../shared/types/economy';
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
    const reports = (first: number) => matchWindow({ accountId, region, first, last: now }, undefined, true);
    const after = reports(base.since ? base.since + 1 : now + 1);
    const { net, battles } = db.prepare(`
      SELECT COALESCE(SUM(net_credits), 0) AS net, COUNT(*) AS battles FROM battles WHERE ${after.where}
    `).get(...after.params) as Pick<CreditPlan, 'net' | 'battles'>;
    const recent = reports(localStart(30, new Date(now)));
    const earners = db.prepare(`
      SELECT MAX(tank_name) AS name, COUNT(*) AS battles, SUM(net_credits) AS net
      FROM battles WHERE ${recent.where}
      GROUP BY tank_key HAVING COUNT(*) >= 5 AND SUM(net_credits) > 0 AND COUNT(DISTINCT tank_id) <= 1
      ORDER BY AVG(net_credits) DESC, COUNT(*) DESC, tank_key LIMIT 3
    `).all(...recent.params) as CreditPlan['earners'];
    return { ...base, goals, net, battles, balance: base.opening + net, earners };
  })();
}
