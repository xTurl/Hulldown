import { describe, expect, it } from 'vitest';
import { recordingEvents, type Recording } from '../main/services/spatial/analysis';
import { shotEffects } from '../main/services/spatial/shot-effects';

describe('recorded zero-damage effects', () => {
  it('distinguishes uncertain penetration from module contact and confirmed damage on the same impact', () => {
    const points: [number, number][] = [[0, 1], [0, 2]];
    expect(shotEffects([points, null])).toEqual(['unconfirmed']);
    expect(shotEffects([points, 0x100100])).toEqual(['moduleHit']);
    expect(shotEffects([points, 0x100200])).toEqual(['moduleHit']);
    expect(shotEffects([points, 0x100600])).toEqual(['moduleDamaged']);
    expect(shotEffects([[[0, 1], [4, 2]], null])).toBeUndefined();
  });

  it('uses the specific opponent’s zero penetration total without assigning positive totals to individual shots', () => {
    const enemy = { key: 'sweden:S16_Test', tankId: 7, until: 10 };
    const teams = { enemies: new Map([[16, enemy], [17, enemy]]) };
    const data: Recording = [
      [[10, 0, 0, 0]], [[2, 0, 0, 0, 500, 0, 0], [5, 0, 0, 0, 500, 0, 0]], [], [],
    ];
    data[12] = [[0, 16, 0, [[[0, 1]], 0x100040]], [1, 17, 0, [[[0, 2]], 0x100040]]];
    const duel = { ...enemy, dealt: 0, taken: 0, incoming: 0, hits: 1, pens: 0 };
    const opponents = new Map([[16, duel], [17, { ...duel, hits: 2, pens: 1, dealt: 311 }]]);
    expect(recordingEvents(data, teams, undefined, opponents).shots.map(s => s.target?.effects))
      .toEqual([['blocked'], ['unconfirmed']]);
    expect(recordingEvents(data, teams).shots.map(s => s.target?.effects))
      .toEqual([['unconfirmed'], ['unconfirmed']]);
  });

  it('keeps both stages of a deflection ending on armour even with a ricochet flag', () => {
    expect(shotEffects([[[1, 1], [3, 3]], 0x100028])).toEqual(['deflectedBlocked', 'gunHit']);
    expect(shotEffects([[[1, 1], [2, 2]], null])).toEqual(['deflected']);
    expect(shotEffects([[[1, 1], [1, 1]], null])).toEqual(['deflected']);
    expect(shotEffects([[[0, 1], [1, 1]], null])).toEqual(['deflected']);
  });

  it('withholds excess ricochets per attacker without inventing timestamps or dropping module evidence', () => {
    const enemy = { key: 'usa:A1_Sample', tankId: 7, until: 10 };
    const teams = { playerMaxHp: 500, enemies: new Map([[16, enemy], [17, enemy], [18, enemy]]) };
    const data: Recording = [
      [[10, 0, 0, 0]], [], [], [], [
        [1, 16, [[1, 1]]], [2, 17, [[1, 1]]], [3, 16, [[1, 3]]], [4, 18, [[1, 1]]],
        [5, 17, [[1, 1], [3, 2]]], [6, 17, [[2, 1]]], [7, 17, [[0, 1]]],
      ],
    ];
    const ricochetsByEnemy = new Map([[16, 1], [17, 1], [18, 0]]);
    const events = recordingEvents(data, { ...teams, ricochetsByEnemy });
    expect(events.zeroHits?.map(h => h.effects)).toEqual([
      ['deflected'], ['ricochet'], ['deflected', 'gunHit'], ['deflected'],
      ['deflectedBlocked'], ['deflected'], ['unconfirmed'],
    ]);
    expect(recordingEvents(data, teams).zeroHits?.filter(h => h.effects?.includes('ricochet'))).toHaveLength(4);
    expect(JSON.stringify(events)).not.toContain('ricochetsByEnemy');
  });

  it('uses feedback for deflections and lists both damaged parts without redundant contact labels', () => {
    const points: [number, number][] = [[0, 0], [0, 3]];
    expect(shotEffects([points, 0x100020], true)).toEqual(['blocked', 'wheelHit', 'gunHit']);
    expect(shotEffects([points, 0x100028], true)).toEqual(['ricochet', 'wheelHit', 'gunHit']);
    expect(shotEffects([points, 0x101c20], true)).toEqual(['blocked', 'wheelDamaged', 'gunDamaged']);
  });

  it.each([-1, 0x100000008, 2048.5])('ignores malformed feedback %s before interpreting flag bits', flags => {
    expect(shotEffects([[[3, 0]], flags], false)).toEqual(['blocked', 'trackHit']);
  });

  it('rejects a malformed second impact point even with plausible damage flags', () => {
    expect(shotEffects([[[3, 0], [0, 256]], 0x100d20])).toBeUndefined();
    expect(shotEffects([[[3, 0], [1.5, 2]], 0x100d20])).toBeUndefined();
    expect(shotEffects([[[3, 0], [0, 2], [3, 1]], 0x100d20])).toBeUndefined();
  });
});

describe('an incoming zero hit near a loss from the same attacker', () => {
  const attacker = { tankId: 7, name: 'Sample' };
  const teams = { playerMaxHp: 500, enemies: new Map([[16, { key: 'usa:A1_Sample', tankId: 7, until: 10 }]]) };
  function read(time: number, reason: number) {
    const data: Recording = [
      [[10, 0, 0, 0]], [], [], [[5, 500, 300, 16, reason, 'AP']], [[time, 16, [[3, 1]], 'HEAT']],
    ];
    return recordingEvents(data, teams);
  }

  it.each([4.981, 5.019])('drops conflicting zero damage at %s without changing the shell loss', time => {
    expect(read(time, 0)).toEqual({ shots: [], losses: [{ time: 5, lost: 200, attacker, ammo: 'AP' }] });
  });

  it.each([4.979, 5.021])('preserves independent ammo on both sides of the 20 ms window at %s', time => {
    expect(read(time, 0)).toEqual({
      shots: [], losses: [{ time: 5, lost: 200, attacker, ammo: 'AP' }],
      zeroHits: [{ time, attacker, ammo: 'HEAT', effects: ['blocked'] }],
    });
  });

  it('retains a simultaneous zero hit when the HP change comes from secondary damage', () => {
    expect(read(5, 2)).toEqual({
      shots: [], losses: [{ time: 5, lost: 200, attacker }],
      zeroHits: [{ time: 5, attacker, ammo: 'HEAT', effects: ['blocked'] }],
    });
  });
});
