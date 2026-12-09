import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { promisify } from 'node:util';
import type { ConnectAddress, PanelStatus, ServerInfo, ServerState, TaskInfo } from '../shared/api';
import { PANEL_VERSION, paths } from './config';
import { BOOT_ID, bus, consoleLog } from './events';
import { LogTail } from './logtail';
import { RconClient } from './rcon';
import { loadSettings, type ServerSettings } from './settings';
import { ensureSteamCmd, runAppUpdate } from './steamcmd';

const execFileAsync = promisify(execFile);

/** An action that is not allowed right now. Its message is shown in the UI as is. */
export class PanelError extends Error {}

const STOP_TIMEOUT_MS = 120_000;
const INFO_INTERVAL_MS = 10_000;
const RCON_RETRY_MS = 5_000;
const ALIVE_INTERVAL_MS = 3_000;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function isRustProcess(pid: number): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
      windowsHide: true,
    });
    return stdout.toLowerCase().includes('"rustdedicated.exe"');
  } catch {
    return false;
  }
}

async function killTree(pid: number): Promise<void> {
  await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
}

function lanAddresses(): ConnectAddress[] {
  const result: ConnectAddress[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const entry of list ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.')) {
        result.push({ name, address: entry.address });
      }
    }
  }
  return result;
}

function parseServerInfo(raw: string): ServerInfo | null {
  try {
    const json = JSON.parse(raw) as Record<string, unknown>;
    const num = (key: string) => Number(json[key] ?? 0) || 0;
    return {
      players: num('Players'),
      maxPlayers: num('MaxPlayers'),
      queued: num('Queued'),
      joining: num('Joining'),
      fps: num('Framerate'),
      uptimeSec: num('Uptime'),
      // "Memory" is only the managed heap; MemoryUsageSystem is the whole process.
      memoryMb: num('MemoryUsageSystem') || num('Memory'),
      entityCount: num('EntityCount'),
    };
  } catch {
    return null;
  }
}

const ANSI_RE = /\x1b\[[0-9;]*m/g;
const ANSI_RESET = '\x1b[0m';
const DEDUPE_WINDOW = 64;

/**
 * Rust writes most messages to its log twice: once plain and once wrapped in
 * ANSI colours, sometimes glued to the next plain line. Passes each message on once.
 */
class LogDeduper {
  private recent: { text: string; colored: boolean }[] = [];

  constructor(private readonly emit: (text: string) => void) {}

  push(raw: string): void {
    for (const piece of raw.split(ANSI_RESET)) {
      const colored = piece.includes('\x1b[');
      const text = piece.replace(ANSI_RE, '').trimEnd();
      // Unity adds a "(Filename: ... Line: ...)" line after many messages.
      if (!text || text.startsWith('(Filename:')) continue;

      const twin = this.recent.findIndex((r) => r.text === text && r.colored !== colored);
      if (twin !== -1) {
        this.recent.splice(twin, 1);
        continue;
      }
      this.recent.push({ text, colored });
      if (this.recent.length > DEDUPE_WINDOW) this.recent.shift();
      this.emit(text);
    }
  }
}

function launchArgs(s: ServerSettings): string[] {
  return [
    '-batchmode',
    '-nographics',
    '-silent-crashes',
    '-logfile', paths.rustLog,
    '+server.identity', s.identity,
    '+server.hostname', s.hostname,
    '+server.description', s.description,
    '+server.level', 'Procedural Map',
    '+server.seed', String(s.seed),
    '+server.worldsize', String(s.worldSize),
    '+server.maxplayers', String(s.maxPlayers),
    '+server.port', String(s.port),
    '+rcon.port', String(s.rconPort),
    '+rcon.password', s.rconPassword,
    '+rcon.web', '1',
  ];
}

/**
 * Owns the Rust server process: install/update through SteamCMD, start, stop,
 * console (log file + RCON).
 *
 * The server is started detached, so it keeps running when the panel is closed
 * or restarted. Its PID is kept in runtime/server.pid, and a restarted panel
 * attaches to it again.
 */
class ServerManager {
  private state: ServerState = 'not_installed';
  private settings: ServerSettings | null = null;
  private pid: number | null = null;
  private startedAt: Date | null = null;
  private stopRequested = false;
  private restartAfterStop = false;
  private task: TaskInfo | null = null;
  private info: ServerInfo | null = null;
  private lastExit: PanelStatus['server']['lastExit'] = null;
  private tail: LogTail | null = null;
  private rcon: RconClient | null = null;
  private rconConnecting = false;
  private timers: ReturnType<typeof setInterval>[] = [];
  private stopTimer: ReturnType<typeof setTimeout> | null = null;

  async init(): Promise<void> {
    this.settings = await loadSettings();
    this.state = existsSync(paths.rustExe) ? 'stopped' : 'not_installed';

    const pid = await this.readPidFile();
    if (pid === null) return;
    if (await isRustProcess(pid)) {
      consoleLog('panel', `Знайдено запущений сервер (PID ${pid}), підключаюся до нього.`);
      // Without a log there is nothing to wait for, so assume it is up.
      this.state = existsSync(paths.rustLog) ? 'starting' : 'running';
      this.beginRun(pid, null);
    } else {
      await rm(paths.pidFile, { force: true });
    }
  }

  getStatus(): PanelStatus {
    return {
      bootId: BOOT_ID,
      panel: { version: PANEL_VERSION, node: process.version },
      server: {
        state: this.state,
        installed: existsSync(paths.rustExe),
        pid: this.pid,
        startedAt: this.startedAt?.toISOString() ?? null,
        rconConnected: this.rcon?.connected ?? false,
        info: this.info,
        lastExit: this.lastExit,
      },
      task: this.task,
      connect: {
        port: this.settings?.port ?? 28015,
        addresses: [{ name: 'Цей комп’ютер', address: '127.0.0.1' }, ...lanAddresses()],
      },
    };
  }

  /** Installs the server, or updates it if it is already installed. */
  async update(): Promise<void> {
    if (this.state !== 'stopped' && this.state !== 'not_installed') {
      throw new PanelError('Спершу зупини сервер.');
    }
    const kind = this.state === 'not_installed' ? 'install' : 'update';
    this.state = kind === 'install' ? 'installing' : 'updating';
    this.task = { kind, stage: 'Підготовка', progress: null };
    this.emitStatus();
    void this.runUpdate(kind);
  }

  async start(): Promise<void> {
    if (this.state !== 'stopped') {
      throw new PanelError(this.state === 'not_installed' ? 'Спершу встанови сервер.' : 'Сервер уже працює або зайнятий.');
    }
    this.state = 'starting';
    try {
      this.settings = await loadSettings();
      await mkdir(paths.logs, { recursive: true });
      await rm(paths.rustLog, { force: true });

      const child = spawn(paths.rustExe, launchArgs(this.settings), {
        cwd: paths.rust,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      await new Promise<void>((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      child.on('error', (err) => consoleLog('panel', `Помилка процесу сервера: ${err.message}`));
      child.unref();

      const pid = child.pid!;
      await writeFile(paths.pidFile, String(pid));
      consoleLog('panel', `Сервер запускається (PID ${pid}). Перший запуск генерує карту — це може зайняти 5–10 хвилин.`);
      this.beginRun(pid, child);
      this.emitStatus();
    } catch (err) {
      this.state = 'stopped';
      this.emitStatus();
      throw new PanelError(`Не вдалося запустити сервер: ${errorText(err)}`);
    }
  }

  async stop(): Promise<void> {
    if ((this.state !== 'running' && this.state !== 'starting') || this.pid === null) {
      throw new PanelError('Сервер не запущено.');
    }
    const pid = this.pid;
    this.stopRequested = true;
    this.setState('stopping');

    if (this.rcon?.connected) {
      consoleLog('panel', 'Зберігаю світ і зупиняю сервер…');
      try {
        await this.rcon.command('server.save', 60_000);
      } catch (err) {
        consoleLog('panel', `Збереження не підтверджено: ${errorText(err)}`);
      }
      this.rcon?.send('quit');
      this.stopTimer = setTimeout(() => {
        consoleLog('panel', 'Сервер не зупинився за 2 хвилини — завершую процес примусово.');
        void killTree(pid);
      }, STOP_TIMEOUT_MS);
    } else {
      consoleLog('panel', 'Консоль сервера ще не підключена — завершую процес без збереження.');
      await killTree(pid);
    }
  }

  async restart(): Promise<void> {
    if (this.state !== 'running') throw new PanelError('Сервер не запущено.');
    this.restartAfterStop = true;
    await this.stop();
  }

  async command(text: string): Promise<void> {
    const command = text.trim();
    if (!command) throw new PanelError('Порожня команда.');
    if (!this.rcon?.connected) throw new PanelError('Консоль ще не підключена до сервера.');

    consoleLog('command', `> ${command}`);
    try {
      const output = await this.rcon.command(command);
      for (const line of output.split(/\r?\n/)) {
        if (line.trim()) consoleLog('reply', line);
      }
    } catch (err) {
      consoleLog('panel', `Команда не виконалась: ${errorText(err)}`);
    }
  }

  /** Stops watching the server without stopping it (the panel is exiting). */
  dispose(): void {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    void this.tail?.stop();
    this.rcon?.close();
  }

  private async runUpdate(kind: TaskInfo['kind']): Promise<void> {
    try {
      await ensureSteamCmd((text) => consoleLog('panel', text));
      this.setTask('Підключення до Steam', null);
      consoleLog('panel', kind === 'install' ? 'Встановлюю сервер Rust через SteamCMD…' : 'Оновлюю сервер Rust через SteamCMD…');

      const onLine = (text: string) => consoleLog('steamcmd', text);
      const onProgress = (stage: string, progress: number | null) => this.setTask(stage, progress);
      let ok = await runAppUpdate(onLine, onProgress);
      if (!ok) {
        // The first run of SteamCMD updates itself and sometimes exits before the job.
        consoleLog('panel', 'SteamCMD не підтвердив успіх — пробую ще раз…');
        ok = await runAppUpdate(onLine, onProgress);
      }

      if (ok) consoleLog('panel', kind === 'install' ? 'Сервер встановлено.' : 'Сервер оновлено.');
      else consoleLog('panel', 'Не вдалося встановити сервер. Подробиці — у рядках SteamCMD вище.');
    } catch (err) {
      consoleLog('panel', `Помилка: ${errorText(err)}`);
    } finally {
      this.task = null;
      this.state = existsSync(paths.rustExe) ? 'stopped' : 'not_installed';
      this.emitStatus();
    }
  }

  private beginRun(pid: number, child: ChildProcess | null): void {
    this.pid = pid;
    this.startedAt = new Date();
    this.stopRequested = false;
    this.info = null;

    const deduper = new LogDeduper((text) => this.onLogLine(text));
    this.tail = new LogTail(paths.rustLog, (line) => deduper.push(line));
    void this.tail.start();

    if (child) {
      child.once('exit', (code) => void this.onExit(code));
    } else {
      // Attached to a server started by an earlier panel: no exit event, so poll.
      this.timers.push(
        setInterval(() => {
          if (!isAlive(pid)) void this.onExit(null);
        }, ALIVE_INTERVAL_MS),
      );
    }
    this.timers.push(setInterval(() => void this.ensureRcon(), RCON_RETRY_MS));
    this.timers.push(setInterval(() => void this.refreshInfo(), INFO_INTERVAL_MS));
    void this.ensureRcon();
  }

  private onLogLine(text: string): void {
    consoleLog('server', text);

    if (this.state === 'starting' && text.includes('Server startup complete')) {
      this.setState('running');
      consoleLog('panel', 'Сервер готовий — можна заходити.');
      void this.ensureRcon();
    }
  }

  private async onExit(code: number | null): Promise<void> {
    if (this.pid === null) return;
    const expected = this.stopRequested;

    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    if (this.stopTimer) clearTimeout(this.stopTimer);
    this.stopTimer = null;
    this.rcon?.close();
    this.rcon = null;
    const tail = this.tail;
    this.tail = null;
    this.pid = null;
    this.startedAt = null;
    this.info = null;
    this.stopRequested = false;
    await tail?.stop();
    await rm(paths.pidFile, { force: true });

    this.lastExit = { code, at: new Date().toISOString(), expected };
    this.state = existsSync(paths.rustExe) ? 'stopped' : 'not_installed';
    consoleLog(
      'panel',
      expected ? 'Сервер зупинено.' : `Сервер несподівано завершив роботу${code !== null ? ` (код ${code})` : ''}.`,
    );
    this.emitStatus();

    if (this.restartAfterStop) {
      this.restartAfterStop = false;
      if (expected) {
        this.start().catch((err) => consoleLog('panel', errorText(err)));
      }
    }
  }

  private async ensureRcon(): Promise<void> {
    if (this.state !== 'running' || this.rcon?.connected || this.rconConnecting || !this.settings) return;
    this.rconConnecting = true;
    const { rconPort, rconPassword } = this.settings;
    const client = new RconClient(`ws://127.0.0.1:${rconPort}/${encodeURIComponent(rconPassword)}`, () => {
      if (this.state === 'running') consoleLog('panel', "Зв'язок із консоллю сервера втрачено, перепідключаюся…");
      this.emitStatus();
    });
    try {
      await client.connect();
      if (this.state !== 'running') {
        client.close();
        return;
      }
      this.rcon?.close();
      this.rcon = client;
      consoleLog('panel', 'Консоль підключено до сервера (RCON).');
      this.emitStatus();
      void this.refreshInfo();
    } catch {
      // The timer tries again.
    } finally {
      this.rconConnecting = false;
    }
  }

  private async refreshInfo(): Promise<void> {
    if (this.state !== 'running' || !this.rcon?.connected) return;
    try {
      const info = parseServerInfo(await this.rcon.command('serverinfo', 5000));
      if (info) {
        this.info = info;
        this.emitStatus();
      }
    } catch {
      // Not critical: the next tick tries again.
    }
  }

  private setTask(stage: string, progress: number | null): void {
    if (!this.task) return;
    const changed =
      stage !== this.task.stage ||
      (progress === null) !== (this.task.progress === null) ||
      Math.floor((progress ?? 0) * 2) !== Math.floor((this.task.progress ?? 0) * 2);
    this.task = { ...this.task, stage, progress };
    if (changed) this.emitStatus();
  }

  private setState(state: ServerState): void {
    this.state = state;
    this.emitStatus();
  }

  private emitStatus(): void {
    bus.emit('status');
  }

  private async readPidFile(): Promise<number | null> {
    try {
      const pid = Number((await readFile(paths.pidFile, 'utf8')).trim());
      return Number.isInteger(pid) && pid > 0 ? pid : null;
    } catch {
      return null;
    }
  }
}

export const manager = new ServerManager();
