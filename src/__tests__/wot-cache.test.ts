import { arena, report, stream } from './wot-fixture';
import { describe, expect, it } from 'vitest';
import { readWotData } from '../main/services/wot-binary';
import { cacheRoot, matchReport, parseDossiers, parseReport } from '../main/services/wot-cache';
import type { ParsedBattle } from '../main/services/replay-parser';

describe('WoT binary files', () => {
  it('reads report costs, teams and uint64 IDs without rounding', () => {
    const r = parseReport(report(), String(arena));
    expect(r.stats).toMatchObject({ tankId: 7, arenaId: String(arena), result: 'win', damage: 1200, assist: 140, netCredits: 9500, ammoCost: 2000, consumableCost: 500 });
    expect(r.accountId).toBe(42);
    expect(r.vehicleIds).toHaveLength(30);
  });
  it('requires a unique match on account, time, game mode and the complete roster', () => {
    const r = parseReport(report(), String(arena));
    const replay = { playerAccountId: 42, playedAt: 110000, bonusType: 1, vehicleIds: r.vehicleIds } as ParsedBattle;
    expect(matchReport(replay, [r])).toBe(r);
    expect(matchReport(replay, [r, r])).toBeUndefined();
    for (const mismatch of [{ playerAccountId: 41 }, { playedAt: 200000 }, { bonusType: 27 }, { vehicleIds: ['999'] }]) {
      expect(matchReport({ ...replay, ...mismatch }, [r])).toBeUndefined();
    }
  });
  it('rejects mismatched identifiers and unknown versions', () => {
    expect(() => parseReport(report(), '1')).toThrow();
    expect(() => parseReport(report(12), String(arena))).toThrow();
  });
  it('distinguishes a draw from a missing winner and requires a real start and account', () => {
    expect(parseReport(report(undefined, 100, 42, 0), String(arena)).stats.result).toBe('draw');
    for (const data of [report(undefined, 100, 42, null), report(undefined, null), report(undefined, 100, 0)])
      expect(() => parseReport(data, String(arena))).toThrow();
  });
  it('skips empty tank identifiers and timestamps without losing the next tank', () => {
    const raw = Buffer.alloc(256);
    raw.set([117, 0, 72, 0, 56, 0]);
    raw.writeUInt32LE(6, 128);
    const rows = new Map<unknown, unknown>([
      [[2, null], [555, raw]], [[2, 8], [null, raw]], [[2, 9], null],
      [[2, 10], [Buffer.from('bad'), raw]], [[2, 7], [555, raw]],
    ]);
    expect(parseDossiers(stream([24, rows]))).toEqual([expect.objectContaining({ tankId: 7, capturedAt: 555000 })]);
  });
  it('refuses object constructors, truncated data, excess bytes and invalid memo references', () => {
    for (const opcodes of ['cos\nsystem\n.', 'R.', 'J.', 'NN.', 'N..', 'hA.', 't.']) {
      expect(() => readWotData(Buffer.concat([Buffer.from([128, 2]), Buffer.from(opcodes)]))).toThrow();
    }
  });
  it('reads only recognized random counters', () => {
    const raw = Buffer.alloc(256);
    raw.set([117, 0, 72, 0, 56, 0]);
    raw.writeUInt32LE(6, 128);
    raw.writeUInt32LE(4, 132);
    raw.writeUInt32LE(399, 148);
    raw.writeUInt32LE(315, 152);
    raw.writeUInt32LE(17345, 160);
    raw.writeUInt32LE(126765, 164);
    raw.writeUInt32LE(208, 228);
    raw.writeUInt32LE(110895, 236);
    const input = () => stream([24, new Map([[[2, 7], [555, raw]]])]);
    expect(parseDossiers(input())[0]).toMatchObject({
      capturedAt: 555000, battles: 6, wins: 4, draws: 2, damageDealt: 17345,
      combat: { shots: 399, hits: 315, pens: 208, damageReceived: 126765, damageBlocked: 110895 },
    });
    raw[0]++;
    expect(parseDossiers(input())).toEqual([]);
  });
  it('locates the vehicle clock after variable length blocks and rejects an inconsistent layout', () => {
    const raw = Buffer.alloc(196 + 56 + 167 + 12 + 18 + 9 + 1 + 144);
    for (const [index, size] of [[0, 117], [1, 72], [2, 56], [8, 167], [9, 12], [10, 18],
      [11, 9], [26, 1], [60, 144]]) raw.writeUInt16LE(size, 2 * index);
    raw.writeUInt32LE(6, 128);
    const clock = 431;
    raw.writeUInt32LE(1_600_000_000, clock);
    raw.writeUInt32LE(1_700_000_000, clock + 4);
    raw.writeUInt32LE(2150, clock + 8);
    const read = () => parseDossiers(stream([24, new Map([[[2, 7], [1_700_000_030, raw]]])]))[0];
    expect(read().timing).toEqual({ lastBattleAt: 1_700_000_000_000, totalLifeTime: 2150 });
    raw.writeUInt32LE(1_800_000_000, clock + 4);
    expect(read().timing).toBeUndefined();
    raw.writeUInt32LE(1_700_000_000, clock + 4);
    raw.writeUInt16LE(0, 120);
    expect(read().timing).toBeUndefined();
    expect(read().battles).toBe(6);
  });
  it.skipIf(process.platform === 'win32')('follows a custom Steam library to the matching Proton prefix', () => {
    expect(cacheRoot('/games/steamapps/common/World of Tanks/eu/replays')).toContain('/games/steamapps/compatdata/1407200/pfx/');
    expect(cacheRoot('/tmp/replays')).toBeUndefined();
  });
});

describe('platform-specific game data locations', () => {
  const roaming = 'C:\\Users\\Test User\\AppData\\Roaming';
  const env = { APPDATA: roaming };
  const windows = { platform: 'win32' as const, home: 'C:\\Users\\Test User', env };
  it.each([
    'C:\\Games\\World_of_Tanks_EU\\replays',
    'C:\\Program Files (x86)\\Steam\\steamapps\\common\\World of Tanks\\eu\\replays',
    'D:\\Gry Żółwia\\World of Tanks\\Moje powtórki',
  ])('uses the independent roaming directory for %s', folder => {
    const expected = roaming + '\\Wargaming.net\\WorldOfTanks';
    expect(cacheRoot(folder, windows)).toBe(expected);
    expect(cacheRoot(folder, { ...windows, env: {} })).toBe(expected);
  });

  it('resolves a custom Proton prefix independently of the test host', () => {
    const linux = { platform: 'linux' as const, home: '/home/example', env };
    expect(cacheRoot('/gry/Łódź/steamapps/common/World of Tanks/na/replays', linux))
      .toBe('/gry/Łódź/steamapps/compatdata/1407200/pfx/drive_c/users/steamuser/AppData/Roaming/Wargaming.net/WorldOfTanks');
  });
});
