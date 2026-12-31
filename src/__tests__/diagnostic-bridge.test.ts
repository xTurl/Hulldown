import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { startDiagnostics } from '../main/services/diagnostics';
import { registerHandlers } from '../main/ipc/handlers';
import { policy } from '../main/services/diagnostic-policy';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
const showSaveDialog = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({
  ipcMain: { handle: handlers.set.bind(handlers) },
  dialog: { showSaveDialog },
  app: { isPackaged: false },
}));

it('routes every channel through the registry and handles native cancellation and save without recursion', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hd-export-'));
  const log = startDiagnostics(dir, '1.2.3', 'test');
  try {
    registerHandlers(() => true);
    expect([...handlers.keys()].sort()).toEqual(Object.keys(policy).sort());
    const control = handlers.get('diagnostics:control')!;
    const event = handlers.get('diagnostics:event')!;
    await expect(control(null, { action: 'export', filePath: join(dir, 'unexpected.txt') })).rejects.toThrow();
    expect(showSaveDialog).not.toHaveBeenCalled();
    const file = join(dir, 'Żółć.txt');
    showSaveDialog.mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ filePath: file });
    await expect(control(null, { action: 'export' })).resolves.toMatchObject({ export: 'cancel' });
    expect(
      await event(null, 'problem', 'warn', {
        route: '/',
        language: 'pl',
        theme: 'dark',
        width: 960,
        height: 540,
        scale: 125,
      }),
    ).toBe(true);
    expect(await event(null, 'problem', 'warn', { token: 'private_token' })).toBe(false);
    await expect(control(null, { action: 'export' })).resolves.toMatchObject({ export: 'saved' });
    const report = readFileSync(file, 'utf8');
    expect(report).toContain('>>> PROBLEM');
    expect(report).toContain('scale=125');
    expect(report).not.toMatch(/diagnostics:|private_token/);
    expect(showSaveDialog.mock.calls[0][0].defaultPath).toMatch(/^Hulldown-diagnostyka-\d{4}-\d\d-\d\d-\d{4}\.txt$/);
    showSaveDialog.mockImplementationOnce(async () => {
      await log.reset(true);
      return { filePath: file };
    });
    expect(await control(null, { action: 'export' })).toMatchObject({ export: 'cancel' });
    expect(readFileSync(file, 'utf8')).toBe(report);
  } finally {
    await log.flush();
    rmSync(dir, { recursive: true, force: true });
  }
});
