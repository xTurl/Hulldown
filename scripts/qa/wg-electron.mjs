// Build-time alias in the standalone QA bundle only. Keep real Electron DPAPI and app paths.
import { createRequire } from 'node:module';
export const { app, safeStorage } = createRequire(__filename)('electron');
export const shell = { openExternal: url => globalThis.simulateWgBrowser(url) };
