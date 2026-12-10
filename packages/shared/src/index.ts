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

export interface TaskInfo {
  kind: 'install' | 'update';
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

export type ConsoleSource = 'server' | 'panel' | 'steamcmd' | 'command' | 'reply';

export interface ConsoleLine {
  id: number;
  ts: string;
  source: ConsoleSource;
  text: string;
}
