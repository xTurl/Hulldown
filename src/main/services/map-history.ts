import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { AppConfig, SessionQuery } from '../../shared/types';
import type { MapHistory } from '../../shared/types/battle-map';
import type { VisitRequest } from './spatial/history';
import { canReadBattleMap, hasBattleCoach } from '../../shared/utils/training';
import { reviewWindow } from './review-window';
import { getReviewPage } from './repos/battles-repo';
import { getVehicle, resolveTankId } from './wg-data';
import { mapRequest } from './battle-map';

let active: Worker | undefined;

// Limit disk work to one selected map. Superseding a history request must
// never cancel playback of an individual battle.
export async function getMapHistory(config: AppConfig, mapName: string, days: 0 | 1 | 3 | 7 | 30): Promise<MapHistory> {
  const { accountId, region, replaysDir } = config;
  const query: SessionQuery = { period: days || 'all', mapName, reportsOnly: true, limit: 30 };
  const window = reviewWindow(accountId, query, new Date(), region);
  const { rows } = getReviewPage(window, query, 30);
  const batch: VisitRequest[] = rows.filter(hasBattleCoach).filter(canReadBattleMap).map(b => ({
    id: b.id, tank: b.tankName, mode: b.battleType, result: b.result, playedAt: b.playedAt,
    type: getVehicle(b.tankId ?? resolveTankId(b.tankKey, b.tankName))?.type ?? 'unknown',
    request: mapRequest(config, b),
  }));
  if (!replaysDir || !batch.length) return { checked: rows.length, visits: [] };
  const reader = readFileSync(path.join(__dirname, 'replay-reader.wasm'));
  if (active) void active.terminate();
  const worker = new Worker(path.join(__dirname, 'map-worker.cjs'), {
    workerData: { reader, batch }, resourceLimits: { maxOldGenerationSizeMb: 192 },
  });
  active = worker;
  return new Promise<MapHistory>((resolve, reject) => {
    const failed = () => reject(new Error('Could not read the selected recordings.'));
    const timer = setTimeout(failed, 30000);
    worker.once('exit', () => { clearTimeout(timer); failed(); });
    worker.once('error', failed);
    worker.once('message', ({ history }: { history?: MapHistory }) => {
      clearTimeout(timer);
      if (history) resolve({ ...history, checked: rows.length });
      else failed();
    });
  }).finally(() => {
    if (active === worker) active = undefined;
    void worker.terminate();
  });
}
