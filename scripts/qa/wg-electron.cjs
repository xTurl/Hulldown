// Build-time alias in the standalone QA bundle only. Keep real Electron DPAPI and app paths.
const { app, safeStorage } = require('node:module').createRequire(__filename)('electron');
module.exports = { app, safeStorage, shell: { openExternal: url => globalThis.simulateWgBrowser(url) } };
