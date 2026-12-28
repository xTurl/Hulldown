import { spawn } from 'node:child_process';
import { beforeEach, expect, it, vi } from 'vitest';
import { handleSquirrelStartup } from '../main/squirrel-startup';

vi.mock('node:child_process', () => ({
  spawn: vi.fn(() => ({ once: vi.fn(), unref: vi.fn() })),
}));

const execPath = 'C:\\User Name\\hulldown\\app-1.12.2\\hulldown.exe';
beforeEach(() => vi.clearAllMocks());

it.each([
  ['--squirrel-install', 'createShortcut'],
  ['--squirrel-updated', 'createShortcut'],
  ['--squirrel-uninstall', 'removeShortcut'],
])('handles %s through the adjacent updater', (flag, action) => {
  expect(handleSquirrelStartup({ platform: 'win32', execPath, argv: [execPath, flag, '1.12.2'] })).toBe(true);
  expect(spawn).toHaveBeenCalledExactlyOnceWith(
    'C:\\User Name\\hulldown\\Update.exe', ['--' + action + '=hulldown.exe'],
    { detached: true, stdio: 'ignore' },
  );
});

it('exits the obsolete build without changing shortcuts', () => {
  expect(handleSquirrelStartup({ platform: 'win32', execPath, argv: [execPath, '--squirrel-obsolete'] })).toBe(true);
  expect(spawn).not.toHaveBeenCalled();
});

it('continues ordinary launches, including the first run after installation', () => {
  for (const args of [[], ['--squirrel-firstrun'], ['--other', '--squirrel-install']]) {
    expect(handleSquirrelStartup({ platform: 'win32', execPath, argv: [execPath, ...args] })).toBe(false);
  }
  expect(handleSquirrelStartup({ platform: 'linux', execPath, argv: [execPath, '--squirrel-install'] })).toBe(false);
  expect(spawn).not.toHaveBeenCalled();
});
