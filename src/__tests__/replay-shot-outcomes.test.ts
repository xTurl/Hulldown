import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Match, Recording } from '../main/services/spatial/analysis';
import { readBattleMap } from '../main/services/spatial/read';
import { attachOutcomes } from '../main/services/spatial/shot-outcomes';
import type { RecordingEvents } from '../shared/types/battle-map';
import { mapPackages } from './game-package-fixture';
import { BLOCK0_NORMAL, buildReplayBuffer } from './replay-fixture';

const reader = new WebAssembly.Module(new Uint8Array(readFileSync('assets/replay-reader.wasm')));

interface ReplayOptions {
  omitEnemy?: number;
  installed?: { build: number; packages: Awaited<ReturnType<typeof mapPackages>> };
}

// Keep the real file, roster, terrain and duel checks. Only the packet decoder
// is stubbed, so no client recording or installed game is needed.
function replay(recording: Recording, overrides: object = {}, { omitEnemy, installed }: ReplayOptions = {}) {
  const setup = { ...BLOCK0_NORMAL, battleType: 1, mapName: '01_test',
    clientVersionFromExe: '2.4.2.0', clientVersionFromXml: 'v.2.4.2.0 #123' };
  const match: Match = {
    accountId: setup.playerID, arenaId: '42', region: 'EU', playedAt: new Date(2026, 3, 3, 12, 16, 9).getTime(),
    tankKey: setup.playerVehicle, shots: 3, lifeTime: 10, duration: 10, damageReceived: 0, directFire: true,
  };
  const tanks = Array.from({ length: 30 }, (_, i) => ({
    accountDBID: i ? 1000 + i : match.accountId, typeCompDescr: 50 + i, team: i < 15 ? 1 : 2,
    health: 500, lifeTime: 10, killerID: 0, shots: i ? 0 : 3, damageReceived: 0,
  }));
  const roster = Object.fromEntries(tanks.map(({ team }, i) => [i + 1,
    { team, vehicleType: i ? 'usa:A1_Sample' : 'germany:G123_E100' }]));
  if (omitEnemy) delete roster[omitEnemy];
  const personal = {
    ...tanks[0], maxHealth: 500, kills: 0, damageDealt: 0, piercings: 0,
    directHits: 1, directEnemyHits: 1, directTeamHits: 0, explosionHits: 0,
    details: { '(16, 0)': { damageDealt: 0, damageReceived: 0, directHits: 1, directHitsReceived: 0, piercings: 0 } },
    ...overrides,
  };
  const report = { arenaUniqueID: match.arenaId, common: { bonusType: 1, duration: match.duration },
    personal: { 50: personal }, vehicles: Object.fromEntries(tanks.map((v, i) => [i + 1, [v]])) };
  const root = mkdtempSync(join(tmpdir(), 'hd-shots-'));
  const dir = join(root, 'replays'), filename = 'test.wotreplay';
  const instance = vi.spyOn(WebAssembly, 'Instance');
  try {
    mkdirSync(dir);
    if (installed) {
      const folder = join(root, 'res', 'packages');
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(root, 'version.xml'), `<version>v.2.4.2.0 #${installed.build}</version>`);
      writeFileSync(join(folder, 'scripts.pkg'), installed.packages.scripts);
      writeFileSync(join(folder, '01_test.pkg'), installed.packages.map);
    }
    writeFileSync(join(dir, filename), Buffer.concat([buildReplayBuffer(setup, [report, roster]), Buffer.alloc(20)]));
    const bytes = Buffer.from(JSON.stringify(recording));
    const memory = new WebAssembly.Memory({ initial: 1 });
    new Uint8Array(memory.buffer).set(bytes);
    let next = bytes.length;
    instance.mockImplementation(class {
      exports = {
        memory,
        reserve(length: number) { next += length; return next - length; },
        read: () => BigInt(bytes.length) << 32n, // output starts at offset zero
      };
    });
    return readBattleMap({ dir, filename, match }, reader);
  } finally {
    instance.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
}

function tracers(): Recording {
  const data: Recording = [[], [2, 6, 6.01].map(t => [t, 0, 0, 0, 800, 0, 0]), [], []];
  data[12] = [[0, 16, 0]];
  data[14] = [[1, null], [2, null]];
  return data;
}

const noHits = { directHits: 0, directEnemyHits: 0, details: {} };

describe('open tracers in a full report without map files', () => {
  const enemy = { name: 'Sample', tankId: 65, slot: 1 };
  const hit = { time: 2, target: { ...enemy, dealt: 0 } };
  const duels = [{ ...enemy, dealt: 0, hits: 1, incoming: 0, pens: 0, taken: 0 }];

  it('counts a confirmed zero hit and requires at least four seconds after each remaining shot', () => {
    expect(replay(tracers())).toEqual({ status: 'events', events: {
      shots: [hit, { time: 6, outcome: 'miss' }, { time: 6.01 }], losses: [], duels,
    } });
  });

  it.each([
    ['friendly fire', { directTeamHits: 1 }],
    ['splash damage', { explosionHits: 1 }],
    ['missing explosion count', { explosionHits: undefined }],
    ['inconsistent direct hit total', { directHits: 2 }],
    ['inconsistent personal shot count', { shots: 4 }],
    ['missing duel evidence', { details: {} }],
  ])('keeps the shots but withholds a miss for %s', (_, changes) => {
    expect(replay(tracers(), changes)).toEqual({ status: 'events', events: {
      shots: [hit, { time: 6 }, { time: 6.01 }], losses: [], ...'details' in changes ? {} : { duels },
    } });
  });

  it('accepts a zero hit count without duels only with a complete enemy roster', () => {
    const data = tracers();
    data[12] = [];
    data[14]!.push([0, null]);
    expect(replay(data, noHits)).toEqual({ status: 'events', events: {
      shots: [{ time: 2, outcome: 'miss' }, { time: 6, outcome: 'miss' }, { time: 6.01 }], losses: [],
    } });
    expect(replay(data, noHits, { omitEnemy: 16 })).toEqual({ status: 'events', events: {
      shots: [{ time: 2 }, { time: 6 }, { time: 6.01 }], losses: [],
    } });
  });
});

describe('surface impacts', () => {
  it('uses the installed terrain and base positions only for the recorded build, isolating a damaged tile', async () => {
    const packages = await mapPackages();
    const data = tracers();
    data[0] = Array.from({ length: 11 }, (_, i) => [i, 0, 0, 0]);
    data[12] = [];
    // At x = -100 the ground is -1.5 m. Halfway to the next sample it rises to -0.75 m.
    const halfway = -100 + 100 / 128;
    data[14] = [[0, [2, [0, 1, 0]]], [1, [2, [halfway, -.75, 0]]], [2, [2, [halfway, 0, 0]]]];
    const read = (build: number) => replay(data, noHits, { installed: { build, packages } });
    const matched = read(123);
    expect(matched).toMatchObject({
      status: 'ready', olderMap: false, size: 400,
      bases: [{ x: .25, y: .25 }, { x: .75, y: .75 }],
      events: { shots: [{ outcome: 'stone' }, { outcome: 'ground' }, { outcome: 'obstacle' }] },
    });
    const newer = read(124);
    expect(newer).toMatchObject({
      status: 'ready', olderMap: true, size: 400,
      events: { shots: [{ outcome: 'stone' }, { outcome: 'stone' }, { outcome: 'stone' }] },
    });
    expect(newer).not.toHaveProperty('bases');
  });

  it('applies the 8 cm ground and 50 cm obstacle thresholds to stone at the actual impact coordinates', () => {
    const heights = [-1, -.081, -.08, .08, .081, .5, .501];
    const shots: RecordingEvents['shots'] = heights.map((_, time) => ({ time }));
    attachOutcomes(shots, heights.map((y, i) => [i, [2, [10, y, -20]]]), 20, 0,
      (x, z) => x === 10 && z === -20 ? 0 : undefined);
    expect(shots.map(s => s.outcome)).toEqual(['stone', 'stone', 'ground', 'ground', 'stone', 'stone', 'obstacle']);
  });

  it('retains the material for unknown elevation and leaves unsupported surfaces unresolved even with zero hits', () => {
    const shots = [{ time: 1 }, { time: 2 }, { time: 3 }];
    attachOutcomes(shots, [[0, [2, [5, 5, 5]]], [1, [99, [1, 0, 1]]], [2, [7, [1, 0, 1]]]], 20, 0, () => NaN);
    expect(shots).toEqual([{ time: 1, outcome: 'stone' }, { time: 2 }, { time: 3, outcome: 'ground' }]);
  });

  it.each([-1, 0.5, 2])('rejects the entire list when a later index %s is invalid', index => {
    const shots = [{ time: 1, ammo: 'AP' as const }, { time: 2 }];
    attachOutcomes(shots, [[0, [10, [2, 0, 3]]], [index, null]], 20, 0);
    expect(shots).toEqual([{ time: 1, ammo: 'AP' }, { time: 2 }]);
  });
});
