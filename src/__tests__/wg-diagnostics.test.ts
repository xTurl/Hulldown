import { expect, it, vi } from 'vitest';
import { recordWgResult } from '../main/services/wg-diagnostics';
import { diag } from '../main/services/diagnostics';
import type { WgSnapshot } from '../shared/types/wg-account';

vi.mock('../main/services/diagnostics', () => ({ diag: vi.fn() }));

it('distinguishes confirmed reads, missing data, cancellation and memory-only fallback', () => {
  const snapshot: WgSnapshot = {
    credits: 897654, gold: 98765, garage: [], reserves: [], freeXp: null, bonds: null,
    syncedAt: Date.now(), isPremium: null, premiumUntil: null,
  };
  const ok = { linked: true, snapshot };
  vi.mocked(diag).mockClear();
  recordWgResult('restore', { linked: false });
  recordWgResult('connect', { linked: false });
  recordWgResult('cancel', { linked: false });
  recordWgResult('connectSaved', { ...ok, temporary: true });
  recordWgResult('connectSaved', { ...ok, temporary: false });
  recordWgResult('restore', ok);
  recordWgResult('sync', { ...ok, snapshot: { ...snapshot, reserves: null } });
  expect(vi.mocked(diag).mock.calls).toEqual([
    ['network', 'wg-restore', 'empty'], ['network', 'wg-link', 'cancel'],
    ['network', 'wg-link-cancel', 'cancel'], ['network', 'wg-link-memory-only', 'warn'],
    ['network', 'wg-link-saved'], ['network', 'wg-restore'], ['network', 'wg-sync'],
    ['network', 'wg-auth-partial', 'warn'],
  ]);
});

it.each([
  ['blocked', 'wg-auth-blocked', 'error'], ['wrongPlayer', 'wg-auth-wrong-player', 'error'],
  ['unauthorized', 'wg-auth-denied', 'error'], ['storage', 'wg-auth-storage', 'error'],
  ['failed', 'wg-auth-request-failed', 'error'], ['expired', 'wg-auth-expired', 'error'],
  ['timeout', 'wg-auth-timeout', 'timeout'], ['unavailable', 'wg-auth-unavailable', 'skip'],
] as const)('reports %s without copying provider data', (issue, code, result) => {
  vi.mocked(diag).mockClear();
  recordWgResult('connect', { linked: false, issue });
  expect(vi.mocked(diag).mock.calls).toEqual([
    ['network', 'wg-link', result === 'skip' ? 'skip' : 'error'], ['network', code, result],
  ]);
});
