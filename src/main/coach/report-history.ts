import { z } from 'zod';
import { getBattleDebrief, getWeeklyReport } from '../services/cache';
import type { BattleDebrief, TankAdvice, WeeklyCoachReport } from '../../shared/types';

const timestamp = z.number().int().min(0).max(8_640_000_000_000_000);

const SavedAdviceSchema = z.object({
  generatedAt: timestamp,
  summary: z.string(),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  tips: z.array(z.string()),
});

export function parseSavedAdvice(value: unknown): TankAdvice | null {
  const parsed = SavedAdviceSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const SavedDebriefSchema = z.object({
  generatedAt: timestamp, model: z.string(),
  summary: z.string(),
  wentWell: z.array(z.string()),
  wentWrong: z.array(z.string()),
  tips: z.array(z.string()),
});

export function getSavedBattleDebrief(accountId: number, arenaId: string): BattleDebrief | null {
  const parsed = SavedDebriefSchema.safeParse(getBattleDebrief(accountId, arenaId));
  return parsed.success ? parsed.data : null;
}

const TankCallSchema = z.object({
  tankName: z.string(),
  delta: z.string(),
  reason: z.string(),
});

const SavedReportSchema = z.object({
  summary: z.string(),
  focusTanks: z.array(TankCallSchema),
  restTanks: z.array(TankCallSchema),
  mapPlaybook: z.array(z.object({ mapName: z.string(), winRate: z.number(), tip: z.string() })),
  mapsToAvoid: z.array(z.object({ mapName: z.string(), winRate: z.number(), reason: z.string() })),
  commonMistakes: z.array(z.object({ pattern: z.string(), evidence: z.string(), fix: z.string() })),
  oneThingToFix: z.string(),
  highlightBattle: z.object({
    arenaId: z.string(), tankName: z.string(), mapName: z.string(),
    damage: z.number(), frags: z.number(), result: z.enum(['win', 'loss', 'draw']),
  }).nullable(),
  generatedAt: timestamp, model: z.string(),
  periodStartMs: timestamp, periodEndMs: timestamp,
}).refine(r => r.periodStartMs <= r.periodEndMs);

export function getHistoricalReport(accountId: number, isoWeek: string): WeeklyCoachReport | null {
  if (!/^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(isoWeek)) throw new Error('Invalid ISO week');
  const parsed = SavedReportSchema.safeParse(getWeeklyReport(accountId, isoWeek));
  return parsed.success ? parsed.data : null;
}
