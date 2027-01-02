import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BLOCK0_NORMAL, BLOCK1_WIN, buildReplayBuffer } from './replay-fixture';
import { closeDb, getDb } from '../main/services/db';
import { getLocalBattleDebrief, getLocalTankTips } from '../main/coach/local-coach';
import { getBattleByArenaId, getReplayEvidence, insertBattles } from '../main/services/repos/battles-repo';
import { parseReplay } from '../main/services/replay-parser';
import { readReplayEvidence, recordingTeams, recordingOpponents } from '../main/services/replay-evidence';
import { recordingEvents, type Recording } from '../main/services/spatial/analysis';

let profile: string;
vi.mock('electron', () => ({ app: { getPath: () => profile, isPackaged: false } }));

const owner = BLOCK0_NORMAL.playerID;
const arena = '1234567890123456791';

function fixture() {
  const personal = {
    ...BLOCK1_WIN.personal['112233'], accountDBID: owner, typeCompDescr: 51, maxHealth: 1700,
    damageReceivedFromInvisibles: 900, damageReceived: 1700, health: 0, lifeTime: 299,
    damageDealt: 1500, directEnemyHits: 3, piercings: 3, shots: 4, kills: 1,
    details: {
      '(16, 0)': { damageReceived: 1369, damageDealt: 0, directHits: 0, piercings: 0, directHitsReceived: 4 },
      '(17, 0)': { damageReceived: 0, damageDealt: 1500, directHits: 3, piercings: 3, directHitsReceived: 0 },
      '(18, 0)': { damageReceived: 331, damageDealt: 0, directHits: 0, piercings: 0, directHitsReceived: 1 },
    },
  };
  const vehicles = Array.from({ length: 30 }, (_, i) => ({
    accountDBID: i === 0 ? owner : 1000 + i, team: i < 15 ? 1 : 2, health: 100,
    typeCompDescr: i === 0 ? 51 : i + 60, lifeTime: 500, killerID: 0,
  }));
  const roster = vehicles.map((v, i) => ({
    team: v.team, vehicleType: i === 15 ? 'poland:Pl21_CS_63' : 'usa:A1_Tank_' + i,
    name: 'Never save me', position: [1, 2], events: {} as { deathOrder?: number },
    deathInfo: null as { victimID: number; killerID: number } | null,
  }));
  function destroy(victimID: number, killerID: number, time: number, order: number) {
    Object.assign(vehicles[victimID - 1], { killerID, health: 0, lifeTime: time });
    Object.assign(roster[victimID - 1], { deathInfo: { victimID, killerID }, events: { deathOrder: order } });
  }
  destroy(17, 1, 90, 1);
  destroy(18, 2, 95, 2);
  destroy(19, 3, 104, 3);
  destroy(20, 2, 105, 4);
  destroy(1, 16, 299, 5);
  const result = {
    personal: { '51': personal }, arenaUniqueID: arena, common: { duration: 500, winnerTeam: 1, bonusType: 1 },
    vehicles: Object.fromEntries(vehicles.map((v, i) => [i + 1, [v]])),
  };
  const info = Object.fromEntries(roster.map((v, i) => [i + 1, v]));
  const evidence = () => readReplayEvidence(personal, owner, result.vehicles, info, result.common.duration);
  function parse() {
    const path = join(profile, 'battle.wotreplay');
    writeFileSync(path, buildReplayBuffer({ ...BLOCK0_NORMAL, battleType: 1 }, [result, info]));
    const replay = parseReplay(path)!;
    return { ...replay, id: 0, accountId: owner };
  }
  return { personal, info, result, destroy, evidence, parse };
}

beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(), 'hulldown-replay-coach-'));
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Coach must stay offline'); }));
});
afterEach(() => {
  closeDb();
  rmSync(profile, { force: true, recursive: true });
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('replay coaching', () => {
  it('uses the verified burst total without inventing timestamps, losses or additional effects', () => {
    const { personal, info, result } = fixture();
    info[16].vehicleType = 'czech:Cz34_Vz_71_Tesak';
    const report = { ...personal, directHitsReceived: 35, noDamageDirectHitsReceived: 24,
      details: {
        '(16, 0)': { directHitsReceived: 34, noDamageDirectHitsReceived: 24, rickochetsReceived: 0 },
        '(18, 0)': { directHitsReceived: 1, noDamageDirectHitsReceived: 0, rickochetsReceived: 0 },
      } };
    const teams = recordingTeams(report, owner, result.vehicles, info, 500)!;
    const impacts: Recording[4] = Array.from({ length: 12 }, (_, i) => [254.2 + i / 10, 16, [[3, 1]], 'AP']);
    const events = recordingEvents([[[260, 0, 0, 0]], [], [], [], impacts], teams);
    expect(events.incomingReport).toEqual({ zeroHits: 24, ricochets: 0 });
    expect(events.zeroHits?.map(h => h.time)).toEqual(impacts.map(h => h[0]));
    expect(events.losses).toEqual([]);
    expect(events).not.toHaveProperty('ricochetsByEnemy');
    expect(recordingEvents([[], [], [], []], { playerMaxHp: 1700 })).not.toHaveProperty('incomingReport');
  });

  it('counts WoT ricochets separately by opponent and rejects partial or inconsistent hit totals', () => {
    const { personal, info, result } = fixture();
    const a = { directHitsReceived: 4, noDamageDirectHitsReceived: 2, rickochetsReceived: 1 };
    const b = { directHitsReceived: 1, noDamageDirectHitsReceived: 1, rickochetsReceived: 1 };
    const lookup = (changes = {}) => recordingTeams({ ...personal, directHitsReceived: 5, noDamageDirectHitsReceived: 3,
      details: { '(16, 0)': a, '(18, 0)': b }, ...changes }, owner, result.vehicles, info, 500)!;
    expect(lookup().incomingReport).toEqual({ zeroHits: 3, ricochets: 2 });
    expect(lookup().ricochetsByEnemy).toEqual(new Map([[16, 1], [18, 1]]));
    for (const changes of [
      { directHitsReceived: 6 }, { noDamageDirectHitsReceived: 2 }, { details: {} },
      { details: { '(16, 0)': a, '(18, 0)': { ...b, rickochetsReceived: 2 } } },
      { details: { '(16, 0)': a, '(18, 0)': { ...b, rickochetsReceived: undefined } } },
      { details: { '(16, 0)': a, '(2, 0)': b } }, { details: { '(16, 0)': a, '(18, 1)': b } },
    ]) {
      expect(lookup(changes).incomingReport).toBeUndefined();
      expect(lookup(changes).ricochetsByEnemy).toBeUndefined();
      expect(lookup(changes).enemies?.size).toBe(15);
    }
  });

  it('only marks the recording player’s own platoon by roster slot, without exposing identifiers', () => {
    const { personal, info, result } = fixture();
    const players = {
      [owner]: { team: 1, prebattleID: 36 },
      1001: { team: 1, prebattleID: 36 },
      1002: { team: 1, prebattleID: 36 },
      1003: { team: 1, prebattleID: 39 },
      1015: { team: 2, prebattleID: 36 },
    };
    const lookup = () => recordingTeams(personal, owner, result.vehicles, info, 500, players)!;
    const marked = () => [...lookup().allies!].filter(([, t]) => t.platoon).map(([id]) => id);
    expect(marked()).toEqual([2, 3]);
    expect(lookup().enemies?.get(16)?.platoon).toBeUndefined();
    expect(lookup().allies?.get(2)).toEqual({ key: 'usa:A1_Tank_1', tankId: 61, until: 299, platoon: true });
    players[1003].prebattleID = 36;
    expect(marked()).toEqual([]);
    players[1003].team = 2;
    players[1002].prebattleID = 0;
    expect(marked()).toEqual([2]);
    players[owner].prebattleID = 0;
    expect(marked()).toEqual([]);
  });

  it('validates maximum HP separately from each track and ignores contradictory results', () => {
    const { personal, info, result } = fixture();
    const lookup = () => recordingTeams(personal, owner, result.vehicles, info, 500)!;
    Object.assign(result.vehicles[2][0], { maxHealth: 1150, damageReceived: 1050 });
    Object.assign(result.vehicles[17][0], { maxHealth: 1500, damageReceived: 1500, health: -20 });
    expect(lookup().playerMaxHp).toBe(1700);
    expect(lookup().allies?.get(2)?.maxHp).toBe(1150);
    expect(lookup().enemies?.get(17)?.maxHp).toBe(1500);
    Object.assign(result.vehicles[2][0], { maxHealth: 1151 });
    Object.assign(result.vehicles[17][0], { maxHealth: '1500' });
    personal.maxHealth++;
    expect(lookup().playerMaxHp).toBeUndefined();
    expect(lookup().allies?.get(2)).toBeDefined();
    expect(lookup().allies?.get(2)?.maxHp).toBeUndefined();
    expect(lookup().enemies?.get(17)?.maxHp).toBeUndefined();
  });

  it('separates both teams and excludes the player, even without a duel', () => {
    const { personal, info, result, destroy } = fixture();
    const lookup = (account = owner) => recordingTeams(personal, account, result.vehicles, info, 500);
    expect(lookup()?.allies?.size).toBe(14);
    expect(lookup()?.allies?.has(1)).toBe(false);
    expect(lookup()?.allies?.get(15)).toEqual({ until: 299, key: 'usa:A1_Tank_14', tankId: 74 });
    expect(lookup()?.enemies?.size).toBe(15);
    expect(lookup()?.enemies?.has(15)).toBe(false);
    expect(lookup()?.enemies?.get(17)?.until).toBe(90);
    expect(lookup()?.enemies?.get(17)?.destroyedAt).toBe(90);
    expect(lookup()?.enemies?.get(30)).toEqual({ until: 299, key: 'usa:A1_Tank_29', tankId: 89 });
    expect(lookup(owner + 1)).toBeUndefined();
    result.vehicles[15][0].lifeTime = 87;
    expect(lookup()?.allies?.get(15)).toEqual({ until: 87, key: 'usa:A1_Tank_14', tankId: 74 });
    destroy(15, 16, 87, 1);
    expect(lookup()?.allies?.get(15)?.destroyedAt).toBe(87);
    info[15].deathInfo!.victimID = 14;
    expect(lookup()?.allies?.get(15)?.destroyedAt).toBeUndefined();
    result.vehicles[15][0].lifeTime = 501;
    expect(lookup()?.allies).toBeUndefined();
    expect(lookup()?.enemies?.size).toBe(15);
    info[30].team = 1;
    expect(lookup()).toBeUndefined();
  });

  it('only supplies validated opponent IDs and totals to the recording worker', () => {
    const { personal, info, result } = fixture();
    const lookup = (account = owner) => recordingOpponents(personal, account, result.vehicles, info);
    expect(lookup()?.get(16)).toEqual({ key: 'poland:Pl21_CS_63', tankId: 75, incoming: 4, taken: 1369, dealt: 0, hits: 0, pens: 0 });
    expect(lookup(owner + 1)).toBeUndefined();
    personal.maxHealth++;
    expect(lookup()).toBeUndefined();
    personal.maxHealth--;
    personal.details['(16, 0)'].damageReceived++;
    expect(lookup()).toBeUndefined();
  });

  it('recognises only the applied Premium credit multiplier from a matching personal result', () => {
    const f = fixture();
    Object.assign(f.personal, { premiumCreditsFactor100: 150, isPremium: true, appliedPremiumCreditsFactor100: 100 });
    expect(f.evidence()?.premiumCredits).toBeUndefined();
    Object.assign(f.personal, { appliedPremiumCreditsFactor100: 150 });
    expect(f.parse().replayEvidence?.premiumCredits).toBe(true);
    Object.assign(f.personal, { credits: 14502, originalCredits: 3001, subtotalCredits: 4502 });
    expect(f.parse().replayEvidence?.premiumBase).toBe(3001);
    Object.assign(f.personal, { subtotalCredits: 4501 });
    expect(f.evidence()?.premiumBase).toBeUndefined();
    Object.assign(f.personal, { appliedPremiumCreditsFactor100: 100, subtotalCredits: 3001 });
    expect(f.evidence()?.premiumBase).toBe(3001);
    Object.assign(f.personal, { appliedPremiumCreditsFactor100: undefined });
    expect(f.evidence()?.premiumBase).toBeUndefined();
    f.personal.accountDBID++;
    expect(f.evidence()).toBeUndefined();
  });

  it('highlights dominant assistance ahead of a smaller unanswered exchange', () => {
    insertBattles([{ ...fixture().parse(), assist: 7715 }]);
    const report = getLocalBattleDebrief(owner, arena, 'EU', 'pl');
    expect(report.lesson?.strength).toContain('7715');
    expect(report.context?.opponents.some(o => o.dealt === 1500 && !o.taken)).toBe(true);
  });

  it('joins roster and results, preserves the score and keeps raw IDs and names out of the evidence', () => {
    const replay = fixture().parse();
    expect(replay.replayEvidence?.exposure).toEqual({ unseen: 900, maxHp: 1700 });
    expect(JSON.stringify(replay.replayEvidence)).not.toMatch(/Never save me|position|accountDBID|killerID|victimID/);
    insertBattles([replay]);
    const b = getBattleByArenaId(owner, arena, 'EU')!;
    expect(b).not.toHaveProperty('replayEvidence');
    expect(getReplayEvidence(owner + 1, [b], 'EU').size).toBe(0);
    expect(getReplayEvidence(owner, [b], 'NA').size).toBe(0);
    closeDb();
    const report = getLocalBattleDebrief(owner, arena, 'EU', 'pl');
    expect(report.context?.moments).toEqual([
      { time: 90, kind: 'kill', name: 'Tank 16', allies: 15, enemies: 14 },
      { time: 299, kind: 'death', name: 'CS-63', allies: 14, enemies: 11 },
    ]);
    expect(report.lesson?.focus).toContain('15 do 11');
    expect(report.lesson?.focus).toContain('CS-63 trafił Cię 4 razy');
    expect(report.lesson?.strength).toContain('1500');
    expect(report.tips).toEqual([report.lesson?.next]);
    expect(report.lesson?.next).toContain('poczekaj na wsparcie');
    expect(report.wentWell.some(line => line.includes('2000'))).toBe(true);
    expect(report.context?.opponents[0]).toMatchObject({ name: 'CS-63', taken: 1369, dealt: 0, incoming: 4 });
    expect(report.context?.opponents[2]).toMatchObject({ dealt: 1500, hits: 3, pens: 3 });
  });

  it('keeps kills and deaths in recorded order even within the same second and recognises an outnumbered finish', () => {
    const f = fixture();
    for (let i = 2; i <= 15; i++) f.destroy(i, 16, i * 10, i - 1);
    f.destroy(18, 2, 152, 15);
    f.destroy(19, 3, 153, 16);
    f.destroy(20, 2, 154, 17);
    f.destroy(17, 1, 299, 18);
    f.destroy(1, 17, 299, 19);
    insertBattles([f.parse()]);
    const report = getLocalBattleDebrief(owner, arena, 'EU');
    expect(report.context?.moments.map(m => [m.time, m.kind, m.allies, m.enemies])).toEqual([
      [150, 'alone', 1, 15], [299, 'kill', 1, 11], [299, 'death', 0, 11],
    ]);
    expect(report.lesson?.strength).toContain('last ally');
    expect(report.lesson?.next).toContain('one gun at a time');
    expect(report.lesson?.focus).toBeUndefined();
  });

  it('drops ambiguous chronology independently from confirmed duel totals', () => {
    const f = fixture();
    f.info[1].events.deathOrder = 2;
    expect(f.evidence()?.moments).toBeUndefined();
    expect(f.evidence()?.duels).toHaveLength(3);
    f.info[1].events.deathOrder = 5;
    f.result.vehicles[17][0].lifeTime = 160;
    expect(f.evidence()?.moments).toBeUndefined();
    f.result.vehicles[17][0].lifeTime = 90;
    f.info[1].deathInfo!.killerID = 17;
    expect(f.evidence()?.moments).toBeUndefined();
    f.info[1].deathInfo!.killerID = 16;
    f.result.vehicles[2][0].health = 0;
    expect(f.evidence()?.moments).toBeUndefined();
  });

  it('does not turn a missing counter, bad target, mixed owner or invalid roster into a coaching claim', () => {
    const f = fixture();
    f.personal.damageReceivedFromInvisibles = 1701;
    f.personal.details['(16, 0)'].damageReceived = 1368;
    expect(f.evidence()?.exposure).toBeUndefined();
    expect(f.evidence()?.duels).toBeUndefined();
    expect(f.evidence()?.moments).toHaveLength(2);
    f.info[16].team = 1;
    expect(f.evidence()).toBeUndefined();
    f.personal.damageReceivedFromInvisibles = 0;
    expect(f.evidence()).toEqual({ exposure: { maxHp: 1700, unseen: 0 } });
    f.personal.accountDBID++;
    expect(f.evidence()).toBeUndefined();
    expect(f.parse().replayEvidence).toBeUndefined();
  });

  it('backfills an unchanged v9 result without marking a correction and clears obsolete evidence on a real correction', () => {
    const replay = fixture().parse();
    insertBattles([{ ...replay, replayEvidence: undefined }]);
    const db = getDb();
    db.exec('ALTER TABLE battles DROP COLUMN replay_evidence; PRAGMA user_version=9');
    closeDb();
    expect(insertBattles([replay])).toBe(0);
    expect(insertBattles([replay])).toBe(0);
    expect(getBattleByArenaId(owner, arena)?.updatedAt).toBeNull();
    expect(getLocalBattleDebrief(owner, arena).context?.unseen).toBe(900);
    expect(insertBattles([{ ...replay, damage: 100, replayEvidence: undefined }])).toBe(1);
    expect(getLocalBattleDebrief(owner, arena).context).toBeUndefined();
    getDb().exec("UPDATE battles SET replay_evidence = '{invalid'");
    expect(getLocalBattleDebrief(owner, arena).lesson).toBeUndefined();
  });

  it('separates vehicles of the same model and never assigns unseen fire to an individual attacker', () => {
    const f = fixture();
    f.info[18].vehicleType = f.info[16].vehicleType;
    f.info[1].events.deathOrder = 0;
    insertBattles([f.parse()]);
    const report = getLocalBattleDebrief(owner, arena);
    expect(report.context?.opponents.slice(0, 2).map(o => o.name)).toEqual(['CS-63 #1', 'CS-63 #2']);
    expect(report.lesson?.focus).toContain('CS-63 #1');
    expect(report.lesson?.topic).toBe('incoming');
    expect(report.lesson?.focus).not.toContain('unseen');
    expect(report.lesson?.next).toContain('If an unseen enemy');
  });

  it('distinguishes aggregate unseen damage from individually known hits', () => {
    const f = fixture();
    f.personal.damageReceivedFromInvisibles = 832;
    f.personal.details['(16, 0)'].directHitsReceived = 1;
    f.info[1].events.deathOrder = 0;
    insertBattles([f.parse()]);
    const report = getLocalBattleDebrief(owner, arena, 'EU', 'pl');
    expect(report.rowId).toBe(getBattleByArenaId(owner, arena, 'EU')?.id);
    expect(report.lesson?.topic).toBe('unseen');
    expect(report.lesson?.focus).toContain('832');
    expect(report.lesson?.focus).not.toContain('CS-63');
    expect(report.context?.unseen).toBe(832);
  });

  it('uses the last ten measured exposures for repetition and pools damage across the available tank sample', () => {
    const replay = fixture().parse();
    const rows = Array.from({ length: 12 }, (_, i) => ({
      ...replay, arenaId: String(i), playedAt: Date.now() - i * 1000,
      replayEvidence: { exposure: { maxHp: 1700, unseen: i < 3 || i === 11 ? 850 : 0 } },
    }));
    insertBattles(rows.slice(0, 4));
    expect(getLocalTankTips(owner, 51)?.lesson).toBeUndefined();
    insertBattles(rows.slice(4));
    insertBattles([{ ...replay, arenaId: 'garage', source: 'report', playedAt: Date.now() }]);
    const tip = getLocalTankTips(owner, 51, 'EU', 'pl')?.lesson;
    expect(tip?.focus).toContain('3 z ostatnich 10');
    expect(tip?.focus).toContain('12 powtórkach');
    expect(tip?.focus).toContain('16,7%');
    expect(tip?.next).toContain('twardą osłoną');
    expect(getLocalTankTips(owner, 51, 'NA')).toBeNull();
  });
});
