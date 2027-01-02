import { historyActions } from '../../shared/types/economy';
import { wgCommands } from '../../shared/types/wg-account';
import { COACH_PERIODS, SESSION_DAYS } from '../../shared/utils/periods';
import { OPENING_SECONDS } from '../../shared/utils/training';
import { thumbnailBatchSize, vehicleImageKey } from '../../shared/utils/vehicles';
import { z } from 'zod';
import { isExternalLink } from '../services/external-links';
import type { AppConfig } from '../../shared/types';

export const languageSchema = z.enum(['en', 'pl']).default('en');
const playerKey = z.string().regex(/^(EU|NA|ASIA):[1-9]\d*$/);
export const historyArgs = z.tuple([playerKey, z.enum(historyActions)]);
export const wgAccountArgs = z.tuple([playerKey, z.enum(wgCommands), z.enum(['pl', 'en'])]);
const imageKey = z.string().max(120).regex(vehicleImageKey);
export const battleIconsArgs = z.tuple([imageKey]);
export const thumbnailArgs = z.tuple([z.array(imageKey).min(1).max(thumbnailBatchSize)]);
export const updateArgs = z.tuple([z.enum(['download', 'cancel', 'install'])]);
export const setupIconsArgs = z.tuple([]);
export const externalLinkArgs = z.tuple([z.string().max(2048).refine(isExternalLink)]);

export function assertString(value: unknown, name: string): string {
  if (typeof value !== 'string') {
    throw new Error(`IPC param "${name}" must be a string, got ${typeof value}`);
  }
  return value;
}

export function assertNumber(value: unknown, name: string): number {
  if (typeof value !== 'number' || !isFinite(value)) {
    throw new Error(`IPC param "${name}" must be a finite number, got ${typeof value}`);
  }
  return value;
}

export function assertOptionalNumber(value: unknown, name: string, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  return assertNumber(value, name);
}

export function assertBoolean(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`IPC param "${name}" must be a boolean, got ${typeof value}`);
  }
  return value;
}

/** Validates that unknown IPC data conforms to AppConfig shape, returns a safe object. */
export function assertConfig(data: unknown): AppConfig {
  if (!data || typeof data !== 'object') {
    throw new Error('IPC param "config" must be an object');
  }
  const d = data as Record<string, unknown>;
  return {
    accountId: typeof d.accountId === 'number' && isFinite(d.accountId) ? d.accountId : 0,
    username: typeof d.username === 'string' ? d.username : '',
    region: typeof d.region === 'string' ? d.region : 'EU',
    replaysDir: typeof d.replaysDir === 'string' ? d.replaysDir : '',
    autoRefresh: typeof d.autoRefresh === 'boolean' ? d.autoRefresh : true,
  };
}

export const sessionCursor = z.int().positive().optional();
export const mapHistoryArgs = z.tuple([z.string().min(1).max(256), z.union([z.literal(0), z.literal(SESSION_DAYS)])]);
export const sessionQuerySchema = z.object({
  period: z.union([z.enum(['last', 'all', 'library']), z.literal(SESSION_DAYS)]),
  day: z.iso.date().optional(),
  fromMs: z.number().int().nonnegative().optional(),
  sessionStart: z.number().int().nonnegative().optional(),
  tankKey: z.string().min(1).max(256).optional(),
  mapName: z.string().min(1).max(256).optional(),
  reportsOnly: z.boolean().optional(),
  earlyOnly: z.boolean().optional(),
  sort: z.enum(['playedAt', 'tankName', 'mapName', 'result', 'lifeTime', 'damage', 'assist', 'kills', 'wn8', 'wnx']).optional(),
  ascending: z.boolean().optional(),
  offset: z.number().int().nonnegative().optional(),
  limit: z.number().int().min(1).max(100).optional(),
  anchorId: z.number().int().positive().optional(),
}).strict();

const creditName = z.string().trim().min(1).max(64);
const balance = z.int().nonnegative();
const target = z.int().positive();
const goalId = z.int().positive();
export const creditActionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('status') }),
  z.strictObject({ type: z.literal('add'), name: creditName, target, balance: balance.nullable().optional(), monitor: z.boolean() }),
  z.strictObject({ type: z.literal('edit'), id: goalId, name: creditName, target }),
  z.strictObject({ type: z.literal('balance'), balance }),
  z.strictObject({ type: z.literal('monitor'), id: goalId.nullable() }),
  z.strictObject({ type: z.literal('remove'), id: goalId }),
]);

export const economyQuerySchema = z.object({
  period: z.union([z.enum(['last', 'all']), z.literal(SESSION_DAYS)]),
  tier: z.int().min(1).max(11).optional(),
  type: z.enum(['lightTank', 'mediumTank', 'heavyTank', 'AT-SPG', 'SPG']).optional(),
  premium: z.boolean().optional(),
  tankKey: z.string().min(1).max(256).optional(),
  tankId: z.int().positive().optional(),
}).strict().refine(q => q.tankKey == null || q.tankId == null);

export const labPeriodSchema = z.literal(COACH_PERIODS);
export const evidenceSchema = z.union([z.array(z.int().positive()).min(1).max(30), z.string().min(1).max(256)]);
const text = z.string().trim().min(1).max(256);
const count = z.int().nonnegative();
export const goalSchema = z.object({
  key: text, name: text, title: text,
  instruction: z.string().min(1).max(2048),
  mode: text.optional(),
  scenario: z.string().max(512).optional(),
  kind: z.enum(['opening', 'damage', 'assist', 'accuracy', 'penetration']),
  target: z.number().positive().max(100000),
}).strict().refine(g => {
  if (g.kind === 'opening') return g.target === OPENING_SECONDS;
  if (g.kind === 'accuracy' || g.kind === 'penetration') return g.target <= 100;
  return true;
});
// Older assist goals could use a zero average. Keep those pins readable after migration.
export const storedGoalSchema = goalSchema.safeExtend({
  target: z.number().nonnegative().max(100000),
}).refine(g => g.kind === 'assist' || g.target > 0);
export const referenceSchema = z.object({
  basis: z.enum(['session', 'recent']).optional(),
  previous: z.object({ finished: count, met: count.max(5), known: count.max(5) }).optional(),
  first: count, last: count, count: count.min(1).max(30),
  damage: count, assist: count, met: count, known: count,
});
const confirmation = z.object({ id: z.int().positive(), attempts: count.max(5) }).strict();
export const drillActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start'), goal: goalSchema, reference: referenceSchema.nullable(), confirmed: confirmation.optional() }).strict(),
  z.object({ type: z.literal('clear'), confirmed: confirmation }).strict(),
  z.object({ type: z.literal('status'), legacy: storedGoalSchema.safeExtend({ since: count }).optional() }).strict(),
]);
export const historyOffsetSchema = count;
