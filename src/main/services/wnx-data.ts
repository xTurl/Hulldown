import { diag } from './diagnostics';
import { z } from 'zod';
import snapshot from '../data/wnx.json';
import { validWnx, type WnxExpected } from '../../shared/utils/wnx';
import { DAY, MINUTE } from '../../shared/utils/time';
import { getDb } from './db';
import { losesCoverage, parseRows } from './external-rows';

const endpoint = 'https://api.tomato.gg/api/wnx/wnx-expected-values.json';
const feed = z.object({
  meta: z.object({ status: z.literal('good'), updated: z.iso.datetime() }),
  data: z.array(z.unknown()).max(10000),
});
const vehicle = z.object({
  tank_id: z.int().positive(),
  expected_damage: z.number().positive(),
  expected_frags: z.number().positive(),
  expected_spots: z.number().positive(),
  expected_assistance: z.number().nonnegative(),
  is_fallback: z.boolean(),
});

function parseTable(input: unknown, previous: ReadonlyMap<number, WnxExpected>, cached = false) {
  const parsed = feed.safeParse(input);
  if (!parsed.success) {
    diag('network', 'tomato-invalid', 'warn', { cached });
    throw new Error('Invalid WNX table');
  }
  const { meta, data } = parsed.data;
  const { rows, missing, invalid, total } = parseRows(data, vehicle)!;
  if (missing || invalid) diag('network', 'tomato-partial', 'warn', { missing, invalid, total, cached });
  if (rows.length < Math.floor(snapshot.rows.length * 0.95)) throw new Error('Truncated WNX table');
  const values = new Map<number, WnxExpected>();
  for (const row of rows) {
    if (values.has(row.tank_id)) throw new Error('Duplicate tank in WNX table');
    values.set(row.tank_id, {
      expDmg: row.expected_damage, expFrag: row.expected_frags, expSpot: row.expected_spots,
      expAssist: row.expected_assistance, fallback: row.is_fallback,
    });
  }
  if ((missing || invalid) && losesCoverage(previous, values)) throw new Error('Incomplete WNX table');
  return { next: { values, updated: Date.parse(meta.updated) }, clean: { meta, data: rows } };
}

// Ship the same unrounded reference for first use offline. The JSON tuple
// holds tank ID, damage, frags, spots, assistance and Tomato's fallback flag.
const bundled = new Map<number, WnxExpected>();
for (const [id, expDmg, expFrag, expSpot, expAssist, flag] of snapshot.rows) {
  const row = { expDmg, expFrag, expSpot, expAssist, fallback: !!flag };
  if (validWnx(row)) bundled.set(id, row);
}

let table = { values: bundled, updated: Date.parse(snapshot.updated) };
let restored = false;
let checkedAt = 0;
let retryAfter = 0;
let pending: Promise<void> | undefined;

// expected_values is shared public data. Row 1 belongs to XVM.
export function wnxUpdatedAt() {
  if (!restored) {
    const cached = getDb().prepare('SELECT updated_at, data FROM expected_values WHERE id = 2').get() as
      { updated_at: number; data: string } | undefined;
    restored = true;
    if (cached) {
      try {
        const { next: saved } = parseTable(JSON.parse(cached.data), bundled, true);
        if (saved.updated >= table.updated && saved.updated <= Date.now()) {
          table = saved;
          checkedAt = Math.min(Date.now(), cached.updated_at);
        }
      } catch {
        diag('network', 'tomato-fallback', 'warn', { cached: false });
      }
    }
  }
  return table.updated;
}

export function wnxForTank(id?: number) {
  if (!id) return undefined;
  wnxUpdatedAt();
  return table.values.get(id);
}

// Called only by public sync. Local reports and drills never wait on HTTP.
export async function refreshWnx(force = false) {
  wnxUpdatedAt();
  if (!force && (Date.now() < retryAfter || (checkedAt && Date.now() - checkedAt < DAY))) {
    diag('network','tomato-cache','detail',{ageSec:Math.floor((Date.now()-table.updated)/1000)});
    return;
  }
  pending ??= (async () => {
    const start=Date.now();
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(6000), redirect: 'error' });
    diag('network','tomato-http',response.ok?'ok':'warn',{status:response.status,durationMs:Date.now()-start});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const { next, clean } = parseTable(await response.json(), table.values);
    if (next.updated < table.updated || next.updated > Date.now() + 5 * MINUTE ||
        next.values.size < table.values.size * 0.95) throw new Error('Unexpected WNX revision');
    const now = Date.now();
    getDb().prepare('INSERT OR REPLACE INTO expected_values (id, updated_at, data) VALUES (2, ?, ?)')
      .run(now, JSON.stringify(clean));
    table = next;
    checkedAt = now;
    retryAfter = 0;
    diag('network','tomato-table','ok',{count:next.values.size});
  })().catch((error) => {
    diag('network','tomato-fallback',error?.name==='TimeoutError'?'timeout':'warn',
      {cached:!!checkedAt, ageSec:Math.floor((Date.now()-table.updated)/1000)});
    retryAfter = Date.now() + MINUTE;
    console.warn('[WNX] Could not update Tomato.gg values. Keeping previous table.');
  }).finally(() => { pending = undefined; });
  await pending;
}
