import { z } from 'zod';
import { isWgErrorCode } from '../../shared/utils/wgErrors';
import { diag } from './diagnostics';
import { losesCoverage, parseRows } from './external-rows';
import { wgMode, wgConfiguration } from './wg-mode';
import { parseVehicleEncyclopedia, type WgVehicle } from './wg-vehicles';
import { parseTankStats, wgPlayer, wgProfile, type WgPlayerInfo, type WgPlayerSearchResult, type WgTankStat } from './wg-stats';
import type { Wn8Expected } from '../../shared/utils/wn8';

export type { WgVehicle, WgPlayerInfo, WgPlayerSearchResult, WgTankStat };

export function getBaseUrl(region: string): string {
  const urls: Record<string, string> = {
    EU: 'https://api.worldoftanks.eu/wot',
    NA: 'https://api.worldoftanks.com/wot',
    ASIA: 'https://api.worldoftanks.asia/wot',
  };
  return urls[region] || urls.EU;
}

function buildUrl(base: string, params: Record<string, unknown>): string {
  if (wgMode(String(params.application_id ?? '')) !== 'configured') {
    diag('network','wg-unconfigured','skip');
    throw new Error(wgConfiguration === 'offline-qa' ? 'OFFLINE_QA' : 'INVALID_APPLICATION_ID');
  }
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) qs.set(k, String(v));
  }
  return `${base}?${qs.toString()}`;
}

const MAX_RETRIES = 2;
const BASE_BACKOFF_MS = 500;

/** Client errors (4xx) won't succeed on retry; everything else might. */
class HttpError extends Error {
  constructor(public readonly status: number) {
    super(`HTTP ${status}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Fetch with retry + exponential backoff. Retries transient failures
 * (network errors, timeouts, 5xx, 429) up to MAX_RETRIES times;
 * other 4xx responses fail immediately.
 */
async function fetchJson(url: string, timeout: number): Promise<unknown> {
  const service = url.includes('/account/wtr/') ? 'wg-wtr'
    : url.includes('/account/info/') ? 'wg-profile' : url.includes('/account/list/') ? 'wg-search'
    : url.includes('/tanks/stats/') ? 'wg-tanks' : url.includes('/encyclopedia/') ? 'wg-vehicles' : 'xvm';
  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) await sleep(BASE_BACKOFF_MS * 2 ** (attempt - 1));
    const start = Date.now();
    diag('network', service, 'detail', {attempt});
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(timeout), redirect: 'error' });
      diag('network', service+'-http', response.ok ? 'ok' : 'warn',
        {status: response.status, durationMs: Date.now()-start, attempt});
      if (!response.ok) throw new HttpError(response.status);
      const body = await response.json();
      if (service !== 'xvm') {
        if (body?.status === 'error') {
          diag('network',service+'-api','error',{status:response.status, code:body.error?.code});
        } else if (body?.status !== 'ok' || !body.data || typeof body.data !== 'object') {
          diag('network',service+'-invalid','error');
          throw new SyntaxError('Invalid WG response');
        }
      }
      return body;
    } catch (e) {
      lastError = e;
      const retriable = !(e instanceof HttpError) || e.status >= 500 || e.status === 429;
      diag('network',service+(e instanceof SyntaxError ? '-body' : '-request'),
        e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'error', {attempt, durationMs:Date.now()-start});
      if (!retriable || service === 'wg-wtr' || attempt === MAX_RETRIES) throw e;
      diag('network',service,'retry',{attempt:attempt+1});
    }
  }
  throw lastError;
}

async function fetchWgData(url: string, timeout: number) {
  // Neither provider text nor a parsing error containing a response excerpt
  // should travel over IPC. The request URL contains the application ID.
  const body = await fetchJson(url, timeout).catch(error => {
    if (error instanceof HttpError) throw error;
    if (error instanceof SyntaxError) throw new SyntaxError('Invalid WG response');
    throw new Error('fetch failed');
  }) as { status: string; error?: { message?: unknown }; data: unknown };
  if (body.status === 'error') {
    const message = body.error?.message;
    throw new Error(isWgErrorCode(message) ? message : 'Invalid WG response');
  }
  return body.data;
}

function accountEntry(data: unknown, accountId: number) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return undefined;
  return (data as Record<number, unknown>)[accountId];
}

// WTR is optional. A slow or unavailable rating must not break public sync.
export async function getPlayerWtr(accountId: number, apiKey: string, region: string) {
  const data = await fetchWgData(buildUrl(`${getBaseUrl(region)}/account/wtr/`, {
    application_id: apiKey, account_id: accountId,
  }), 3000);
  const entry = z.object({ account_id: z.literal(accountId), rating: z.int().nonnegative() })
    .safeParse(accountEntry(data, accountId));
  if (!entry.success) diag('network', 'wg-wtr-invalid', 'warn');
  return entry.data?.rating;
}

export async function getPlayerInfo(accountId: number, apiKey: string, region: string): Promise<WgPlayerInfo> {
  const base = getBaseUrl(region);
  const data = await fetchWgData(
    buildUrl(`${base}/account/info/`, { application_id: apiKey, account_id: accountId }),
    10000,
  );
  const entry = accountEntry(data, accountId);
  const player = wgProfile.safeParse(entry);
  if (!player.success || player.data.account_id !== accountId) {
    const property = player.success ? 'account_id' : player.error.issues[0]?.path.at(-1)?.toString();
    diag('network', 'wg-profile-invalid', 'error', { missing: entry == null, property });
    if (entry != null && !player.success) throw new Error('Invalid player statistics');
    throw new Error('Player profile unavailable. Check your account and region in Settings.');
  }
  diag('network', 'wg-confirmed', 'ok');
  return player.data;
}

export async function getPlayerTankStats(
  accountId: number, apiKey: string, region: string, tankIds?: number[],
) {
  const base = getBaseUrl(region);
  const params: Record<string, unknown> = { application_id: apiKey, account_id: accountId };
  if (tankIds && tankIds.length > 0) params.tank_id = tankIds.join(',');
  const data = await fetchWgData(
    buildUrl(`${base}/tanks/stats/`, params),
    30000,
  );
  const entry = accountEntry(data, accountId);
  const parsed = parseTankStats(entry, accountId);
  // A targeted recovery batch may have no usable rows. Keep independent batches.
  if (!parsed || (parsed.total > 0 && !parsed.rows.length && !tankIds?.length)) {
    diag('network', 'wg-tanks-invalid', 'error', {
      missing: parsed?.missing ?? (entry == null), invalid: parsed?.invalid, total: parsed?.total,
    });
    throw new Error('Invalid vehicle statistics');
  }
  const { rows, missing, invalid, total } = parsed;
  const partial = missing + invalid > 0;
  if (partial) diag('network', 'wg-tanks-partial', 'warn', { missing, invalid, total });
  diag('network', 'wg-confirmed', 'ok');
  return { tankStats: rows, partial };
}

export async function searchPlayer(username: string, apiKey: string, region: string): Promise<WgPlayerSearchResult[]> {
  const base = getBaseUrl(region);
  const data = await fetchWgData(
    buildUrl(`${base}/account/list/`, { application_id: apiKey, search: username, limit: 5 }),
    10000,
  );
  const parsed = parseRows(data, wgPlayer);
  if (!parsed) {
    diag('network', 'wg-search-invalid', 'error');
    throw new Error('Invalid player search results');
  }
  const { rows, missing, invalid, total } = parsed;
  if (missing || invalid) diag('network', 'wg-search-partial', 'warn', { missing, invalid, total });
  diag('network', 'wg-confirmed', 'ok');
  return rows;
}

export interface Wn8ExpEntry extends Wn8Expected {
  tankId: number;
}

const xvmRow = z.object({
  IDNum: z.int().positive(),
  expDamage: z.number().positive(),
  expFrag: z.number().positive(),
  expSpot: z.number().positive(),
  expDef: z.number().positive(),
  expWinRate: z.number().positive().max(100),
});

export async function getWn8ExpectedValues(previous: ReadonlyMap<number, Wn8ExpEntry> | null = null) {
  const data = await fetchJson(
    'https://static.modxvm.com/wn8-data-exp/json/wg/wn8exp.json',
    3000,
  ) as { data?: unknown } | null;
  const parsed = parseRows(data?.data, xvmRow);
  if (!parsed) {
    diag('network', 'xvm-invalid', 'warn');
    throw new Error('Invalid XVM table');
  }
  const { rows, missing, invalid, total } = parsed;
  const map = new Map<number, Wn8ExpEntry>();
  for (const item of rows) {
    if (map.has(item.IDNum)) throw new Error('Duplicate tank in XVM table');
    map.set(item.IDNum, {
      tankId:     item.IDNum,
      expDmg:     item.expDamage,
      expFrag:    item.expFrag,
      expSpot:    item.expSpot,
      expDef:     item.expDef,
      expWinRate: item.expWinRate / 100,
    });
  }
  if (missing || invalid) {
    diag('network', 'xvm-partial', 'warn', { missing, invalid, total });
    if (previous && losesCoverage(previous, map)) throw new Error('Incomplete XVM table');
  }
  return map;
}

// WG API rejects more than 100 IDs in a single tank_id parameter with
// TANK_ID_LIST_LIMIT_EXCEEDED — chunk requests to stay under that limit.
const TANK_ID_CHUNK_SIZE = 100;

async function fetchEncyclopediaChunk(
  base: string, apiKey: string, tankIds?: number[],
): Promise<Record<number, WgVehicle>> {
  const params: Record<string, unknown> = {
    application_id: apiKey,
    fields: 'tank_id,name,tag,tier,type,nation,is_premium,crew,provisions',
    language: 'en',
  };
  if (tankIds && tankIds.length > 0) {
    params.tank_id = tankIds.join(',');
  }
  const data = await fetchWgData(buildUrl(`${base}/encyclopedia/vehicles/`, params), 30000);
  const parsed = parseVehicleEncyclopedia(data);
  if (!parsed) {
    diag('network', 'wg-vehicles-invalid', 'error');
    throw new Error('Invalid vehicle encyclopedia');
  }
  const { vehicles, missing, invalid, total } = parsed;
  if (missing || invalid) diag('network', 'wg-vehicles-partial', 'warn', { missing, invalid, total });
  diag('network', 'wg-confirmed', 'ok');
  return vehicles;
}

export async function getVehicleEncyclopedia(apiKey: string, region: string, tankIds?: number[]): Promise<Record<number, WgVehicle>> {
  const base = getBaseUrl(region);

  if (!tankIds) {
    return fetchEncyclopediaChunk(base, apiKey);
  }

  const chunks: number[][] = [];
  for (let i = 0; i < tankIds.length; i += TANK_ID_CHUNK_SIZE) {
    chunks.push(tankIds.slice(i, i + TANK_ID_CHUNK_SIZE));
  }
  const results = await Promise.all(chunks.map(chunk => fetchEncyclopediaChunk(base, apiKey, chunk)));
  return Object.assign({}, ...results) as Record<number, WgVehicle>;
}
