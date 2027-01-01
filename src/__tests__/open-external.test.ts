/**
 * shell:openExternal IPC handler tests — destination allowlist enforcement.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// All mocks — declared before any imports
// ---------------------------------------------------------------------------

const handlerMap = new Map<string, (...args: unknown[]) => Promise<unknown>>();
const openExternalMock = vi.fn(async () => undefined);

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => '/tmp'), getVersion: vi.fn(() => '1.0.0') },
  ipcMain: {
    handle: (channel: string, fn: (_event: unknown, ...args: unknown[]) => unknown) => {
      handlerMap.set(channel, async (...args) => fn(null, ...args));
    },
  },
  // Lazy reference — vi.mock factories are hoisted above const initialization
  shell: { openExternal: (...args: unknown[]) => openExternalMock(...(args as [])) },
  dialog: { showOpenDialog: vi.fn() },
}));

vi.mock('../main/services/config', () => ({
  getConfig: vi.fn(() => ({
    accountId: 1000, username: 'TestPlayer',
    region: 'EU', replaysDir: '', autoRefresh: true,
  })),
  saveConfig: vi.fn(),
}));

vi.mock('../main/services/wargaming', () => ({
  getPlayerTankStats: vi.fn(async () => ({ tankStats: [], partial: false })),
  getVehicleEncyclopedia: vi.fn(async () => ({})),
  getWn8ExpectedValues: vi.fn(async () => new Map()),
  searchPlayer: vi.fn(async () => []),
  getPlayerInfo: vi.fn(async () => null),
}));

vi.mock('../main/services/news', () => ({ fetchNews: vi.fn(async () => []) }));
vi.mock('../main/services/patches', () => ({ fetchPatches: vi.fn(async () => []) }));
vi.mock('../main/services/replay-parser', () => ({
  scanReplays: vi.fn(async () => ({ added: 0, skipped: 0, errors: 0 })),
  detectPlayerFromReplays: vi.fn(() => null),
  detectAllPlayersFromReplays: vi.fn(() => []),
  parseReplay: vi.fn(() => null),
}));
vi.mock('../main/services/updater', () => ({ checkForUpdates: vi.fn(async () => null) }));

vi.mock('../main/services/cache', () => ({
  getBattleDebrief: vi.fn(() => null),
  getBattleByArenaId: vi.fn(() => null),
  getPlayerInfo: vi.fn(() => null),
  savePlayerInfo: vi.fn(),
  getLastProgressSnapshot: vi.fn(() => null),
  saveProgressSnapshot: vi.fn(),
  getWgDataCache: vi.fn(() => null),
  saveWgDataCache: vi.fn(),
  getLastScanTime: vi.fn(() => 0),
  setLastScanTime: vi.fn(),
  cleanupPartialBattles: vi.fn(() => 0),
  getPartialBattles: vi.fn(() => []),
  getBattles: vi.fn(() => []),
  getBattlesCount: vi.fn(() => 0),
  getKnownArenaIds: vi.fn(() => new Set()),
  insertBattles: vi.fn(),
  clearPlayerInfoCache: vi.fn(),
  clearWgDataCache: vi.fn(),
  getStats: vi.fn(() => ({ tanks: 0, lastSync: null })),
  getProgressSnapshots: vi.fn(() => []),
  getTodaySession: vi.fn(() => null),
  getReplayMapStats: vi.fn(() => []),
  getReplayTankStats: vi.fn(() => []),
  getSessions: vi.fn(() => []),
  getReplayTankContext: vi.fn(() => null),
  getRecentBattlesByTank: vi.fn(() => []),
  invalidateKnownArenaIds: vi.fn(),
  resolvePartialBattle: vi.fn(),
  getWeeklyReport: vi.fn(() => null),
  listWeeklyReports: vi.fn(() => []),
}));

// Import AFTER mocks
import { registerHandlers } from '../main/ipc/handlers';

registerHandlers(() => true);

async function invoke(channel: string, ...args: unknown[]) {
  const fn = handlerMap.get(channel);
  if (!fn) throw new Error(`No handler registered for: ${channel}`);
  return fn(...args);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('shell:openExternal', () => {
  beforeEach(() => {
    openExternalMock.mockClear();
  });

  it.each([
    'https://worldoftanks.eu/en/news/specials/new-year/',
    'https://worldoftanks.com/',
    'https://worldoftanks.asia/en/news/',
    'https://github.com/xTurl/Hulldown-releases/releases/tag/v1.17.1',
    'https://github.com/xTurl/Hulldown-releases/releases/download/v1.17.1/Hulldown-Setup.exe',
    'https://github.com/xTurl/Hulldown-releases/releases/download/v1.17.1/hulldown-linux-x64-1.17.1.AppImage',
    'https://wiki.wargaming.net/en/Battle_Mechanics#Spotting',
    'https://hulldown.app/privacy/',
    'https://discord.gg/jFCBdcpzgD',
  ])('opens a trusted link %s', async url => {
    await invoke('shell:openExternal', url);
    expect(openExternalMock).toHaveBeenCalledWith(url);
  });

  it.each([
    'http://worldoftanks.eu/en/news/', 'mailto:support@example.com',
    'file:///etc/passwd', 'steam://run/1', 'javascript:alert(1)', 'not-a-url',
    'https://worldoftanks.eu@demo.invalid/en/news/', 'https://worldoftanks.eu.evil.invalid/en/news/',
    'https://worldoftanks.eu/en/news/../redirect', 'https://worldoftanks.eu/en/news/?access_token=private',
    'https://github.com/xTurl/other/releases/tag/v1.17.1',
    'https://github.com/xTurl/Hulldown-releases/releases/download/v1.17.1/hulldown-linux-x64-1.17.0.zip',
    'https://github.com/xTurl/Hulldown-releases/releases/download/v1.17.1/other.exe',
    'https://discord.gg/other', 'https://www.youtube.com/redirect',
    null, 123, { url: 'https://worldoftanks.com/' },
  ])('rejects untrusted input without reflecting the URL (%#)', async url => {
    await expect(invoke('shell:openExternal', url)).rejects.toThrow(/^Disallowed external link$/);
    expect(openExternalMock).not.toHaveBeenCalled();
  });
});
