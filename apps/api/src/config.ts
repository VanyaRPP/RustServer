import path from 'node:path';
import { platform } from './platform';

// Compiled code runs from apps/api/dist, so the repository root is three levels up.
export const ROOT = path.resolve(__dirname, '..', '..', '..');

export const PANEL_VERSION = '0.5.0';

/** Sent to GitHub and uMod. A generic client name, nothing about the user. */
export const USER_AGENT = `RustPanel/${PANEL_VERSION}`;

// The panel listens on localhost only unless told otherwise.
export const HOST = process.env.PANEL_HOST ?? '127.0.0.1';
export const PORT = Number(process.env.PANEL_PORT ?? 3000);

// Everything downloaded or generated at run time lives here and stays out of git.
export const RUNTIME_DIR = path.resolve(process.env.PANEL_RUNTIME_DIR ?? path.join(ROOT, 'runtime'));

/** Rust Panel's newest release. PANEL_RELEASES_URL points elsewhere, e.g. to try an update before publishing it. */
export const RELEASES_URL =
  process.env.PANEL_RELEASES_URL ?? 'https://api.github.com/repos/VanyaRPP/EasyRustServer/releases/latest';

/** Steam app id of Rust Dedicated Server. */
export const RUST_APP_ID = 258550;

// Names that differ between Windows and Linux come from platform.ts.
export const paths = {
  steamcmd: path.join(RUNTIME_DIR, 'steamcmd'),
  steamcmdExe: path.join(RUNTIME_DIR, 'steamcmd', platform.steamcmdBin),
  steamcmdConsoleLog: path.join(RUNTIME_DIR, 'steamcmd', platform.steamcmdConsoleLog),
  rust: path.join(RUNTIME_DIR, 'rust'),
  rustExe: path.join(RUNTIME_DIR, 'rust', platform.rustBin),
  /** SteamCMD's record of the installed build. */
  rustManifest: path.join(RUNTIME_DIR, 'rust', 'steamapps', `appmanifest_${RUST_APP_ID}.acf`),
  logs: path.join(RUNTIME_DIR, 'logs'),
  rustLog: path.join(RUNTIME_DIR, 'logs', 'rust.log'),
  settings: path.join(RUNTIME_DIR, 'settings.json'),
  /** The panel's own settings, such as the RustMaps API key. Secret: never sent to the browser. */
  panelConfig: path.join(RUNTIME_DIR, 'panel.json'),
  /** Whether the panel installs its new versions by itself, and the version that last ran. */
  panelUpdate: path.join(RUNTIME_DIR, 'panel-update.json'),
  /** The latest map image the server uploaded (CurrentMap). */
  currentMap: path.join(RUNTIME_DIR, 'map.json'),
  /** Rust's save folders, one per identity. Bans and roles are in <identity>/cfg. */
  serverData: path.join(RUNTIME_DIR, 'rust', 'server'),
  /** Players the panel has seen (KnownPlayer by Steam ID). */
  playersHistory: path.join(RUNTIME_DIR, 'players.json'),
  pidFile: path.join(RUNTIME_DIR, 'server.pid'),
  downloads: path.join(RUNTIME_DIR, 'downloads'),
  /** Written when the panel installs Oxide, so it can put Oxide back after Rust updates. */
  oxideManifest: path.join(RUNTIME_DIR, 'oxide.json'),
  oxideCoreDll: path.join(RUNTIME_DIR, 'rust', 'RustDedicated_Data', 'Managed', 'Oxide.Core.dll'),
  // Oxide keeps its own files in "oxide" next to the server's executable.
  oxideRoot: path.join(RUNTIME_DIR, 'rust', 'oxide'),
  oxidePlugins: path.join(RUNTIME_DIR, 'rust', 'oxide', 'plugins'),
  /** Previous versions of files the panel overwrote. */
  backups: path.join(RUNTIME_DIR, 'backups'),
  /** Export archives for a friend. */
  exports: path.join(RUNTIME_DIR, 'exports'),
  /** The maintenance schedule, and what it last did. */
  schedule: path.join(RUNTIME_DIR, 'schedule.json'),
  scheduleState: path.join(RUNTIME_DIR, 'schedule-state.json'),
  /** CPU, memory, FPS and players over the last days. */
  metrics: path.join(RUNTIME_DIR, 'metrics.json'),
  /** Uploaded archives and their unpacked contents, until applied or discarded. */
  imports: path.join(RUNTIME_DIR, 'imports'),
  oxideConfig: path.join(RUNTIME_DIR, 'rust', 'oxide', 'config'),
  /** The panel's static export (`next build`); the desktop app passes its own copy. */
  panelOut: path.resolve(process.env.PANEL_STATIC_DIR ?? path.join(ROOT, 'apps', 'panel', 'out')),
};
