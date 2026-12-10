// Types shared by the backend and the web UI.

export type ServerState =
  | 'not_installed'
  | 'installing'
  | 'updating'
  | 'stopped'
  | 'starting'
  | 'running'
  | 'stopping';

/** Live numbers reported by the server over RCON (`serverinfo`). */
export interface ServerInfo {
  players: number;
  maxPlayers: number;
  queued: number;
  joining: number;
  fps: number;
  uptimeSec: number;
  memoryMb: number;
  entityCount: number;
}

export type TaskKind = 'install' | 'update' | 'oxide';

export interface TaskInfo {
  kind: TaskKind;
  stage: string;
  /** 0–100, or null while SteamCMD has not reported progress yet. */
  progress: number | null;
}

export interface ConnectAddress {
  /** Network adapter name, or a label such as "This computer". */
  name: string;
  address: string;
}

export interface PanelStatus {
  /** Changes every time the panel restarts. */
  bootId: string;
  panel: {
    version: string;
    node: string;
  };
  server: {
    state: ServerState;
    /** RustDedicated.exe is present in the runtime folder. */
    installed: boolean;
    pid: number | null;
    startedAt: string | null;
    rconConnected: boolean;
    info: ServerInfo | null;
    lastExit: { code: number | null; at: string; expected: boolean } | null;
  };
  task: TaskInfo | null;
  connect: {
    port: number;
    addresses: ConnectAddress[];
  };
}

// --- Plugins (Oxide / uMod) ---

export interface OxideStatus {
  installed: boolean;
  /** Release tag, such as "2.0.8024"; null if unknown. */
  version: string | null;
}

export interface InstalledPlugin {
  /** File name without .cs; also the plugin's class name. */
  name: string;
  title: string;
  author: string | null;
  version: string | null;
  description: string | null;
  hasConfig: boolean;
  /** Loaded by Oxide right now; null when that cannot be checked (server not running). */
  loaded: boolean | null;
}

export interface PluginsOverview {
  oxide: OxideStatus;
  serverRunning: boolean;
  plugins: InstalledPlugin[];
}

/** A plugin in the uMod catalog. */
export interface CatalogPlugin {
  slug: string;
  name: string;
  title: string;
  description: string;
  author: string;
  version: string;
  downloads: string;
  url: string;
  iconUrl: string | null;
}

export interface CatalogPage {
  items: CatalogPlugin[];
  page: number;
  lastPage: number;
  total: number;
}

export interface PluginConfig {
  name: string;
  exists: boolean;
  content: string;
}

export type ConsoleSource = 'server' | 'panel' | 'steamcmd' | 'command' | 'reply';

export interface ConsoleLine {
  id: number;
  ts: string;
  source: ConsoleSource;
  text: string;
}
