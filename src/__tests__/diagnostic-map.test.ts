import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { getBattleMap } from '../main/services/battle-map';

const diag = vi.hoisted(() => vi.fn());
const workers: EventEmitter[] = [];
vi.mock('../main/services/diagnostics', () => ({ diag, battleLabel: () => 1 }));
vi.mock('../main/services/repos/battles-repo', () => ({
  getBattleByArenaId: (_accountId: number, arenaId: string) => ({
    arenaId,
    source: 'replay',
    bonusType: 1,
    result: 'win',
    lifeTime: 10,
    duration: 20,
    playedAt: 0,
    tankKey: 'T',
    tankId: 1,
  }),
}));
vi.mock('../main/services/replay-parser', () => ({ indexedReplay: () => undefined }));
vi.mock('../main/services/wg-data', () => ({ getVehicle: (id: number) => id === 42 ? { name: 'IS-7' } : undefined }));
vi.mock('node:fs', () => ({ readFileSync: () => Buffer.alloc(1) }));
vi.mock('node:worker_threads', () => ({
  Worker: class extends EventEmitter {
    constructor() {
      super();
      workers.push(this);
    }
    terminate() {
      this.emit('exit', 1);
    }
  },
}));
const open = (key: string) =>
  getBattleMap({ accountId: 1, region: 'EU', username: 'test', autoRefresh: false, replaysDir: 'example' }, key);
afterEach(() => {
  vi.useRealTimers();
  diag.mockClear();
  workers.length = 0;
});

it('cancels the previous worker once without reporting its intentional exit as a crash', async () => {
  const first = open('a');
  const second = open('b');
  workers[1].emit('message', { map: { status: 'ready', incoming: [], shots: [] } });
  await Promise.all([first, second]);
  expect(diag.mock.calls.map(([, code, result]) => [code, result])).toEqual([
    ['selected', 'detail'],
    ['selected', 'detail'],
    ['worker-replaced', 'cancel'],
    ['ready', 'ok'],
  ]);
});

it('logs event-only reads without including shot times or damage values', async () => {
  const task = open('events');
  const map = { status: 'events', events: {
    shots: [{ time: 12.4, target: { name: 'Test', dealt: 100 } }], losses: [{ time: 23.2, lost: 450 }],
    zeroHits: [{ time: 24.7, attacker: { name: 'Fallback', tankId: 42 }, effects: ['ricochet'] }],
  } };
  workers.at(-1)!.emit('message', { map });
  expect(await task).toEqual(map);
  expect(map.events.zeroHits[0].attacker.name).toBe('IS-7');
  expect(diag).toHaveBeenLastCalledWith('map', 'events', 'ok', { durationMs: expect.any(Number) });
});

it('separates the seven second deadline, worker crash, missing terrain and unsupported recording', async () => {
  vi.useFakeTimers();
  const stalled = open('a');
  vi.advanceTimersByTime(7000);
  await stalled;
  const crash = open('b');
  workers.at(-1)!.emit('error', new Error('private data'));
  await crash;
  for (const status of ['map-missing', 'unsupported']) {
    const current = open(status);
    workers.at(-1)!.emit('message', { map: { status } });
    await current;
  }
  expect(diag.mock.calls.filter(([, code]) => code !== 'selected').map(([, code, result]) => [code, result])).toEqual([
    ['worker-limit', 'timeout'],
    ['worker-crash', 'error'],
    ['map-missing', 'warn'],
    ['unsupported', 'empty'],
  ]);
});
