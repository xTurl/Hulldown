/**
 * Replay scan orchestration: incremental scanning of the replay directory,
 * persistence of scan state, and resolution of partial battles (battles the
 * player left before the end, later rewritten by WoT with full stats).
 */
import fs from 'node:fs';
import { currentOperation, diag } from './diagnostics';
import { battleTrace, fileIssue, type ReadIssue } from './recovery-log';
import { readLocalCache, matchReport, type LocalReport } from './wot-cache';
import { localVehicleLookup, saveDossiers, recoverSingleBattles, restoreCombatBaselines, type VehicleTiming } from './dossier';
import { readBattleLog } from './battle-log';
import { recoverLocalDetails } from './local-results';
import { importedSince, lastBattleRowId, restoreGarageCosts } from './repos/battles-repo';
import path from 'path';
import * as cacheService from './cache';
import * as replayParser from './replay-parser';
import * as wgData from './wg-data';
import { backfillAbandonedBattles } from './abandoned-backfill';
import { MINUTE, RECENT_RESULT_WINDOW } from '../../shared/utils/time';
import type { AppConfig } from '../../shared/types';

export interface ScanResult extends replayParser.ScanResult {
  /** Abandoned battles whose stats were reconstructed from a local report or counters. */
  backfilled: number;
  countersChanged?: boolean;
  /** Subset of added battles still awaiting a result after reconciliation. */
  pending?: number;
}

const scans = new Map<number, { dir: string; region: string; full: boolean; op?: number; promise: Promise<ScanResult> }>();
const lastRemoteAttempt = new Map<number, { region: string; recent: number; all: number }>();

export function resetScanState(accountId: number): void {
  lastRemoteAttempt.delete(accountId);
  cacheService.setLastScanTime(accountId, 0);
}

export function scanReplayDirectory(config: AppConfig, full = false): Promise<ScanResult> {
  const running = scans.get(config.accountId);
  if (running?.dir === config.replaysDir && running.region === config.region && (!full || running.full)) {
    diag('scan', 'scan-shared', 'skip', { full, sourceOp: running.op });
    return running.promise;
  }
  if (running) diag('scan', 'scan-queued', 'ok', { full });
  // A full scan requested during a poll must actually revisit older files.
  // Chain it once and let subsequent pollers share the queued scan.
  const rescan = full || !!running;
  const start = () => scanOnce(config, rescan);
  const promise = (running ? running.promise.then(start, start) : start()).finally(() => {
    if (scans.get(config.accountId)?.promise === promise) scans.delete(config.accountId);
  });
  scans.set(config.accountId, { dir: config.replaysDir, region: config.region, full: rescan, op: currentOperation(), promise });
  return promise;
}

async function scanOnce(config: AppConfig, full: boolean): Promise<ScanResult> {
  const { accountId, replaysDir } = config;
  if (!accountId || !replaysDir) {
    diag('scan', 'scan-unconfigured', 'skip', { owner: !!accountId, replay: !!replaysDir });
    return { added: 0, skipped: 0, errors: 0, backfilled: 0 };
  }
  const started = Date.now();
  diag('scan', 'scan-start', 'start', { full, auto: config.autoRefresh });
  const verify = wgData.WG_API_KEY ? wgData.beginWgRead(accountId, config.region) : undefined;
  try {
    await fs.promises.access(replaysDir, fs.constants.R_OK);
    if (!(await fs.promises.stat(replaysDir)).isDirectory()) throw new Error('Choose a replay folder, not a file.');
  } catch (error) {
    diag('scan', 'folder-' + fileIssue(error), 'error');
    throw error;
  }
  const last = full ? 0 : cacheService.getLastScanTime(accountId);
  const before = lastBattleRowId();
  // A replay's filename records its start time. Allow a full battle to finish.
  let changed = 0;
  // Keep the latest changes for diagnostics, never emit an event per file.
  const stored: replayParser.ParsedBattle[] = [];
  const partialFiles = new Map<string, replayParser.ParsedBattle>();
  const scan = await replayParser.scanReplays(
    replaysDir, accountId, new Set<string>(),
    batch => {
      for (const b of batch) if (b.result === 'incomplete') partialFiles.set(b.arenaId, b);
      const rows = batch.map(b => ({ ...b, id: 0, region: b.region ?? config.region }));
      changed += cacheService.insertBattles(rows, b => stored.push(b));
      stored.sort((a, b) => b.playedAt - a.playedAt).splice(5);
    },
    last > 0 ? last - 30 * MINUTE : undefined,
    config.region,
  );
  if (scan.directoryFailure) throw new Error('Cannot read this folder. Check its permissions or choose another folder.');
  const removed = cacheService.cleanupPartialBattles(accountId, config.region);
  for (const b of stored) {
    diag('scan', b.result === 'incomplete' ? 'saved-setup' : 'saved-replay', 'ok',
      { ...battleTrace(b), tank: !!b.tankId, full: b.result !== 'incomplete' });
  }
  diag('scan', 'sqlite-import', changed || removed ? 'ok' : 'detail',
    { changed, duplicates: removed, durationMs: Date.now() - started });
  const { reports, dossiers } = readLocalCache(config);
  let countersChanged = saveDossiers(accountId, dossiers, config.region) > 0;
  const recover = Date.now();
  const partials = cacheService.getPartialBattles(accountId, config.region);
  const prior = lastRemoteAttempt.get(accountId);
  const firstScan = prior?.region !== config.region;
  if ((firstScan || full) && reports.length) changed += restoreGarageCosts(accountId, config.region, reports);
  const inspectAll = full || firstScan || !!changed;
  let backfilled = removed + resolvePendingPartials(config, reports, partialFiles, partials, inspectAll);
  const { added } = importedSince(accountId, before);
  backfilled += Math.max(0, changed - added - removed);
  const lastPoll = firstScan ? { region: config.region, recent: 0, all: 0 } : prior;
  if (firstScan) lastRemoteAttempt.set(accountId, lastPoll);
  if (dossiers.length && (full || firstScan)) {
    const saved = cacheService.getWgDataCache(accountId, config.region);
    if (saved && restoreCombatBaselines(accountId, config.region, saved)) countersChanged = true;
  }
  const log = await readBattleLog(config, full);
  const timings = new Map<number, VehicleTiming>();
  const reconcile = countersChanged || added || backfilled || !last || firstScan;
  if (reconcile || log.changed) {
    backfilled += recoverSingleBattles(accountId, config.region, timings);
  }
  diag('recovery', 'local-result', backfilled || countersChanged ? 'ok' : 'detail', {
    reports: reports.length, dossier: dossiers.length, countersChanged, backfilled,
    durationMs: Date.now() - recover,
  });
  cacheService.setLastScanTime(accountId, started);
  // Check recent gaps once per minute while the game can still post results.
  // Keep the five-minute cadence for old gaps, even on a busy account.
  if (verify && (full || added || firstScan || started - lastPoll.recent >= MINUTE)) {
    const all = full || firstScan || started - lastPoll.all >= 5 * MINUTE;
    lastRemoteAttempt.set(accountId, { region: config.region, recent: started, all: all ? started : lastPoll.all });
    const recovered = await tryBackfillAbandoned(config, all ? 0 : started - RECENT_RESULT_WINDOW, verify);
    if (recovered) {
      backfilled += recovered.resolved;
      if (recovered.countersChanged) backfilled += recoverSingleBattles(accountId, config.region, timings);
      countersChanged ||= recovered.countersChanged;
    }
  } else if (partialFiles.size || full || firstScan) {
    diag('recovery', verify ? 'wg-throttled' : 'wg-unavailable', 'skip');
  }
  if (reconcile || log.changed || countersChanged || backfilled) {
    if (recoverLocalDetails(config, log, timings)) countersChanged = true;
  }
  const pending = added ? importedSince(accountId, before).pending : 0;
  const remaining = backfilled || countersChanged ? cacheService.getPartialBattles(accountId, config.region) : partials;
  const waiting = remaining.filter(b => b.result === 'incomplete');
  for (const battle of waiting.slice(0, 3)) {
    diag('recovery', 'pending', firstScan || added || full ? 'ok' : 'detail', battleTrace(battle));
  }
  diag('scan', 'scan-complete', 'ok', {
    added, pending: waiting.length, estimated: remaining.length - waiting.length,
    backfilled, countersChanged, errors: scan.errors, skipped: scan.skipped,
    durationMs: Date.now() - started,
  });
  return { ...scan, added, pending, backfilled, countersChanged };
}

/**
 * Attempts to reconstruct real stats for battles still stuck at `incomplete`
 * (player left before the replay's result block was written) by diffing WG
 * API cumulative tank stats across snapshots. Best-effort: network failures
 * or ambiguous windows are logged and skipped, never surfaced to the caller.
 */
async function tryBackfillAbandoned(config: AppConfig, since: number, verify: () => void) {
  const pending = cacheService.getUnresolvedAbandonedBattles(config.accountId, config.region)
    .filter(b => b.playedAt >= since);
  if (pending.length === 0) {
    diag('recovery', 'wg-candidates', 'empty', { full: !since });
    return;
  }
  try {
    verify();
    wgData.restoreVehicleLookups(config.accountId, config.region);
    const tankId = (b: typeof pending[number]) => b.tankId ?? wgData.resolveTankId(b.tankKey, b.tankName);
    const identify = () => new Set(pending.map(tankId).filter(id => id != null));
    const missing = pending.filter(b => !tankId(b));
    let ids = identify();
    let enriched = false;
    if (missing.length) {
      // A failure refreshing the encyclopedia must not suppress a targeted
      // request for tanks already identified from this profile's reports.
      // A newly played vehicle may not be in the hour-old dictionary.
      // Refresh it on a full poll only while the result is still recent.
      const refresh = !since && missing.some(b => Date.now() - b.playedAt < RECENT_RESULT_WINDOW);
      try { await wgData.getWgData(config, refresh); }
      catch { diag('recovery', 'wg-dictionary', 'retry'); }
      verify();
      const refreshed = identify();
      enriched = refreshed.size > ids.size;
      ids = refreshed;
    }
    diag('recovery', ids.size ? 'wg-candidates' : 'tank-unmatched', ids.size ? 'ok' : 'retry',
      { count: ids.size, total: pending.length, full: !since });
    if (!ids.size) return;
    const result = await backfillAbandonedBattles(config, [...ids]);
    verify();
    if (result.resolved < pending.length) {
      const interval = pending.some(b => Date.now() - b.playedAt < RECENT_RESULT_WINDOW) ? 60 : 300;
      diag('recovery', 'wg-retry', config.autoRefresh ? 'retry' : 'skip', {
        pending: pending.length - result.resolved, auto: config.autoRefresh, retry: config.autoRefresh ? interval : undefined,
      });
    }
    // New tags can unlock a local dossier even when the WG counters are
    // delayed or an identical snapshot was just saved during the refresh.
    return enriched ? { ...result, countersChanged: true } : result;
  } catch (error) {
    try { verify(); }
    catch { diag('recovery', 'wg-stale', 'cancel'); return; }
    diag('recovery', 'wg-backfill', 'error');
    // Keep local import available. The next scheduled poll retries the gap.
    if ((error as NodeJS.ErrnoException)?.code?.startsWith('SQLITE_')) throw error;
  }
}

// The parser revisits unresolved files even outside the incremental window.
// Reuse those verified headers rather than racing a second open with WoT.
function resolvePendingPartials(config: AppConfig, reports: LocalReport[], files: Map<string, replayParser.ParsedBattle>,
  partials: ReturnType<typeof cacheService.getPartialBattles>, inspectAll: boolean) {
  const { accountId, region, replaysDir } = config;
  if (!partials.length) return 0;
  const recent = Date.now() - RECENT_RESULT_WINDOW;
  // A renamed copy can be the only remaining setup. Use it only when a
  // unique header survives. The repository checks map and game mode too.
  const byTime = new Map<number, replayParser.ParsedBattle | undefined>();
  for (const file of files.values()) {
    byTime.set(file.playedAt, byTime.has(file.playedAt) ? undefined : file);
  }
  const vehicleId = localVehicleLookup(accountId, region);
  function compatible(replay: replayParser.ParsedBattle, result: Pick<LocalReport['stats'], 'arenaId' | 'tankId'>) {
    if (replay.resultArenaId && replay.resultArenaId !== result.arenaId) return false;
    if (!result.tankId || replay.bonusType !== 1) return true;
    const known = replay.tankId ?? vehicleId(replay.tankKey);
    return !known || known === result.tankId;
  }
  const starts = partials.map(partial => {
    const file = files.get(partial.arenaId) ?? byTime.get(partial.playedAt);
    const replay = file?.playedAt === partial.playedAt && file.tankKey === partial.tankKey &&
      file.mapName === partial.mapName && file.battleType === partial.battleType ? file : undefined;
    return { ...partial, replay };
  });
  // A deleted or locked recording is still a possible start in SQLite.
  // Never treat its missing roster as evidence that another start won.
  const unverified = starts.filter(b => (b.bonusType == null || b.bonusType === 1) &&
    (!b.replay?.vehicleIds?.length || b.replay.bonusType == null));
  function missingCandidate(report: LocalReport) {
    return unverified.some(b => {
      if (Math.abs(b.playedAt - report.start) > MINUTE) return false;
      const known = b.tankId ?? vehicleId(b.tankKey);
      return !known || known === report.stats.tankId;
    });
  }
  let resolved = 0;
  const pending = [];
  for (const partial of starts) {
    const { replay } = partial;
    let ambiguous = false;
    const report = replay && matchReport(replay, reports, files.values(), () => { ambiguous = true; });
    if (report && missingCandidate(report)) ambiguous = true;
    if (!ambiguous && replay && report && compatible(replay, report.stats) &&
        cacheService.resolvePartialBattle(accountId, partial.arenaId, {
          ...replay, ...report.stats, source: 'report', id: 0, accountId, region,
        })) {
      if (resolved < 5) diag('recovery', 'saved-garage', 'ok', battleTrace(partial));
      resolved++;
    } else {
      if (pending.length < 5) {
        const active = partial.result === 'incomplete' && (inspectAll || partial.playedAt > recent);
        const code = ambiguous ? 'garage-ambiguous' : report ? 'garage-mismatch' : 'garage-unmatched';
        const outcome = ambiguous || report ? 'skip' : !active ? 'detail' : replay ? 'empty' : 'skip';
        diag('recovery', code, outcome, {
          ...battleTrace(partial), replay: !!replay, reports: reports.length, estimated: partial.result !== 'incomplete',
        });
      }
      pending.push(partial);
    }
  }
  if (!pending.length) return resolved;

  let failure: ReadIssue | undefined;
  const temp = replayParser.parseReplay(path.join(replaysDir, 'temp.wotreplay'), reason => { failure = reason; });
  let matched = false;
  if (temp && temp.result !== 'incomplete' && temp.playerAccountId === accountId && temp.region === region) {
    for (const partial of pending) {
      if (partial.tankKey !== temp.tankKey || partial.playedAt !== temp.playedAt ||
          (partial.replay && !compatible(partial.replay, temp))) continue;
      if (cacheService.resolvePartialBattle(accountId, partial.arenaId, { ...temp, id: 0, accountId, region })) {
        diag('recovery', 'saved-temp', 'ok', battleTrace(partial));
        matched = true;
        resolved++;
        break;
      }
    }
  }
  if (!matched) {
    const active = inspectAll || pending.some(b => b.playedAt > recent);
    const outcome = failure && failure !== 'missing' ? 'warn' : active ? 'empty' : 'detail';
    diag('recovery', failure ? 'temp-' + failure : 'temp-unmatched', outcome,
      { temp: !!temp, full: !!temp && temp.result !== 'incomplete', owner: temp?.playerAccountId === accountId,
        region: temp?.region === region, tank: pending.some(b => b.tankKey === temp?.tankKey),
        match: pending.some(b => b.playedAt === temp?.playedAt), count: pending.length });
  }
  return resolved;
}
