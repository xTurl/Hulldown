import { applyReplayNames } from './spatial/display-names';
import { AsyncLocalStorage } from 'node:async_hooks';
import { diag } from './diagnostics';
import { battleTrace } from './recovery-log';
import { directFire } from '../coach/insights';
import { Worker } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { AppConfig, BattleRecord } from '../../shared/types';
import type { BattleMapResult } from '../../shared/types/battle-map';
import { canReadBattleMap, canReadRecordingEvents } from '../../shared/utils/training';
import { getBattleByArenaId } from './repos/battles-repo';
import { indexedReplay } from './replay-parser';
import type { MapRequest } from './spatial/read';
import { getVehicle, resolveTankId } from './wg-data';

export function mapRequest({ accountId, region, replaysDir: dir }: AppConfig, b: BattleRecord): MapRequest {
  const { arenaId, playedAt, tankKey, damageReceived, shots, duration, lifeTime } = b;
  const recordingOnly = canReadRecordingEvents(b);
  const type = getVehicle(b.tankId ?? resolveTankId(tankKey, b.tankName))?.type;
  return {
    dir, filename: indexedReplay(dir, accountId, region, arenaId, b.source === 'report' || recordingOnly ? playedAt : undefined),
    recordingOnly: recordingOnly ? { mapName: b.mapName, battleType: b.battleType } : undefined,
    garage: !recordingOnly && b.source === 'report' ? { mapName: b.mapName, battleType: b.battleType, survived: b.survived } : undefined,
    match: { accountId, region, arenaId, playedAt, tankKey, damageReceived, shots, duration, lifeTime,
      directFire: directFire({ tankType: type }) },
  };
}

let active: { cancel: () => void; worker: Worker; key: string; result: Promise<BattleMapResult> } | undefined;

// Playback analyses one battle at a time. Map history has its own worker.
export async function getBattleMap(config: AppConfig, arenaId: string): Promise<BattleMapResult> {
  const { accountId, region, replaysDir: dir } = config;
  const b = getBattleByArenaId(accountId, arenaId, region);
  const recordingOnly = b && canReadRecordingEvents(b);
  if (!dir || !b || (!canReadBattleMap(b) && !recordingOnly)) {
    diag('map','ineligible','skip');
    return { status: 'missing' };
  }
  diag('map','selected','detail',battleTrace(b));
  const request = mapRequest(config, b);
  const key = JSON.stringify(request);

  if (active?.key === key) return active.result;
  active?.cancel();
  const start = Date.now();
  let reader: Buffer;
  try {
    reader = readFileSync(path.join(__dirname, 'replay-reader.wasm'));
  } catch {
    diag('map','wasm-read','error');
    return {status:'unavailable'};
  }
  let worker: Worker;
  try {
    worker = new Worker(path.join(__dirname, 'map-worker.cjs'), {
      workerData: { request, reader },
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
  } catch {
    diag('map','worker-start','error');
    return {status:'unavailable'};
  }
  let cancel!: () => void;
  const result = new Promise<BattleMapResult>(resolve => {
    let done = false;
    function finish(code:string, outcome:'ok'|'cancel'|'timeout'|'error'|'empty'|'warn', map:BattleMapResult = {status:'unavailable'}) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      diag('map',code,outcome,{durationMs:Date.now()-start,
        ...(map.status==='ready'?{shots:map.shots.length,incoming:map.incoming.length,stale:map.olderMap}: {})});
      resolve(map);
    }
    const timer = setTimeout(() => finish('worker-limit','timeout'), 7000);
    // Keep cancellation on the operation being cancelled, even when called by a later IPC.
    cancel = AsyncLocalStorage.bind(() => finish('worker-replaced','cancel'));
    worker.once('message', (message: { map:BattleMapResult; failure?: 'wasm-invalid'|'analysis-failed' }) => {
      if (done) return;
      const {map,failure} = message;
      applyReplayNames(map, id => getVehicle(id)?.name);
      if (map.status === 'ready') {
        map.playerModel = getVehicle(b.tankId)?.name || map.playerModel;
        for (const tank of [...map.contacts ?? [], ...map.allies ?? []]) {
          const vehicle = getVehicle(tank.tankId);
          if (!tank.slot) tank.name = vehicle?.name || tank.name;
          if ('samples' in tank && vehicle?.type) tank.tankType ??= vehicle.type;
        }
      }
      finish(failure ?? map.status, map.status === 'ready' || map.status === 'events' ? 'ok' : map.status === 'unavailable' ? 'error'
        : map.status === 'map-missing' ? 'warn' : 'empty', map);
    });
    worker.once('error', () => finish('worker-crash','error'));
    worker.once('exit', () => finish('worker-exit','error'));
  }).finally(() => {
    if (active?.worker === worker) active = undefined;
    void worker.terminate();
  });
  active = { worker, key, result, cancel };
  return result;
}
