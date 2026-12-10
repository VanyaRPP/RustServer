// Rust Panel for Windows: an Electron window over the same API and panel as the web version.
//
// On start it looks for a panel already answering on the port (for example one started with
// `npm start`). If there is one it just opens a window on it; otherwise it starts the API inside
// this process, with its data in "RustPanel-data" next to the exe. Closing the window keeps the
// panel in the tray; "Exit" stops the panel. The Rust server runs on in either case.
import { existsSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { app, BrowserWindow, Menu, nativeImage, shell, Tray } from 'electron';

const PORT = Number(process.env.PANEL_PORT ?? 3000);
const PANEL_URL = `http://127.0.0.1:${PORT}/`;
const START_TIMEOUT_MS = 60_000;

let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let trayHintShown = false;

/**
 * Where SteamCMD, the Rust server and the panel's settings live: "runtime" next to the exe if a
 * panel already uses it (the exe dropped into a checkout of this repository), else "RustPanel-data".
 */
function dataDir(): string {
  if (process.env.PANEL_RUNTIME_DIR) return path.resolve(process.env.PANEL_RUNTIME_DIR);
  // The portable exe unpacks itself to a temp folder; electron-builder says where the exe really is.
  const exeDir = process.env.PORTABLE_EXECUTABLE_DIR ?? path.dirname(app.getPath('exe'));
  const existing = path.join(exeDir, 'runtime');
  if (existsSync(path.join(existing, 'settings.json'))) return existing;
  return path.join(exeDir, 'RustPanel-data');
}

/** The panel's static pages: in the app's resources when packaged, the repository's build otherwise. */
function staticDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'panel')
    : path.resolve(__dirname, '..', '..', 'panel', 'out');
}

/** True when our API answers on the port (a running panel, ours or one started separately). */
function panelAnswers(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(`${PANEL_URL}api/status`, { timeout: 1500 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (body += chunk));
      res.on('end', () => {
        try {
          resolve(typeof (JSON.parse(body) as { bootId?: unknown }).bootId === 'string');
        } catch {
          resolve(false);
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

async function waitForPanel(): Promise<boolean> {
  const until = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < until) {
    if (await panelAnswers()) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

/** Starts the API in this process. It reads its paths and port from the environment. */
function startApi(): void {
  process.env.PANEL_PORT = String(PORT);
  process.env.PANEL_RUNTIME_DIR = dataDir();
  process.env.PANEL_STATIC_DIR = staticDir();
  const bundle = path.join(__dirname, 'api.cjs');
  if (!existsSync(bundle)) throw new Error(`Немає ${bundle}: спершу npm run bundle.`);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require(bundle);
}

/** A 16×16 orange square: the tray icon, drawn here so the app needs no image files. */
function trayIcon(): Electron.NativeImage {
  const size = 16;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inside = x >= 2 && x <= 13 && y >= 2 && y <= 13;
      const i = (y * size + x) * 4;
      // BGRA
      pixels[i] = inside ? 0x2b : 0;
      pixels[i + 1] = inside ? 0x62 : 0;
      pixels[i + 2] = inside ? 0xd4 : 0;
      pixels[i + 3] = inside ? 0xff : 0;
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: size, height: size });
}

function showWindow(): void {
  if (!window) {
    window = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 420,
      minHeight: 500,
      title: 'Rust Panel',
      icon: trayIcon(),
      backgroundColor: '#09090b',
      autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });

    // Links to Looty, RustMaps, uMod, Steam… open in the usual browser, not in this window.
    window.webContents.setWindowOpenHandler(({ url }) => {
      void shell.openExternal(url);
      return { action: 'deny' };
    });
    window.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith(PANEL_URL)) {
        event.preventDefault();
        void shell.openExternal(url);
      }
    });

    // Closing hides to the tray: the panel keeps watching the server and checking for updates.
    window.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      window?.hide();
      if (!trayHintShown && tray) {
        trayHintShown = true;
        tray.displayBalloon({
          title: 'Rust Panel працює у треї',
          content: 'Панель далі стежить за сервером. Щоб вийти — правий клік по іконці в треї → «Вийти».',
        });
      }
    });
    window.on('closed', () => (window = null));
    void window.loadURL(PANEL_URL);
  }
  window.show();
  window.focus();
}

function createTray(): void {
  tray = new Tray(trayIcon());
  tray.setToolTip('Rust Panel');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Відкрити панель', click: showWindow },
      { label: 'Відкрити в браузері', click: () => void shell.openExternal(PANEL_URL) },
      { label: 'Папка з даними', click: () => void shell.openPath(dataDir()) },
      { type: 'separator' },
      {
        label: 'Вийти (сервер Rust працюватиме далі)',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', showWindow);
}

if (!app.requestSingleInstanceLock()) {
  // Already running: the first instance shows its window (see 'second-instance').
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.on('window-all-closed', () => {
    // Stay in the tray.
  });

  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    createTray();
    if (!(await panelAnswers())) {
      try {
        startApi();
      } catch (err) {
        console.error(err);
      }
      await waitForPanel();
    }
    showWindow();
  });
}
