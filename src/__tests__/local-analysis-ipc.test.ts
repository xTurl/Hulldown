import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const folder = mkdtempSync(join(tmpdir(), 'hulldown-legacy-'));
const path = join(folder, 'config.json');
const channels = new Map<string, (...args: unknown[]) => Promise<unknown>>();
let bridge: Window['api'];

vi.mock('electron', () => ({
  app: { getPath: () => folder },
  ipcMain: { handle: (name: string, handler: (...args: unknown[]) => Promise<unknown>) => channels.set(name, handler) },
  ipcRenderer: { invoke: (name: string, ...args: unknown[]) => channels.get(name)!(null, ...args) },
  contextBridge: { exposeInMainWorld: (_name: string, api: Window['api']) => { bridge = api; } },
}));
vi.mock('../main/services/cache', () => ({
  getCachedEncyclopedia: vi.fn(() => null),
  clearPlayerInfoCache: vi.fn(), clearWgDataCache: vi.fn(),
  getBattleDebrief: vi.fn(() => null),
  getWeeklyReport: vi.fn(() => null), listWeeklyReports: vi.fn(() => []),
}));
vi.mock('../main/services/repos/battles-repo', () => ({
  getReplayEvidence: vi.fn(() => new Map()),
  getBattlesInWindow: vi.fn(() => []), getPreviousReports: vi.fn(() => []), getBattleByArenaId: vi.fn(() => null),
}));

import { registerHandlers } from '../main/ipc/handlers';
import { getBattleDebrief } from '../main/services/cache';
import { getConfig } from '../main/services/config';
import * as repo from '../main/services/repos/battles-repo';

const settings = { accountId: 123, username: 'Demo', region: 'EU', replaysDir: 'demo', autoRefresh: true };
const legacy = { ...settings, aiEnabled: true, claudeApiKey: 'legacy-encrypted-value' };

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected request'); }));
  await import('../preload/index');
  registerHandlers(() => true);
  writeFileSync(path, JSON.stringify(legacy));
});
afterEach(() => {
  const request = fetch;
  vi.unstubAllGlobals();
  expect(request).not.toHaveBeenCalled();
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe('local-only desktop', () => {
  it('does not expose any provider IPC even with a previously opted-in profile', async () => {
    for (const channel of ['ai:usage', 'battle:debrief', 'tanks:recommendations', 'coach:weekly-report', 'coach:cached-report']) {
      expect(channels.has(channel)).toBe(false);
    }
    for (const name of ['getAIUsage', 'getBattleDebrief', 'getTankRecommendations', 'getWeeklyReport', 'getCachedWeeklyReport']) {
      expect(bridge).not.toHaveProperty(name);
    }
    expect(getConfig()).toEqual(settings);
    expect(await bridge.getConfig()).toEqual({ ...settings, hasClaudeApiKey: true });
    expect(await bridge.getLocalWeeklyReport()).toBeNull();
    expect(await bridge.getLocalTankTips(42)).toBeNull();
    await expect(bridge.getLocalBattleDebrief('missing')).rejects.toThrow('Battle not found');
    expect(await bridge.getBattleMap('missing')).toEqual({ status: 'missing' });
    await expect(bridge.getBattleMap(123 as unknown as string)).rejects.toThrow('arenaId');
    expect(repo.getBattleByArenaId).toHaveBeenCalledWith(123, 'missing', 'EU');
    expect(await bridge.getHistoricalReport('2025-W01')).toBeNull();
  });

  it('does not expose destructive replay resets to the renderer', () => {
    expect(channels.has('replays:clear')).toBe(false);
    expect(bridge).not.toHaveProperty('clearBattles');
  });

  it('reads a valid debrief from the active account and rejects broken records', async () => {
    const saved = { summary: 'Test', model: 'example', generatedAt: 123, wentWell: [], wentWrong: [], tips: [] };
    vi.mocked(getBattleDebrief).mockReturnValueOnce(saved).mockReturnValueOnce({ ...saved, generatedAt: Infinity });
    expect(await bridge.getSavedBattleDebrief('1')).toEqual(saved);
    expect(getBattleDebrief).toHaveBeenCalledWith(123, '1');
    expect(await bridge.getSavedBattleDebrief('2')).toBeNull();
  });

  it('ignores opt-ins and replacement credentials while preserving the original until explicit removal', async () => {
    const injected = { ...settings, aiEnabled: true, claudeApiKey: 'new-key' };
    await bridge.saveConfig(injected);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ ...settings, claudeApiKey: legacy.claudeApiKey });
    await bridge.saveConfig({ ...injected, removeClaudeApiKey: true });
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(settings);
    expect(await bridge.getConfig()).toEqual({ ...settings, hasClaudeApiKey: false });
    await bridge.saveConfig(injected);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(settings);
    expect(await bridge.getConfig()).toEqual({ ...settings, hasClaudeApiKey: false });
  });
});
