import { app, safeStorage } from 'electron';
import { lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { sessionSchema, type WgSession } from './wg-login';

function file() { return join(app.getPath('userData'), 'wg-session.bin'); }
async function secure() {
  return await safeStorage.isAsyncEncryptionAvailable() && (process.platform !== 'linux' ||
    ['kwallet', 'kwallet5', 'kwallet6', 'gnome_libsecret'].includes(safeStorage.getSelectedStorageBackend()));
}

export function savedSession() {
  const stat = lstatSync(file(), { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384 || !stat.size ||
      (process.platform !== 'win32' && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.()))) {
    throw new Error('Invalid WG session file');
  }
  return true;
}

export async function restore(signal: AbortSignal) {
  if (!savedSession()) return;
  if (!await secure()) throw new Error('Locked');
  if (signal.aborted || !savedSession()) return;
  const { result } = await safeStorage.decryptStringAsync(readFileSync(file()));
  return sessionSchema.parse(JSON.parse(result));
}

// A failed deletion must not be reported as a successful sign-out.
export function forget() {
  try { unlinkSync(file()); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'ENOENT'; }
}

export async function persist(session: WgSession, signal: AbortSignal) {
  if (!await secure() || signal.aborted) return false;
  const bytes = await safeStorage.encryptStringAsync(JSON.stringify(session));
  if (signal.aborted || !bytes.length || session.expires <= Date.now()) return false;
  const tmp = file() + '.' + randomUUID();
  try {
    writeFileSync(tmp, bytes, { mode: 0o600, flag: 'wx', flush: true });
    renameSync(tmp, file());
  } catch (error) {
    try { unlinkSync(tmp); } catch { /* No plaintext is written. */ }
    throw error;
  }
  return true;
}
