import { z } from 'zod';
import type { AppConfig } from '../../shared/types';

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

export const sessionQuerySchema = z.object({
  period: z.union([z.enum(['last', 'all', 'library']), z.literal([1, 3, 7, 30])]),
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

export function isValidTankDetails(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const d = data as Record<string, unknown>;
  return (
    typeof d.tankId === 'number' &&
    typeof d.wnx === 'number' &&
    typeof d.avgDamageAssisted === 'number' &&
    typeof d.avgDamageAssistedTrack === 'number' &&
    typeof d.avgDamageBlocked === 'number' &&
    typeof d.survivalRate === 'number' &&
    typeof d.avgFrags === 'number' &&
    typeof d.avgSpots === 'number' &&
    typeof d.avgXp === 'number'
  );
}

export const labPeriodSchema = z.literal(['last', 7, 30]);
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
  if (g.kind === 'opening') return g.target === 120;
  if (g.kind === 'accuracy' || g.kind === 'penetration') return g.target <= 100;
  return true;
});
const reference = z.object({
  basis: z.enum(['session', 'recent']).optional(),
  previous: z.object({ finished: count, met: count.max(5), known: count.max(5) }).optional(),
  first: count, last: count, count: count.min(1).max(30),
  damage: count, assist: count, met: count, known: count,
});
const confirmation = z.object({ id: z.int().positive(), attempts: count.max(5) }).strict();
export const drillActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start'), goal: goalSchema, reference: reference.nullable(), confirmed: confirmation.optional() }).strict(),
  z.object({ type: z.literal('clear'), confirmed: confirmation }).strict(),
  // An old pin could use a zero assist average. Preserve it only during migration.
  z.object({ type: z.literal('status'), legacy: goalSchema.safeExtend({
    since: count, target: z.number().nonnegative().max(100000),
  }).refine(g => g.kind === 'assist' || g.target > 0).optional() }).strict(),
]);
export const historyOffsetSchema = count;
