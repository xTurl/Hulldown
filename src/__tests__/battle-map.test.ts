import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect } from 'vitest';
import { analyseRecording, recordingEvents, type Recording, type Match } from '../main/services/spatial/analysis';
import { shotEffects } from '../main/services/spatial/shot-effects';
import { heightTile, readBounds, vehicleLookups, withMap } from '../main/services/spatial/map-files';
import { detailedMap, minimap } from '../main/services/spatial/minimap';
import { startingTeams } from '../main/services/replay-evidence';
import { readBattleMap } from '../main/services/spatial/read';
import { focusShot, openingReturn, positionContext } from '../shared/utils/firing-position';
import { indexedReplay, scanReplays } from '../main/services/replay-parser';
import { BLOCK0_NORMAL, BLOCK1_WIN, buildReplayBuffer } from './replay-fixture';
import { packedXml, terrainTile } from './game-package-fixture';

const match: Match = {
  accountId: 112233, arenaId: '1234567890123456789', region: 'EU', playedAt: new Date(2026, 9, 15, 11, 12).getTime(),
  tankKey: 'usa:test', shots: 2, lifeTime: 10, duration: 30, damageReceived: 450, directFire: true,
};
const bounds = { left: -400, top: 400, size: 1000 };
const files = { bounds, elevation: (x: number) => x >= 18 && x <= 25 ? 11 : 10 };
function recording(): Recording {
  return [
    Array.from({ length: 41 }, (_, i) => [i / 4, i, 10, 100]),
    [[1, 6, 12, 100, 800, 0, 0], [3, 12, 12, 102, 0, 0, 800]], [1.01, 3.02],
    [[.5, 800, 700], [2, 700, 500], [3.1, 500, 400], [7, 400, 375], [7.1, 375, 350]],
  ];
}
const analyse = (record = recording(), changes: Partial<Match> = {}) =>
  analyseRecording(record, { ...match, ...changes }, files, false);

describe('post-battle map', () => {
  it('rejects a broken path but keeps a verified path when optional events are null', () => {
    const broken = (layer: number) => {
      const input = recording();
      Object.assign(input[layer]!, { 0: null });
      return input;
    };
    expect(analyse(broken(0))).toBeUndefined();
    for (const layer of [1, 2]) expect(analyse(broken(layer))).toMatchObject({ status: 'ready', shotsVerified: false });
    expect(analyse(broken(3))?.shots[0].lost).toBeUndefined();
  });
  it('uses the arena offset, inverts the north axis and places shots at the tank, not the muzzle', () => {
    const data = analyse()!;
    expect(data.route[0][0]).toEqual({ x: .4, y: .3, time: 0 });
    expect(data.shotsVerified).toBe(true);
    expect(data.shots[0]).toMatchObject({ time: 1, x: .404, y: .3, bearing: 90, ridge: { distance: 12, height: 1 } });
    expect(data.shots[1]).toMatchObject({ time: 3, x: .412, y: .3, bearing: 0, ridge: null });
  });
  it('ends an observation at the next shot or four seconds, without counting the same HP twice', () => {
    const data = analyse()!;
    expect(data.shots.map(s => [s.moved, s.lost, s.lossDelay])).toEqual([[4, 200, 1], [16, 125, 4]]);
    expect(focusShot(data.shots)).toBe(0);
    expect(positionContext(data, 1)).toMatchObject({ count: 2, repeatedLoss: true });
    const input = recording();
    input[3][0][2] = 699;
    input[3][1][2] = 501;
    expect(analyse(input)!.shots[0].lost).toBeUndefined();
    expect(analyse(recording(), { damageReceived: 470 })!.shots[0].lost).toBeUndefined();
  });
  it('separates simultaneous damage from the first and last losses after firing', () => {
    const data = recording();
    data[3] = [[3, 800, 700], [3, 700, 500], [3.25, 500, 400], [5, 400, 350]];
    expect(analyse(data)!.shots).toMatchObject([
      { lost: 0 }, { lostAtFire: 300, lost: 150, firstLossDelay: .25, lossDelay: 2 },
    ]);
    expect(analyse(data, { damageReceived: 449 })!.shots[1].lostAtFire).toBeUndefined();
    data[3] = [[3, 800, 350]];
    expect(analyse(data)!.shots[1]).toMatchObject({ lostAtFire: 450, lost: 0 });
    data[1][0] = data[1][1];
    data[2] = [];
    expect(analyse(data)!.shots.map(s => s.lostAtFire)).toEqual([undefined, 450]);
  });
  it('omits terrain for another build, unsupported guns or incompatible elevations', () => {
    expect(analyseRecording(recording(), match, files, true)!.shots[0].ridge).toBeUndefined();
    expect(analyse(recording(), { directFire: false })!.shots[0].ridge).toBeUndefined();
    for (const elevation of [() => 5, () => undefined, (x: number) => x < 20 ? 10 : 14])
      expect(analyseRecording(recording(), match, { bounds, elevation }, false)!.shots[0].ridge).toBeUndefined();
  });
  it('distinguishes actual terrain height from gun depression on flat or descending ground', () => {
    const input = recording();
    input[1][0][5] = -32;
    for (const elevation of [() => 10, (x: number) => 10 - (x - 4) * .01])
      expect(analyseRecording(input, match, { bounds, elevation }, false)!.shots[0].ridge).toBeNull();
    const elevation = (x: number) => x >= 18 && x <= 25 ? 10.6 : 10;
    expect(analyseRecording(input, match, { bounds, elevation }, false)!.shots[0].ridge)
      .toEqual({ distance: 12, height: .6 });
  });
  it('keeps gaps in the route and rejects incomplete or implausible position trails', () => {
    const input = recording();
    input[0].splice(18, 5);
    expect(analyse(input)!.route).toHaveLength(2);
    expect(analyse(input)!.shots[1].moved).toBeUndefined();
    input[0][1][2] = NaN;
    expect(analyse(input)).toBeUndefined();
    input[0][1] = [.25, -600, 0, 0];
    expect(analyse(input)).toBeUndefined();
    input[0].splice(0, 14);
    expect(analyse(input)).toBeUndefined();
  });
  it('keeps the path but hides all shots when timing, position or counts disagree', () => {
    const data = recording();
    data[2] = [];
    expect(analyse(data)!.shotsVerified).toBe(true);
    expect(analyse(data, { shots: 1 })).toMatchObject({ shots: [], shotsVerified: false });
    data[2] = [1, 3.4];
    expect(analyse(data)!.shots).toEqual([]);
    data[2] = [1, 3];
    data[1][1][1] = 50;
    expect(analyse(data)!.shots).toEqual([]);
    expect(analyse([data[0], [], [], []], { shots: 0 })!.shotsVerified).toBe(true);
  });
  it('suggests a nearby crest only for a similar firing direction and a verified loss-free example', () => {
    const map = analyse()!;
    const [crest, hit] = map.shots;
    Object.assign(crest, { bearing: -175, lost: 0 });
    hit.bearing = 170;
    expect(positionContext(map, 1).comparison).toEqual({ index: 0, metres: 8 });
    for (const patch of [{ lost: undefined }, { lostAtFire: 50 }, { bearing: 10 }, { ridge: undefined }, { x: .9 }]) {
      const changed = { ...map, shots: [{ ...crest, ...patch }, hit] };
      expect(positionContext(changed, 1).comparison).toBeUndefined();
    }
  });
  it('flags a long drive back to spawn before firing only with an uninterrupted opening', () => {
    const map = analyse()!;
    map.shots = [{ ...map.shots[0], x: .94, y: .83, time: 108 }];
    const start = { x: .88, y: .83, time: 0 };
    const turn = { x: .58, y: .83, time: 40 };
    map.route = [[start, turn, map.shots[0]]];
    expect(openingReturn(map)).toEqual({ distance: 660, offset: 60, sector: 'J0', time: 108 });
    map.route = [[start], [turn, map.shots[0]]];
    expect(openingReturn(map)).toBeUndefined();
    map.route = [[start, map.shots[0]]];
    expect(openingReturn(map)).toBeUndefined();
    map.shots = [];
    expect(openingReturn(map)).toBeUndefined();
  });
});

describe('early return to the garage', () => {
  it('can show recorded shot and HP times independently of final totals or map coordinates', () => {
    const data = recording();
    const events = recordingEvents(data, { playerMaxHp: 800 });
    expect(events.shots).toEqual([{ time: 1 }, { time: 3 }]);
    expect(events.losses).toEqual([
      { time: .5, lost: 100 }, { time: 2, lost: 200 }, { time: 3.1, lost: 100 },
      { time: 7, lost: 25 }, { time: 7.1, lost: 25 },
    ]);
    expect(recordingEvents(data, { playerMaxHp: 801 })).toEqual({ shots: [{ time: 1 }, { time: 3 }], losses: [] });
    data[2][0] = 4;
    expect(recordingEvents(data, { playerMaxHp: 800 })).toEqual({ shots: [], losses: events.losses });
    data[2] = [];
    data[3][2][1] = 490;
    expect(recordingEvents(data, { playerMaxHp: 800 })).toEqual({ shots: [{ time: 1 }, { time: 3 }], losses: [] });
    data[1][1][0] = 30;
    expect(recordingEvents(data, { playerMaxHp: 800 })).toEqual({ shots: [], losses: [] });
  });

  const garage = { mapName: BLOCK0_NORMAL.mapDisplayName, battleType: 'Standard', survived: false };
  const vehicles = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, {
    name: i === 0 ? BLOCK0_NORMAL.playerName : 'PrivateName' + i,
    team: i < 15 ? 1 : 2, vehicleType: i === 0 ? 'usa:test' : 'usa:A1_Sample', maxHealth: 800,
  }]));
  const setup = { ...BLOCK0_NORMAL, playerVehicle: 'usa-test', dateTime: '15.10.2026 11:12:00', vehicles,
    mapName: '01_test', battleType: 1, clientVersionFromExe: '99.0.0' };

  it('uses the original shot index for hits, including zero damage, with no route or final report', () => {
    const { teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, Infinity)!;
    const data = recording();
    data[12] = [[1, 16, 0], [0, 17, 450]];
    const events = recordingEvents(data, teams);
    expect(events.shots).toEqual([
      { time: 1, target: { name: 'Sample', dealt: 450 } },
      { time: 3, target: { name: 'Sample', dealt: 0 } },
    ]);
    expect(JSON.stringify(events)).not.toContain('PrivateName');
    data[12] = [[1, 16, 250], [0, 16, 551]];
    expect(recordingEvents(data, teams).shots.every(s => !s.target)).toBe(true);
    data[12] = [[0, 16, 100], [0, 17, 200]];
    expect(recordingEvents(data, teams).shots).toEqual([{ time: 1 }, { time: 3 }]);
    data[12] = [[0, 2, 400], [1, 999, 300]];
    expect(recordingEvents(data, teams).shots.every(s => !s.target)).toBe(true);
  });

  it('keeps shell types aligned with original shots independently of target evidence', () => {
    const { teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, Infinity)!;
    const data = recording();
    data[12] = [[1, 16, 0, [[[1, 2]], null]]];
    data[13] = ['AP', 'APCR'];
    const shots = () => recordingEvents(data, teams).shots;
    expect(shots()).toEqual([
      { time: 1, ammo: 'AP' },
      { time: 3, ammo: 'APCR', target: { name: 'Sample', dealt: 0, effects: ['ricochet'] } },
    ]);
    data[13] = ['HEAT', 'unknown'];
    expect(shots().map(s => s.ammo)).toEqual(['HEAT', undefined]);
    data[13] = ['HE'];
    expect(shots().map(s => s.ammo)).toEqual([undefined, undefined]);
    expect(shots()[1].target?.effects).toEqual(['ricochet']);
  });

  it('links surface impacts to original shots without assigning a target or zero damage', () => {
    const data = recording();
    data[13] = ['AP', 'HE'];
    data[14] = [[1, [5, [25, 12, 100]]], [0, [1, [13, 10, 100]]]];
    expect(recordingEvents(data).shots).toEqual([
      { time: 1, ammo: 'AP', outcome: 'ground' },
      { time: 3, ammo: 'HE', outcome: 'obstacle' },
    ]);
    data[14] = [[0, [10, [2, 0, 3]]], [1, [99, [2, 0, 3]]]];
    expect(recordingEvents(data).shots.map(s => s.outcome)).toEqual(['water', undefined]);
    data[14] = [[0, [0, [2, NaN, 3]]], [1, [3, [2, 1, 3]]]];
    expect(recordingEvents(data).shots.map(s => s.outcome)).toEqual([undefined, 'obstacle']);
    data[14][0][0] = 1;
    expect(recordingEvents(data).shots.map(s => s.outcome)).toEqual([undefined, undefined]);
  });

  it('only separates rocky ground and raised stone on a matching terrain build', () => {
    const data = recording();
    data[14] = [[0, [2, [10, 10.02, 100]]], [1, [2, [25, 13, 100]]]];
    const run = (older: boolean) => analyseRecording(data, match, files, older)!.events!.shots.map(s => s.outcome);
    expect(run(false)).toEqual(['ground', 'obstacle']);
    expect(run(true)).toEqual(['stone', 'stone']);
    expect(recordingEvents(data).shots.map(s => s.outcome)).toEqual(['stone', 'stone']);
    data[14][0] = [0, [2, [10, 10.35, 100]]];
    expect(run(false)[0]).toBe('stone');
  });

  it('requires an open tracer, full observation and complete hit accounting for a miss', () => {
    const { teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, Infinity)!;
    const data = recording();
    data[12] = [[1, 16, 0, [[[1, 1]], null]]];
    data[14] = [[0, null], [1, [0, [1, 2, 3]]]];
    const full = { ...match, directHitsOnly: 1 };
    const events = recordingEvents(data, teams, full);
    expect(events.shots).toEqual([
      { time: 1, outcome: 'miss' },
      { time: 3, target: { name: 'Sample', dealt: 0, effects: ['ricochet'] } },
    ]);
    for (const result of [undefined, match, { ...full, directHitsOnly: 2 }, { ...full, lifeTime: 4 }]) {
      expect(recordingEvents(data, teams, result).shots[0].outcome).toBeUndefined();
    }
    data[14] = [];
    expect(recordingEvents(data, teams, full).shots[0].outcome).toBeUndefined();
  });

  it('separates ammo on simultaneous enemy hits and ignores non-shell HP losses and unknown codes', () => {
    const { teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, Infinity)!;
    const data = recording();
    data[3] = [[1, 800, 700, 16, 0, 'HEAT'], [2, 700, 600, 17, 0, 'HE'], [3, 600, 500, 17, 2, 'HE'],
      [4, 500, 400, 16, 0, 'unknown'], [5, 400, 350, 2, 0, 'AP']];
    data[4] = [[1, 17, [[3, 1]], 'APCR'], [1, 16, null, null], [2, 16, [[1, 2]], 'AP'], [3, 17, [[0, 0]], 'unknown']];
    for (const result of [undefined, match]) {
      const events = recordingEvents(data, teams, result);
      expect(events.losses.map(l => l.ammo)).toEqual(['HEAT', 'HE', undefined, undefined, undefined]);
      expect(events.zeroHits?.map(h => h.ammo)).toEqual(['APCR', 'AP', undefined]);
      expect(events.zeroHits?.[2].effects).toEqual(['chassisHit']);
    }
    const map = analyseRecording(data, match, files, false, undefined, undefined, teams, { survived: true })!;
    expect(map.incoming).toHaveLength(1);
    expect(map.incoming[0]).toMatchObject({ time: 1, lossIndex: 0, lost: 100 });
    expect(map.events?.losses[0].ammo).toBe('HEAT');
  });

  it('records enemy impacts even with no HP losses, using the player’s suspension and no outgoing module flags', () => {
    const { teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, Infinity)!;
    const data = recording();
    teams.enemies.get(16)!.wheeled = false;
    data[3] = [];
    data[4] = [[3, 16, [[0, 0], [3, 1]]], [1.1, 16, [[1, 2]]], [1.1, 16, [[3, 3]]],
      [2, 2, [[3, 2]]], [2, 99, [[1, 0]]], [2, 16, null], [2, 16], [2, 16, []], [2, 16, [[99, 2]]],
      [-1, 16, [[3, 2]]], [12, 16, [[3, 2]]]];
    data[12] = [[1, 16, 0, [[[3, 1]], 0x100d20]]];
    const events = recordingEvents(data, { ...teams, playerWheeled: true });
    expect(events.shots[1].target?.effects).toEqual(['blocked', 'trackDamaged']);
    expect(events.losses).toEqual([]);
    expect(events.zeroHits).toEqual([
      { time: 1.1, attacker: { name: 'Sample' }, effects: ['ricochet'] },
      { time: 1.1, attacker: { name: 'Sample' }, effects: ['blocked', 'gunHit'] },
      { time: 3, attacker: { name: 'Sample' }, effects: ['blocked', 'wheelHit'] },
    ]);
    expect(recordingEvents(data, teams).zeroHits?.at(-1)?.effects).toEqual(['blocked', 'chassisHit']);
    expect(recordingEvents(data, teams, match).zeroHits).toBeUndefined();
    expect(JSON.stringify(events)).not.toContain('PrivateName');
  });

  it('cuts enemy zero hits at destruction while retaining a simultaneous hit from another tank', () => {
    const { teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, Infinity)!;
    const data = recording();
    data[3] = [[4, 800, 0, 17, 0]];
    data[4] = [[4, 17, null], [4, 16, [[2, 1]]], [4.1, 16, [[3, 1]]]];
    const events = analyseRecording(data, undefined, files, false, undefined, undefined, teams)!.events!;
    expect(events.zeroHits).toEqual([{ time: 4, attacker: { name: 'Sample' }, effects: ['deflected'] }]);
    expect(events.losses).toEqual([{ time: 4, lost: 800, attacker: { name: 'Sample' } }]);
    data[3][0][1] = 799;
    expect(recordingEvents(data, teams).zeroHits).toBeUndefined();
  });

  it('checks individual models and amounts against the final duels without distributing aggregate damage', () => {
    const { teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, match.lifeTime)!;
    const data = recording();
    data[3] = [[2, 800, 700, 16, 0], [4, 700, 350, 17, 2]];
    data[12] = [[1, 16, 200]];
    const duel = { key: 'usa:A1_Sample', tankId: 7, incoming: 1, hits: 1, pens: 1, dealt: 300, taken: 100 };
    const opponents = new Map([[16, duel], [17, { ...duel, taken: 350 }]]);
    const read = () => analyseRecording(data, match, files, false, opponents, 0, teams)!.events!;
    expect(read().shots).toEqual([{ time: 1 }, { time: 3, target: { name: 'Sample', dealt: 200 } }]);
    expect(read().losses.map(l => l.attacker?.name)).toEqual(['Sample', 'Sample']);
    duel.dealt = 100;
    duel.taken = 80;
    expect(read().shots[1].target).toBeUndefined();
    expect(read().losses.map(l => l.attacker?.name)).toEqual([undefined, 'Sample']);
    data[12] = [[1, 16, 0]];
    duel.hits = 0;
    expect(read().shots[1].target).toBeUndefined();
  });

  it('only adds effects to verified zero damage and keeps a result with unfamiliar optional data', () => {
    const { teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, Infinity)!;
    const data = recording();
    teams.enemies.get(16)!.wheeled = false;
    data[12] = [[0, 16, 0, [[[3, 1]], 0x100d20]], [1, 17, 301, [[[3, 1]], null]]];
    const events = recordingEvents(data, teams);
    expect(events.shots[0].target).toEqual({ name: 'Sample', dealt: 0, effects: ['blocked', 'trackDamaged'] });
    expect(events.shots[1].target).toEqual({ name: 'Sample', dealt: 301 });
    data[12][0][3] = [[[99, 0]], 0x100d20];
    expect(recordingEvents(data, teams).shots[0].target).toEqual({ name: 'Sample', dealt: 0 });
    data[12][0][3] = [[], null];
    expect(recordingEvents(data, teams).shots[0].target?.effects).toBeUndefined();
  });

  it('distinguishes ricochets and stopped shells, even with multiple impact points', () => {
    expect(shotEffects([[[1, 1]], null])).toEqual(['ricochet']);
    expect(shotEffects([[[0, 2], [2, 1]], 0x100060])).toEqual(['deflected']);
    expect(shotEffects([[[1, 2], [3, 1]], 0x100020])).toEqual(['deflectedBlocked']);
    expect(shotEffects([[[0, 1], [3, 2]], null])).toEqual(['blocked']);
    expect(shotEffects([[[3, 3]], 0x100080])).toEqual(['blocked', 'gunHit']);
    expect(shotEffects([[[5, 1]], 0x101580])).toEqual(['gunDamaged']);
    expect(shotEffects([[[5, null]], null])).toEqual(['critical']);
    expect(shotEffects([[[4, null]], null])).toBeUndefined();
  });

  it('distinguishes hitting the running gear from damaging it, and tracks from wheels', () => {
    expect(shotEffects([[[0, 0]], 0x100100], false)).toEqual(['trackHit']);
    expect(shotEffects([[[0, 0]], 0x100100], true)).toEqual(['wheelHit']);
    expect(shotEffects([[[0, 0]], null])).toEqual(['chassisHit']);
    expect(shotEffects([[[6, 4]], 0x100d00], true)).toEqual(['wheelDamaged']);
    expect(shotEffects([[[5, 1]], 0x100d00])).toEqual(['chassisDamaged']);
    expect(shotEffects([[[5, 1]], 0x100500], false)).toEqual(['moduleDamaged']);
  });

  it('plays the original packets without a result, cutting the route at zero HP and ignoring wreck updates', () => {
    const { teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, Infinity)!;
    const data = recording();
    data[3] = [[3.1, 800, 600, 16, 0], [4, 600, 0, 16, 0]];
    data[4] = [[3.1, 16], [4, 16]];
    data[6] = { 16: [[2, 0, 0], [2.25, 1, 0], [4.5, 10, 0], [4.75, 10, 0]] };
    const map = analyseRecording(data, undefined, files, false, undefined, undefined, teams)!;
    expect(map).toMatchObject({ status: 'ready', recordingOnly: true, partial: true, incoming: [],
      events: { shots: [{ time: 1 }, { time: 3 }], losses: [{ time: 3.1, lost: 200 }, { time: 4, lost: 600 }] } });
    expect(map.route.at(-1)!.at(-1)!.time).toBe(4);
    expect(map.contacts![0].samples).toHaveLength(2);
    expect(map.shots.map(s => s.time)).toEqual([1, 3]);
    expect(map.shots.every(s => s.ridge == null && s.lost == null)).toBe(true);
    data[0][0][1] = -900;
    expect(analyseRecording(data, undefined, files, false, undefined, undefined, teams)).toBeUndefined();
  });

  it('only considers one-block files for matching garage results, including renamed recordings', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hd-garage-map-'));
    const filename = 'renamed.wotreplay';
    const module = new WebAssembly.Module(new Uint8Array(readFileSync('assets/replay-reader.wasm')));
    const request = { dir, filename, match: { ...match, tankKey: 'usa-test' } };
    const write = (change = {}) => writeFileSync(join(dir, filename),
      Buffer.concat([buildReplayBuffer({ ...setup, ...change }), Buffer.alloc(20)]));
    try {
      write();
      await scanReplays(dir, match.accountId, new Set(), () => {}, undefined, 'EU');
      const lookup = (region: string, id = match.accountId) => indexedReplay(dir, id, region, match.arenaId, match.playedAt);
      expect(lookup('EU')).toBe(filename);
      expect(lookup('NA')).toBeUndefined();
      expect(lookup('EU', 222)).toBeUndefined();
      expect(indexedReplay(dir, match.accountId, 'EU', match.arenaId)).toBeUndefined();
      expect(readBattleMap(request, module).status).toBe('missing');
      const partial = { dir, match: { ...request.match, arenaId: 'partial_renamed' }, recordingOnly: garage };
      expect(readBattleMap(partial, module).status).toBe('unsupported');
      expect(readBattleMap({ ...partial, match: { ...partial.match, arenaId: 'partial_../renamed' } }, module).status).toBe('missing');
      // Only a matching setup can reach the version check.
      expect(readBattleMap({ ...request, garage }, module).status).toBe('unsupported');
      for (const change of [{ playerID: 0 }, { playerID: 5 }, { serverName: 'NA1' }, { mapDisplayName: 'Other' },
        { dateTime: '15.10.2026 11:12:01' }, { playerVehicle: 'usa-other' }, { battleType: 27 },
        { playerName: 'unknown' }, { gameplayID: 'assault' }, { vehicles: { ...vehicles, 2: vehicles[1] } },
        { vehicles: { ...vehicles, 2: vehicles[16] } }, { vehicles: { ...vehicles, 1: { ...vehicles[1], vehicleType: 'usa:B' } } }]) {
        write(change);
        expect(readBattleMap({ ...request, garage }, module).status).toBe('missing');
        expect(readBattleMap(partial, module).status).toBe('missing');
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('labels the source of each loss independently of direct impacts and never infers an origin', () => {
    const { teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, match.lifeTime)!;
    const data = recording();
    data[3] = [[1.5, 800, 700, 16, 0], [2, 700, 600, 17, 0], [3, 600, 450, 2, 0],
      [4, 450, 350, 16, 2], [10, 350, 0, 17, 0]];
    data[4] = [[1.5, 16], [2, 16], [3, 2], [4, 16], [10, 17]];
    const map = analyseRecording(data, { ...match, damageReceived: 800 }, files, false, undefined, undefined, teams, garage)!;
    expect(map.events?.shots).toEqual([{ time: 1 }, { time: 3 }]);
    expect(map.events?.losses).toHaveLength(5);
    expect(map.events?.losses.map(l => l.attacker?.name)).toEqual(['Sample', 'Sample', undefined, 'Sample', 'Sample']);
    expect(map.incoming).toEqual([
      { time: 1.5, lost: 100, x: .406, y: .3, name: 'Sample', lossIndex: 0 },
      { time: 10, lost: 350, x: .44, y: .3, name: 'Sample', lossIndex: 4 },
    ]);
    expect(analyseRecording(data, { ...match, damageReceived: 800 }, files, false, undefined, undefined, teams)?.incoming).toEqual([]);
    data[4] = [[1.6, 16], [10, 16]];
    expect(analyseRecording(data, { ...match, damageReceived: 800 }, files, false, undefined, undefined, teams, garage)?.incoming).toEqual([]);
  });

  it('checks HP, final loss time and shots against the report, trims wrecks and drops personal identifiers', () => {
    const { id, teams } = startingTeams(vehicles, setup.playerName, setup.playerVehicle, match.lifeTime)!;
    expect(id).toBe(1);
    expect(teams.enemies.size).toBe(15);
    expect(teams.allies.size).toBe(14);
    const input = recording();
    input[3].push([10, 350, 0]);
    input[6] = { 16: [[2, 0, 0], [2.25, 1, 0], [3, 10, 0], [3.25, 10, 0]] };
    input[7] = { 2: [[2, 0, 0], [2.5, 1, 0]] };
    input[9] = { 16: [[2, 800], [3, 0]] };
    const read = (changes: Partial<Match> = {}) => analyseRecording(input, { ...match, damageReceived: 800, ...changes },
      files, false, undefined, undefined, teams, garage);
    const map = read()!;
    expect(map).toMatchObject({ status: 'ready', partial: true, shotsVerified: true, incoming: [] });
    expect(map.contacts![0].samples).toHaveLength(2);
    expect(map.allies![0].samples).toHaveLength(2);
    expect(map.contacts![0].destroyedAt).toBeUndefined();
    expect(JSON.stringify(map)).not.toContain('PrivateName');
    expect(read({ shots: 1 })).toBeUndefined();
    expect(read({ damageReceived: 799 })).toBeUndefined();
    input[3].pop();
    expect(read({ damageReceived: 450 })).toBeUndefined();
    input[3].push([8, 350, 0]);
    expect(read()).toBeUndefined();
  });
});

describe('local recording boundaries', () => {
  it('uses the vehicle list label and tolerates a missing or invalid local message catalogue', () => {
    const list = (userString: string) => packedXml({ Test: { userString } });
    const catalogue = Buffer.concat([Buffer.alloc(44), Buffer.from('Tank\0Model 1\0')]);
    [0x950412de, 0, 1, 28, 36, 0, 0, 4, 44, 7, 49].forEach((word, i) => catalogue.writeUInt32LE(word, i * 4));
    const reads: string[] = [];
    const lookup = (label: string) => vehicleLookups(() => list(label), nation => {
      reads.push(nation);
      return catalogue;
    }).vehicleName;
    const read = lookup('#gb_vehicles:Tank');
    expect(read('uk:Test')).toBe('Model 1');
    expect(read('uk:Test')).toBe('Model 1');
    expect(lookup('#../gb_vehicles:Tank')('uk:Test')).toBeUndefined();
    expect(reads).toEqual(['gb']);
    expect(lookup('#gb_vehicles:Unknown')('uk:Test')).toBeUndefined();
    catalogue.writeUInt32LE(999, 40);
    expect(read('uk:Test')).toBeUndefined();
    expect(vehicleLookups(() => list('#gb_vehicles:Tank'), () => { throw Error('missing'); }).vehicleName('uk:Test')).toBeUndefined();
  });

  it('reads one unambiguous class from the installed list and tolerates missing or damaged entries', () => {
    const list = (tags: string) => packedXml({ Test: { tags } });
    const reads: string[] = [];
    const { vehicleClass: lookup, vehicleWheeled } = vehicleLookups(key => {
      reads.push(key);
      if (key.includes('/usa/')) return list('HD heavyTank role_HT');
      if (key.includes('/uk/')) return list('SPG AT-SPG');
      if (key.includes('/france/')) return Buffer.alloc(2);
      if (key.includes('/poland/')) return list('lightTank HD wheeledVehicle');
      throw Error('missing');
    });
    expect(lookup('../usa:Test')).toBeUndefined();
    expect(lookup('usa:Test')).toBe('heavyTank');
    expect(lookup('usa:Test_v2')).toBeUndefined();
    expect(reads).toEqual(['scripts/item_defs/vehicles/usa/list.xml']);
    expect(vehicleWheeled('usa:Test')).toBe(false);
    expect(vehicleWheeled('poland:Test')).toBe(true);
    expect(vehicleWheeled('uk:Test')).toBeUndefined();
    expect(vehicleWheeled('france:Test')).toBeUndefined();
    for (const key of ['uk:Test', 'france:Test', 'china:Test']) expect(lookup(key)).toBeUndefined();
  });

  it('ships an import-free reader with a bounded input buffer', () => {
    const bytes = readFileSync('assets/replay-reader.wasm');
    expect(bytes.toString('latin1')).not.toMatch(/\/tmp\/|\/home\/|\/Users\/|[A-Z]:\\Users\\/i);
    const module = new WebAssembly.Module(new Uint8Array(bytes));
    expect(WebAssembly.Module.imports(module)).toEqual([]);
    const { reserve } = new WebAssembly.Instance(module).exports;
    expect(typeof reserve === 'function' && reserve(16 * 1024 * 1024 + 1)).toBe(0);
    expect(typeof reserve === 'function' && reserve(64)).toBeGreaterThan(0);
  });
  it('checks ownership, exact match data and version again after indexing an arbitrarily named replay', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hd-map-'));
    const filename = 'renamed.wotreplay';
    const module = new WebAssembly.Module(new Uint8Array(readFileSync('assets/replay-reader.wasm')));
    const read = (changes: Partial<Match> = {}) => readBattleMap({ match: { ...match, ...changes }, dir, filename }, module).status;
    try {
      const setup = { ...BLOCK0_NORMAL, playerID: match.accountId, dateTime: '15.10.2026 11:12:00', serverName: 'EU1',
        playerVehicle: match.tankKey, battleType: 1, mapName: '01_test', clientVersionFromExe: '99.0.0' };
      const player = { ...BLOCK1_WIN.personal['112233'], accountDBID: match.accountId, shots: match.shots,
        damageReceived: match.damageReceived, lifeTime: match.lifeTime };
      const result = { ...BLOCK1_WIN, common: { winnerTeam: 1, bonusType: 1, duration: match.duration },
        vehicles: { 100: [player], 101: null }, personal: { 100: player }, arenaUniqueID: match.arenaId };
      writeFileSync(join(dir, filename), Buffer.concat([buildReplayBuffer(setup, [result]), Buffer.alloc(20)]));
      await scanReplays(dir, match.accountId, new Set(), () => {}, undefined, 'EU');
      expect(indexedReplay(dir, match.accountId, 'EU', match.arenaId)).toBe(filename);
      expect(indexedReplay(dir, match.accountId, 'NA', match.arenaId)).toBeUndefined();
      expect(read()).toBe('unsupported');
      for (const change of [{ accountId: 111 }, { arenaId: '1234567890123456790' }, { region: 'NA' },
        { playedAt: match.playedAt + 1 }, { tankKey: 'other' }, { shots: 20 }]) expect(read(change)).toBe('missing');
      writeFileSync(join(dir, filename), Buffer.alloc(10));
      expect(read()).toBe('missing');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('decodes DXT1 colours and rejects invalid map inputs before accessing packages', () => {
    const raw = Buffer.alloc(128 + 512 * 512 / 2);
    raw.write('DDS '); raw.write('DXT1', 84);
    raw.writeUInt32LE(512, 12); raw.writeUInt32LE(512, 16);
    raw.writeUInt16LE(0xf800, 128); raw.writeUInt16LE(0x001f, 130); raw[132] = 4;
    expect([...minimap(raw).slice(0, 8)]).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
    expect(() => minimap(raw.subarray(0, 256))).toThrow();
    expect(() => readBounds(raw)).toThrow();
    expect(() => withMap('.', '01_../../map', () => null)).toThrow('Invalid arena name');
  });
  it.each([1024, 1536])('retains the last texel of a native %i px minimap', size => {
    const raw = Buffer.alloc(128 + size * size / 2);
    raw.write('DDS '); raw.write('DXT1', 84);
    raw.writeUInt32LE(size, 12); raw.writeUInt32LE(size, 16);
    raw.writeUInt16LE(0x07e0, raw.length - 6);
    raw[raw.length - 1] = 1 << 6;
    const pixels = minimap(raw);
    expect(pixels.length).toBe(size * size * 4);
    expect([...pixels.slice(-8)]).toEqual([0, 0, 0, 255, 0, 255, 0, 255]);
  });
  it('crops terrain detail to the playable area without moving the tactical layer', () => {
    const raw = Buffer.alloc(128 + 4096 * 4096 * 4 / 3);
    raw.write('DDS '); raw.write('DXT5', 84);
    raw.writeUInt32LE(124, 4); raw.writeUInt32LE(32, 76);
    raw.writeUInt32LE(4096, 12); raw.writeUInt32LE(4096, 16); raw.writeUInt32LE(13, 28);
    const space = { left: -800, top: 800, size: 1600 };
    const arena = { left: -400, top: 200, size: 800 };
    const base = new Uint8Array(512 * 512 * 4).fill(120);
    // The top-left playable texel is at (1024, 1536) on the ground texture.
    // Ordinary ground detail at (1124, 1736), plus an extreme white patch
    // and a neighbour that would otherwise leave a halo around the patch.
    const block = (x: number, colour: number) => raw.writeUInt16LE(colour, 128 + (1736 / 4 * 1024 + x / 4) * 16 + 8);
    block(1124, 0x18e3);
    block(1440, 0xffff);
    block(1436, 0x18e3);
    base[(10 * 512 + 20) * 4 + 3] = 255;
    const original = base.slice();
    const hd = detailedMap(base, raw, space, arena);
    const at = (x: number, y: number) => hd[(y * 2048 + x) * 4];
    expect(hd.length).toBe(2048 * 2048 * 4);
    expect(at(101, 201)).toBeGreaterThan(120);
    expect(at(105, 201)).toBe(120);
    expect(at(201, 101)).toBe(120);
    expect(at(417, 201)).toBe(120);
    expect(at(413, 201)).toBe(120);
    expect(base.every((v, i) => v === original[i])).toBe(true);
    expect(hd[(41 * 2048 + 81) * 4 + 3]).toBeGreaterThan(240);
    expect(() => detailedMap(base, raw.subarray(0, 256), space, arena)).toThrow('Unsupported terrain texture');
    expect(() => detailedMap(base, raw, space, { ...arena, top: 850 })).toThrow('Arena outside terrain');
    raw.write('DXT1', 84);
    expect(() => detailedMap(base, raw, space, arena)).toThrow('Unsupported terrain texture');
  });
  it('reads signed terrain millimetres after the border and enforces the declared height range', () => {
    const raw = terrainTile();
    expect(heightTile(raw)(0, 0)).toBe(-1.5);
    raw.writeFloatLE(-1, 20);
    expect(() => heightTile(raw)(0, 0)).toThrow();
  });
});
