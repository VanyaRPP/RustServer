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
import { TRAY_ICON, WINDOW_ICON } from './icons.generated';

const PORT = Number(process.env.PANEL_PORT ?? 3000);
const PANEL_URL = `http://127.0.0.1:${PORT}/`;
const START_TIMEOUT_MS = 60_000;

// The tray is outside the panel, so it follows the Windows language (the panel has its own switch).
const TEXTS = {
  en: {
    open: 'Open panel',
    browser: 'Open in browser',
    data: 'Data folder',
    exit: 'Exit (the Rust server keeps running)',
    hintTitle: 'Rust Panel is still running',
    hint: 'It keeps watching the server from the tray. To exit, right-click the tray icon and choose Exit.',
  },
  uk: {
    open: 'Відкрити панель',
    browser: 'Відкрити в браузері',
    data: 'Папка з даними',
    exit: 'Вийти (сервер Rust працюватиме далі)',
    hintTitle: 'Rust Panel працює у треї',
    hint: 'Панель далі стежить за сервером. Щоб вийти — правий клік по іконці в треї → «Вийти».',
  },
  ru: {
    open: 'Открыть панель',
    browser: 'Открыть в браузере',
    data: 'Папка с данными',
    exit: 'Выйти (сервер Rust продолжит работать)',
    hintTitle: 'Rust Panel работает в трее',
    hint: 'Панель продолжает следить за сервером. Чтобы выйти — правый клик по иконке в трее → «Выйти».',
  },
};

function texts(): (typeof TEXTS)['en'] {
  const locale = app.getLocale().toLowerCase();
  if (locale.startsWith('uk')) return TEXTS.uk;
  if (locale.startsWith('ru')) return TEXTS.ru;
  return TEXTS.en;
}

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
  if (!existsSync(bundle)) throw new Error(`No ${bundle}: run "npm run bundle" first.`);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require(bundle);
}

function showWindow(): void {
  if (!window) {
    window = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 420,
      minHeight: 500,
      title: 'Rust Panel',
      icon: nativeImage.createFromDataURL(WINDOW_ICON),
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
        tray.displayBalloon({ title: texts().hintTitle, content: texts().hint });
      }
    });
    window.on('closed', () => (window = null));
    void window.loadURL(PANEL_URL);
  }
  window.show();
  window.focus();
}

function createTray(): void {
  const t = texts();
  tray = new Tray(nativeImage.createFromDataURL(TRAY_ICON));
  tray.setToolTip('Rust Panel');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t.open, click: showWindow },
      { label: t.browser, click: () => void shell.openExternal(PANEL_URL) },
      { label: t.data, click: () => void shell.openPath(dataDir()) },
      { type: 'separator' },
      {
        label: t.exit,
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
