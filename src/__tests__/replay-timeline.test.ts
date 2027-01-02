import { describe, expect, it } from 'vitest';
import { analyseRecording, type Match, type Recording } from '../main/services/spatial/analysis';
import { visitPoints } from '../main/services/spatial/history';
import type { MapFiles } from '../main/services/spatial/map-files';
import { activeRecordingRow, clipEndEvent, replayFocusReason } from '../renderer/utils/replay-focus';
import type { BattleMap } from '../shared/types/battle-map';
import { contactsAt, healthAt, markerAt, playerAt, separatedContacts, supportAt } from '../shared/utils/replay-positions';
import { earlierPosition, replayTimeline } from '../shared/utils/replay-timeline';

const match: Match = { accountId: 1, arenaId: '4', region: 'EU', playedAt: 0, tankKey: 'usa:test',
  lifeTime: 30, duration: 60, shots: 0, damageReceived: 0, directFire: true };
const bounds = { top: 500, left: -500, size: 1000 };
const tank = { key: 'usa:A1_Sample', tankId: 42, until: 20 };
const enemies = new Map([[16, tank], [17, tank]]);

describe('recorded event links', () => {
  const clip = (): BattleMap => ({
    status: 'ready', partial: true, olderMap: false, size: 1000, shotsVerified: true,
    route: [[{ time: 0, x: .3, y: .4 }, { time: 5, x: .4, y: .5 }]],
    shots: [{ time: 2.12345, x: .3, y: .4, bearing: 45 }],
    incoming: [{ time: 2.12345, x: .3, y: .4, lost: 100 }],
    events: { shots: [{ time: 2.12345 }], losses: [{ time: 2.12, lost: 4 }, { time: 2.12345, lost: 100 }, { time: 5.1, lost: 20 }] },
  });

  it('links unrounded shot and loss times, including simultaneous events and damage after the last route sample', () => {
    const timeline = replayTimeline(clip());
    expect(timeline.fire[0]).toMatchObject({ kind: 'shot', time: 2.12345 });
    expect(timeline.losses[0]).toEqual({ kind: 'loss', index: 0, time: 2.12 });
    expect(timeline.losses[1]).toBe(timeline.hits[0]);
    expect(timeline.losses[2]).toEqual({ kind: 'loss', index: 2, time: 5.1 });
    expect(timeline.events.filter(e => e.time === 2.12345)).toEqual([timeline.fire[0], timeline.hits[0]]);
    expect(timeline.end).toBe(5.1);
  });

  it('preserves shot times when a firing point is missing without inventing a position or a coach decision', () => {
    const map = { ...clip(), shots: [], shotsVerified: false, incoming: [] };
    const t = replayTimeline(map);
    expect(t.fire[0].time).toBe(2.12345);
    expect(replayFocusReason(map, t.focus)).toBe('First shot');
    const preview = replayTimeline({ ...map, recordingOnly: true });
    expect(preview.focus.kind).toBe('start');
    expect(preview.highlights.map(e => e.kind)).toEqual(['start', 'loss', 'shot', 'loss', 'loss', 'end']);
    expect(preview.review).toBeUndefined();
  });

  it('keeps the correct attacker when an indirect loss and a hit have identical amounts and times', () => {
    const map = clip();
    map.events!.losses = ['First', 'Second'].map(name => ({ time: 2.12345, lost: 100, attacker: { name } }));
    map.incoming[0].lossIndex = 1;
    map.incoming[0].name = 'Second';
    const timeline = replayTimeline(map);
    expect(timeline.losses[0]).toMatchObject({ kind: 'loss', index: 0 });
    expect(timeline.losses[1]).toBe(timeline.hits[0]);
  });

  it('restores the selected clip row across equal ticks and a change of flank axis', () => {
    const map = clip();
    map.events!.losses = [{ time: 2.12345, lost: 100 }, { time: 2.12345, lost: 100 }];
    map.incoming[0].lossIndex = 1;
    map.events!.zeroHits = ['First', 'Second'].map(name => ({ time: 2.12345, attacker: { name } }));
    const before = replayTimeline(map, 'x');
    const after = replayTimeline(map, 'y');
    for (const [kind, events] of [['shot', before.fire], ['loss', before.losses], ['zeroHit', before.zeroHits]] as const) {
      events.forEach((event, index) => {
        const restored = clipEndEvent(event, after.events);
        expect(activeRecordingRow(restored, after.losses)).toEqual({ kind, index });
      });
    }
    expect(clipEndEvent(2.12345, after.events)).toBeUndefined();
    expect(clipEndEvent({ ...before.fire[0], time: 2.12 }, after.events)).toBeUndefined();
  });

  it('links zero hits by their own index without shifting losses or choosing a different coaching moment', () => {
    const map = clip();
    const original = replayTimeline(map);
    map.events!.zeroHits = [1, 2.12345, 2.12345, 5.2].map(time => ({ time, attacker: { name: 'Sample' } }));
    const timeline = replayTimeline(map);
    expect(timeline.zeroHits[2]).toEqual({ kind: 'zeroHit', time: 2.12345, index: 2 });
    expect(timeline.losses[1]).toBe(timeline.hits[0]);
    expect(timeline.focus).toEqual(original.focus);
    expect(timeline.highlights.some(e => e.kind === 'zeroHit')).toBe(false);
    expect(timeline.end).toBe(5.2);
    const preview = replayTimeline({ ...map, recordingOnly: true });
    expect(preview.highlights.filter(e => e.kind === 'zeroHit')).toEqual(timeline.zeroHits);
  });
});

function recording(): Recording {
  return [Array.from({ length: 121 }, (_, i) => [i / 4, i < 80 ? 0 : (i - 80) * 5, 10, 0]),
    [], [], [], [], [], {
      1: [[0, 0, 0], [.25, 0, 0]],
      16: [[2, 100, 0], [2.25, 101, 0], [7, 120, 0], [7.25, 120, 0], [20, 120, 0], [20.25, 121, 0]],
      17: [[2, 0, 200], [2.25, 1, 200]],
    }];
}
function mapFrom(data = recording()) {
  return analyseRecording(data, match, { bounds }, false, undefined, undefined, { enemies })!;
}

describe('battle playback', () => {
  it('uses the player’s verified loss chain and updates each vehicle at the hit, even between position samples', () => {
    const data = recording();
    data[3] = [[3.3, 900, 640], [3.3, 640, 410], [30, 410, 0]];
    data[7] = { 2: [[0, 0, 0], [.5, 0, 0]] };
    data[9] = { 2: [[0, 960], [.1, 671]], 16: [[1.8, 320], [2.12, 42], [2.3, null], [6.9, 21]] };
    const run = () => analyseRecording(data, { ...match, damageReceived: 900 }, { bounds }, false, undefined, undefined, {
      playerMaxHp: 900, enemies: new Map([[16, { ...tank, maxHp: 720 }]]),
      allies: new Map([[2, { ...tank, maxHp: 960, platoon: true }]]),
    })!;
    const map = run();
    expect(healthAt(map.health, 3.299)).toEqual({ current: 900, max: 900 });
    expect(healthAt(map.health, 3.3)?.current).toBe(410);
    expect(healthAt(map.health, 30)?.current).toBe(0);
    const enemy = map.contacts![0].health;
    expect(healthAt(enemy, 2.1)).toEqual({ current: 320, max: 720 });
    expect(healthAt(enemy, 2.12)?.current).toBe(42);
    expect(healthAt(enemy, 4)).toBeUndefined();
    expect(healthAt(enemy, 7)?.current).toBe(21);
    expect(map.allies![0].platoon).toBe(true);
    expect(healthAt(map.allies![0].health, .2)?.current).toBe(671);
    data[3][1][1] = 639;
    expect(run().health).toBeUndefined();
    expect(run().allies![0].health).toBeDefined();
  });

  it('never restores old HP over a missing sighting or guesses full health from maximum HP', () => {
    const data = recording();
    const read = () => analyseRecording(data, match, { bounds }, false, undefined, undefined, {
      enemies: new Map([[16, { ...tank, maxHp: 1200 }]]),
    })!.contacts![0];
    expect(read().health).toBeUndefined();
    data[9] = { 16: [[2.1, 835], [7.2, 777]] };
    const hp = read().health;
    expect(healthAt(hp, 2)).toBeUndefined();
    expect(healthAt(hp, 2.1)?.current).toBe(835);
    expect(healthAt(hp, 7.1)).toBeUndefined();
    expect(healthAt(hp, 7.2)?.current).toBe(777);
    for (const invalid of [1201, -1, 12.3, NaN]) {
      data[9] = { 16: [[2, invalid]] };
      expect(read().health).toBeUndefined();
      expect(read().samples).toHaveLength(4);
    }
    data[9] = { 16: [[2, 835], [2.2, 900]] };
    expect(read().health).toBeUndefined();
    data[9] = { 16: [[2, 835], [1, 777]] };
    expect(read().health).toBeUndefined();
  });

  it('explains the initial jump even when the most damaging hit ends the recording', () => {
    const map = mapFrom();
    const reason = () => replayFocusReason(map, replayTimeline(map).focus);
    expect(reason()).toBe('First recorded enemy');
    const point = { x: .5, y: .5 };
    map.shots = [{ ...point, time: 12, bearing: 0 }];
    expect(reason()).toBe('First shot');
    const hit = { ...point, tankId: 3, name: 'Opponent', time: 12, lost: 100 };
    map.incoming = [hit, { ...hit, time: 30, lost: 520 }];
    expect(replayTimeline(map).focus.time).toBe(replayTimeline(map).end);
    expect(reason()).toBe('Biggest incoming hit · 520 HP');
    expect(replayFocusReason(map, replayTimeline(map).events[0])).toBeUndefined();
    map.shots[0].lost = 100;
    expect(reason()).toBe('Most HP lost after firing · 100 HP');
  });

  it('omits the jump notice when the first event is already at the displayed start', () => {
    const map = mapFrom();
    map.contacts = [];
    expect(replayFocusReason(map, replayTimeline(map).focus)).toBeUndefined();
    map.shots = [{ ...map.route[0][0], time: .4, bearing: 0 }];
    expect(replayFocusReason(map, replayTimeline(map).focus)).toBeUndefined();
  });

  it('keeps stationary intervals, interpolates movement and never crosses missing segments', () => {
    const data = recording();
    data[0].splice(42, 8);
    const { route } = mapFrom(data);
    expect(route).toHaveLength(2);
    expect(playerAt(route, 10.25)?.x).toBe(.5);
    expect(playerAt(route, 11)).toBeUndefined();
    expect(playerAt(route, 19.9)?.x).toBe(.5);
    expect(playerAt(route, 21.125)?.x).toBeCloseTo(.5225);
    expect(playerAt(route, 30)?.x).toBe(.7);
    for (const t of [-1, 30.1]) expect(playerAt(route, t)).toBeUndefined();
  });

  it('shows only observed enemies in bounds until the next sample, with no identity or assumed position', () => {
    const map = mapFrom();
    expect(map.contacts).toHaveLength(2);
    expect(Object.keys(map.contacts![0]).sort()).toEqual(['name', 'samples', 'tankId']);
    expect(map.contacts![0].samples).toHaveLength(4);
    expect(contactsAt(map, 2.1)).toMatchObject([
      { number: 1, name: 'Sample', x: .6, y: .5, time: 2 },
      { number: 2, name: 'Sample', x: .5, y: .3, time: 2 },
    ]);
    for (const t of [0, 1.99, 2.3, 5, 6.99, 7.5, 20, 20.1]) expect(contactsAt(map, t)).toEqual([]);
    expect(contactsAt(map, 7)).toHaveLength(1);
    expect(contactsAt({ ...map, contacts: undefined }, 2)).toEqual([]);
  });

  it('uses the first minimap sighting, clears lost contacts and keeps roster identities separate', () => {
    const data = recording();
    data[6] = {};
    data[10] = {
      16: [[1, [-420, 400]], [3, [-400, 400]], [6, null], [12, [200, 320]], [18, null]],
      17: [[4, [420, 400]], [7, null]],
      99: [[0, [0, 0]]],
    };
    const map = mapFrom(data);
    expect(replayTimeline(map).focus).toMatchObject({ kind: 'contact', time: 1 });
    expect(contactsAt(map, .9)).toEqual([]);
    expect(contactsAt(map, 2)).toMatchObject([{ number: 1, x: .08, y: .1 }]);
    expect(markerAt(map.contacts![0], 2, map.size, false)?.x).toBeCloseTo(.09);
    expect(contactsAt(map, 5).map(c => c.number)).toEqual([1, 2]);
    expect(contactsAt(map, 6).map(c => c.number)).toEqual([2]);
    expect(contactsAt(map, 7)).toEqual([]);
    expect(contactsAt(map, 12)).toMatchObject([{ number: 1, x: .7, y: .18 }]);
    expect(contactsAt(map, 18)).toEqual([]);
  });

  it('gives detailed enemy samples priority and never restores the old minimap position across a gap', () => {
    const data = recording();
    data[6] = { 16: [[2, 300, 400], [2.25, 300, 400], [2.75, 302, 400], [3, 304, 400]] };
    data[10] = { 16: [[1, [295, 400]], [2, [295, 401]], [2.1, [296, 401]], [2.4, [301, 400]], [6, [310, 400]]] };
    data[11] = { 16: 8 };
    const map = mapFrom(data);
    expect(contactsAt(map, 2.15)).toMatchObject([{ x: .8, y: .1 }]);
    expect(contactsAt(map, 2.5)).toMatchObject([{ x: .801, y: .1, minimapUntil: 2.75 }]);
    expect(contactsAt(map, 3.5)).toEqual([]);
    expect(contactsAt(map, 7)).toMatchObject([{ x: .81, minimapUntil: 8 }]);
    expect(contactsAt(map, 8)).toEqual([]);
    expect(map.contacts![0].inactiveAt).toBe(8);
    expect(map.contacts![0].destroyedAt).toBeUndefined();
  });

  it('keeps gun directions aligned across filtering, sampling, gaps and seeking', () => {
    const data = recording();
    data[0].unshift([-.5, 0, 10, 0]);
    data[6]![16].unshift([1, 900, 0]);
    data[7] = { 2: [[1, 60, 0], [1.5, 62, 0], [2, 70, 0]] };
    data[8] = {
      0: data[0].map((_, i) => i),
      2: [270, null, 90],
      16: [111, 0, 12, null, 180, 90, 90],
      17: [360, -1],
    };
    const map = analyseRecording(data, match, { bounds }, false, undefined, undefined,
      { enemies, allies: new Map([[2, tank]]) })!;
    expect(playerAt(map.route, .4)?.gunBearing).toBe(1);
    expect(playerAt(map.route, .5)?.gunBearing).toBe(3);
    expect(playerAt(map.route, 30)?.gunBearing).toBe(121);
    expect(supportAt(map, 1.4)?.vehicles[0].gunBearing).toBe(270);
    expect(supportAt(map, 1.6)?.vehicles[0].gunBearing).toBeUndefined();
    expect(contactsAt(map, 2.4)).toEqual([]);
    expect(contactsAt(map, 7)[0].gunBearing).toBeUndefined();
    expect(contactsAt(map, 2.1).map(p => p.gunBearing)).toEqual([0, undefined]);
    expect(map.contacts![1].samples.every(p => p.gunBearing == null)).toBe(true);
  });

  it('ignores a missing or misaligned angle layer without dropping positions', () => {
    const data = recording(), original = mapFrom(data);
    data[8] = { 0: [123], 16: [45] };
    expect(mapFrom(data)).toEqual(original);
    data[8] = null;
    expect(mapFrom(data)).toEqual(original);
  });

  it('rejects invalid tracks independently and ignores isolated positions and jumps', () => {
    for (const bad of [NaN, 501, -505]) {
      const data = recording();
      data[6]![16][0][1] = bad;
      expect(contactsAt(mapFrom(data), 2.1)).toHaveLength(1);
    }
    const data = recording();
    data[6]![16][0][0] = 3;
    data[6]![17][1][2] = -200;
    const map = mapFrom(data);
    expect(contactsAt(map, 2.1)).toEqual([]);
    expect(replayTimeline(map).highlights.map(e => e.kind)).toEqual(['start', 'end']);
    expect(replayTimeline(map).focus.kind).toBe('start');
    expect(replayTimeline(mapFrom()).focus).toMatchObject({ kind: 'contact', time: 2 });
  });

  it('leaves a gap at the map boundary without dropping later observations', () => {
    const data = recording();
    data[6]![16] = [[1, 0, 499], [1.2, 0, 500.04], [1.4, 0, 499], [1.6, 0, 498]];
    const map = mapFrom(data);
    expect(contactsAt(map, 1.2)).toEqual([]);
    expect(contactsAt(map, 1.5)).toHaveLength(1);
    expect(replayTimeline(map).focus.time).toBe(1.4);
  });

  describe('possible crossfire', () => {
    const player = { x: .5, y: .5 };
    const files: MapFiles = { bounds, vehicleClass: () => 'AT-SPG', elevation: () => 10, intersectsCover: () => false };
    function scene(overrides: Partial<MapFiles> = {}, old = false) {
      const data = recording();
      data[8] = { 16: [270, 270, null, null, null, null], 17: [180, 180] };
      return analyseRecording(data, match, { ...files, ...overrides }, old, undefined, undefined, { enemies })!;
    }

    it('requires two current firing directions and drops a path after the player moves', () => {
      const map = scene(), contacts = contactsAt(map, 2.1);
      expect(separatedContacts(player, contacts, map.size)).toEqual(['F7', 'D6']);
      expect(separatedContacts({ ...player, x: .504 }, contacts, map.size)).toBeUndefined();
      expect(separatedContacts(player, contactsAt(map, 2.25), map.size)).toBeUndefined();
      const [east, north] = contacts;
      for (const p of [{ y: .47 }, { x: .8, y: .55, gunBearing: 279 }, { minimapUntil: 5 },
        { gunBearing: undefined }, { gunBearing: 191 }, { crossfireAt: undefined }]) {
        expect(separatedContacts(player, [east, { ...north, ...p }], map.size)).toBeUndefined();
      }
    });

    it('rejects minimap and distant contacts before selecting the widest pair, including Glacier J9', () => {
      const j9 = { x: .826, y: .899 };
      const [first, second] = contactsAt(scene(), 2);
      const h0 = { ...first, x: .95, y: .727, sector: 'H0', gunBearing: 216, crossfireAt: j9 };
      const a3 = { ...second, x: .29, y: .09, sector: 'A3', gunBearing: 146, crossfireAt: j9 };
      expect(separatedContacts(j9, [h0, a3], 1000)).toBeUndefined();
      const f6 = { ...a3, x: .55, y: .55, sector: 'F6' };
      expect(separatedContacts(j9, [h0, { ...a3, minimapUntil: 5 }, f6], 1000)).toEqual(['H0', 'F6']);
      expect(separatedContacts(j9, [h0, f6], 1500)).toBeUndefined();
    });

    it('checks the draw circle in metres and handles gun bearings across north', () => {
      const [east, north] = contactsAt(scene(), 2);
      const south = { ...north, sector: 'H6', y: .75, gunBearing: 359 };
      expect(separatedContacts(player, [east, south], 2260)).toEqual(['F7', 'H6']);
      expect(separatedContacts(player, [east, south], 2261)).toBeUndefined();
    });

    it('withholds uncertain or obstructed paths without removing visible contacts', () => {
      for (const map of [scene({}, true), scene({ vehicleClass: () => 'SPG' }), scene({ vehicleClass: undefined }),
        scene({ elevation: undefined }), scene({ elevation: x => x > 40 && x < 42 ? 12 : 10 }),
        scene({ elevation: (_, z) => z > 50 ? undefined : 10 }), scene({ elevation: () => 14 }),
        scene({ intersectsCover: undefined }), scene({ intersectsCover: ([x]) => x === 100 })]) {
        const contacts = contactsAt(map, 2);
        expect(contacts).toHaveLength(2);
        expect(separatedContacts(player, contacts, map.size)).toBeUndefined();
      }
    });
  });

  it('orders events, flags a real shift between shots and keeps each high-cost moment once', () => {
    const map: BattleMap = { ...mapFrom(), shots: [
      { x: .5, y: .5, time: 10, bearing: 0 }, { x: .66, y: .5, time: 28, bearing: 0, lost: 200 },
      { x: .68, y: .5, time: 29, bearing: 0, lost: 50 },
    ], incoming: [{ time: 28.5, x: .67, y: .5, tankId: 3, name: 'Sample', lost: 200 }] };
    const { focus, highlights, events } = replayTimeline(map);
    expect(events.map(e => e.time)).toEqual([0, 2, 10, 28, 28.5, 29, 30]);
    expect(highlights.map(e => e.time)).toEqual([0, 2, 10, 28, 28.5, 30]);
    expect(focus).toMatchObject({ time: 28, move: { from: 'F6', to: 'F7', metres: 160 } });
    expect(replayFocusReason(map, focus)).toBe('Most HP lost after firing · 200 HP');
    const data = recording();
    data[0].splice(80, 6);
    expect(replayTimeline({ ...map, route: mapFrom(data).route }).focus.move).toBeUndefined();
    expect(replayTimeline({ ...map, shots: [] }).focus.time).toBe(28.5);
  });

  it('smooths only consecutive observations, never a jump, a gap or a destroyed tank', () => {
    const vehicle = { name: 'Tank', samples: [
      { time: 0, x: .99, y: .01 }, { time: .25, x: .98, y: .02 }, { time: .75, x: .97, y: .03 },
      { time: 1, x: .2, y: .5 }, { time: 4, x: .21, y: .5 },
    ] };
    const at = (time: number, ally = false) => markerAt(vehicle, time, 1000, ally);
    expect(at(0)).toEqual({ x: .99, y: .01 });
    expect(at(.125)).toEqual({ x: .985, y: .015 });
    expect(at(.5)).toBeUndefined();
    expect(at(.5, true)).toEqual({ x: .975, y: .025 });
    for (const t of [-1, .9, 1, 2, 4, 5]) expect(at(t, true)).toBeUndefined();
    expect(markerAt({ ...vehicle, destroyedAt: .1 }, .1, 1000, false)).toBeUndefined();
  });

  it('only compares measured positions with similar fire and a full loss-free window', () => {
    const map = mapFrom();
    const before = { x: .5, y: .5, time: 12, bearing: -175, lost: 0 };
    const after = { x: .55, y: .5, time: 22.5, bearing: 170, lost: 300 };
    map.shots = [before, after];
    expect(earlierPosition(map, 1)).toEqual({ index: 0, metres: 50 });
    for (const patch of [{ lost: undefined }, { lostAtFire: 50 }, { lost: 5 }, { bearing: 110 }, { x: .54 }, { x: .3 }, { time: 19 }]) {
      expect(earlierPosition({ ...map, shots: [{ ...before, ...patch }, after] }, 1)).toBeUndefined();
    }
    const data = recording();
    data[0].splice(65, 8);
    expect(earlierPosition({ ...map, route: mapFrom(data).route }, 1)).toBeUndefined();
    expect(earlierPosition({ ...map, shots: [before, { ...after, lost: 0 }] }, 1)).toBeUndefined();
  });
});

describe('nearby support', () => {
  const friend = (x: number, until = 31) => ({
    name: 'Sample', tankId: 42, samples: Array.from({ length: until * 2 }, (_, i) => ({ time: i / 2, x, y: .5 })),
  });
  const drive = (): BattleMap => ({
    ...mapFrom(), contacts: [], allies: [friend(.2), friend(.9)],
    route: [[{ time: 0, x: .2, y: .5 }, { time: 30, x: .65, y: .5 }]],
  });
  const change = (map: BattleMap) => replayTimeline(map).highlights.find(e => e.kind === 'support');

  it('fills only off-screen allied intervals, with the direct track taking priority on return', () => {
    const data = recording();
    data[7] = { 2: [[0, 0, 0], [.5, 0, 0], [10, 390, -330], [10.5, 390, -330]] };
    data[10] = {
      2: [[.25, [-400, 400]], [2, [380, -320]], [4, [390, -330]], [13, [390, -330]], [15, null]],
      3: [[2, [-400, 400]]],
      16: [[2, [-200, 300]]],
    };
    const allies = new Map<number, typeof tank & { destroyedAt?: number }>([
      [2, tank], [3, { ...tank, until: 12, destroyedAt: 12 }],
    ]);
    const map = analyseRecording(data, match, { bounds }, false, undefined, undefined, { allies, enemies })!;
    const at = (time: number) => supportAt(map, time, { x: .5, y: .5 })!;
    expect(at(.3)).toMatchObject({ nearby: 1, vehicles: [{ x: .5, y: .5 }] });
    expect(at(1).vehicles).toHaveLength(0);
    expect(at(3)).toMatchObject({ nearby: 0, vehicles: [
      { letter: 'A', x: .88, y: .82 }, { letter: 'B', x: .1, y: .1 },
    ] });
    expect(markerAt(map.allies![0], 3, 1000, true)).toEqual({ x: .885, y: .825 });
    expect(at(9).vehicles[0]).toMatchObject({ x: .89, y: .83, minimapUntil: 10 });
    expect(at(10).vehicles[0].minimapUntil).toBeUndefined();
    expect(at(11).vehicles.map(v => v.letter)).toEqual(['B']);
    expect(at(12)).toMatchObject({ alive: 1, vehicles: [] });
    expect(at(14).vehicles).toHaveLength(1);
    expect(at(15).vehicles).toHaveLength(0);
    expect(contactsAt(map, 3)).toEqual([]);
  });

  it('keeps the original tracks on bad minimap data and stops at invalid coordinates or zero HP', () => {
    const data = recording();
    data[7] = { 2: [[0, 0, 0], [.5, 0, 0], [9, 0, 0], [9.5, 0, 0]] };
    data[9] = { 2: [[0, 500], [6, 0]] };
    const allies = new Map([[2, { key: tank.key, maxHp: 500, until: 20 }]]);
    const read = () => analyseRecording(data, match, { bounds }, false, undefined, undefined, { allies })!;
    data[10] = { 2: [[1, [400, 320]], [3, [501, 320]], [5, [400, 325]]] };
    const map = read();
    for (const t of [.1, 1, 2, 5]) expect(supportAt(map, t)?.vehicles).toHaveLength(1);
    for (const t of [3, 4, 6, 9]) expect(supportAt(map, t)?.vehicles).toHaveLength(0);
    data[10] = { 2: [[2, [400, 320]], [1, null]] };
    expect(read().allies![0].samples.map(p => p.time)).toEqual([0, .5]);
  });

  it('only returns roster allies within both lifetimes and keeps missing allies distinct from losses', () => {
    const data = recording();
    data[7] = {
      1: [[1, 0, 0], [1.5, 1, 0]],
      2: [[1, 60, 0], [1.5, 62, 0], [2, 70, 0], [2.5, 74, 0]],
      3: [[1, 200, 0], [1.5, 200, 0], [2, 200, 0]],
      4: [[1, 30, 0], [1.5, NaN, 0]],
      16: [[1, 0, 0], [1.5, 1, 0]],
    };
    const allies = new Map<number, typeof tank & { destroyedAt?: number }>([
      [2, { ...tank, until: 2, destroyedAt: 2 }], [3, tank], [4, tank], [5, tank],
    ]);
    const map = analyseRecording(data, match, { bounds }, false, undefined, undefined, { enemies, allies })!;
    expect(map.allies).toHaveLength(4);
    expect(map.allies!.map(t => t.samples.length)).toEqual([2, 3, 0, 0]);
    expect(Object.keys(map.allies![0]).sort()).toEqual(['destroyedAt', 'name', 'samples', 'tankId']);
    const player = { x: .5, y: .5 };
    const group = supportAt(map, 1.25, player)!;
    expect(group).toMatchObject({ nearby: 1, alive: 4, uncertain: true, nearest: { letter: 'A', name: 'Sample' } });
    expect(group.vehicles.map(t => t.letter)).toEqual(['A', 'B']);
    expect(group.nearest!.distance).toBeCloseTo(60);
    expect(supportAt(map, 1.75, player)?.vehicles.map(t => t.letter)).toEqual(['B']);
    expect(supportAt(map, 2, player)?.alive).toBe(3);
    expect(supportAt(map, 1.25)?.nearest).toBeUndefined();
    expect(supportAt(mapFrom(), 1)).toBeUndefined();
    expect(contactsAt(map, 2.1)).toHaveLength(2);
  });

  it('flags a sustained departure and offers a return to a moment with verified proximity', () => {
    const map = drive();
    const event = change(map)!;
    expect(event).toMatchObject({ time: 11, support: { together: 1, advanced: true, fallback: 'F3' } });
    expect(event.support?.hit).toBeUndefined();
    expect(event.support?.threat).toBeUndefined();
    expect(replayFocusReason(map, event)).toBe('Lost nearby support');
    expect(supportAt(map, event.time, playerAt(map.route, event.time))!.nearby).toBe(0);
    expect(supportAt(map, 1, playerAt(map.route, 1))!.nearby).toBe(1);
    expect(replayTimeline(map).events.map(e => e.kind)).toEqual(['start', 'support', 'end']);
  });

  it('identifies pressure before a hit and stays on the same continuous route', () => {
    const map = drive();
    const hit = { x: .5, y: .5, time: 20.25, tankId: 3, name: 'Opponent', lost: 300 };
    map.incoming = [hit];
    expect(replayTimeline(map).focus).toMatchObject({ kind: 'support', time: 11, support: { hit } });
    expect(replayFocusReason(map, replayTimeline(map).focus)).toBe('Lost nearby support before a hit');
    map.route = [[map.route[0][0], { time: 18, x: .47, y: .5 }], [{ time: 20, x: .5, y: .5 }, map.route[0][1]]];
    expect(change(map)?.support?.hit).toBeUndefined();
    map.route = [[map.route[0][0], { time: 10, x: .35, y: .5 }], map.route[1]];
    expect(change(map)).toBeUndefined();
  });

  it('only considers an allied sector away from observed threats', () => {
    const map = drive();
    const enemy = (x: number) => ({ ...friend(x), samples: [{ time: 11, x, y: .5 }, { time: 11.25, x, y: .5 }] });
    map.contacts = [enemy(.5)];
    expect(change(map)?.support).toMatchObject({ threat: 'F6', fallback: 'F3' });
    for (const x of [.2, .15, .31]) {
      map.contacts = [enemy(.5), enemy(x)];
      expect(change(map)?.support?.fallback).toBeUndefined();
    }
  });

  it('distinguishes confirmed destruction from a missing nearby update or a disconnected ally', () => {
    const map = drive();
    map.route = [[{ time: 0, x: .2, y: .5 }, { time: 30, x: .2, y: .5 }]];
    map.contacts = [{ ...friend(.4), samples: [{ time: 12, x: .4, y: .5 }, { time: 12.25, x: .4, y: .5 }] }];
    map.allies![0] = friend(.2, 10);
    expect(change(map)).toBeUndefined();
    map.allies![0].destroyedAt = 10;
    expect(change(map)).toMatchObject({ time: 12, support: { advanced: false, threat: 'F5' } });
    expect(visitPoints(map).support).toMatchObject({ time: 10, x: .2, y: .5 });
    map.contacts = [];
    expect(change(map)).toBeUndefined();
  });

  it('suppresses brief separation, incomplete local tracks, position jumps and continuous escort', () => {
    const map = drive();
    const escort = friend(.2);
    for (const p of escort.samples) p.x += .015 * p.time;
    map.allies!.push(escort);
    expect(change(map)).toBeUndefined();
    escort.samples = escort.samples.filter(p => p.time < 11 || p.time >= 15);
    expect(change(map)).toBeUndefined();
    escort.samples = [];
    expect(change(map)).toBeUndefined();
    map.allies!.pop();
    map.route[0][1] = { time: 16, x: .44, y: .5 };
    expect(change(map)).toBeUndefined();
    const track = map.allies![0].samples;
    track[1].x = .9;
    expect(supportAt(map, .2, { x: .2, y: .5 })?.nearby).toBe(0);
    track.splice(1, 1);
    expect(supportAt(map, .2, { x: .2, y: .5 })?.nearby).toBe(0);
  });

  it('does not use an old distant sample to rule out nearby support indefinitely', () => {
    const map = drive();
    map.allies![1] = friend(.9, 2);
    expect(supportAt(map, 3, playerAt(map.route, 3))?.uncertain).toBe(false);
    expect(supportAt(map, 11, playerAt(map.route, 11))?.uncertain).toBe(true);
    expect(change(map)).toBeUndefined();
  });
});
