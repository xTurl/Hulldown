import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readWotData } from '../main/services/wot-binary';
import { cacheRoot, matchReport, parseDossiers, parseReport } from '../main/services/wot-cache';
import type { ParsedBattle } from '../main/services/replay-parser';

// Minimal synthetic data. Never commit real game files, account IDs or player rosters.
function encode(v: unknown): Buffer {
  if (v === null) return Buffer.from('N');
  if (typeof v === 'number') {
    const b = Buffer.alloc(5);
    b[0] = 0x4a;
    b.writeInt32LE(v, 1);
    return b;
  }
  if (typeof v === 'bigint') {
    const b = Buffer.alloc(10);
    b.set([0x8a, 8]);
    b.writeBigInt64LE(v, 2);
    return b;
  }
  if (Buffer.isBuffer(v)) {
    const head = Buffer.alloc(5);
    head[0] = 0x54;
    head.writeUInt32LE(v.length, 1);
    return Buffer.concat([head, v]);
  }
  if (Array.isArray(v)) return Buffer.concat([Buffer.from('('), ...v.map(encode), Buffer.from('t')]);
  if (v instanceof Map) return Buffer.concat([Buffer.from('}('), ...[...v].flatMap(([k,x]) => [encode(k), encode(x)]), Buffer.from('u')]);
  throw Error('Unsupported test fixture');
}

function stream(value: unknown) {
  return Buffer.concat([Buffer.from([128, 2]), encode(value), Buffer.from('.')]);
}

const arena = 2345678901234567891n;
function report(schema = -1321852567) {
  const personal = Array(253).fill(null);
  Object.assign(personal, { 0: schema, 3: 15000, 19: 1200, 23: 130, 24: 10, 65: 42, 66: 7,
    70: 1, 224: 3000, 225: [2000, 0], 226: [500, 0, 0] });
  const common = Array(21).fill(null);
  Object.assign(common, { 0: 70470436, 2: 100, 3: 1, 6: 210, 7: 1 });
  const players = new Map(Array.from({ length: 30 }, (_, i) => [42 + i, Array(7).fill(null)]));
  const teams = new Map(Array.from({ length: 30 }, (_, i) => [100 + i, []]));
  return stream([1, [arena, null, deflateSync(stream(new Map([[7, personal]]))),
    deflateSync(stream([common, players, teams, null]))]]);
}

describe('WoT binary files', () => {
  it('reads report costs, teams and uint64 IDs without rounding', () => {
    const r = parseReport(report(), String(arena));
    expect(r.stats).toMatchObject({ tankId: 7, arenaId: String(arena), result: 'win', damage: 1200, assist: 140, netCredits: 9500 });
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
    raw.writeUInt32LE(17345, 160);
    const input = () => stream([24, new Map([[[2, 7], [555, raw]]])]);
    expect(parseDossiers(input())[0]).toMatchObject({ capturedAt: 555000, battles: 6, wins: 4, draws: 2, damageDealt: 17345 });
    raw[0]++;
    expect(parseDossiers(input())).toEqual([]);
  });
  it.skipIf(process.platform === 'win32')('follows a custom Steam library to the matching Proton prefix', () => {
    expect(cacheRoot('/games/steamapps/common/World of Tanks/eu/replays')).toContain('/games/steamapps/compatdata/1407200/pfx/');
    expect(cacheRoot('/tmp/replays')).toBeUndefined();
  });
});
