/**
 * Replay scan orchestration: incremental scanning of the replay directory,
 * persistence of scan state, and resolution of partial battles (battles the
 * player left before the end, later rewritten by WoT with full stats).
 */
import fs from 'node:fs';
import { readLocalCache, matchReport, type LocalReport } from './wot-cache';
import { saveDossiers, recoverSingleBattles } from './dossier';
import { importedSince, lastBattleRowId } from './repos/battles-repo';
import path from 'path';
import * as cacheService from './cache';
import * as replayParser from './replay-parser';
import * as wgData from './wg-data';
import { backfillAbandonedBattles } from './abandoned-backfill';
import { MINUTE } from '../../shared/utils/time';
import type { AppConfig } from '../../shared/types';

export interface ScanResult extends replayParser.ScanResult {
  /** Abandoned battles whose stats were reconstructed from a local report or counters. */
  backfilled: number;
  countersChanged?: boolean;
  /** Subset of added battles still awaiting a result after reconciliation. */
  pending?: number;
}

const scans = new Map<number, { dir: string; region: string; full: boolean; promise: Promise<ScanResult> }>();
const lastRemoteAttempt = new Map<number, number>();

export function resetScanState(accountId: number): void {
  lastRemoteAttempt.delete(accountId);
  cacheService.setLastScanTime(accountId, 0);
}

export function scanReplayDirectory(config: AppConfig, full = false): Promise<ScanResult> {
  const running = scans.get(config.accountId);
  if (running?.dir === config.replaysDir && running.region === config.region && (!full || running.full)) return running.promise;
  // A full scan requested during a poll must actually revisit older files.
  // Chain it once and let subsequent pollers share the queued scan.
  const rescan = full || !!running;
  const start = () => scanOnce(config, rescan);
  const promise = (running ? running.promise.then(start, start) : start()).finally(() => {
    if (scans.get(config.accountId)?.promise === promise) scans.delete(config.accountId);
  });
  scans.set(config.accountId, { dir: config.replaysDir, region: config.region, full: rescan, promise });
  return promise;
}

async function scanOnce(config: AppConfig, full: boolean): Promise<ScanResult> {
  const { accountId, replaysDir } = config;
  if (!accountId || !replaysDir) return { added: 0, skipped: 0, errors: 0, backfilled: 0 };
  await fs.promises.access(replaysDir, fs.constants.R_OK);
  if (!(await fs.promises.stat(replaysDir)).isDirectory()) throw new Error('Choose a replay folder, not a file.');
  const started = Date.now();
  const last = full ? 0 : cacheService.getLastScanTime(accountId);
  const before = lastBattleRowId();
  // A replay's filename records its start time. Allow a full battle to finish.
  let changed = 0;
  const scan = await replayParser.scanReplays(
    replaysDir, accountId, new Set<string>(),
    batch => { changed += cacheService.insertBattles(batch.map(b => ({ ...b, id: 0, region: b.region ?? config.region }))); },
    last > 0 ? last - 30 * MINUTE : undefined,
    config.region,
  );
  const removed = cacheService.cleanupPartialBattles(accountId);
  const { reports, dossiers } = readLocalCache(config);
  const countersChanged = saveDossiers(accountId, dossiers, config.region) > 0;
  let backfilled = removed + resolvePendingPartials(config, reports);
  const { added } = importedSince(accountId, before);
  backfilled += Math.max(0, changed - added - removed);
  if (countersChanged || added || backfilled || !last) {
    backfilled += recoverSingleBattles(accountId, config.region);
  }
  cacheService.setLastScanTime(accountId, started);
  // Old unresolved replays should not cause a network request on every poll.
  if (wgData.WG_API_KEY && (added || started - (lastRemoteAttempt.get(accountId) ?? 0) >= 5 * MINUTE)) {
    lastRemoteAttempt.set(accountId, started);
    backfilled += await tryBackfillAbandoned(config);
  }
  const pending = added ? importedSince(accountId, before).pending : 0;
  return { ...scan, added, pending, backfilled, countersChanged };
}

/**
 * Attempts to reconstruct real stats for battles still stuck at `incomplete`
 * (player left before the replay's result block was written) by diffing WG
 * API cumulative tank stats across snapshots. Best-effort: network failures
 * or ambiguous windows are logged and skipped, never surfaced to the caller.
 */
async function tryBackfillAbandoned(config: AppConfig): Promise<number> {
  const pending = cacheService.getUnresolvedAbandonedBattles(config.accountId, config.region);
  if (pending.length === 0) return 0;

  try {
    // Ensures wgData's tag/name → tankId lookups are warm before resolveTankId is used.
    await wgData.getWgData(config);
    const tankIds = new Set<number>();
    for (const b of pending) {
      const tankId = wgData.resolveTankId(b.tankKey, b.tankName);
      if (tankId !== undefined) tankIds.add(tankId);
    }
    if (tankIds.size === 0) {
      console.warn(
        '[replay-scan] Could not resolve WG tank IDs for abandoned battles:',
        pending.map(b => `${b.tankName} (${b.tankKey})`).join(', '),
      );
      return 0;
    }
    return await backfillAbandonedBattles(config, [...tankIds]);
  } catch (e) {
    console.warn('[replay-scan] Abandoned battle backfill failed:', e instanceof Error ? e.message : e);
    return 0;
  }
}

/**
 * Re-parses any remaining partial battles by reading their original .wotreplay files.
 * The incremental scan's filename-date filter skips files whose name timestamp has moved
 * outside the safety window, even if WoT has since appended block1 to them.
 * Reading them directly here costs one stat+read per pending partial — negligible.
 * Returns the number of partials successfully resolved.
 */
function resolvePendingPartials(config: AppConfig, reports: LocalReport[]): number {
  const partials = cacheService.getPartialBattles(config.accountId, config.region);
  if (partials.length === 0) return 0;

  let resolved = 0;
  for (const partial of partials) {
    const filename = partial.arenaId.slice('partial_'.length);
    const filePath = path.join(config.replaysDir, `${filename}.wotreplay`);
    if (path.basename(filename) !== filename || !fs.existsSync(filePath)) continue;
    const reParsed = replayParser.parseReplay(filePath);
    if (!reParsed || reParsed.playerAccountId !== config.accountId || (reParsed.region && reParsed.region !== config.region) ||
        reParsed.playedAt !== partial.playedAt || reParsed.tankKey !== partial.tankKey) continue;
    const report = reParsed.result === 'incomplete' ? matchReport(reParsed, reports) : undefined;
    if (report || reParsed.result !== 'incomplete') {
      const updated = cacheService.resolvePartialBattle(config.accountId, partial.arenaId, {
        ...reParsed,
        ...(report ? { ...report.stats, source: 'report' } : {}),
        id: 0,
        accountId: config.accountId,
        region: config.region,
      });
      if (updated) resolved++;
    }
  }

  // Fallback: if WoT did not rewrite the dated file (observed on some Windows setups),
  // check temp.wotreplay — WoT appends block1 there when the server battle ends.
  const stillPartials = cacheService.getPartialBattles(config.accountId, config.region);
  if (stillPartials.length > 0) {
    const tempPath = path.join(config.replaysDir, 'temp.wotreplay');
    const tempParsed = fs.existsSync(tempPath) ? replayParser.parseReplay(tempPath) : null;
    if (tempParsed && tempParsed.playerAccountId === config.accountId &&
      (!tempParsed.region || tempParsed.region === config.region) && tempParsed.result !== 'incomplete') {
      for (const partial of stillPartials) {
        if (partial.tankKey === tempParsed.tankKey && partial.playedAt === tempParsed.playedAt) {
          const updated = cacheService.resolvePartialBattle(config.accountId, partial.arenaId, {
            ...tempParsed,
            id: 0,
            accountId: config.accountId,
            region: config.region,
          });
          if (updated) {
            resolved++;
            break;
          }
        }
      }
    }
  }

  return resolved;
}
