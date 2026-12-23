import './setup-packaged-modules';
import { app, BrowserWindow, Menu, screen } from 'electron';
import path from 'path';
import started from 'electron-squirrel-startup';
import { registerHandlers } from './ipc/handlers';
import { closeDb } from './services/db';

if (started) app.quit();

const createWindow = () => {
  const { width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize;
  const mainWindow = new BrowserWindow({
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

  // Never open new windows from the renderer — external links go through the
  // validated shell:openExternal IPC channel instead.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Block in-place navigation away from the app (the SPA uses hash routing,
  // which does not trigger will-navigate).
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devServerUrl = MAIN_WINDOW_VITE_DEV_SERVER_URL;
    const isDevReload = !!devServerUrl && url.startsWith(devServerUrl);
    const isLocalFile = url.startsWith('file://');
    if (!isDevReload && !isLocalFile) event.preventDefault();
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL && !app.isPackaged) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }
};

app.on('ready', () => {
  Menu.setApplicationMenu(null);
  registerHandlers();
  createWindow();
});

app.on('before-quit', () => {
  closeDb();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
