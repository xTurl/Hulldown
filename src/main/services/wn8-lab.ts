import type { Wn8LabData, Wn8Period, Wn8TankSample } from '../../shared/types/wn8-lab';
import { reportWnx, STUN_SAMPLE, type StunSample } from './wnx-reports';
import { wnxUpdatedAt } from './wnx-data';
import { getDb } from './db';
import { EXACT, matchWindow, reviewWindow } from './review-window';
import { expForTank, getExpectedStatus, resolveTankId, restoreVehicleLookups } from './wg-data';

type Row = Wn8TankSample['totals'] & StunSample & {
  key: string; name: string; tankId: number | null; ids: number; total: number;
};

/** One local snapshot per tank, independent of the chart limit or log pagination.
 * Counter deltas can cross period boundaries and never enter a lab sample. */
export function getWn8Lab(accountId: number, period: Wn8Period, now = new Date(), region?: string): Wn8LabData {
  const { where, params } = matchWindow(reviewWindow(accountId, { period }, now, region));
  const rows = getDb().prepare(`
    WITH checked AS (
      SELECT *, (${EXACT}
        AND result IN ('win', 'draw', 'loss')
        AND MIN(damage, kills, spotted, dropped_capture, assist) >= 0) AS usable
      FROM battles WHERE ${where}
    ), sample AS (
      SELECT tank_key, tank_name, tank_id, usable, result, damage, kills, spotted, dropped_capture, assist,
             CASE WHEN usable THEN stun_assist END AS stun_assist
      FROM checked
    )
    SELECT tank_key AS key, MAX(tank_name) AS name, MAX(tank_id) FILTER (WHERE usable) AS tankId,
           COUNT(DISTINCT tank_id) FILTER (WHERE usable) AS ids, COUNT(*) AS total, SUM(usable) AS battles,
           SUM(usable AND result = 'win') AS wins,
           SUM(usable * damage) AS damage, SUM(usable * kills) AS kills,
           SUM(usable * spotted) AS spotted, SUM(usable * dropped_capture) AS dropped,
           SUM(usable * assist) AS assist, ${STUN_SAMPLE}
    FROM sample GROUP BY tank_key ORDER BY battles DESC, key
  `).all(...params) as Row[];

  const updatedAt = getExpectedStatus();
  if (rows.some(row => row.tankId == null)) restoreVehicleLookups(accountId, region);
  const tanks = rows.map(row => {
    const { key, name, tankId, ids, total, battles, wins, damage, kills, assist, spotted, dropped } = row;
    const totals = { battles, wins, damage, kills, assist, spotted, dropped };
    const id = tankId ?? resolveTankId(key, name);
    // Different tank IDs under one key would require two sets of expectations.
    const expected = id && ids <= 1 ? expForTank(id) : undefined;
    return { key, name: name.replace(/ v\d+$/, '') || key, total, totals, expected, ...reportWnx(ids <= 1 ? id : undefined, row) };
  });
  return { updatedAt, wnxUpdatedAt: wnxUpdatedAt(), tanks };
}
