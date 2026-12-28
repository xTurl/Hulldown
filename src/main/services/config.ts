import { app } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'fs';
import path from 'path';
import type { AppConfig, RendererConfig } from '../../shared/types';
import { assertConfig } from '../ipc/validators';

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'config.json');
}

type StoredConfig = Partial<AppConfig> & { claudeApiKey?: unknown };

function readSettings(): { config: StoredConfig; damaged?: Buffer } {
  let contents: Buffer;
  try {
    contents = fs.readFileSync(getConfigPath());
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { config: {} };
    throw new Error('Cannot read the settings file. Check access to the Hulldown profile and try again.', { cause: e });
  }
  try {
    const raw: unknown = JSON.parse(contents.toString('utf-8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { config: raw as StoredConfig };
  } catch {
    // A parse error can include the original JSON and a legacy credential.
    // Keep both the bytes and the error message out of IPC and logs.
  }
  return { config: {}, damaged: contents };
}

// Legacy keys stay opaque on disk. Neither the renderer nor the services
// receiving AppConfig (including network clients) need to decrypt or use one.
export function getConfig(): AppConfig {
  return assertConfig(readSettings().config);
}

export function getRendererConfig(): RendererConfig {
  const { config, damaged } = readSettings();
  return {
    ...assertConfig(config),
    hasClaudeApiKey: typeof config.claudeApiKey === 'string' && config.claudeApiKey.length > 0,
    ...(damaged ? { recoveryRequired: true } : {}),
  };
}

// If the atomic rename fails after backup, the next attempt can reuse
// that private copy only if it still contains exactly the same bytes.
let lastBackup: string | undefined;
function backupSettings(file: string, damaged: Buffer) {
  if (lastBackup && path.dirname(lastBackup) === path.dirname(file)) {
    try {
      if (fs.readFileSync(lastBackup).equals(damaged)) return;
    } catch { /* Missing backup. Make a fresh one before recovery. */ }
  }
  const backup = file + '.' + randomUUID() + '.bak';
  fs.writeFileSync(backup, damaged, { flag: 'wx', mode: 0o600, flush: true });
  lastBackup = backup;
}

export function saveConfig(config: AppConfig, removeKey = false, recover = false): void {
  const { config: stored, damaged } = readSettings();
  const file = getConfigPath();
  const toStore: StoredConfig = assertConfig(config);
  if (damaged && !recover) throw new Error('Settings are damaged. Reopen Hulldown to restore your profile.');
  if (toStore.replaysDir && toStore.replaysDir !== stored.replaysDir) {
    try {
      if (!fs.statSync(toStore.replaysDir).isDirectory()) throw new Error();
      fs.accessSync(toStore.replaysDir, fs.constants.R_OK);
    } catch {
      throw new Error('Cannot read this folder. Check the path and permissions, then try again.');
    }
  }
  if (!removeKey && typeof stored.claudeApiKey === 'string' && stored.claudeApiKey) {
    toStore.claudeApiKey = stored.claudeApiKey;
  }
  const options = { flag: 'wx', mode: 0o600, flush: true };
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, JSON.stringify(toStore, null, 2), options);
    if (damaged) backupSettings(file, damaged);
    fs.renameSync(temporary, file);
    lastBackup = undefined;
  } catch {
    try { fs.unlinkSync(temporary); } catch { /* No temporary file to remove. */ }
    throw new Error('Could not save your settings. Check free space and write access to the Hulldown profile.');
  }
}
