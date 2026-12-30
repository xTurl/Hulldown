import { describe, expect, it, vi } from 'vitest';
import type { Opponents } from '../main/services/replay-evidence';
import { analyseRecording, type Match, type Recording } from '../main/services/spatial/analysis';
import type { MapFiles } from '../main/services/spatial/map-files';
import { incomingContext, shotBeforeHit } from '../shared/utils/firing-position';

const match: Match = { accountId: 1, region: 'EU', arenaId: '42', tankKey: 'usa:test', playedAt: 0,
  shots: 0, lifeTime: 5, duration: 10, damageReceived: 450, directFire: true };
const bounds = { top: 500, left: -500, size: 1000 };
const enemy = { key: 'poland:Pl21_CS_63', tankId: 7, incoming: 1, taken: 400, dealt: 0, hits: 0, pens: 0 };
const opponents: Opponents = new Map([[16, enemy], [17, { ...enemy, taken: 50 }]]);
function example(): Recording {
  return [
    Array.from({ length: 51 }, (_, i) => [i / 10, 0, 10, 0]), [], [],
    [[2, 500, 100, 16, 0], [3, 100, 50, 17, 2]],
    [[2, 16], [3, 17]],
    [[16, 123, 0, [1.9, 200, 12, 0, -1000, 0, 0], 10, [1.8, 201, 10, 0]]],
  ];
}
function analyse(data = example(), rivals = opponents, unseen = 0, rocks?: MapFiles['rocks'], old = false) {
  return analyseRecording(data, match, { bounds, rocks }, old, rivals, unseen)!;
}

describe('damaging direct hits', () => {
  it('keeps zeroes separate from HP changes and rejects excess direct hits per attacker', () => {
    const data = example();
    const teams = { playerMaxHp: 500, enemies: new Map([[16, { ...enemy, until: 5 }]]) };
    const read = (incoming: number) => analyseRecording(data, match, { bounds }, false,
      new Map(opponents).set(16, { ...enemy, incoming }), 0, teams)!;
    const baseline = read(1);
    data[4] = [[1.5, 16, [[3, 1]]], [2, 16, null]];
    const withBlock = read(2);
    expect(withBlock.events?.zeroHits).toEqual([{ time: 1.5, attacker: { name: 'CS-63', tankId: 7 }, effects: ['blocked'] }]);
    expect(withBlock.incoming).toEqual(baseline.incoming);
    expect(withBlock.health).toEqual(baseline.health);
    expect(withBlock.events?.losses).toEqual(baseline.events?.losses);
    expect(read(1).events?.zeroHits).toBeUndefined();
    data[4] = [[2, 16, [[1, 1]]]];
    expect(read(1).incoming).toEqual([]);
    expect(read(1).events?.zeroHits).toBeUndefined();
  });

  it('keeps only the layers supported by complete events', () => {
    const data = example();
    Object.assign(data[5]![0], { 3: null });
    expect(analyse(data).incoming).toEqual([{ name: 'CS-63', tankId: 7, lossIndex: 0, time: 2, lost: 400, x: .5, y: .5 }]);
    Object.assign(data[4]!, { 0: null });
    expect(analyse(data)).toMatchObject({ status: 'ready', incoming: [], shotsVerified: true });
  });
  it('uses the independent launch observation, even without own shots, and omits secondary losses', () => {
    const data = analyse();
    expect(data.incoming).toEqual([{ name: 'CS-63', tankId: 7, lossIndex: 0, time: 2, lost: 400, x: .5, y: .5, from: { x: .701, y: .5 } }]);
    expect(incomingContext(data, 0)).toMatchObject({ direction: 90, range: 201, angle: undefined });
    const input = example();
    input[2].push(1);
    expect(analyse(input)).toMatchObject({ shotsVerified: false, incoming: data.incoming });
  });
  it('requires both impact and HP evidence from the same vehicle, and reconciles every enemy separately', () => {
    const a = example();
    a[4]![0][1] = 17;
    expect(analyse(a).incoming).toEqual([]);
    const b = example();
    b[4]![0][0] = 2.2;
    expect(analyse(b).incoming).toEqual([]);
    const c = example();
    c[3][0][3] = 17;
    c[3][1][3] = 16;
    expect(analyse(c).incoming).toEqual([]);
    const d = example();
    d[3][0][2] = 101;
    expect(analyse(d).incoming).toEqual([]);
    expect(analyse(example(), new Map(opponents).set(16, { ...enemy, incoming: 0 })).incoming).toEqual([]);
    expect(analyse(example(), new Map()).incoming).toEqual([]);
  });
  it('keeps the tank and damage but withholds ambiguous, stale, impossible or ricochet directions', () => {
    const changes: ((input: Recording) => void)[] = [
      a => { a[5] = []; },
      a => { a[5]![0][0] = 17; },
      a => { a[5]![0][2] = 1; },
      a => { a[5]![0][3][0] = 2.1; },
      a => { a[5]![0][3][4] = 1000; },
      a => { a[5]![0][3][5] = 100; },
      a => { a[5]![0][3][6] = 100; },
      a => { a[5]![0][4] = NaN; },
      a => { a[5]![0][5] = null; },
      a => { a[5]![0][5]![0] = 1.1; },
      a => { a[5]![0][5]![0] = 2; },
      a => { a[5]![0][5]![1] = 250; },
      a => { const duplicate = structuredClone(a[5]![0]); duplicate[1] = 456; a[5]!.push(duplicate); },
    ];
    for (const change of changes) {
      const input = example();
      change(input);
      const result = analyse(input);
      expect(result.incoming[0]).toMatchObject({ name: 'CS-63', lost: 400 });
      expect(result.incoming[0].from).toBeUndefined();
      expect(incomingContext(result, 0)).toBeUndefined();
    }
  });
  it('never draws two directions for one projectile', () => {
    const a = example();
    a[3] = [[2, 500, 300, 16, 0], [2.1, 300, 100, 16, 0], [3, 100, 50, 17, 2]];
    a[4]!.push([2.1, 16]);
    const hits = analyse(a, new Map(opponents).set(16, { ...enemy, incoming: 2 })).incoming;
    expect(hits.map(hit => hit.from)).toEqual([undefined, undefined]);
  });
  it('skips rock files on mismatched builds, unknown directions or contradictory unseen totals', () => {
    const rocks = vi.fn<NonNullable<MapFiles['rocks']>>(() => [2, 8, 12, 6]);
    expect(analyse(example(), opponents, 0, rocks, true).incoming[0].from).toBeDefined();
    expect(analyse(example(), opponents, 51, rocks).incoming[0].from).toBeUndefined();
    expect(rocks).not.toHaveBeenCalled();
    const data = analyse(example(), opponents, 50, rocks);
    expect(data.incoming[0].rock).toEqual({ x: .508, y: .494 });
    expect(incomingContext(data, 0)?.rock).toEqual({ left: true, metres: 10 });
  });
  it('separates incoming angles from the direction of your gun and links only the correct firing window', () => {
    const data = analyse(), hit = data.incoming[0];
    data.shots = [{ time: 1, x: .5, y: .5, bearing: 150, lost: 400 }];
    expect(shotBeforeHit(data.shots, hit)).toBe(0);
    expect(incomingContext(data, 0)?.angle).toBe(-60);
    data.shots[0].x = .55;
    expect(incomingContext(data, 0)?.angle).toBeUndefined();
    data.shots.push({ time: 2, x: .5, y: .5, bearing: 0 });
    expect(shotBeforeHit(data.shots, hit)).toBeUndefined();
    data.incoming.push({ ...hit, time: 12, from: { x: .5, y: .3 } });
    expect(incomingContext(data, 1)?.otherSector).toBe('F8');
    data.incoming[1].time = 15;
    expect(incomingContext(data, 1)?.otherSector).toBeUndefined();
  });
});
