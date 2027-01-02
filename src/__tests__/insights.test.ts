import { describe, expect, it } from 'vitest';
import { analyzeReports, type Sample } from '../main/coach/insights';
import { DAY, MINUTE } from '../shared/utils/time';

const first = new Date(2026, 2, 31, 16, 5).getTime();
let next = 1;
function games(n: number, patch: Partial<Sample> = {}, start = first): Sample[] {
  return Array.from({ length: n }, (_, i) => ({
    id: next++, tankKey: 'key', tankName: 'E 50 M', tankType: 'mediumTank', tier: 10,
    playedAt: start + i * 7 * MINUTE, battleType: 'Standard', mapName: 'Mines',
    damage: 2000, assist: 500, shots: 10, hits: 7, pens: 5, spotted: 1, droppedCapture: 0, damageBlocked: 0,
    duration: 420, lifeTime: 270, survived: false, result: 'win', ...patch,
  }));
}
function run(rows: Sample[], prior = games(12, {}, first - DAY), session = true) {
  const history = new Map<string, Sample[]>();
  for (const b of prior) history.set(b.tankKey, [...(history.get(b.tankKey) ?? []), b]);
  return analyzeReports(rows, history, { first, total: rows.length, session });
}

describe('evidence and recommendation strength', () => {
  it('does not prescribe a damage drill for a scout whose additional assistance offset the drop', () => {
    const prior = games(10, { tankType: 'lightTank' }, first - DAY);
    const current = games(6, { tankType: 'lightTank', damage: 1200, assist: 1900 });
    const findings = run(current, prior, false);
    expect(findings.find(f => f.kind === 'damage')).toMatchObject({
      canTrain: false, title: 'More assistance offset lower damage',
    });
    expect(findings.some(f => f.kind === 'assist' && f.canTrain)).toBe(true);
  });

  it('selects the timeline after filtering tank and mode, independently of the session chart limit', () => {
    const assisting = games(9, { assist: 719 });
    const other = games(27, { tankKey: 'other', battleType: 'Encounter' }, first + 2 * DAY);
    const current = [...assisting, ...other];
    const prior = games(10, { assist: 313 }, first - DAY);
    const pick = run(current, prior, false).find(f => f.kind === 'assist' && f.family === 'vehicle')!;
    expect(pick).toMatchObject({
      key: 'key', target: 313, targetBasis: 'earlier', canTrain: true,
      timeline: { total: 9, ids: assisting.map(b => b.id) },
    });
    expect(pick.evidenceIds).toHaveLength(9);
    const extra = games(35, { assist: 719 });
    const extended = run(extra, prior, false).find(f => f.kind === 'assist' && f.family === 'vehicle')!;
    expect(extended.timeline).toEqual({ total: 35, ids: extra.slice(-30).map(b => b.id) });
  });

  it('keeps observations for sparse reports and avoids a one-point fallback', () => {
    const sparse = games(3, { damage: 3361 });
    const findings = analyzeReports(sparse, new Map(), {
      first, total: 9, session: true, sparseTanks: new Set(['key']),
    });
    expect(findings[0]).toMatchObject({ title: 'Partial coverage', canTrain: false });
    const noBaseline = run(games(5, { damage: 3000 }), games(12, { damage: 1 }, first - DAY));
    expect(noBaseline.some(f => f.canTrain && f.kind === 'damage' && f.target === 1)).toBe(false);
  });

  it('localizes comparisons without changing the order, targets or evidence', () => {
    const current = games(9, { lifeTime: 50, damage: 100, hits: 3, pens: 2 });
    const history = new Map([['key', games(12, {}, first - DAY)]]);
    const options = { first, total: current.length + 2, session: true };
    const en = analyzeReports(current, history, options);
    const pl = analyzeReports(current, history, { ...options, language: 'pl' });
    const facts = (rows: typeof en) => rows.map(({ family, kind, evidenceIds, target, canTrain }) =>
      ({ family, kind, evidenceIds, target, canTrain }));
    expect(facts(pl)).toEqual(facts(en));
    expect(pl[0].detail).toContain('Brakuje pełnych raportów dla 2 z 11 bitew.');
    expect(pl.find(f => f.family === 'opening')?.reason).toContain('przed 2:00');
    expect(pl.map(f => f.detail + f.reason).join(' ')).not.toMatch(/local history|earlier|battles|average|shots/);
  });

  it('distinguishes a single result from a repeatable pattern', () => {
    expect(run([])).toEqual([]);
    const findings = run(games(1, { result: 'loss' }), []);
    expect(findings[0]).toMatchObject({ direction: 'observation', canTrain: false });
    expect(findings[1]).toMatchObject({ family: 'highlight', title: 'Highest combined result despite a loss' });
    for (const finding of findings) {
      expect(finding.instruction).toContain('2,500');
      expect(finding.instruction).toContain('20%');
      expect(finding.instruction).not.toMatch(/replay|review|\?/i);
    }
  });

  it('uses existing history on a returning player’s short session without calling one game a pattern', () => {
    const rows = [...games(1), ...games(1, { tankKey: 'latest', tankName: 'Light', tankType: 'lightTank', assist: 2850 })];
    const prior = [...games(12, {}, first - DAY), ...games(8, { tankKey: 'latest' }, first - DAY)];
    rows[1].playedAt += MINUTE;
    const firstItem = run(rows, prior)[0];
    expect(firstItem).toMatchObject({ title: 'A quick comparison', kind: 'assist', canTrain: false, key: 'latest' });
    expect(firstItem.reason).toContain('2,850 average assist in 1 battle vs 500 in 8 earlier');
    expect(firstItem.instruction).toContain('Mines');
    expect(firstItem.instruction).toContain('Latest full report for this tank and mode');
  });

  it('describes stable results without telling the player to fix an opening that never failed', () => {
    const current = games(9, { survived: true, lifeTime: 420 });
    const history = new Map([['key', games(10, {}, first - DAY)]]);
    const results = analyzeReports(current, history, { first, total: current.length, language: 'pl', session: false });
    const opening = results.find(f => f.family === 'opening')!;
    expect(opening.reason).toContain('0 z 9');
    expect(opening.instruction).toContain('przetrwanych bitew · 9');
    expect(results.find(f => f.kind === 'damage' && f.family === 'vehicle')?.title).toBe('Uszkodzenia');
    for (const item of results.filter(f => f.direction === 'steady')) {
      expect(item.canTrain).toBe(false);
      expect(item.instruction).not.toMatch(/cover|marker|reticle|minimap|osłon|\?/i);
    }
  });

  it('respects mode and period boundaries, limited history and staleness', () => {
    const reports = games(8);
    const history = [
      ...games(5, { damage: 200 }, first - 91 * DAY),
      ...games(5, { damage: 200, battleType: 'Assault' }, first - DAY),
      ...games(8, { damage: 200 }),
    ];
    expect(run(reports, history).every(f => f.direction === 'observation')).toBe(true);
  });

  it('guards against outliers in either period', () => {
    for (const current of [false, true]) {
      const now = games(6), before = games(8, {}, first - DAY);
      (current ? now : before)[0].damage = 15_000;
      expect(run(now, before).some(f => f.canTrain)).toBe(false);
    }
  });

  it('prefers a repeated, actionable difference over sample size alone', () => {
    const tank = { tankKey: 'second', tankName: 'Another tank' };
    const recent = [...games(20, { ...tank, damage: 2010 }), ...games(8, { damage: 900 })];
    const earlier = [...games(15, {}, first - DAY), ...games(15, tank, first - DAY)];
    expect(run(recent, earlier, false)[0]).toMatchObject({
      family: 'vehicle', key: 'key', direction: 'down', kind: 'damage', target: 2000, canTrain: true,
    });
  });

  it('does not present a two-minute target as progress if contribution collapsed', () => {
    const prior = games(10, { lifeTime: 80 }, first - DAY);
    const now = games(8, { lifeTime: 420, survived: true, damage: 100, assist: 50 });
    const output = run(now, prior);
    expect(output[0].kind).not.toBe('opening');
    expect(output.find(f => f.family === 'opening')).toMatchObject({
      direction: 'up', canTrain: false, title: 'Longer life, less impact',
    });
  });

  it('uses the exact 15-point boundary and reports the observed shift', () => {
    const now = [...games(7, { lifeTime: 50 }), ...games(13)];
    const prior = [...games(4, { lifeTime: 50 }, first - DAY), ...games(16, {}, first - DAY)];
    const pick = run(now, prior, false)[0];
    expect(pick).toMatchObject({ kind: 'opening', canTrain: true, direction: 'down' });
    expect(pick.detail).toContain('rose 15 percentage points');
  });

  it('counts all games above the median even if a small gain does not count towards the repeat threshold', () => {
    const prior = games(10, { damage: 1000 }, first - DAY);
    const current = [...games(3, { damage: 1500 }), ...games(1, { damage: 1020 })];
    expect(run(current, prior)[0].detail).toContain('4 of 4 games above your earlier median (1,000)');
  });

  it('supplies a usable target for a gain from zero', () => {
    const prior = games(10, { assist: 0 }, first - DAY);
    const current = [...games(5, { assist: 200 }), ...games(1, { assist: 1500 })];
    expect(run(current, prior)[0]).toMatchObject({ kind: 'assist', direction: 'up', target: 200, canTrain: true });
  });

  it('requires enough timers, a real shift, and repeated exits, treating 120 seconds as safe', () => {
    const sparse = [...games(2, { lifeTime: 100 }), ...games(18, { lifeTime: 0 })];
    expect(run(sparse).find(f => f.family === 'opening')).toBeUndefined();
    const prior = [...games(6, { lifeTime: 119 }, first - DAY), ...games(19, {}, first - DAY)];
    const rows = [...games(2, { lifeTime: 65 }), ...games(6, { lifeTime: 120 })];
    expect(run(rows, prior).find(f => f.family === 'opening')).toMatchObject({ direction: 'steady', canTrain: false });
    expect(run(rows, games(15, { lifeTime: 90 }, first - DAY))[0]).toMatchObject({
      direction: 'up', kind: 'opening', canTrain: true, target: 120,
    });
  });
});

describe('direct fire', () => {
  it.each(['SPG', undefined])('omits direct hit drills for %s', tankType => {
    const rows = games(6, { tankType, hits: 0, pens: 0, damage: 4000 });
    expect(run(rows).some(f => f.family === 'shooting')).toBe(false);
  });

  it.each([
    [9, 8, 'up'], [7, 5, 'steady'], [4, 1, 'down'],
  ])('separates hits and penetrations for %i hits and %i pens', (hits, pens, direction) => {
    const rows = games(6, { hits, pens });
    const findings = run(rows).filter(f => f.family === 'shooting');
    expect(findings).toHaveLength(2);
    expect(findings.find(f => f.kind === 'accuracy')).toMatchObject({ target: 70, direction });
    expect(findings.find(f => f.kind === 'penetration')).toMatchObject({ target: 71, direction });
  });

  it('includes exact 12-point shifts even when binary ratios round down', () => {
    const prior = games(5, { shots: 15, hits: 9 }, first - DAY);
    prior[0].hits = 10;
    const rows = games(5, { shots: 15, hits: 11 });
    expect(run(rows, prior).find(f => f.kind === 'accuracy')?.direction).toBe('up');
    prior[1].hits++;
    expect(run(rows, prior).find(f => f.kind === 'accuracy')?.direction).toBe('steady');
  });

  it('uses shot totals, excludes impossible counters and rejects thin samples', () => {
    const rows = [
      ...games(3, { shots: 10, hits: 4, pens: 2 }), ...games(1, { shots: 20, hits: 5, pens: 3 }),
      ...games(1, { shots: 4, hits: 1, pens: 0 }), ...games(1, { shots: 7, hits: 10, pens: 6 }),
    ];
    const result = run(rows).find(f => f.kind === 'accuracy')!;
    expect(result.reason).toContain('17/50 (34%)');
    expect(result.detail).toContain('2 reports excluded');
    expect(result.evidenceIds).toHaveLength(4);
    expect(run(rows.slice(1)).some(f => f.kind === 'accuracy')).toBe(false);
  });
});

describe('long session and tank mix', () => {
  it.each([[1000, 'down'], [2000, 'steady'], [3000, 'up']])('compares both halves on the same vehicle for %i damage', (damage, direction) => {
    const rows = [...games(5), ...games(5, { damage, result: 'loss' }, first + 40 * MINUTE)];
    const pace = run(rows).find(f => f.family === 'pace');
    expect(pace).toMatchObject({ direction, kind: 'damage' });
    expect(pace?.reason).toContain('Second half vs first');
    expect(run(rows, [], false).find(f => f.family === 'pace')).toBeUndefined();
  });

  it.each<[Partial<Sample>, string]>([
    [{ lifeTime: 90 }, 'opening'], [{ assist: 50 }, 'assist'], [{ hits: 5, pens: 4 }, 'accuracy'],
  ])('picks the strongest changing metric in the second half (%o)', (patch, kind) => {
    const output = run([...games(6), ...games(6, patch, first + 42 * MINUTE)]);
    expect(output.find(f => f.family === 'pace')).toMatchObject({ kind, direction: 'down' });
  });

  it('guards against a switch to scouts, match length and losses alone', () => {
    const heavy = games(5, { tankType: 'heavyTank', damage: 3000 });
    const light = games(5, { tankType: 'lightTank', tankKey: 'light', damage: 500, result: 'loss' });
    expect(run([...heavy, ...light]).some(f => f.family === 'pace')).toBe(false);
    const short = [...games(6), ...games(6, { duration: 110, lifeTime: 90, result: 'loss' })];
    expect(run(short).find(f => f.family === 'pace')?.direction).toBe('steady');
  });
});

describe('context and recurrence', () => {
  it.each([[100, 'down'], [500, 'steady'], [1100, 'up']])('compares map, class and trend for %i assisted', (assist, direction) => {
    const firstScout = { tankType: 'lightTank', tankKey: 'scout1' };
    const secondScout = { tankType: 'lightTank', tankKey: 'scout2' };
    const now = [firstScout, secondScout].flatMap(patch => games(6, { ...patch, assist }));
    const history = [firstScout, secondScout].flatMap(patch => [
      ...games(8, patch, first - 15 * DAY), ...games(6, { ...patch, assist }, first - 2 * DAY),
    ]);
    const results = run(now, history, false);
    for (const family of ['class', 'map', 'trend']) {
      expect(results.find(f => f.family === family)).toMatchObject({ kind: 'assist', direction });
    }
    expect(results.find(f => f.family === 'class')!.detail).toContain('12 spotted');
  });

  it('reweights a class by current tank mix and requires matching tier', () => {
    const heavy = { tankType: 'heavyTank', damage: 1000, damageBlocked: 400, droppedCapture: 2 };
    const premium = { ...heavy, tankKey: 'premium', damage: 2500 };
    const earlier = [...games(5, heavy, first - DAY), ...games(25, premium, first - DAY)];
    const now = [...games(8, heavy), ...games(4, premium)];
    const result = run(now, earlier, false).find(f => f.family === 'class');
    expect(result?.direction).toBe('steady');
    expect(result?.reason).toContain('1,500 average damage in 12 battles vs 1,500');
    expect(result?.detail).toContain('4,800 damage blocked');
    expect(result?.detail).toContain('24 base capture points reset');
    const unmatched = [...games(8, heavy), ...games(4, { ...premium, tier: 9 })];
    expect(run(unmatched, earlier, false).some(f => f.family === 'class')).toBe(false);
  });
});
