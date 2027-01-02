import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mapHistoryArgs, sessionCursor } from '../main/ipc/validators';
import { useConfigStore } from '../renderer/stores/config';
import { identifies, useNotebook } from '../renderer/stores/notebook';
import { tankChoices } from '../renderer/utils/tankChoice';
import type { BattleRecord, ReplayTankStat } from '../shared/types';

describe('local battle notebook', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setActivePinia(undefined);
  });

  it('scopes notes to the owner, rejects reused battle IDs and preserves the last successful save', () => {
    const data = new Map<string, string>();
    const setItem = vi.fn((name: string, value: string) => data.set(name, value));
    vi.stubGlobal('localStorage', { getItem: (name: string) => data.get(name), setItem });
    setActivePinia(createPinia());
    const config = useConfigStore();
    const owner = { accountId: 1, username: 'Test', region: 'EU', replaysDir: 'test', autoRefresh: false, hasClaudeApiKey: false };
    config.config = owner;
    const book = useNotebook();
    const row = { id: 2, playedAt: 123, tankKey: 'key', tankName: 'tank', mapName: 'map', accountId: 1 } as BattleRecord;
    expect(book.save(row, true, ' note ', ['advice'])).toBe(true);
    config.config = { ...owner, region: 'NA' };
    expect(book.entries).toEqual([]);
    config.config = { ...owner, accountId: 2 };
    expect(book.save(row, true, 'other', [])).toBe(false);
    config.config = owner;
    expect(book.entries[0]).toMatchObject({ note: 'note', flags: ['advice'], favorite: true });
    expect(identifies({ ...row, playedAt: 124 }, book.entries[0])).toBe(false);
    setItem.mockImplementationOnce(() => { throw new Error('Storage full'); });
    expect(book.save(row, false, '', [])).toBe(false);
    expect(book.entries[0].note).toBe('note');
    expect(book.save(row, false, '', [])).toBe(true);
    expect(book.entries).toEqual([]);
  });
});

describe('vehicle suggestions', () => {
  const practice = { tier: 8, timed: 5, hourly: 100, marks: 1, variation: .2, combined: 1500, early: 2, clocks: 8,
    zero: 0, poorPen: 0, eligiblePen: 8 };
  const tank = { tankId: 1, battles: 8, wn8: 2000, hasExpectedValues: true, practice } as ReplayTankStat;

  it('requires sufficient evidence for each goal and respects known garage membership', () => {
    expect(tankChoices([tank], 'credits', new Set([2]))).toEqual([]);
    expect(tankChoices([tank], 'credits', null)[0].score).toBe(100);
    expect(tankChoices([{ ...tank, practice: { ...practice, timed: 4 } }], 'credits')).toEqual([]);
    expect(tankChoices([{ ...tank, hasExpectedValues: false }], 'wn8')).toEqual([]);
    expect(tankChoices([{ ...tank, battles: 4 }], 'stable')).toEqual([]);
    expect(tankChoices([{ ...tank, practice: { ...practice, clocks: 5 } }], 'practice')).toEqual([]);
    expect(tankChoices([tank], 'practice')[0]).toMatchObject({ score: .25, a: 2, b: 8 });
    expect(tankChoices([{ ...tank, practice: { ...practice, marks: 3 } }], 'marks')).toEqual([]);
  });

  it('favours a smaller relative spread and breaks recorded mark ties with combined damage', () => {
    const second = { ...tank, tankId: 2, practice: { ...practice, variation: .35, combined: 2100 } };
    expect(tankChoices([second, tank], 'stable')[0].tank).toBe(tank);
    expect(tankChoices([tank, second], 'marks')[0].tank).toBe(second);
  });
});

it('limits map history to supported periods and accepts only positive session cursors', () => {
  expect(mapHistoryArgs.parse(['Sand River', 0])).toEqual(['Sand River', 0]);
  for (const args of [['', 7], ['x'.repeat(257), 30], ['map', 2], ['map', 1, 'other']]) {
    expect(mapHistoryArgs.safeParse(args).success).toBe(false);
  }
  expect(sessionCursor.parse(undefined)).toBeUndefined();
  expect(sessionCursor.parse(1234)).toBe(1234);
  for (const invalid of [-1, 0, .1, '1', null]) expect(sessionCursor.safeParse(invalid).success).toBe(false);
});
