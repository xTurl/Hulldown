import { afterEach, expect, it, vi } from 'vitest';
import { tmpdir } from 'node:os';
import { MINUTE } from '../shared/utils/time';
import { scanReplayDirectory, resetScanState } from '../main/services/replay-scan';
import { backfillAbandonedBattles } from '../main/services/abandoned-backfill';

const start = new Date(2026, 11, 23, 14).getTime();
const config = { accountId: 123, username: 'Test', region: 'EU', replaysDir: tmpdir(), autoRefresh: true };
vi.mock('../main/services/wot-cache', () => ({ readLocalCache: () => ({ reports: [], dossiers: [] }) }));
vi.mock('../main/services/dossier', () => ({ saveDossiers: () => 0, recoverSingleBattles: () => 0 }));
vi.mock('../main/services/repos/battles-repo', () => ({
  importedSince: () => ({ added: 0 }), lastBattleRowId: () => 0,
}));
vi.mock('../main/services/replay-parser', () => ({
  scanReplays: async () => ({ added: 0, skipped: 0, errors: 0 }),
}));
vi.mock('../main/services/cache', () => ({
  getLastScanTime: () => start, setLastScanTime: vi.fn(),
  cleanupPartialBattles: () => 0, getPartialBattles: () => [],
  getUnresolvedAbandonedBattles: () => [
    { tankKey: '7', playedAt: start - 2 * MINUTE },
    { tankKey: '8', playedAt: start - 40 * MINUTE },
  ],
}));
vi.mock('../main/services/wg-data', () => ({
  WG_API_KEY: 'mock-configured', beginWgRead: () => () => {}, restoreVehicleLookups: vi.fn(),
  getWgData: vi.fn(), resolveTankId: Number,
}));
vi.mock('../main/services/abandoned-backfill', () => ({
  backfillAbandonedBattles: vi.fn(async () => ({ resolved: 0, countersChanged: true })),
}));

afterEach(() => {
  resetScanState(config.accountId);
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('refreshes recent gaps once per minute, checks all every five minutes and honors manual scans', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
  await expect(scanReplayDirectory(config)).resolves.toMatchObject({ backfilled: 0, countersChanged: true });
  clock.mockReturnValue(start + MINUTE / 2);
  await scanReplayDirectory(config);
  clock.mockReturnValue(start + MINUTE);
  await scanReplayDirectory(config);
  clock.mockReturnValue(start + 5 * MINUTE);
  await scanReplayDirectory(config);
  await scanReplayDirectory(config, true);
  expect(vi.mocked(backfillAbandonedBattles).mock.calls.map(call => call[1]))
    .toEqual([[7, 8], [7], [7, 8], [7, 8]]);
});

it('does not throttle another region using the same account number', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(start);
  await scanReplayDirectory(config);
  await scanReplayDirectory({ ...config, region: 'NA' });
  expect(backfillAbandonedBattles).toHaveBeenCalledTimes(2);
});
