import { describe, expect, it } from 'vitest';
import { tacticalAdvice } from '../renderer/utils/replay-advice';
import type { BattleMap, MapPoint } from '../shared/types/battle-map';
import { balanceIn, balanceState, flankOf, flanks, flanksFor, openingFlankAxis, recentRisk } from '../shared/utils/replay-flanks';
import { contactsAt, enemyTracks, lostContactsAt, playerAt, recentContacts, supportAt } from '../shared/utils/replay-positions';
import { maneuverAt } from '../shared/utils/replay-support';
import { replayTimeline } from '../shared/utils/replay-timeline';

const point = (x: number, y = .5) => ({ x, y });
const track = (where: (t: number) => MapPoint, start = 0, end = 60) => ({
  name: 'Tank', tankId: 7,
  samples: Array.from({ length: 4 * (end - start) + 1 }, (_, i) => {
    const time = start + i / 4;
    return { ...where(time), time };
  }),
});
const stationary = (x: number, y = .5, start = 0, end = 60) => track(() => point(x, y), start, end);
const battle = (): BattleMap => ({
  status: 'ready', size: 1000, olderMap: false, shotsVerified: true, shots: [], incoming: [],
  route: [stationary(.2).samples], allies: [stationary(.18)], contacts: [stationary(.26)],
});
function frame(map: BattleMap, time: number) {
  const player = playerAt(map.route, time)!;
  return { player, time, group: supportAt(map, time, player)!, enemies: contactsAt(map, time),
    recent: recentContacts(lostContactsAt(enemyTracks(map), time), time) };
}
function direction(map: BattleMap, time = 10) {
  return maneuverAt(frame(map, time), map);
}

describe('recorded flank balance', () => {
  it('warns about a quiet flank for 15 seconds without treating a lost contact as a visible enemy', () => {
    const map = battle();
    map.contacts = [stationary(.1, .95, 0, 10), stationary(.8)];
    const reading = (time: number) => {
      const f = frame(map, time);
      return balanceIn(flanks[0], f.player, f.group.vehicles, f.enemies, f.group.alive, f.recent);
    };
    expect(reading(9)).toEqual({ ours: 2, enemies: 1 });
    expect(reading(15)).toEqual({ ours: 2, enemies: 0, recent: 1 });
    expect(balanceState(reading(15))).toBe('lost');
    expect(recentRisk(frame(map, 15), 'x', map.size)).toMatchObject({ lastSeen: 10, number: 1 });
    expect(recentRisk(frame(map, 15), 'y', map.size)).toBeUndefined();
    expect(balanceState(reading(24.99))).toBe('lost');
    expect(balanceState(reading(25))).toBe('uncontested');
    expect(recentRisk(frame(map, 25), 'x', map.size)).toBeUndefined();
    expect(balanceState({ ours: 2, enemies: 1, recent: 1 })).toBe('uncertain');
    expect(balanceState({ ours: 1, enemies: 2, recent: 1 })).toBe('behind');
    expect(balanceState({ ours: 0, enemies: 0, recent: 1, incomplete: true })).toBe('incomplete');
  });

  it('does not claim a reversal from an apparent advantage created by losing sight of enemies', () => {
    const map = battle();
    map.contacts!.push(...[.25, .26].map(x => stationary(x, .6, 0, 5)), ...[.22, .23].map(x => stationary(x, .4, 10)));
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(false);
    map.contacts![1].destroyedAt = 5;
    map.contacts![2].inactiveAt = 5;
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(true);
  });
  it('uses the opening formation, ignoring a lone outlier and contacts first seen later', () => {
    const map = battle();
    map.route = [stationary(.5, .99).samples];
    map.contacts = [.4, .45, .5].map(x => stationary(x, .92, 12));
    for (const x of [.1, .9]) {
      map.allies = [.48, .55, .52, .47].map(y => stationary(x, y));
      expect(openingFlankAxis(map)).toBe('y');
    }
    for (const y of [.1, .9]) {
      map.allies = [.51, .42, .53, .52].map(x => stationary(x, y));
      expect(openingFlankAxis(map)).toBe('x');
    }
    map.allies = [stationary(.1, .1), stationary(.1, .1), stationary(.1, .1)];
    expect(openingFlankAxis(map)).toBe('x');
    map.bases = [point(.9, .1), point(.12, .13)];
    expect(openingFlankAxis(map)).toBe('y');
    map.contacts = [.1, .15, .12].map(x => stationary(x, .88));
    expect(openingFlankAxis(map)).toBe('x');
    map.allies = [stationary(.1, .5, 6), stationary(.1, .5, 6)];
    expect(openingFlankAxis(map)).toBe('x');
  });

  it('applies the same row boundaries to counts, key moments and manual changes', () => {
    const zones = flanksFor('y');
    expect(zones.map(z => z.name)).toEqual(['North', 'Centre', 'South']);
    const allies = [point(.8, .299), point(.1, .3), point(.8, .699), point(.1, .7)];
    expect(zones.map(z => balanceIn(z, point(.4, 1), allies, [point(0, 0)]))).toEqual([
      { ours: 1, enemies: 1 }, { ours: 2, enemies: 0 }, { ours: 2, enemies: 0 },
    ]);
    const map = battle();
    map.route = [stationary(.05, .2).samples];
    map.allies = [stationary(.1, .25), stationary(.1, .6), stationary(.1, .8)];
    map.contacts = [stationary(.5, .1), stationary(.6, .2, 12), stationary(.9, .29, 12)];
    expect(replayTimeline(map).highlights.find(e => e.flank)).toMatchObject({
      time: 12, flank: { zone: 'North', before: { ours: 2, enemies: 1 }, now: { ours: 2, enemies: 3 } },
    });
    expect(replayTimeline(map, 'x').events.some(e => e.flank)).toBe(false);
  });

  it('uses grid columns and counts the player only once even at the boundaries', () => {
    const allies = [point(0), point(.29999), point(.3), point(.69999), point(.7), point(1)];
    const enemies = [point(.3), point(.4), point(.65), point(1)];
    const zones = flanks.map(f => balanceIn(f, point(.7), allies, enemies));
    expect(zones).toEqual([{ ours: 2, enemies: 0 }, { ours: 2, enemies: 3 }, { ours: 3, enemies: 1 }]);
    expect(zones.map(balanceState)).toEqual(['uncontested', 'behind', 'ahead']);
    expect(balanceState(balanceIn(flankOf(point(0)), undefined, [], []))).toBe('unknown');
    expect(balanceState(balanceIn(flankOf(point(.5)), point(.5), [], [point(.5)]))).toBe('even');
  });

  it('marks the first of five outnumbered samples with a jump to the earlier contest', () => {
    const map = battle();
    map.contacts!.push(stationary(.25, .6, 12), stationary(.21, .4, 12));
    const { highlights, events } = replayTimeline(map);
    const alert = highlights.find(e => e.flank);
    expect(alert).toMatchObject({ time: 12, flank: {
      zone: 'West', earlier: 11, before: { ours: 2, enemies: 1 }, now: { ours: 2, enemies: 3 },
    } });
    expect(events.filter(e => e.kind === 'flank')).toEqual([alert]);
    map.contacts![1] = stationary(.25, .6, 12, 16);
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(false);
  });

  it('counts minimap enemies only while spotted, even if a last-known marker remains', () => {
    const map = battle();
    const sighting = { ...point(.12, .95), time: 12, minimapUntil: 16 };
    map.contacts!.push(stationary(.25, .6, 12), { name: 'Distant', samples: [sighting] });
    expect(contactsAt(map, 16)).toHaveLength(2);
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(false);
    sighting.minimapUntil = 17;
    expect(replayTimeline(map).highlights.find(e => e.flank)).toMatchObject({
      time: 12, flank: { now: { ours: 2, enemies: 3 } },
    });
  });

  it('rejects disappearing allies, but can use a confirmed destruction on that flank', () => {
    const map = battle();
    map.contacts!.push(stationary(.24));
    map.allies![0] = stationary(.18, .8, 0, 10);
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(false);
    map.allies![0].destroyedAt = 10;
    const event = replayTimeline(map).highlights.find(e => e.flank)!;
    expect(event).toMatchObject({ time: 10, alone: true, flank: { zone: 'West' } });
    expect(tacticalAdvice(event)).toContain('last tank');
    expect(event.maneuver).toBeUndefined();
    map.allies!.push(stationary(.9));
    expect(replayTimeline(map, 'x').highlights.find(e => e.flank)?.alone).toBe(false);
  });

  it('counts distant allies in the band and withholds a verdict when a teammate is unlocated', () => {
    const map = battle();
    map.contacts!.push(stationary(.25, .6, 12), stationary(.21, .4, 12));
    const remote = { name: 'Tank', samples: [{ ...point(.12, .95), time: 6, minimapUntil: 30 }] };
    map.allies!.push(remote);
    const player = playerAt(map.route, 12);
    const balance = () => {
      const group = supportAt(map, 12, player)!;
      return balanceIn(flanks[0], player, group.vehicles, contactsAt(map, 12), group.alive);
    };
    expect(balance()).toEqual({ ours: 3, enemies: 3 });
    expect(supportAt(map, 12, player)?.nearby).toBe(1);
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(false);
    remote.samples[0].x = .9;
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(true);
    remote.samples[0].minimapUntil = 12;
    expect(balanceState(balance())).toBe('incomplete');
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(false);
    remote.samples = [];
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(false);
  });

  it('does not compare across a break in contact, a gap in the route or a flank boundary', () => {
    const map = battle();
    map.contacts = [stationary(.22, .5, 0, 8), ...[.21,.22,.23].map(x => stationary(x, .5, 10))];
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(false);
    map.contacts[0] = stationary(.22);
    map.route = [stationary(.2, .5, 0, 9).samples, stationary(.2, .5, 10).samples];
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(false);
    map.route = [track(t => point(Math.min(.31, .2 + .01 * t))).samples];
    map.contacts = [stationary(.25), stationary(.35), stationary(.4)];
    expect(replayTimeline(map).highlights.some(e => e.flank)).toBe(false);
  });
});

describe('changes in support', () => {
  it('does not turn a marginal crossing of the circle into a retreat warning', () => {
    const map = battle();
    map.allies = [track(t => point(.2 + Math.min(.156, t * .01)))];
    expect(frame(map, 20).group.nearby).toBe(0);
    expect(replayTimeline(map).events.some(e => e.support)).toBe(false);
    map.allies = [track(t => point(.2 + Math.min(.156, t * .01) + Math.max(0, t - 30) * .01))];
    expect(replayTimeline(map).events.find(e => e.support)?.time).toBeGreaterThan(20);
  });

  it('recognises a return towards spawn despite increasing separation from allies', () => {
    const map = battle();
    map.route = [track(t => point(.2 + Math.min(t, 60 - t) * .01)).samples];
    map.allies = [track(t => point(.2 + Math.min(t, 30) * .01))];
    map.contacts = [];
    const event = replayTimeline(map).events.find(e => e.support)!;
    expect(event.support?.returning).toBe(true);
    expect(event.maneuver).toBeUndefined();
    expect(tacticalAdvice(event)).toContain('towards spawn');
  });

  it('reviews a favorable exchange only with verified losses and a continuous observation window', () => {
    const map = battle();
    map.route = [track(t => point(.2 + Math.min(.25, t * .015))).samples];
    map.allies = [stationary(.2)];
    map.contacts = [stationary(.55)];
    map.health = { max: 1700, readings: [{ time: 0, hp: 1700 }, { time: 13, hp: 1404 }, { time: 19, hp: 1000 }] };
    map.events = {
      shots: [588, 1262].map((dealt, i) => ({ time: 12 + i * 3, target: { name: 'Tank', dealt } })),
      losses: [{ time: 13, lost: 296 }, { time: 19, lost: 404 }],
    };
    map.shots = map.events.shots.map(({ time }) => ({ time, ...playerAt(map.route, time)!, bearing: 90 }));
    const change = () => replayTimeline(map).events.find(e => e.support)!;
    expect(change()).toMatchObject({ time: 11, exchange: { dealt: 1850, lost: 700 } });
    expect(change().maneuver).toBeUndefined();
    expect(tacticalAdvice(change())).toContain('700 HP');
    map.partial = true;
    expect(change().exchange).toBeUndefined();
    map.partial = false;
    map.events.shots[1].time = 27;
    expect(change().exchange).toBeUndefined();
    map.events.shots[1].time = 15;
    map.route = [map.route[0].filter(p => p.time < 26)];
    expect(change().exchange).toBeUndefined();
  });

  it('tracks a withdrawal towards spawn and the later loss of a different ally with the same model', () => {
    const map = battle();
    map.route = [track(t => point(Math.min(.6, .2 + .02 * t))).samples];
    map.allies = [
      track(t => point(Math.min(.58, .2 + .02 * t) - Math.max(0, Math.min(12, t - 35)) * .02)),
      { ...track(t => point(Math.min(.64, .2 + .022 * t)), 0, 44), destroyedAt: 44 },
      stationary(.91),
    ];
    map.contacts = [stationary(.71, .5, 45)];
    map.incoming = [{ ...point(.6), time: 52.3, tankId: 99, name: 'Enemy', lost: 400 }];
    const { review, focus } = replayTimeline(map);
    expect(focus).toMatchObject({ time: 44, kind: 'support' });
    expect(review).toMatchObject({ together: 34, count: 2, changedAt: 44, remaining: 0, hit: { time: 52.3 } });
    expect(review!.losses).toEqual([
      { cause: 'retreat', time: 42, tanks: ['Tank (A)'], nearby: 1 },
      { cause: 'destroyed', time: 44, tanks: ['Tank (B)'], nearby: 0 },
    ]);
  });

  it('separates the player driving away from teammates moving out laterally', () => {
    const map = battle();
    map.route = [track(t => point(Math.min(.52, .2 + .016 * t))).samples];
    map.allies = [stationary(.2)];
    expect(replayTimeline(map).review?.losses[0].cause).toBe('player');
    map.route = [stationary(.2).samples];
    map.allies = [track(t => point(.2, Math.min(.82, .5 + .016 * t)))];
    expect(replayTimeline(map).review?.losses[0].cause).toBe('ally');
  });

  it('can review a partial drop without calling for retreat and does not infer a death from a gap', () => {
    const map = battle();
    map.allies!.push({ ...stationary(.18, .6, 0, 43), destroyedAt: 43 });
    expect(replayTimeline(map).review).toMatchObject({ count: 2, remaining: 1, changedAt: 43, losses: [{ cause: 'destroyed' }] });
    expect(replayTimeline(map).events.some(e => e.support)).toBe(false);
    delete map.allies![1].destroyedAt;
    expect(replayTimeline(map).review).toBeUndefined();
  });

  it('prefers a single decision when a reversal and loss of support coincide', () => {
    const map = battle();
    map.contacts!.push(stationary(.24));
    map.allies = [{ ...stationary(.18, .5, 0, 20), destroyedAt: 20 }];
    const { highlights } = replayTimeline(map);
    expect(highlights.filter(e => e.flank || e.support)).toMatchObject([{ kind: 'support', time: 20 }]);
  });
});

describe('suggested manoeuvres', () => {
  it('skips an ally lost during the decision window and tries the next sector', () => {
    const map = battle();
    map.route = [stationary(.5).samples];
    map.contacts = [];
    map.allies = [{ ...stationary(.66), destroyedAt: 13 }, stationary(.29)];
    expect(direction(map)?.letter).toBe('B');
    map.allies[1].inactiveAt = 25;
    expect(direction(map)).toBeUndefined();
    map.allies[0].destroyedAt = 26;
    expect(direction(map)?.letter).toBe('A');
  });
  it('avoids a recent minimap threat until expiry, reappearance elsewhere or confirmed destruction', () => {
    const map = battle();
    map.route = [stationary(.5).samples];
    map.allies = [stationary(.63), stationary(.29)];
    map.contacts = [{ name: 'Tank', samples: [{ ...point(.75), time: 1, minimapUntil: 5 }] }];
    expect(direction(map, 10)?.letter).toBe('B');
    expect(direction(map, 20)?.letter).toBe('A');
    map.contacts[0].samples.push({ ...point(.15), time: 12, minimapUntil: 15 });
    expect(direction(map, 12)?.letter).toBe('A');
    expect(frame(map, 12).recent).toEqual([]);
    map.contacts[0].destroyedAt = 9;
    expect(direction(map, 10)?.letter).toBe('A');
  });
  it('uses an exact observed position and skips a closer ally in the direction of fire', () => {
    const map = battle();
    map.route = [stationary(.5).samples];
    map.allies = [stationary(.63), stationary(.29)];
    map.contacts = [stationary(.75)];
    expect(direction(map)).toEqual({ x: .29, y: .5, letter: 'B', sector: 'F3', metres: 210 });
    map.contacts.push(stationary(.15));
    expect(direction(map)).toBeUndefined();
  });

  it('does not direct the player towards unavailable, far, near or same-cell destinations', () => {
    const map = battle();
    map.contacts = [];
    map.allies = [stationary(.28), stationary(.15), stationary(.85), stationary(.02, .5, 11)];
    expect(direction(map)).toBeUndefined();
    expect(direction(map, 12)?.letter).toBe('D');
    expect(replayTimeline({ ...map, allies: undefined }).review).toBeUndefined();
  });
});
