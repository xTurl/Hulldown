import { z } from 'zod';
import type { RecordingEvents } from '../../shared/types/battle-map';

// Read only the optional fields in the result JSON. No account IDs, names,
// chat or raw roster records are retained. The per-battle IDs used to join
// the two rosters are unrelated to the player's account ID.
const count = z.int().nonnegative();
const id = z.int().positive();
const team = z.union([z.literal(1), z.literal(2)]);
const tag = z.string().max(100).regex(/^[a-z]+:[A-Za-z0-9_.-]+$/);
const tank = z.object({ key: tag, tankId: id });
const duel = tank.extend({ dealt: count, taken: count, hits: count, pens: count, incoming: count });
const moment = z.object({
  kind: z.enum(['kill', 'alone', 'death']), time: id, tank: tank.optional(),
  allies: count.max(15), enemies: count.max(15),
});
export const evidenceSchema = z.object({
  premiumCredits: z.literal(true).optional(),
  premiumBase: count.optional(),
  exposure: z.object({ maxHp: id, unseen: count }).optional(),
  duels: z.array(duel).max(15).optional(),
  moments: z.array(moment).max(17).optional(),
});
export type ReplayEvidence = z.infer<typeof evidenceSchema>;

const personalSchema = z.object({
  accountDBID: id, team, typeCompDescr: id, health: z.int(), lifeTime: count,
  kills: count, damageDealt: count, damageReceived: count, directEnemyHits: count, piercings: count,
});
type Personal = z.infer<typeof personalSchema>;
const vehicle = z.object({
  accountDBID: id, typeCompDescr: id, team, health: z.int(), lifeTime: count, killerID: count,
});
const rosterRow = z.object({ team, vehicleType: tag });
const death = z.object({
  deathInfo: z.object({ victimID: id, killerID: count }),
  events: z.object({ deathOrder: id }),
});
const detail = z.object({
  damageDealt: count, damageReceived: count, directHits: count, piercings: count, directHitsReceived: count,
});

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type Entry = z.infer<typeof vehicle> & { tank: z.infer<typeof tank>; info: Record<string, unknown> };

function readRoster(results: unknown, roster: unknown, player: Personal) {
  if (!object(results) || !object(roster) || Object.keys(results).length !== 30 || Object.keys(roster).length !== 30) return;
  const rows = new Map<number, Entry>();
  let own: number | undefined;
  let allies = 0;
  for (const [key, list] of Object.entries(results)) {
    const index = Number(key);
    const info = roster[key];
    if (!Number.isSafeInteger(index) || index <= 0 || String(index) !== key ||
        !object(info) || !Array.isArray(list) || list.length !== 1) return;
    const result = vehicle.safeParse(list[0]).data;
    const label = rosterRow.safeParse(info).data;
    if (!result || !label || result.team !== label.team) return;
    if (result.team === player.team) allies++;
    if (result.accountDBID === player.accountDBID) {
      if (own || result.team !== player.team || result.typeCompDescr !== player.typeCompDescr ||
          result.health !== player.health || result.lifeTime !== player.lifeTime) return;
      own = index;
    }
    rows.set(index, { ...result, info, tank: { key: label.vehicleType, tankId: result.typeCompDescr } });
  }
  if (own && allies === 15) return { rows, own };
}

export type Opponents = Map<number, z.infer<typeof duel>>;
export type RecordingTeam = Map<number, {
  key: string; tankId?: number; slot?: number; model?: string; wheeled?: boolean;
  until: number; destroyedAt?: number; maxHp?: number; platoon?: boolean;
}>;

export interface RecordingTeams {
  side?: 1 | 2;
  enemies?: RecordingTeam;
  allies?: RecordingTeam;
  playerMaxHp?: number;
  playerWheeled?: boolean;
  incomingReport?: RecordingEvents['incomingReport'];
  /** Battle-local IDs, only for validating the recording inside the worker. */
  ricochetsByEnemy?: Map<number, number>;
}

// A recording saved on return to the garage has only the starting roster.
// Resolve the recorder inside the worker. Names and battle-local IDs stay here.
const startingVehicle = rosterRow.extend({ name: z.string(), maxHealth: id.max(32767).optional() });
export function startingTeams(roster: unknown, name: unknown, tankKey: string, lifeTime: number) {
  if (!object(roster) || Object.keys(roster).length !== 30 || typeof name !== 'string' || !name.trim()) return;
  const rows = new Map<number, z.infer<typeof startingVehicle>>();
  let own: number | undefined;
  for (const [key, value] of Object.entries(roster)) {
    const index = Number(key);
    const row = startingVehicle.safeParse(value).data;
    if (!row || !Number.isInteger(index) || index < 1 || index > 0xffffffff || String(index) !== key) return;
    if (row.name === name) {
      if (own || row.vehicleType !== tankKey.replace(/^([a-z]+)-/, '$1:')) return;
      own = index;
    }
    rows.set(index, row);
  }
  if (!own) return;
  const me = rows.get(own)!;
  const allies: RecordingTeam = new Map(), enemies: RecordingTeam = new Map();
  for (const [index, row] of rows) {
    if (index === own) continue;
    const team = row.team === me.team ? allies : enemies;
    team.set(index, { key: row.vehicleType, until: lifeTime, maxHp: row.maxHealth });
  }
  if (allies.size === 14 && enemies.size === 15) {
    return { id: own, teams: { side: me.team, allies, enemies, playerMaxHp: me.maxHealth } };
  }
}

const hpReport = z.object({ maxHealth: id.max(32767), damageReceived: count, health: z.int() });
function reportedMaxHp(report: unknown) {
  const row = hpReport.safeParse(report).data;
  if (row && row.maxHealth - row.damageReceived === Math.max(0, row.health)) return row.maxHealth;
}

// Only the colour flag leaves the worker. A zero prebattleID means solo.
function platoonMembers(players: unknown, rows: Map<number, Entry>, player: Personal) {
  if (!object(players)) return;
  const me = players[player.accountDBID];
  if (!object(me) || me.team !== player.team || !id.safeParse(me.prebattleID).success) return;
  const members = new Set<number>();
  for (const [index, row] of rows) {
    const p = players[row.accountDBID];
    if (row.team === player.team && object(p) && p.team === player.team && p.prebattleID === me.prebattleID) {
      members.add(index);
    }
  }
  if (members.size === 2 || members.size === 3) return members;
}

const received = z.object({ directHitsReceived: count, noDamageDirectHitsReceived: count });
// The misspelling is part of WoT's per-vehicle result format.
const receivedDetail = received.extend({ rickochetsReceived: count });
const vehicleSlot = /^\(([1-9]\d{0,15}), 0\)$/;

// Fast bursts can produce fewer impact events than the number of shells WoT
// counted. Keep these totals separate and never reconstruct individual times.
function incomingCounts(personal: unknown, enemies: RecordingTeam) {
  const total = received.safeParse(personal).data;
  if (!total || !object(personal) || !object(personal.details) || Object.keys(personal.details).length > 30) return;
  const ricochetsByEnemy = new Map<number, number>();
  let direct = 0, zeroHits = 0, ricochets = 0;
  for (const [key, value] of Object.entries(personal.details)) {
    const slot = vehicleSlot.exec(key);
    const row = receivedDetail.safeParse(value).data;
    if (!slot || !row || row.rickochetsReceived > row.noDamageDirectHitsReceived ||
        row.noDamageDirectHitsReceived > row.directHitsReceived) return;
    const index = Number(slot[1]);
    if (!enemies.has(index)) {
      if (row.directHitsReceived) return;
      continue;
    }
    direct += row.directHitsReceived;
    zeroHits += row.noDamageDirectHitsReceived;
    ricochets += row.rickochetsReceived;
    ricochetsByEnemy.set(index, row.rickochetsReceived);
  }
  if (direct === total.directHitsReceived && zeroHits === total.noDamageDirectHitsReceived) {
    return { incomingReport: { zeroHits, ricochets }, ricochetsByEnemy };
  }
}

// A position doesn't require a duel. Keep both teams separate from the player's route.
export function recordingTeams(personal: unknown, owner: number, results: unknown, roster: unknown, duration: number,
  players?: unknown): RecordingTeams | undefined {
  const player = personalSchema.safeParse(personal).data;
  if (!player || player.accountDBID !== owner || !object(results)) return;
  const matched = readRoster(results, roster, player);
  if (!matched) return;
  const platoon = platoonMembers(players, matched.rows, player);
  const enemies: RecordingTeam = new Map(), allies: RecordingTeam = new Map();
  for (const [index, row] of matched.rows) {
    if (index === matched.own || index > 0xffffffff || row.lifeTime > duration) continue;
    const list = results[index];
    const maxHp = Array.isArray(list) && reportedMaxHp(list[0]);
    const tank = { ...row.tank, until: Math.min(player.lifeTime, row.lifeTime),
      ...maxHp && { maxHp }, ...platoon?.has(index) && { platoon: true } };
    // A disconnected vehicle can have a short lifetime and still have HP.
    const loss = row.health <= 0 && row.lifeTime > 0 ? death.safeParse(row.info).data?.deathInfo : undefined;
    const destroyed = loss?.victimID === index && loss.killerID === row.killerID && row.lifeTime < player.lifeTime;
    const team = row.team === player.team ? allies : enemies;
    team.set(index, destroyed ? { ...tank, destroyedAt: row.lifeTime } : tank);
  }
  return { side: player.team, enemies: enemies.size === 15 ? enemies : undefined, allies: allies.size === 14 ? allies : undefined,
    playerMaxHp: reportedMaxHp(personal), ...enemies.size === 15 && incomingCounts(personal, enemies) };
}

function readDuels(details: unknown, rows: Map<number, Entry>, player: Personal) {
  if (!object(details) || Object.keys(details).length > 30) return;
  const duels: Opponents = new Map();
  for (const [key, value] of Object.entries(details)) {
    // Random battles use a (vehicle ID, respawn index) pair.
    const match = vehicleSlot.exec(key);
    const target = match && rows.get(Number(match[1]));
    if (!target) return;
    if (target.team === player.team) continue;
    const row = detail.safeParse(value).data;
    if (!row || row.piercings > row.directHits) return;
    if (row.damageDealt || row.damageReceived || row.directHits || row.directHitsReceived) {
      duels.set(Number(match[1]), { ...target.tank, dealt: row.damageDealt, taken: row.damageReceived,
        hits: row.directHits, pens: row.piercings, incoming: row.directHitsReceived });
    }
  }
  const total = (key: 'dealt' | 'taken' | 'hits' | 'pens') => [...duels.values()].reduce((sum, d) => sum + d[key], 0);
  if (duels.size && total('dealt') === player.damageDealt && total('taken') === player.damageReceived &&
      total('hits') === player.directEnemyHits && total('pens') === player.piercings) return duels;
}

// Only the short-lived recording worker needs battle-local IDs.
export function recordingOpponents(personal: unknown, owner: number, results: unknown, roster: unknown) {
  if (!object(personal)) return;
  const player = personalSchema.safeParse(personal).data;
  const maxHp = id.safeParse(personal.maxHealth).data;
  if (!player || player.accountDBID !== owner || !maxHp ||
      maxHp - player.damageReceived !== Math.max(player.health, 0)) return;
  const matched = readRoster(results, roster, player);
  if (matched) return readDuels(personal.details, matched.rows, player);
}

function readMoments(rows: Map<number, Entry>, own: number, player: Personal, duration: number) {
  const deaths: { order: number; index: number; victim: Entry }[] = [];
  for (const [index, victim] of rows) {
    if (victim.health > 0) {
      if (victim.info.deathInfo != null) return;
      continue;
    }
    const row = death.safeParse(victim.info).data;
    if (!row || row.deathInfo.victimID !== index || row.deathInfo.killerID !== victim.killerID ||
        !victim.lifeTime || victim.lifeTime > duration) return;
    deaths.push({ order: row.events.deathOrder, index, victim });
  }
  // Life times can tie. Use the recorded order, never a roster/ID sort.
  deaths.sort((a, b) => a.order - b.order);
  let allies = 15, enemies = 15, alive = true, kills = 0;
  const moments: z.infer<typeof moment>[] = [];
  for (const [i, { order, index, victim }] of deaths.entries()) {
    const time = victim.lifeTime;
    if (order !== i + 1 || (i && time < deaths[i - 1].victim.lifeTime)) return;
    const friendly = victim.team === player.team;
    if (friendly) allies--;
    else enemies--;
    if (index === own) {
      alive = false;
      const killer = rows.get(victim.killerID);
      const tank = killer && killer.team !== player.team ? killer.tank : undefined;
      moments.push({ kind: 'death', tank, time, allies, enemies });
    } else if (friendly && alive && allies === 1 && enemies > 0) {
      moments.push({ kind: 'alone', time, allies, enemies });
    } else if (!friendly && victim.killerID === own) {
      kills++;
      moments.push({ kind: 'kill', tank: victim.tank, time, allies, enemies });
    }
  }
  if (kills === player.kills && moments.length) return moments;
}

export function readReplayEvidence(personal: unknown, owner: number, results: unknown, roster: unknown,
  duration: number): ReplayEvidence | undefined {
  if (!object(personal)) return;
  const player = personalSchema.safeParse(personal).data;
  if (!player || player.accountDBID !== owner) return;
  const maxHp = id.safeParse(personal.maxHealth).data;
  const unseen = count.safeParse(personal.damageReceivedFromInvisibles).data;
  const evidence: ReplayEvidence = {};
  // The available Premium and vehicle factors can be present without being applied.
  if (personal.appliedPremiumCreditsFactor100 === 150) evidence.premiumCredits = true;
  // Check the subtotal before missions, platoon bonuses and reserves. Never scale the final payout.
  const base = count.safeParse(personal.originalCredits).data;
  const gross = count.safeParse(personal.credits).data;
  const factor = personal.appliedPremiumCreditsFactor100;
  if (base != null && gross != null && (factor === 100 || factor === 150)) {
    const subtotal = factor === 150 ? base + Math.round(base / 2) : base;
    if (subtotal === personal.subtotalCredits && subtotal <= gross) evidence.premiumBase = base;
  }
  if (maxHp && unseen != null && unseen <= player.damageReceived && player.damageReceived <= maxHp &&
      maxHp - player.damageReceived === Math.max(player.health, 0)) {
    evidence.exposure = { maxHp, unseen };
  }
  const matched = readRoster(results, roster, player);
  if (matched) {
    const duels = readDuels(personal.details, matched.rows, player);
    const moments = readMoments(matched.rows, matched.own, player, duration);
    if (duels) evidence.duels = [...duels.values()];
    if (moments) evidence.moments = moments;
  }
  if (Object.keys(evidence).length) return evidence;
}
