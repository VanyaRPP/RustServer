import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Project root. Works both from source (backend/) and from the build
// (dist/panel.mjs): each sits exactly one level below the root.
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PANEL_VERSION = '0.1.0';

// The panel listens on localhost only unless told otherwise.
export const HOST = process.env.PANEL_HOST ?? '127.0.0.1';
export const PORT = Number(process.env.PANEL_PORT ?? 3000);

// Everything downloaded or generated at run time lives here and stays out of git.
export const RUNTIME_DIR = path.resolve(process.env.PANEL_RUNTIME_DIR ?? path.join(ROOT, 'runtime'));

/** Steam app id of Rust Dedicated Server. */
export const RUST_APP_ID = 258550;

/** Official SteamCMD download for Windows. */
export const STEAMCMD_URL = 'https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip';

export const paths = {
  steamcmd: path.join(RUNTIME_DIR, 'steamcmd'),
  steamcmdExe: path.join(RUNTIME_DIR, 'steamcmd', 'steamcmd.exe'),
  steamcmdConsoleLog: path.join(RUNTIME_DIR, 'steamcmd', 'logs', 'console_log.txt'),
  rust: path.join(RUNTIME_DIR, 'rust'),
  rustExe: path.join(RUNTIME_DIR, 'rust', 'RustDedicated.exe'),
  logs: path.join(RUNTIME_DIR, 'logs'),
  rustLog: path.join(RUNTIME_DIR, 'logs', 'rust.log'),
  settings: path.join(RUNTIME_DIR, 'settings.json'),
  pidFile: path.join(RUNTIME_DIR, 'server.pid'),
  webDist: path.join(ROOT, 'dist', 'web'),
};
