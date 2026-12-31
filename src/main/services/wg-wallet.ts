import { z } from 'zod';
import type { WgSnapshot } from '../../shared/types/wg-account';
import { configuredKey } from './wg-mode';
import { getBaseUrl } from './wargaming';
import { LoginError } from './wg-login';

export type Player = { accountId: number; region: string };
export type Language = 'pl' | 'en';
type Method = 'auth/login' | 'auth/logout' | 'account/info' | 'encyclopedia/vehicles' | 'encyclopedia/boosters';
export async function wgRequest(region: string, method: Method, params: Record<string, string>, signal?: AbortSignal) {
  if (!configuredKey || !['EU', 'NA', 'ASIA'].includes(region)) throw new LoginError('blocked');
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(getBaseUrl(region) + '/' + method + '/', {
    method: 'POST', redirect: 'error', cache: 'no-store', body: new URLSearchParams({ application_id: configuredKey, ...params }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const body = await response.json().catch(() => null);
  if (response.ok && body?.status === 'ok') return body.data as unknown;
  if ((response.ok || response.status === 401 || response.status === 400) && body?.status === 'error' &&
      ['INVALID_ACCESS_TOKEN', 'ACCESS_TOKEN_EXPIRED'].includes(body.error?.message))
    throw new LoginError('expired');
  if (response.status === 401 || body?.error?.message === 'AUTH_EXPIRED') throw new LoginError('unauthorized');
  throw new Error('WG unavailable');
}

const amount = z.int().nonnegative();
const id = z.int().positive();
// A probe must never update a wallet, load catalogues or expose a returned balance.
export async function stillHasAccess({ accountId, region }: Player, token: string) {
  const data = await wgRequest(region, 'account/info', {
    account_id: String(accountId), access_token: token, fields: 'account_id,private.credits',
  });
  const entry = z.record(z.string(), z.unknown()).parse(data)[accountId];
  return z.object({ account_id: z.literal(accountId), private: z.object({ credits: amount }) }).safeParse(entry).success;
}

const time = amount.max(8640000000000).nullish().transform(v => v ? v * 1000 : null);
const reserve = z.object({
  count: amount, expiration_time: time, state: z.enum(['ACTIVE', 'INACTIVE', 'USED']),
});
const profile = z.object({
  credits: amount, gold: amount.nullish(), bonds: amount.nullish(), free_xp: amount.nullish(),
  is_premium: z.boolean().nullish().catch(null), premium_expires_at: time.catch(null),
  garage: z.array(id).nullish().catch(null),
  boosters: z.union([z.record(z.string().regex(/^[1-9]\d{0,9}$/), reserve), z.tuple([])]).nullish().catch(null),
});

const fields = ['account_id', 'private.credits', 'private.bonds', 'private.gold', 'private.free_xp',
  'private.is_premium', 'private.premium_expires_at', 'private.garage', 'private.boosters.count', 'private.boosters.state',
  'private.boosters.expiration_time'].join(',');

type Labels = Map<number, { name: string; credits: boolean }>;
const catalogues = new Map<string, { labels: Labels; until: number }>();
async function labels(region: string, kind: 'vehicles' | 'boosters', language: Language, signal: AbortSignal): Promise<Labels> {
  const key = [region, kind, language].join('/');
  const cached = catalogues.get(key);
  if (cached && cached.until > Date.now()) return cached.labels;
  try {
    const data = await wgRequest(region, kind === 'vehicles' ? 'encyclopedia/vehicles' : 'encyclopedia/boosters', {
      fields: kind === 'vehicles' ? 'tank_id,name' : 'booster_id,name,description,resource', language,
    }, signal);
    const entries: Labels = new Map();
    for (const [key, row] of Object.entries(z.record(z.string(), z.unknown()).parse(data))) {
      const parsed = z.object({ name: z.string().trim(), description: z.string().trim().nullish(), resource: z.string().nullish() }).safeParse(row);
      if (parsed.success) entries.set(Number(key), {
        name: parsed.data.description || parsed.data.name, credits: parsed.data.resource === 'credits',
      });
    }
    if (entries.size) catalogues.set(key, { labels: entries, until: Date.now() + 86400000 });
    return entries;
  } catch { return cached?.labels ?? new Map(); }
}

export async function readWallet({ accountId, region }: Player, token: string, language: Language,
  signal: AbortSignal): Promise<WgSnapshot> {
  const data = await wgRequest(region, 'account/info', {
    account_id: String(accountId), access_token: token, extra: 'private.garage,private.boosters', fields,
  }, signal);
  const entry = z.record(z.string(), z.unknown()).parse(data)[accountId];
  const player = z.object({ account_id: id, private: z.unknown() }).parse(entry);
  if (player.account_id !== accountId) throw new LoginError('wrongPlayer');
  if (player.private == null) throw new LoginError('expired');
  const p = profile.parse(player.private);
  const syncedAt = Date.now();
  const [vehicles, boosters] = await Promise.all([
    p.garage?.length ? labels(region, 'vehicles', language, signal) : undefined,
    p.boosters && Object.keys(p.boosters).length ? labels(region, 'boosters', language, signal) : undefined,
  ]);
  return {
    syncedAt, credits: p.credits, gold: p.gold ?? null, bonds: p.bonds ?? null, freeXp: p.free_xp ?? null,
    isPremium: p.is_premium ?? null, premiumUntil: p.premium_expires_at,
    garage: p.garage ? Array.from(new Set(p.garage), id => ({ id, name: vehicles?.get(id)?.name ?? null })) : null,
    reserves: p.boosters ? Object.entries(p.boosters).map(([key, row]) => ({
      id: Number(key), count: row.count, expires: row.expiration_time, state: row.state,
      label: boosters?.get(Number(key))?.name ?? null, credits: boosters?.get(Number(key))?.credits === true,
    })) : null,
  };
}
