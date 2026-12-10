// Rust Panel for Windows: an Electron window over the same API and panel as the web version.
//
// On start it looks for a panel already answering on the port (for example one started with
// `npm start`). If there is one it just opens a window on it; otherwise it starts the API inside
// this process. The data lives in "RustPanel-data" next to the exe, or in a folder the user chose
// (Settings → Data folder), remembered in RustPanel.json next to the exe. Closing the window keeps
// the panel in the tray; "Exit" stops the panel. The Rust server runs on in either case.
//
// Updates: the API checks GitHub for a new release, downloads the exe next to this one and checks
// it; then installUpdate() below has it put in place once this run ends, and started. The Rust
// server runs on meanwhile.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm, rmdir } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray, type IpcMainInvokeEvent } from 'electron';
import type { DataFolderError, DataFolderResult, DesktopDataFolder, DesktopHost } from '@rust-panel/shared';
import {
  checkWritable,
  folderSize,
  hasPanelData,
  isEmptyDir,
  isInside,
  moveFolder,
  readSettings,
  samePath,
  saveSettings,
} from './data-folder';
import { TRAY_ICON, WINDOW_ICON } from './icons.generated';

const PORT = Number(process.env.PANEL_PORT ?? 3000);
const PANEL_URL = `http://127.0.0.1:${PORT}/`;
const START_TIMEOUT_MS = 60_000;
/** The exe the user started; the portable exe runs from a copy it unpacks. None in development. */
const PORTABLE_EXE = process.env.PORTABLE_EXECUTABLE_FILE ?? null;

/** The variables as this run got them: startApi() sets them for the API, a restart must not inherit that. */
const ORIGINAL_ENV = {
  PANEL_PORT: process.env.PANEL_PORT,
  PANEL_RUNTIME_DIR: process.env.PANEL_RUNTIME_DIR,
  PANEL_STATIC_DIR: process.env.PANEL_STATIC_DIR,
};

// The tray follows the Windows language; dialogs follow the panel's language when the panel opens them.
const TEXTS = {
  en: {
    open: 'Open panel',
    browser: 'Open in browser',
    data: 'Open the data folder',
    changeData: 'Change the data folder…',
    exit: 'Exit (the Rust server keeps running)',
    hintTitle: 'Rust Panel is still running',
    hint: 'It keeps watching the server from the tray. To exit, right-click the tray icon and choose Exit.',
    chooseTitle: 'Folder for the Rust server and its data',
    chooseButton: 'Use this folder',
    cancel: 'Cancel',
    existingTitle: 'This folder already has a Rust Panel server.',
    existingDetail: 'Use it? The panel restarts with {to}. The current folder stays as it is.',
    useExisting: 'Use it',
    moveTitle: 'Move the server and its data to the new folder?',
    moveDetail:
      'From: {from}\nTo: {to}\n\nMoving keeps the server, the world, plugins and settings ({size}). Between two drives it takes a few minutes. Starting empty leaves the current folder as it is; you can come back to it later.',
    move: 'Move',
    startEmpty: 'Start empty there',
    leftoversTitle: 'The data is moved, but the old folder could not be removed completely.',
    leftoversDetail: 'Delete what is left by hand: {from}',
    driveMissingTitle: 'The data folder is not available.',
    driveMissingDetail: '{to}\n\nIs the drive connected? You can use the default folder next to the program instead.',
    useDefault: 'Use the default folder',
    quit: 'Exit',
  },
  uk: {
    open: 'Відкрити панель',
    browser: 'Відкрити в браузері',
    data: 'Відкрити папку з даними',
    changeData: 'Змінити папку з даними…',
    exit: 'Вийти (сервер Rust працюватиме далі)',
    hintTitle: 'Rust Panel працює у треї',
    hint: 'Панель далі стежить за сервером. Щоб вийти — правий клік по іконці в треї → «Вийти».',
    chooseTitle: 'Папка для сервера Rust і його даних',
    chooseButton: 'Вибрати цю папку',
    cancel: 'Скасувати',
    existingTitle: 'У цій папці вже є сервер Rust Panel.',
    existingDetail: 'Використати його? Панель перезапуститься з {to}. Поточна папка лишиться як є.',
    useExisting: 'Використати',
    moveTitle: 'Перенести сервер і його дані в нову папку?',
    moveDetail:
      'Звідки: {from}\nКуди: {to}\n\nПеренесення зберігає сервер, світ, плагіни й налаштування ({size}). Між різними дисками це займе кілька хвилин. «Почати там з нуля» лишить поточну папку як є — до неї можна повернутися пізніше.',
    move: 'Перенести',
    startEmpty: 'Почати там з нуля',
    leftoversTitle: 'Дані перенесено, але стару папку не вдалося видалити повністю.',
    leftoversDetail: 'Видали залишки вручну: {from}',
    driveMissingTitle: 'Папка з даними недоступна.',
    driveMissingDetail: '{to}\n\nДиск підключено? Можна натомість використати типову папку поруч із програмою.',
    useDefault: 'Типова папка',
    quit: 'Вийти',
  },
  ru: {
    open: 'Открыть панель',
    browser: 'Открыть в браузере',
    data: 'Открыть папку с данными',
    changeData: 'Изменить папку с данными…',
    exit: 'Выйти (сервер Rust продолжит работать)',
    hintTitle: 'Rust Panel работает в трее',
    hint: 'Панель продолжает следить за сервером. Чтобы выйти — правый клик по иконке в трее → «Выйти».',
    chooseTitle: 'Папка для сервера Rust и его данных',
    chooseButton: 'Выбрать эту папку',
    cancel: 'Отмена',
    existingTitle: 'В этой папке уже есть сервер Rust Panel.',
    existingDetail: 'Использовать его? Панель перезапустится с {to}. Текущая папка останется как есть.',
    useExisting: 'Использовать',
    moveTitle: 'Перенести сервер и его данные в новую папку?',
    moveDetail:
      'Откуда: {from}\nКуда: {to}\n\nПеренос сохраняет сервер, мир, плагины и настройки ({size}). Между разными дисками это займёт несколько минут. «Начать там с нуля» оставит текущую папку как есть — к ней можно вернуться позже.',
    move: 'Перенести',
    startEmpty: 'Начать там с нуля',
    leftoversTitle: 'Данные перенесены, но старую папку не удалось удалить полностью.',
    leftoversDetail: 'Удали остатки вручную: {from}',
    driveMissingTitle: 'Папка с данными недоступна.',
    driveMissingDetail: '{to}\n\nДиск подключён? Можно вместо неё использовать папку по умолчанию рядом с программой.',
    useDefault: 'Папка по умолчанию',
    quit: 'Выйти',
  },
};

type Texts = (typeof TEXTS)['en'];

function texts(lang?: string): Texts {
  const code = (lang ?? app.getLocale()).toLowerCase();
  if (code.startsWith('uk')) return TEXTS.uk;
  if (code.startsWith('ru')) return TEXTS.ru;
  return TEXTS.en;
}

const fill = (text: string, params: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (whole, key: string) => params[key] ?? whole);

const gigabytes = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(bytes >= 10 * 1024 ** 3 ? 0 : 1)} GB`;

let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let trayHintShown = false;
/** This process runs the API (it did not find a panel already answering on the port). */
let ownsApi = false;

/** Where the exe is: the portable exe unpacks itself to a temp folder and says where it really is. */
function exeDir(): string {
  if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
  // `npm run desktop` runs Electron from node_modules: use the repository, as `npm start` does.
  return app.isPackaged ? path.dirname(app.getPath('exe')) : path.resolve(__dirname, '..', '..', '..');
}

/** The data folder when the user has not chosen one: "runtime" if a panel already uses it, else "RustPanel-data". */
function defaultDataDir(): string {
  const existing = path.join(exeDir(), 'runtime');
  return hasPanelData(existing) ? existing : path.join(exeDir(), 'RustPanel-data');
}

/** Where SteamCMD, the Rust server and the panel's settings live. */
function dataDir(): string {
  if (ORIGINAL_ENV.PANEL_RUNTIME_DIR) return path.resolve(ORIGINAL_ENV.PANEL_RUNTIME_DIR);
  return readSettings(exeDir()).dataDir ?? defaultDataDir();
}

/** The panel's static pages: in the app's resources when packaged, the repository's build otherwise. */
function staticDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'panel')
    : path.resolve(__dirname, '..', '..', 'panel', 'out');
}

function getJson<T>(endpoint: string): Promise<T | null> {
  return new Promise((resolve) => {
    const req = http.get(`${PANEL_URL}${endpoint}`, { timeout: 3000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (body += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(body) as T);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

/** True when our API answers on the port (a running panel, ours or one started separately). */
async function panelAnswers(): Promise<boolean> {
  const status = await getJson<{ bootId?: unknown }>('api/status');
  return typeof status?.bootId === 'string';
}

async function waitForPanel(): Promise<boolean> {
  const until = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < until) {
    if (await panelAnswers()) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

/** The server or SteamCMD is using the data folder: it must not move now. */
async function serverBusy(): Promise<boolean> {
  const status = await getJson<{ server?: { state?: string }; task?: unknown }>('api/status');
  const updates = await getJson<{ checking?: boolean; applying?: boolean; panel?: { stage?: string } }>('api/updates');
  const state = status?.server?.state;
  return (
    !status ||
    Boolean(status.task) ||
    (state !== 'stopped' && state !== 'not_installed') ||
    Boolean(updates?.checking || updates?.applying) ||
    (updates?.panel?.stage ?? 'idle') !== 'idle'
  );
}

/** Lets the API save what it keeps in memory (the monitoring readings) before this process ends. */
async function closeApi(): Promise<void> {
  const api = (globalThis as { rustPanelApi?: { close(): Promise<void> } }).rustPanelApi;
  if (!api) return;
  await Promise.race([api.close().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 10_000))]);
}

/**
 * Puts the new exe, downloaded and checked by the API, in place of this one and starts it. The
 * portable exe that unpacked and started this app (our parent process) keeps its file locked until
 * this app has ended and it has cleaned up, so a hidden PowerShell waits for it, moves the new exe
 * in and starts it. If the move keeps failing it starts the old exe again: the panel comes back
 * either way, and tries the update again later.
 *
 * Two steps, because Windows PowerShell started detached (no console) runs nothing, and a child
 * started attached is ended together with this app: the attached one only starts the real helper,
 * hidden and on its own, and ends.
 */
async function installUpdate(downloaded: string): Promise<void> {
  if (!PORTABLE_EXE) throw new Error('not running as RustPanel.exe');
  const folder = path.dirname(PORTABLE_EXE);
  const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
  const encode = (script: string) => Buffer.from(script, 'utf16le').toString('base64');
  const helper = [
    `Wait-Process -Id ${process.ppid} -Timeout 120 -ErrorAction SilentlyContinue`,
    `for ($i = 0; $i -lt 60; $i++) {`,
    `  try { Move-Item -LiteralPath ${quote(downloaded)} -Destination ${quote(PORTABLE_EXE)} -Force -ErrorAction Stop; break }`,
    `  catch { Start-Sleep -Milliseconds 500 }`,
    `}`,
    `Start-Process -FilePath ${quote(PORTABLE_EXE)} -WorkingDirectory ${quote(folder)}`,
  ].join('\n');
  const starter =
    `Start-Process -FilePath powershell.exe -WindowStyle Hidden -WorkingDirectory ${quote(folder)} ` +
    `-ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${encode(helper)}'`;

  // The new run gets the environment this one started with, as on any restart.
  restoreEnv();
  await new Promise<void>((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encode(starter)], {
      // Not in the folder the portable exe unpacked to: it is deleted when this run ends.
      cwd: folder,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`PowerShell ended with code ${code}`))));
  });
  quitting = true;
  setTimeout(() => void closeApi().finally(() => app.exit(0)), 100);
}

/** A download an update left behind (the panel was closed meanwhile, or the move failed). */
function removeUpdateLeftovers(): void {
  if (PORTABLE_EXE) void rm(`${PORTABLE_EXE}.download`, { force: true }).catch(() => {});
}

/** Starts the API in this process. It reads its paths and port from the environment. */
function startApi(): void {
  process.env.PANEL_PORT = String(PORT);
  process.env.PANEL_RUNTIME_DIR = dataDir();
  process.env.PANEL_STATIC_DIR = staticDir();
  const bundle = path.join(__dirname, 'api.cjs');
  if (!existsSync(bundle)) throw new Error(`No ${bundle}: run "npm run bundle" first.`);
  ownsApi = true;
  if (PORTABLE_EXE) {
    const host: DesktopHost = { exePath: PORTABLE_EXE, installUpdate };
    (globalThis as { rustPanelDesktopHost?: DesktopHost }).rustPanelDesktopHost = host;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require(bundle);
}

/** Starts this app again, e.g. with another data folder (the API reads its folder once, at start). */
function restoreEnv(): void {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function restart(): void {
  restoreEnv();
  // Restart the portable exe itself: the folder it unpacked to is removed when this run ends.
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  app.relaunch(portable ? { execPath: portable, args: [] } : undefined);
  quitting = true;
  app.exit(0);
}

/** A chosen folder on a drive that is not there (an unplugged disk): offer the default instead. */
async function checkChosenFolder(): Promise<boolean> {
  const chosen = ORIGINAL_ENV.PANEL_RUNTIME_DIR ? undefined : readSettings(exeDir()).dataDir;
  if (!chosen || existsSync(path.parse(chosen).root)) return true;
  const t = texts();
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'Rust Panel',
    message: t.driveMissingTitle,
    detail: fill(t.driveMissingDetail, { to: chosen }),
    buttons: [t.useDefault, t.quit],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (response !== 0) return false;
  await saveSettings(exeDir(), {});
  return true;
}

let changing = false;

/** Lets the user pick another data folder, moves the data there if they want, and restarts. */
async function changeDataFolder(lang?: string): Promise<DataFolderResult> {
  const fail = (error: DataFolderError, detail?: string): DataFolderResult => ({ status: 'error', error, detail });
  if (ORIGINAL_ENV.PANEL_RUNTIME_DIR) return fail('env');
  if (!ownsApi) return fail('external');
  if (changing) return { status: 'cancelled' };
  changing = true;
  const t = texts(lang);
  const parent = window ?? undefined;
  let created: string | null = null;
  try {
    if (await serverBusy()) return fail('server_busy');
    const current = dataDir();
    const options: Electron.OpenDialogOptions = {
      title: t.chooseTitle,
      buttonLabel: t.chooseButton,
      defaultPath: path.dirname(current),
      properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    };
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    if (picked.canceled || !picked.filePaths[0]) return { status: 'cancelled' };

    // A folder with other things in it gets the data in a folder of its own.
    let target = path.resolve(picked.filePaths[0]);
    if (!hasPanelData(target) && !(await isEmptyDir(target))) target = path.join(target, 'RustPanel-data');
    if (samePath(target, current)) return fail('same');
    if (isInside(target, current) || isInside(current, target)) return fail('nested');
    if (!existsSync(target)) created = target;
    if (!(await checkWritable(target))) return fail('not_writable');

    const ask = async (box: Electron.MessageBoxOptions) =>
      (parent ? await dialog.showMessageBox(parent, box) : await dialog.showMessageBox(box)).response;
    let move = false;
    if (hasPanelData(target)) {
      const answer = await ask({
        type: 'question',
        title: 'Rust Panel',
        message: t.existingTitle,
        detail: fill(t.existingDetail, { to: target }),
        buttons: [t.useExisting, t.cancel],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      if (answer !== 0) return { status: 'cancelled' };
    } else if (hasPanelData(current)) {
      const answer = await ask({
        type: 'question',
        title: 'Rust Panel',
        message: t.moveTitle,
        detail: fill(t.moveDetail, { from: current, to: target, size: gigabytes(await folderSize(current)) }),
        buttons: [t.move, t.startEmpty, t.cancel],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      });
      if (answer === 2) return { status: 'cancelled' };
      move = answer === 0;
    }

    let leftovers = false;
    if (move) {
      try {
        ({ leftovers } = await moveFolder(current, target, (done, total) => {
          window?.setProgressBar(total ? done / total : 2);
          window?.webContents.send('data-folder:progress', { done, total });
        }));
        created = null;
      } catch (err) {
        return fail('move_failed', (err as Error).message);
      }
    }

    try {
      await saveSettings(exeDir(), { dataDir: target });
      created = null;
    } catch (err) {
      return fail('save_failed', (err as Error).message);
    }
    if (leftovers) {
      await ask({
        type: 'warning',
        title: 'Rust Panel',
        message: t.leftoversTitle,
        detail: fill(t.leftoversDetail, { from: current }),
        buttons: ['OK'],
        noLink: true,
      });
    }
    setTimeout(restart, 300);
    return { status: 'restarting' };
  } finally {
    changing = false;
    window?.setProgressBar(-1);
    // A folder made only for this, then not used.
    if (created && (await isEmptyDir(created))) await rmdir(created).catch(() => {});
  }
}

/** The folder of the panel this window shows: a panel started separately has its own. */
async function openDataFolder(): Promise<void> {
  const settings = ownsApi ? null : await getJson<{ dataFolder?: { path?: string } }>('api/settings');
  await shell.openPath(settings?.dataFolder?.path ?? dataDir());
}

/** Only the panel's own pages may use the bridge (preload.ts). */
function fromPanel(event: IpcMainInvokeEvent): boolean {
  return event.senderFrame?.url.startsWith(PANEL_URL) ?? false;
}

ipcMain.handle('data-folder:get', (event): DesktopDataFolder => {
  if (!fromPanel(event)) throw new Error('Not allowed');
  return {
    changeable: ownsApi && !ORIGINAL_ENV.PANEL_RUNTIME_DIR,
    reason: ORIGINAL_ENV.PANEL_RUNTIME_DIR ? 'env' : ownsApi ? null : 'external',
  };
});

ipcMain.handle('data-folder:change', (event, lang: unknown): Promise<DataFolderResult> => {
  if (!fromPanel(event)) throw new Error('Not allowed');
  return changeDataFolder(typeof lang === 'string' ? lang : undefined);
});

function showWindow(page = ''): void {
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
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        preload: path.join(__dirname, 'preload.js'),
      },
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
    void window.loadURL(PANEL_URL + page);
  } else if (page) {
    void window.loadURL(PANEL_URL + page);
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
      { label: t.open, click: () => showWindow() },
      { label: t.browser, click: () => void shell.openExternal(PANEL_URL) },
      { type: 'separator' },
      { label: t.data, click: () => void openDataFolder() },
      // The panel's Settings page has the button, with the folder's details next to it.
      { label: t.changeData, click: () => showWindow('settings/#data-folder') },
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
  tray.on('click', () => showWindow());
}

// `npm run desktop` runs under the package name "@rust-panel/desktop", whose slash Electron's
// single-instance lock cannot use (every start quit at once). A folder of its own also keeps a
// development run apart from an installed RustPanel.exe. A panel on another port (PANEL_PORT) is
// another panel: it gets its own lock too, so it can run next to the usual one.
if (!app.isPackaged || PORT !== 3000) {
  const name = (app.isPackaged ? 'Rust Panel' : 'Rust Panel (dev)') + (PORT !== 3000 ? ` (port ${PORT})` : '');
  app.setPath('userData', path.join(app.getPath('appData'), name));
}

if (!app.requestSingleInstanceLock()) {
  // Already running: the first instance shows its window (see 'second-instance').
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.on('window-all-closed', () => {
    // Stay in the tray.
  });

  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    removeUpdateLeftovers();
    if (!(await panelAnswers())) {
      if (!(await checkChosenFolder())) {
        app.exit(0);
        return;
      }
      try {
        startApi();
      } catch (err) {
        console.error(err);
      }
      await waitForPanel();
    }
    createTray();
    showWindow();
  });
}
