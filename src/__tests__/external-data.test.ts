import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import snapshot from '../main/data/wnx.json';
import { fetchNews } from '../main/services/news';
import { fetchPatches } from '../main/services/patches';
import { DAY } from '../shared/utils/time';

const diag = vi.hoisted(() => vi.fn());
vi.mock('../main/services/diagnostics', () => ({ diag }));
vi.mock('electron', () => ({ app: { getPath: () => ':memory:', isPackaged: false } }));
vi.mock('better-sqlite3', () => import('./sqlite'));

const now = Date.parse(snapshot.updated) + DAY * 2;
const meta = { status: 'good', updated: new Date(now - DAY).toISOString() };
const tomato = snapshot.rows.map(([tank_id, expected_damage, expected_frags, expected_spots, expected_assistance, flag]) =>
  ({ tank_id, expected_damage, expected_frags, expected_spots, expected_assistance, is_fallback: !!flag }));
const xvm = { IDNum: 71, expDamage: 1500, expSpot: 1, expDef: .5, expFrag: 1, expWinRate: 50 };
const cached = { tankId: 71, expDmg: 1500, expSpot: 1, expDef: .5, expFrag: 1, expWinRate: .5 };
let db: ReturnType<typeof import('../main/services/db').getDb>;
const read = (id: number) => db.prepare('SELECT data, updated_at FROM expected_values WHERE id = ?').get(id) as
  { data: string; updated_at: number } | undefined;

beforeEach(async () => {
  vi.resetModules();
  diag.mockClear();
  vi.spyOn(Date, 'now').mockReturnValue(now);
  db = (await import('../main/services/db')).getDb();
});
afterEach(async () => {
  (await import('../main/services/db')).closeDb();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('updates Tomato.gg from usable rows only, preserving measured zero and dropping nulls from SQLite', async () => {
  const { refreshWnx, wnxForTank, wnxUpdatedAt } = await import('../main/services/wnx-data');
  const good = { ...tomato[0], expected_damage: 789, expected_assistance: 0 };
  const data = [null, good, ...tomato.slice(1), { ...good, expected_assistance: null }, { ...good, is_fallback: null }];
  vi.stubGlobal('fetch', () => Response.json({ meta, data }));
  await refreshWnx(true);
  expect(wnxUpdatedAt()).toBe(Date.parse(meta.updated));
  expect(wnxForTank(good.tank_id)).toMatchObject({ expDmg: 789, expAssist: 0 });
  expect(JSON.parse(read(2)!.data).data).toEqual([good, ...tomato.slice(1)]);
  expect(diag).toHaveBeenCalledWith('network', 'tomato-partial', 'warn',
    expect.objectContaining({ missing: 1, invalid: 2, total: data.length }));
});

it('keeps the previous WNX revision for invalid metadata, lost coverage, duplicate IDs and truncated data', async () => {
  const { refreshWnx, wnxForTank, wnxUpdatedAt } = await import('../main/services/wnx-data');
  const good = { ...tomato[0], expected_damage: 789 };
  vi.stubGlobal('fetch', () => Response.json({ meta, data: [good, ...tomato.slice(1)] }));
  await refreshWnx(true);
  const saved = read(2);
  expect(saved).toBeDefined();
  const newer = { ...meta, updated: new Date(now).toISOString() };
  for (const body of [null, { meta: null, data: tomato }, { meta: newer, data: null },
    { meta: newer, data: [null, ...tomato.slice(1)] }, { meta: newer, data: [...tomato, good] },
    { meta: newer, data: tomato.map((row, i) => i % 2 ? row : null) }]) {
    vi.stubGlobal('fetch', () => Response.json(body));
    await refreshWnx(true);
    expect(read(2)).toEqual(saved);
    expect(wnxUpdatedAt()).toBe(Date.parse(meta.updated));
    expect(wnxForTank(good.tank_id)?.expDmg).toBe(789);
  }
});

it('restores valid Tomato.gg rows on cold start without fetching or replacing the revision date', async () => {
  const good = { ...tomato[0], expected_damage: 789 };
  const data = [null, good, ...tomato.slice(1), { ...good, expected_damage: null }];
  db.prepare('INSERT INTO expected_values (id, updated_at, data) VALUES (2, ?, ?)').run(now, JSON.stringify({ meta, data }));
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  const { wnxForTank, refreshWnx, wnxUpdatedAt } = await import('../main/services/wnx-data');
  expect(wnxUpdatedAt()).toBe(Date.parse(meta.updated));
  expect(wnxForTank(good.tank_id)?.expDmg).toBe(789);
  await refreshWnx();
  expect(request).not.toHaveBeenCalled();
  expect(diag).toHaveBeenCalledWith('network', 'tomato-partial', 'warn',
    { missing: 1, invalid: 1, total: data.length, cached: true });
});

it('falls back to the bundled WNX table for a null cache and retries on public sync', async () => {
  db.prepare("INSERT INTO expected_values (id, updated_at, data) VALUES (2, ?, 'null')").run(now);
  const request = vi.fn(() => Response.json({ meta, data: tomato }));
  vi.stubGlobal('fetch', request);
  const { wnxUpdatedAt, refreshWnx } = await import('../main/services/wnx-data');
  expect(wnxUpdatedAt()).toBe(Date.parse(snapshot.updated));
  expect(request).not.toHaveBeenCalled();
  await refreshWnx();
  expect(request).toHaveBeenCalledOnce();
  expect(wnxUpdatedAt()).toBe(Date.parse(meta.updated));
});

it('loads usable cached XVM rows offline and keeps the original timestamp after an incomplete refresh', async () => {
  const { getExpectedStatus, expForTank, getWn8Exp } = await import('../main/services/wg-data');
  const rows = [null, cached, { ...cached, expDmg: null }, { ...cached, tankId: 72 }];
  db.prepare('INSERT INTO expected_values (id, updated_at, data) VALUES (1, ?, ?)').run(now - 2 * DAY, JSON.stringify(rows));
  const request = vi.fn(() => Response.json({ data: [xvm, null] }));
  vi.stubGlobal('fetch', request);
  expect(getExpectedStatus()).toBe(now - 2 * DAY);
  expect(expForTank(71)).toEqual(cached);
  expect(request).not.toHaveBeenCalled();
  const saved = read(1);
  await getWn8Exp();
  expect(expForTank(72)?.expDmg).toBe(1500);
  expect(getExpectedStatus()).toBe(now - 2 * DAY);
  expect(read(1)).toEqual(saved);
  vi.stubGlobal('fetch', () => Response.json({ data: [xvm, { ...xvm, IDNum: 72, expDamage: 900 }] }));
  await getWn8Exp(true);
  expect(expForTank(72)?.expDmg).toBe(900);
  expect(getExpectedStatus()).toBe(now);
});

it('validates XVM rows before indexing so bad duplicates cannot erase good data', async () => {
  const { getWn8Exp } = await import('../main/services/wg-data');
  const data = [null, xvm, { ...xvm, expDamage: null }, { ...xvm, IDNum: 72, expWinRate: '50' }];
  vi.stubGlobal('fetch', () => Response.json({ data }));
  expect(await getWn8Exp()).toEqual(new Map([[71, cached]]));
  expect(JSON.parse(read(1)!.data)).toEqual([cached]);
  expect(diag).toHaveBeenCalledWith('network', 'xvm-partial', 'warn',
    expect.objectContaining({ missing: 1, invalid: 2, total: 4 }));
});

it('keeps valid news and patch entries with missing optional data and a usable fallback link', async () => {
  vi.stubGlobal('fetch', () => new Response(`<rss><channel>
    <item><title>null</title><link>https://worldoftanks.eu/en/news/bad</link></item>
    <item><title>Update 2.4</title><link>null</link><guid>https://worldoftanks.eu/en/news/good</guid>
      <pubDate>bad date</pubDate><description><![CDATA[null]]></description></item>
    <item><title>Weekend</title><link>https://worldoftanks.eu/en/news/more</link></item>
    </channel></rss>`));
  expect(await fetchNews('EU')).toMatchObject([{ title: 'Update 2.4', link: 'https://worldoftanks.eu/en/news/good',
    pubDate: '', pubTimestamp: 0, description: '' }, { title: 'Weekend', isEvent: true }]);
  expect(await fetchPatches('EU')).toMatchObject([{ version: '2.4' }]);
});

it('accepts news only from the selected official feed and disables redirects', async () => {
  const request = vi.fn(async () => new Response(`<rss>
    <item><title>Promoted</title><link>https://demo.invalid/news</link></item>
    <item><title>Other region</title><link>https://worldoftanks.eu/en/news/</link></item>
    <item><title>News</title><link>http://worldoftanks.com/en/news/</link>
      <guid>https://worldoftanks.com/en/news/general-news/test/</guid></item>
    </rss>`));
  vi.stubGlobal('fetch', request);
  expect(await fetchNews('NA')).toMatchObject([{ title: 'News', link: 'https://worldoftanks.com/en/news/general-news/test/' }]);
  expect(request).toHaveBeenCalledWith('https://worldoftanks.com/en/rss/news/', expect.objectContaining({ redirect: 'error' }));
});

it('distinguishes an empty RSS channel from a failed response so the UI can retain previous news', async () => {
  for (const body of ['', 'null', '<html>Unavailable</html>', '<rss><item></item></rss>', '<rss><item/></rss>']) {
    vi.stubGlobal('fetch', () => new Response(body));
    await expect(fetchNews('EU')).rejects.toThrow('Invalid news feed');
  }
  vi.stubGlobal('fetch', () => new Response('<rss><channel></channel></rss>'));
  expect(await fetchNews('EU')).toEqual([]);
});
