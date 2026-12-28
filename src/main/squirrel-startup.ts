import { spawn } from 'node:child_process';
import { win32 } from 'node:path';

/** Squirrel invokes the versioned executable to maintain its Windows shortcuts. */
export function handleSquirrelStartup(
  { platform, argv, execPath }: Pick<NodeJS.Process, 'platform' | 'argv' | 'execPath'> = process,
): boolean {
  if (platform !== 'win32') return false;

  const event = argv[1];
  if (event === '--squirrel-obsolete') return true;
  if (event !== '--squirrel-install' && event !== '--squirrel-updated' && event !== '--squirrel-uninstall') {
    return false;
  }

  const updater = win32.join(win32.dirname(execPath), '..', 'Update.exe');
  const action = event === '--squirrel-uninstall' ? 'removeShortcut' : 'createShortcut';
  const child = spawn(updater, [`--${action}=${win32.basename(execPath)}`], { detached: true, stdio: 'ignore' });
  child.once('error', () => console.error('Could not launch the Squirrel shortcut updater.'));
  child.unref();
  return true;
}
