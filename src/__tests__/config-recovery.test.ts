import fs from 'fs';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getRendererConfig, saveConfig } from '../main/services/config';

let folder: string;
vi.mock('electron', () => ({ app: { getPath: () => folder } }));

beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'hulldown-profile-')); });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function settings() {
  return { username: 'Demo', accountId: 123, region: 'EU', replaysDir: folder, autoRefresh: true };
}

describe('Settings recovery', () => {
  it.each(['{"claudeApiKey":"private","x":', '[]', 'null', ''])('backs up invalid settings only after confirmation', raw => {
    const file = join(folder, 'config.json');
    const history = join(folder, 'cache.db');
    writeFileSync(file, raw);
    writeFileSync(history, 'untouched');
    expect(getRendererConfig()).toMatchObject({ recoveryRequired: true, hasClaudeApiKey: false });
    expect(JSON.stringify(getRendererConfig())).not.toContain('private');
    expect(() => saveConfig(settings())).toThrow('damaged');
    expect(readFileSync(file, 'utf8')).toBe(raw);
    saveConfig(settings(), false, true);
    expect(getRendererConfig()).toEqual({ ...settings(), hasClaudeApiKey: false });
    expect(readFileSync(history, 'utf8')).toBe('untouched');
    const backups = readdirSync(folder).filter(name => name.endsWith('.bak'));
    expect(backups).toHaveLength(1);
    expect(readFileSync(join(folder, backups[0]), 'utf8')).toBe(raw);
    if (process.platform !== 'win32') {
      expect(statSync(join(folder, backups[0])).mode & 0o777).toBe(0o600);
      expect(statSync(file).mode & 0o777).toBe(0o600);
    }
    expect(readdirSync(folder).some(name => name.endsWith('.tmp'))).toBe(false);
  });

  it('preserves the original and reuses a verified backup after an interrupted rename', () => {
    const file = join(folder, 'config.json');
    writeFileSync(file, '{"broken":');
    const rename = vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw new Error('in use'); });
    try {
      expect(() => saveConfig(settings(), false, true)).toThrow('Could not save');
      expect(readFileSync(file, 'utf8')).toBe('{"broken":');
      saveConfig(settings(), false, true);
      expect(readdirSync(folder).filter(name => name.endsWith('.bak'))).toHaveLength(1);
      expect(getRendererConfig().username).toBe('Demo');
    } finally { rename.mockRestore(); }
  });

  it('keeps the previous folder and credential if the new path does not exist', () => {
    const file = join(folder, 'config.json');
    const original = JSON.stringify({ ...settings(), claudeApiKey: 'opaque' });
    writeFileSync(file, original);
    expect(() => saveConfig({ ...settings(), replaysDir: join(folder, 'missing') })).toThrow('Cannot read this folder');
    expect(readFileSync(file, 'utf8')).toBe(original);
    saveConfig({ ...settings(), autoRefresh: false });
    expect(getRendererConfig()).toMatchObject({ hasClaudeApiKey: true, autoRefresh: false });
  });
});
