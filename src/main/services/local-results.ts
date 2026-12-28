import { diag } from './diagnostics';
import type { AppConfig, BattleRecord, LocalBattleDetails } from '../../shared/types';
import { isReport } from '../../shared/utils/training';
import { localStart } from './review-window';
import { getBattlesInWindow, getEvidence, saveLocalDetails } from './repos/battles-repo';
import type { BattleLog, LoggedGame, VehicleUpdate } from './battle-log';
import type { VehicleTiming } from './dossier';

// Observed delays relative to complete Random reports, in seconds. Neither
// the death camera nor the post-battle clock is an exact gameplay event.
const CAMERA_DELAY = 1.3;
const RESULT_DELAY = 7.6;
const HEADER_TO_RESULT_OVERHEAD = 39;

function timingFor(b: BattleRecord, game?: LoggedGame, clock?: VehicleTiming) {
  const details: LocalBattleDetails = { ...b.localDetails };
  if (clock?.lifeTime) {
    details.lifeTime = clock.lifeTime;
    details.lifeSource = 'dossier';
  } else if (details.lifeSource !== 'dossier') {
    if (b.survived) {
      delete details.lifeTime;
      delete details.lifeSource;
    } else if (game?.startedAt && game.destroyedAt) {
      const life = Math.round((game.destroyedAt - game.startedAt) / 1000 - CAMERA_DELAY);
      if (life > 0 && life <= 900) {
        details.lifeTime = life;
        details.lifeSource = 'log';
      }
    }
  }
  if (clock?.lastBattleAt && (game?.startedAt || !details.duration)) {
    const seconds = game?.startedAt
      ? (clock.lastBattleAt - game.startedAt) / 1000 - RESULT_DELAY
      : (clock.lastBattleAt - b.playedAt) / 1000 - HEADER_TO_RESULT_OVERHEAD;
    const duration = Math.round(seconds);
    if (duration > 0 && duration <= 900 && duration >= (details.lifeTime ?? 0)) details.duration = duration;
  }
  if (details.lifeTime && details.duration && details.duration < details.lifeTime) delete details.duration;
  if (clock?.observedBy && game?.startedAt && game.destroyedAt && clock.observedBy > game.destroyedAt) {
    // The dossier clock has whole-second precision. Round the observation up.
    const limit = Math.ceil((clock.observedBy + 1000 - game.startedAt) / 1000);
    if (limit < 900 && limit > (details.lifeTime ?? 0)) details.durationLimit = limit;
  }
  if (details.duration) delete details.durationLimit;
  return details;
}

function matchGames(battles: BattleRecord[], games: LoggedGame[]) {
  const matched = new Map<number, LoggedGame>();
  for (const game of games) {
    const candidates = battles.filter(b => Math.abs(b.playedAt - game.loadedAt) <= 2000);
    if (candidates.length !== 1) continue;
    const [battle] = candidates;
    if (games.filter(g => Math.abs(battle.playedAt - g.loadedAt) <= 2000).length === 1)
      matched.set(battle.id, game);
  }
  return matched;
}

type Earnings = Pick<VehicleUpdate, 'credits' | 'netCredits'>;

// A cumulative total only identifies a match if all starts and combat
// totals agree and exactly one result remains after known reports.
function earningsFor(battles: BattleRecord[], updates: VehicleUpdate[], matched: Map<number, LoggedGame>) {
  const earnings = new Map<number, Earnings | null>();
  const previous = new Map<number, VehicleUpdate>();
  const conflicts = new Set<number>();
  for (const current of updates) {
    const { tankId, count, damage, assist, at } = current;
    if (conflicts.has(tankId)) continue;
    const earlier = battles.filter(b => b.playedAt < at);
    const tank = earlier.filter(b => b.tankId === tankId);
    if (tank.length !== count || tank.some(b => b.result === 'incomplete' || b.tankKey !== tank[0].tankKey) ||
        earlier.some(b => b.tankKey === tank[0].tankKey && b.tankId !== tankId)) continue;
    if (tank.reduce((sum, b) => sum + b.damage, 0) !== damage ||
        tank.reduce((sum, b) => sum + b.assist, 0) !== assist) {
      // A late replay may have corrected an input to a saved difference.
      for (const b of tank) if (!earnings.has(b.id) && b.localDetails?.credits != null) earnings.set(b.id, null);
      continue;
    }

    const prior = previous.get(tankId);
    if (prior && prior.count > count) continue;
    if (prior && prior.count === count) {
      if (prior.credits !== current.credits || prior.netCredits !== current.netCredits) {
        for (const b of tank) if (!isReport(b)) earnings.set(b.id, null);
        conflicts.add(tankId);
      }
      continue;
    }
    previous.set(tankId, current);
    const window = tank.slice(prior?.count ?? 0);
    const missing = window.filter(b => !isReport(b));
    if (missing.length !== 1 || !matched.has(missing[0].id)) continue;
    let credits = current.credits - (prior?.credits ?? 0);
    let netCredits = current.netCredits - (prior?.netCredits ?? 0);
    for (const b of window) {
      if (!isReport(b)) continue;
      credits -= b.credits;
      netCredits -= b.netCredits;
    }
    const valid = Number.isSafeInteger(credits) && Number.isSafeInteger(netCredits) && credits >= 0 && netCredits <= credits;
    earnings.set(missing[0].id, valid ? { credits, netCredits } : null);
  }
  return earnings;
}

export function recoverLocalDetails(config: AppConfig, log: BattleLog, clocks: Map<number, VehicleTiming>): number {
  if (!clocks.size && !log.games.length) return 0;
  const { accountId, region } = config;
  const changes = new Map<number, LocalBattleDetails>();
  const days = new Map<number, number>();
  for (const time of [...log.games.map(g => g.loadedAt), ...log.updates.map(u => u.at)]) {
    const day = localStart(1, new Date(time));
    days.set(day, Math.max(time, days.get(day) ?? 0));
  }
  for (const [day, latest] of days) {
    const battles = getBattlesInWindow(accountId, day - 1, latest + 2000, region)
      .filter(b => b.bonusType === 1 && b.vehicleCount === 1);
    const matched = matchGames(battles, log.games);
    const updates = log.updates.filter(u => u.at >= day && u.at <= latest);
    const earnings = earningsFor(battles, updates, matched);
    for (const b of battles) {
      if (isReport(b) || !matched.has(b.id)) continue;
      const details = timingFor(b, matched.get(b.id), clocks.get(b.id));
      const money = earnings.get(b.id);
      if (money) Object.assign(details, money);
      if (money === null) {
        delete details.credits;
        delete details.netCredits;
      }
      if (b.localDetails || Object.keys(details).length) changes.set(b.id, details);
    }
  }
  // The dossier can still supply both values if the log is missing or rotated.
  const remaining = [...clocks.keys()].filter(id => !changes.has(id));
  for (const b of getEvidence(accountId, remaining, region)) {
    if (b.source === 'dossier' && b.statsEstimated) changes.set(b.id, timingFor(b, undefined, clocks.get(b.id)));
  }
  const saved = saveLocalDetails(accountId, region, changes);
  diag('recovery', 'local-details', saved ? 'ok' : 'detail', { saved, candidates: changes.size });
  return saved;
}
