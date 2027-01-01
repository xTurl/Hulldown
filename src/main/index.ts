import './setup-packaged-modules';
import { app, BrowserWindow, Menu, screen, powerMonitor } from 'electron';
import path from 'path';
import { pathToFileURL } from 'node:url';
import { sameDocument, trustedRenderer } from './ipc/trusted-renderer';
import { handleSquirrelStartup } from './squirrel-startup';
import { startDiagnostics, diag } from './services/diagnostics';
import { reason } from './services/diagnostic-policy';

const squirrel = handleSquirrelStartup();
const primary = squirrel || app.requestSingleInstanceLock();
if (!primary) app.quit();
const mode = !app.isPackaged ? 'dev' : process.platform === 'win32'
  ? (/^app-/i.test(path.basename(path.dirname(process.execPath))) ? 'Squirrel' : 'portable')
  : process.execPath.includes('/hulldown-desktop/') ? 'installed' : 'package';
const journal = primary ? startDiagnostics(app.getPath('userData'), app.getVersion(), mode) : undefined;
if (squirrel) {
  diag('startup','squirrel','ok');
  journal?.checkpoint('installer');
  app.quit();
}

process.on('uncaughtExceptionMonitor', () => {
  diag('startup','uncaught','error');
  journal?.checkpoint('fatal');
});
process.on('unhandledRejection', error => {
  diag('startup','rejection','error');
  // Preserve fatal Node behaviour, including the original cause and stack.
  throw error;
});

app.on('second-instance', () => {
  diag('startup','second-instance','skip');
  const window = BrowserWindow.getAllWindows()[0];
  if (window?.isMinimized()) window.restore();
  window?.focus();
});

let appWeb: Electron.WebContents | undefined;
const dev = !app.isPackaged && MAIN_WINDOW_VITE_DEV_SERVER_URL;
const entry = dev ? new URL(dev).href :
  pathToFileURL(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)).href;

const createWindow = () => {
  const { width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize;
  const mainWindow = new BrowserWindow({
    title: `Hulldown ${app.getVersion()}`,
    width: Math.min(width, 1600),
    height: Math.min(height, 960),
    minWidth: Math.min(width, 960),
    minHeight: Math.min(height, 540),
    backgroundColor: '#0c1419',
    icon: app.isPackaged
      ? path.join(process.resourcesPath, process.platform === 'win32' ? 'icon.ico' : 'icon.png')
      : path.join(__dirname, process.platform === 'win32' ? '../../assets/icon.ico' : '../../assets/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      sandbox: true,
    },
  });

  // Keep the versioned window title when the renderer loads or reloads.
  mainWindow.on('page-title-updated', event => event.preventDefault());
  journal?.checkpoint('window');
  diag('startup','window-created');
  const web = mainWindow.webContents;
  appWeb = web;
  web.on('preload-error', () => diag('startup','preload','error'));
  web.on('did-fail-load', () => diag('startup','window-load','error'));
  web.on('did-finish-load', () => diag('startup','window-load'));
  web.on('render-process-gone', (_, details) => diag('startup','renderer-gone',
    details.reason === 'clean-exit' ? 'ok' : 'error', {code: Math.abs(details.exitCode)}));
  mainWindow.on('unresponsive', () => diag('startup','window-response','timeout'));
  mainWindow.on('responsive', () => diag('startup','window-response'));
  const readyTimer = setTimeout(() => {
    if (!journal?.hasVue()) diag('startup','vue-not-ready','timeout');
  }, 12000);
  mainWindow.once('closed', () => {
    clearTimeout(readyTimer);
    if (appWeb === web) appWeb = undefined;
    cancelWg?.();
  });
  web.setWindowOpenHandler(() => ({ action: 'deny' }));
  const restrict = (event: Electron.Event<{ url: string }>) => {
    if (!sameDocument(event.url, entry)) event.preventDefault();
  };
  web.on('will-navigate', restrict);
  web.on('will-redirect', restrict);
  web.on('did-start-navigation', (event) => {
    if (event.isMainFrame && !event.isSameDocument) cancelWg?.();
  });
  void mainWindow.loadURL(entry);
  if (dev) web.openDevTools();
};

let cancelWg: (() => void) | undefined;
let closeWg: (() => Promise<void>) | undefined;
let closeDatabase: (() => void) | undefined;
app.on('ready', async () => {
  if (!primary || squirrel) return;
  journal?.checkpoint('ready');
  Menu.setApplicationMenu(null);
  powerMonitor.on('suspend', () => { diag('startup','suspend'); void journal?.flush(); });
  powerMonitor.on('resume', () => diag('startup','resume'));
  try {
    // Defer all native database imports until crash breadcrumbs are available.
    const { registerHandlers } = await import('./ipc/handlers');
    closeDatabase = (await import('./services/db')).closeDb;
    const wg = await import('./services/wg-account');
    cancelWg = wg.cancelWgRequest;
    closeWg = wg.closeWgSession;
    powerMonitor.on('resume', wg.checkWgExpiry);
    registerHandlers(event => trustedRenderer(event, appWeb, entry), progress => {
      if (appWeb && !appWeb.isDestroyed() && sameDocument(appWeb.getURL(), entry)) {
        appWeb.send('update:progress', progress);
      }
    });
  } catch (error) {
    diag('startup','modules-'+reason(error).toLowerCase().replaceAll('_','-'),'error');
    journal?.checkpoint('fatal');
    await journal?.flush();
    throw error;
  }
  createWindow();
});

let closed = false;
app.on('before-quit', (event) => {
  if (closed || !journal || squirrel) return;
  event.preventDefault();
  closed = true;
  closeDatabase?.();
  diag('startup','quit');
  void Promise.race([Promise.all([journal.flush(), closeWg?.()]), new Promise(resolve => setTimeout(resolve, 1000))]).finally(() => {
    journal.checkpoint('closed');
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (closeDatabase && BrowserWindow.getAllWindows().length === 0) createWindow();
});
