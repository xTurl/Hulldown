import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, expect, vi } from 'vitest';
import { diagnostics } from '../main/services/diagnostics';

const root = mkdtempSync(join(tmpdir(), 'hd-window-'));
const app = Object.assign(new EventEmitter(), {
  requestSingleInstanceLock: () => true,
  getPath: () => root,
  getVersion: () => '1.2.3',
  isPackaged: false,
});
const power = new EventEmitter();
const web = Object.assign(new EventEmitter(), { setWindowOpenHandler: vi.fn() });
const window = Object.assign(new EventEmitter(), { webContents: web, loadURL: vi.fn() });

vi.mock('../main/setup-packaged-modules', () => ({}));
vi.mock('../main/squirrel-startup', () => ({ handleSquirrelStartup: () => false }));
vi.mock('../main/ipc/handlers', () => ({ registerHandlers: vi.fn() }));
vi.mock('../main/services/db', () => ({ closeDb: vi.fn() }));
vi.mock('electron', () => ({
  app,
  powerMonitor: power,
  BrowserWindow: function () {
    return window;
  },
  Menu: { setApplicationMenu: vi.fn() },
  screen: {
    getCursorScreenPoint: vi.fn(),
    getDisplayNearestPoint: () => ({ workAreaSize: { width: 960, height: 540 } }),
  },
}));

it('distinguishes suspend, resume, renderer hangs, recovery, preload failure and a missing Vue handshake', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('MAIN_WINDOW_VITE_DEV_SERVER_URL', '');
  vi.stubGlobal('MAIN_WINDOW_VITE_NAME', 'test');
  const emitter: EventEmitter = process;
  const events = ['uncaughtExceptionMonitor', 'unhandledRejection'] as const;
  const previous = new Set(events.flatMap((name) => emitter.listeners(name)));
  try {
    await import('../main/index');
    await Promise.all(app.listeners('ready').map((fn) => fn()));
    const entry = window.loadURL.mock.calls[0][0];
    const preventDefault = vi.fn();
    web.emit('will-navigate', { url: entry + '#/settings', preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    web.emit('will-navigate', { url: 'file:///other/index.html', preventDefault });
    web.emit('will-redirect', { url: 'https://other.invalid/', preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(2);
    expect(web.setWindowOpenHandler.mock.calls[0][0]()).toEqual({ action: 'deny' });
    power.emit('suspend');
    power.emit('resume');
    window.emit('unresponsive');
    window.emit('responsive');
    web.emit('preload-error', {}, 'C:\\private', new Error('test-secret'));
    web.emit('did-fail-load');
    vi.advanceTimersByTime(12000);
    web.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 139 });
    const report = diagnostics()!.report();
    expect(report).toMatch(/suspend ok[\s\S]*resume ok[\s\S]*window-response timeout[\s\S]*window-response ok/);
    for (const code of ['preload error', 'window-load error', 'vue-not-ready timeout', 'renderer-gone error']) {
      expect(report).toContain(code);
    }
    expect(report).not.toMatch(/private|test-secret/);
  } finally {
    for (const name of events)
      for (const fn of emitter.listeners(name)) {
        if (!previous.has(fn)) emitter.removeListener(name, fn as (...args: unknown[]) => void);
      }
    await diagnostics()?.flush();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  }
});
