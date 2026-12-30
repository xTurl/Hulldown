import { EventEmitter } from 'node:events';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getLocalBattleDebrief } from '../main/coach/local-coach';
import { getBattleMap } from '../main/services/battle-map';
import { closeDb } from '../main/services/db';
import { training } from '../main/services/drills';
import { scanReplays } from '../main/services/replay-parser';
import {
  applyAbandonedBackfill, getBattleByArenaId, getPartialBattles, insertBattles, resolvePartialBattle,
} from '../main/services/repos/battles-repo';
import type { MapRequest } from '../main/services/spatial/read';
import { BLOCK0_NORMAL, buildReplayBuffer } from './replay-fixture';

vi.mock('electron', () => ({ app: { getPath: () => ':memory:', isPackaged: false } }));
vi.mock('better-sqlite3', () => import('./sqlite'));
// Capture the request at the worker boundary. A recording alone can supply events.
const requests: MapRequest[] = [];
const playback = { status: 'events', events: { shots: [{ time: 12 }], losses: [] } };
vi.mock('node:fs', async original => {
  const fs = await original<typeof import('node:fs')>();
  return { ...fs, readFileSync: (...args: Parameters<typeof fs.readFileSync>) =>
    String(args[0]).endsWith('replay-reader.wasm') ? Buffer.alloc(1) : fs.readFileSync(...args) };
});
vi.mock('node:worker_threads', () => ({
  Worker: class extends EventEmitter {
    constructor(_path: string, { workerData }: { workerData: { request: MapRequest } }) {
      super();
      requests.push(workerData.request);
      queueMicrotask(() => this.emit('message', { map: playback }));
    }
    terminate() { this.emit('exit', 0); }
  },
}));

const config = { accountId: BLOCK0_NORMAL.playerID, region: 'EU', replaysDir: '', username: 'test', autoRefresh: false };
const { accountId, region } = config;
let partial: string;
const scan = () => scanReplays(config.replaysDir, accountId, new Set(),
  rows => insertBattles(rows.map(row => ({ ...row, id: 0 }))), undefined, region);

beforeEach(async () => {
  config.replaysDir = mkdtempSync(join(tmpdir(), 'hd-recording-'));
  const file = join(config.replaysDir, 'original.wotreplay');
  writeFileSync(file, buildReplayBuffer({ ...BLOCK0_NORMAL, battleType: 1 }));
  await scan();
  const pending = getPartialBattles(accountId, region);
  expect(pending).toHaveLength(1);
  partial = pending[0].arenaId;
  renameSync(file, join(config.replaysDir, 'renamed.wotreplay'));
  await scan();
  expect(getPartialBattles(accountId, region)).toEqual(pending);
});

afterEach(() => {
  requests.length = 0;
  closeDb();
  rmSync(config.replaysDir, { recursive: true, force: true });
});

it('sends the renamed file to the worker before a garage report unlocks coaching and a drill attempt', async () => {
  const battle = getBattleByArenaId(accountId, partial, region)!;
  const goal = { key: battle.tankKey, name: battle.tankName, kind: 'damage' as const, target: 1000,
    title: 'Damage', instruction: 'Deal damage' };
  training(config, { type: 'start', goal, reference: null }, battle.playedAt - 1000);
  const attempts = () => training(config, { type: 'status' }, battle.playedAt + 600000)?.battles;
  const location = { mapName: 'Prokhorovka', battleType: 'Standard' };
  const recording = (arenaId: string) => ({
    filename: 'renamed.wotreplay', match: { accountId, region, arenaId, playedAt: battle.playedAt },
  });
  async function checkPlaybackOnly() {
    expect(await getBattleMap(config, partial)).toEqual(playback);
    const request = requests.shift();
    expect(request).toMatchObject({ ...recording(partial), recordingOnly: location });
    expect(request?.garage).toBeUndefined();
    expect(() => getLocalBattleDebrief(accountId, partial, region)).toThrow('complete battle result');
    expect(attempts()).toEqual([]);
  }
  await checkPlaybackOnly();
  applyAbandonedBackfill(accountId, partial, {
    result: 'win', damage: 2500, assist: 10, kills: 1, spotted: 0, droppedCapture: 0, xp: 800, survived: true,
  }, 'dossier');
  expect(getBattleByArenaId(accountId, partial, region)).toMatchObject({ statsEstimated: true, damage: 2500 });
  await checkPlaybackOnly();

  expect(resolvePartialBattle(accountId, partial, {
    ...battle, region, arenaId: '991', source: 'report', result: 'loss', damage: 800, duration: 300, lifeTime: 180,
  })).toBe(true);
  expect(await getBattleMap(config, partial)).toEqual({ status: 'missing' });
  expect(requests).toEqual([]);
  expect(await getBattleMap(config, '991')).toEqual(playback);
  expect(requests).toMatchObject([{ ...recording('991'), garage: { ...location, survived: false } }]);
  expect(requests[0].recordingOnly).toBeUndefined();
  expect(getLocalBattleDebrief(accountId, '991', region).rowId).toBe(battle.id);
  expect(attempts()).toMatchObject([{ arenaId: '991', damage: 800 }]);
});

it('does not start a recording reader for another account or region sharing the replay directory', async () => {
  expect(await getBattleMap({ ...config, region: 'NA' }, partial)).toEqual({ status: 'missing' });
  expect(await getBattleMap({ ...config, accountId: accountId + 1 }, partial)).toEqual({ status: 'missing' });
  expect(requests).toEqual([]);
  expect(await getBattleMap(config, partial)).toEqual(playback);
});
