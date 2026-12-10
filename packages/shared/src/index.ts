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

/**
 * Something the API says to people: a code from messages/en.json with its parameters, which the
 * panel translates, plus the English text as a fallback.
 */
export interface Msg {
  code: string;
  params?: Record<string, string | number>;
  text: string;
}

export type TaskKind = 'install' | 'update' | 'oxide';

export interface TaskInfo {
  kind: TaskKind;
  stage: Msg;
  /** 0–100, or null while SteamCMD has not reported progress yet. */
  progress: number | null;
}

export interface ConnectAddress {
  /** Network adapter name; empty for this computer itself. */
  name: string;
  address: string;
  /** 127.0.0.1: works only on the computer the server runs on. */
  local?: boolean;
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
    /** Image of the map from the server's latest start; null before the first one. */
    map: CurrentMap | null;
  };
  task: TaskInfo | null;
  connect: {
    port: number;
    addresses: ConnectAddress[];
  };
}

/** The map image Rust uploads to Facepunch when it generates a world. */
export interface CurrentMap {
  seed: number;
  size: number;
  imageUrl: string;
  capturedAt: string;
}

// --- Settings ---

/** Server settings the panel lets you edit. The RCON password and save folder are not among them. */
export interface EditableSettings {
  hostname: string;
  description: string;
  maxPlayers: number;
  worldSize: number;
  seed: number;
  port: number;
  rconPort: number;
}

export interface SettingsOverview {
  server: EditableSettings;
  gameRules: GameRules;
  rustMapsKeySet: boolean;
  dataFolder: DataFolderInfo;
}

export interface SaveSettingsResult {
  /** Seed or size changed: the next start makes a new world. */
  newWorld: boolean;
  /** The server is running, so the change applies after a restart. */
  restartRequired: boolean;
}

// --- Map previews (RustMaps) ---

export interface MapBiomes {
  snow: number;
  desert: number;
  forest: number;
  tundra: number;
  jungle: number;
}

export interface MapDetails {
  /** The map's page on rustmaps.com. */
  url: string;
  /** Render with monument icons. */
  imageUrl: string;
  /** Larger render with monument labels. */
  imageFullUrl: string;
  /** Rust save version the map was generated for. */
  saveVersion: number | null;
  /** Sum of `monuments`. */
  totalMonuments: number;
  /** Monuments by kind ("Fishing Village" ×3). Terrain, rocks, power lines, tunnel entrances and ruins left out. */
  monuments: { type: string; count: number }[];
  landPercentage: number | null;
  biomes: MapBiomes | null;
  rivers: number;
  lakes: number;
  islands: number;
  canyons: number;
  oases: number;
  buildableRocks: number;
}

export type MapPreview =
  | { status: 'no_key' }
  /** RustMaps has no such map: nobody has generated this seed and size yet, or it cancelled the attempt. */
  | { status: 'missing'; cancelled?: boolean }
  | { status: 'generating'; state: string; queuePosition: number | null }
  | { status: 'ready'; map: MapDetails; serverSaveVersion: number | null };

export interface RustMapsLimits {
  monthly: { current: number; allowed: number };
  concurrent: { current: number; allowed: number };
}

// --- Export / import ---

/** manifest.json in an export archive. */
export interface TransferManifest {
  format: 'rust-panel-export';
  formatVersion: number;
  createdAt: string;
  panelVersion: string;
  server: { hostname: string; worldSize: number; seed: number; maxPlayers: number; identity: string };
  /** The exporting server's Rust build; a world loads only on a matching Rust save version. */
  rustBuild: string | null;
  oxide: { wanted: boolean; version: string | null };
  plugins: { name: string; title: string; version: string | null }[];
  includes: { world: boolean; admins: boolean };
}

export interface ExportFile {
  name: string;
  size: number;
  createdAt: string;
}

export interface ImportPreview {
  /** Staged import, to apply or discard. */
  id: string;
  manifest: TransferManifest;
}

export interface ImportResult {
  /** Where the replaced files went, relative to runtime/. */
  backup: string;
  serverInstalled: boolean;
  /** Oxide is being installed now (the server was installed but Oxide was not). */
  installingOxide: boolean;
}

// --- Updates ---

export interface RustUpdateInfo {
  installedBuild: string | null;
  latestBuild: string;
  /** When Steam's public branch last changed. */
  releasedAt: string | null;
  updateAvailable: boolean;
}

export interface OxideUpdateInfo {
  installed: string | null;
  latest: string | null;
  updateAvailable: boolean;
}

/** An installed plugin with a newer release on uMod. */
export interface PluginUpdateInfo {
  name: string;
  title: string;
  slug: string;
  installed: string;
  latest: string;
}

/** Rust Panel's own new versions, from its GitHub releases. */
export interface PanelUpdateStatus {
  current: string;
  /** The newest release; null before the first check or when GitHub did not answer. */
  latest: string | null;
  available: boolean;
  releaseUrl: string | null;
  publishedAt: string | null;
  /** The Windows app can replace itself; elsewhere the release page has the download. */
  canInstall: boolean;
  /** Install new versions without being asked (the Windows app only). */
  auto: boolean;
  stage: 'idle' | 'downloading' | 'restarting';
  /** While downloading, 0..1. */
  progress: number | null;
  /** The last attempt failed. */
  error: Msg | null;
}

/**
 * What the Windows app gives the API that runs in its process, as globalThis.rustPanelDesktopHost.
 * Absent when the API runs on its own (npm start, Linux).
 */
export interface DesktopHost {
  /** The exe the user started: the portable exe, not the copy it unpacked to a temp folder. */
  exePath: string;
  /** Puts the downloaded exe in place of the running one (undone if that fails), then restarts into it. */
  installUpdate(downloaded: string): Promise<void>;
}

export interface UpdatesStatus {
  checking: boolean;
  /** "Update all" is running; `stage` says what it is doing. */
  applying: boolean;
  stage: Msg | null;
  checkedAt: string | null;
  errors: Msg[];
  /** null when the server is not installed. */
  rust: RustUpdateInfo | null;
  /** null when Oxide is not installed. */
  oxide: OxideUpdateInfo | null;
  plugins: PluginUpdateInfo[];
  /** Any of the above has an update (the panel's own is separate). */
  available: boolean;
  panel: PanelUpdateStatus;
}

// --- Players ---

export type PlayerRole = 'owner' | 'moderator' | 'player';

export interface OnlinePlayer {
  steamId: string;
  name: string;
  ping: number;
  connectedSeconds: number;
  health: number;
  muted: boolean;
}

export interface BanEntry {
  steamId: string;
  name: string;
  reason: string;
  /** null for a permanent ban. */
  expiresAt: string | null;
}

export interface StaffEntry {
  steamId: string;
  name: string;
  role: Exclude<PlayerRole, 'player'>;
}

/** A player the panel has seen on the server. */
export interface KnownPlayer {
  steamId: string;
  name: string;
  firstSeen: string;
  lastSeen: string;
}

export interface PlayersOverview {
  /** Bans and roles change over RCON while running, in the config files while stopped. */
  serverRunning: boolean;
  /** null when the server console cannot be asked (server not running). */
  online: OnlinePlayer[] | null;
  known: KnownPlayer[];
  bans: BanEntry[];
  staff: StaffEntry[];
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

/** A plugin's config or data file. */
export interface PluginFile {
  /** Relative to the oxide folder: "config/BetterLoot.json", "data/BetterLoot/LootTables.json". */
  path: string;
  kind: 'config' | 'data';
  size: number;
  modifiedAt: string;
}

export interface PluginFileContent extends PluginFile {
  content: string;
}

export interface SaveFileResult {
  /** Where the previous version was kept, relative to runtime/; null for a new file. */
  backup: string | null;
  /** The plugin was reloaded to pick up the change. */
  reloaded: boolean;
}

export interface PluginToolResult {
  /** What the command printed back over RCON (often empty: plugins report in the server log). */
  output: string;
}

export type ConsoleSource = 'server' | 'panel' | 'steamcmd' | 'command' | 'reply';

export interface ConsoleLine {
  id: number;
  ts: string;
  source: ConsoleSource;
  /** The line as is; for the panel's own lines, the English wording of `code`. */
  text: string;
  /** Set on the panel's own lines, so they can be shown in the viewer's language. */
  code?: string;
  params?: Record<string, string | number>;
}

// --- Permissions (Oxide groups and permissions) ---

export interface PermissionDef {
  /** Such as "nteleportation.home". */
  name: string;
  /** Title of the plugin that registered it; null when no loaded plugin matches its prefix. */
  plugin: string | null;
}

export interface PermissionGroup {
  name: string;
  title: string;
  rank: number;
  /** The group it inherits permissions from. */
  parent: string | null;
  /** Granted to this group itself, without what it inherits. */
  permissions: string[];
  /** Steam IDs. Oxide puts every player in "default". */
  members: string[];
}

export interface PermissionUser {
  steamId: string;
  name: string;
  groups: string[];
  /** Granted to the player directly, without what their groups give. */
  permissions: string[];
}

export type PermissionsUnavailable =
  /** Oxide is not installed. */
  | 'no_oxide'
  /** Permissions exist only in a running server. */
  | 'not_running'
  /** The server runs, but its console is not connected yet. */
  | 'console'
  /** The panel's helper plugin is not loaded yet (Oxide compiles it after it is written). */
  | 'loading';

export type PermissionsOverview =
  | { status: 'unavailable'; reason: PermissionsUnavailable }
  | { status: 'ready'; permissions: PermissionDef[]; groups: PermissionGroup[]; users: PermissionUser[] };

export type PermissionTarget = 'group' | 'user';

// --- Data folder ---

export interface DataFolderInfo {
  /** Where SteamCMD, the Rust server and the panel's data live. */
  path: string;
  /** Free space on its drive; null when unknown. */
  freeBytes: number | null;
}

// --- The Windows app's bridge (apps/desktop/src/preload.ts → window.rustPanelDesktop) ---

/** The folder itself comes from the API (SettingsOverview.dataFolder): this says whether the app may move it. */
export interface DesktopDataFolder {
  /** False when PANEL_RUNTIME_DIR sets the folder, or the window shows a panel started separately. */
  changeable: boolean;
  reason: 'env' | 'external' | null;
}

export type DataFolderError =
  | 'env'
  | 'external'
  /** The server runs, installs or updates, or an update check is running. */
  | 'server_busy'
  | 'same'
  /** One folder inside the other. */
  | 'nested'
  | 'not_writable'
  | 'move_failed'
  | 'save_failed';

export type DataFolderResult =
  | { status: 'cancelled' }
  /** The app closes and starts again with the new folder. */
  | { status: 'restarting' }
  | { status: 'error'; error: DataFolderError; detail?: string };

export interface DataFolderProgress {
  done: number;
  total: number;
}

export interface DesktopBridge {
  dataFolder(): Promise<DesktopDataFolder>;
  /** Asks for a folder and, if needed, moves the data there. `lang` is the panel's language, for the dialogs. */
  changeDataFolder(lang: string): Promise<DataFolderResult>;
  /** Bytes copied while moving between drives; returns a function that stops listening. */
  onDataFolderProgress(listener: (progress: DataFolderProgress) => void): () => void;
}

// --- Game rules (Rust's own console variables) ---

/** See apps/api/src/settings/game-rules.ts for each one's console variable and limits. */
export interface GameRules {
  pve: boolean;
  radiation: boolean;
  stability: boolean;
  upkeep: boolean;
  /** 1 = normal decay, 0 = none, 2 = twice as fast. */
  decayScale: number;
  /** Patrol helicopter, airdrops, cargo ship. */
  events: boolean;
  bradley: boolean;
  /** 0 = no teams. */
  teamSize: number;
  /** Seconds. */
  saveInterval: number;
  /** Minutes; 0 = never. */
  idleKick: number;
  globalChat: boolean;
  headerImage: string;
  logoImage: string;
  url: string;
  /** Comma-separated server browser tags, such as "monthly,vanilla". */
  tags: string;
}

export interface SaveGameRulesResult {
  /** The server was running and took the new values at once. */
  appliedNow: boolean;
}

// --- Maintenance: wipes, backups, the schedule ---

/** map: the world; blueprints: and what players have learned; full: and their stats, clans and contacts. */
export type WipeKind = 'map' | 'blueprints' | 'full';

/** auto/manual: copies of the world; wipe: what a wipe removed; restore: what a restore replaced. */
export type BackupKind = 'auto' | 'manual' | 'wipe' | 'restore';

export interface BackupInfo {
  name: string;
  kind: BackupKind;
  createdAt: string;
  size: number;
  worldSize: number | null;
  seed: number | null;
  /** Rust's save format; a backup loads only on a server with the same. */
  saveVersion: number | null;
  /** Includes the plugins' settings and data (auto and manual backups do). */
  withPlugins: boolean;
}

export type JobKind = 'restart' | 'wipe' | 'backup' | 'restore' | 'update';

export interface JobInfo {
  kind: JobKind;
  stage: Msg;
  startedAt: string;
  /** While players are warned, the moment the restart, wipe or update begins. */
  actionAt: string | null;
  /** Started by the schedule rather than a button. */
  scheduled: boolean;
  /** Still counting down: it can be called off. */
  cancellable: boolean;
}

export interface Schedule {
  restart: { enabled: boolean; time: string };
  /** asap: as soon as an update is found (checked hourly); time: only at that time of day. */
  updates: { enabled: boolean; when: 'asap' | 'time'; time: string };
  backups: { enabled: boolean; everyHours: number; keep: number };
  /** monthly: the first such weekday of the month (Facepunch's force wipe is the first Thursday). */
  wipe: { enabled: boolean; rule: 'monthly' | 'weekly'; weekday: number; time: string; kind: WipeKind; newSeed: boolean };
  /** In-game chat before a restart, update or wipe; `{minutes}` is filled in. Only when someone is online. */
  warnings: { minutes: number[]; restartText: string; wipeText: string };
}

export type ScheduleTask = 'restart' | 'updates' | 'backups' | 'wipe';

export interface ScheduleRun {
  task: ScheduleTask;
  at: string;
  result: 'done' | 'skipped' | 'failed' | 'cancelled';
  note?: Msg;
}

export interface MaintenanceOverview {
  job: JobInfo | null;
  schedule: Schedule;
  /** When each scheduled task next runs; null when it is off or has no fixed time. */
  next: Record<ScheduleTask, string | null>;
  history: ScheduleRun[];
  backups: BackupInfo[];
  /** The save format of the server's current world, to compare backups with. */
  saveVersion: number | null;
}

// --- Monitoring ---

export type MetricsRange = '1h' | '6h' | '24h' | '7d';

/** Averages over one step of time; null where nothing was measured (the server was off, the panel was closed). */
export interface MetricsPoint {
  /** Start of the step, epoch milliseconds. */
  t: number;
  /** Percent of the whole computer's CPU. */
  cpuSystem: number | null;
  cpuServer: number | null;
  /** Bytes. */
  memSystem: number | null;
  memServer: number | null;
  fps: number | null;
  players: number | null;
}

export interface MetricsSeries {
  range: MetricsRange;
  /** Milliseconds each point covers. */
  step: number;
  points: MetricsPoint[];
  memTotal: number;
  cpuCount: number;
}

// --- Access from the internet ---

export type FirewallState = 'allowed' | 'blocked' | 'none' | 'unknown';

export interface NetworkCheck {
  checkedAt: string;
  /** The game's UDP port (Rust answers the server browser on it too). */
  port: number;
  /** As the internet sees this network; null when the address service did not answer. */
  publicIp: string | null;
  /** The router, if it answered over UPnP; null when none did (UPnP off, or not supported). */
  router: {
    name: string | null;
    externalIp: string | null;
    /** The forwarding rule for the port, if there is one. */
    mapping: { internalClient: string; enabled: boolean; description: string } | null;
    /** The rule points at this computer. */
    mappedHere: boolean;
  } | null;
  /**
   * True when the router's own outside address is a private one or differs from the public
   * address: the provider shares one address among many customers (CGNAT), so no port can be
   * opened from here. Null when the router did not say.
   */
  cgnat: boolean | null;
  firewall: FirewallState;
  /** This computer's address in the router's network: where the port should lead. */
  lanIp: string | null;
  /** The server's program, for a firewall rule. */
  program: string;
}
