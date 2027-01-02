import { z } from 'zod';
import { parseRows } from './external-rows';
import type { PlayerInfo } from '../../shared/types';

const id = z.int().positive();
const nickname = z.string().trim().min(1);
const counter = z.int().nonnegative();
const optionalCounter = counter.optional().catch(undefined);
const average = z.number().nonnegative().optional().catch(undefined);

// Required measurements must be present. Coercion would turn null into a real zero.
const counters = z.object({
  battles: counter, wins: counter, damage_dealt: counter, frags: counter,
  survived_battles: counter, spotted: counter, xp: counter, dropped_capture_points: counter,
});

export const wgPlayer = z.object({ account_id: id, nickname });
export const wgProfile = wgPlayer.extend({
  created_at: optionalCounter, last_battle_time: optionalCounter, global_rating: optionalCounter,
  statistics: z.object({ all: counters }),
});

export const cachedPlayer: z.ZodType<PlayerInfo> = z.object({
  accountId: id, username: nickname, createdAt: optionalCounter, lastBattle: optionalCounter,
  region: z.enum(['EU', 'NA', 'ASIA']).optional(), wtr: optionalCounter, personalRating: optionalCounter,
  statistics: counters,
  wn8RatedBattles: optionalCounter, wnxRatedBattles: optionalCounter,
  wnxFallback: optionalCounter, wnxUpdatedAt: optionalCounter, xvmStale: z.boolean().optional(),
  wn8: average, wnx: average,
});

const tankStat = z.object({
  account_id: id.nullable().transform(value => value ?? undefined).optional(),
  tank_id: id,
  all: counters.extend({
    shots: optionalCounter, hits: optionalCounter, piercings: optionalCounter, damage_received: optionalCounter,
    // Missing result or assistance counters disqualify a recovery checkpoint, not the tank.
    losses: optionalCounter, draws: optionalCounter,
    radio_assisted_damage: optionalCounter, track_assisted_damage: optionalCounter, stun_assisted_damage: optionalCounter,
    avg_damage_assisted: average, avg_damage_assisted_radio: average, avg_damage_assisted_track: average,
    avg_damage_assisted_stun: average, avg_damage_blocked: average,
  }).catchall(average), // Keep additional numeric WG fields for the raw statistics in tank details.
});

export type WgPlayerSearchResult = z.infer<typeof wgPlayer>;
export type WgPlayerInfo = z.infer<typeof wgProfile>;
export type WgTankStat = z.infer<typeof tankStat>;

export function parseTankStats(data: unknown, accountId: number) {
  // A foreign owner makes the entire batch untrustworthy, even the rows without an ID.
  if (!Array.isArray(data) || data.some(row => row?.account_id != null && row.account_id !== accountId)) return null;
  return parseRows(data, tankStat);
}
