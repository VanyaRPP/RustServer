import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import type { CurrentMap, PanelStatus, ServerInfo, ServerState, TaskInfo, TaskKind } from '@rust-panel/shared';
import { PANEL_VERSION, paths } from '../config';
import { ConsoleService } from '../console/console.service';
import { LogDeduper } from '../lib/log-dedupe';
import { LogTail } from '../lib/log-tail';
import { isAlive, isRustProcess, killTree, lanAddresses } from '../lib/processes';
import { RconClient } from '../lib/rcon-client';
import { OxideService } from '../oxide/oxide.service';
import { SettingsService, type ServerSettings } from '../settings/settings.service';
import { SteamCmdService } from '../steamcmd/steamcmd.service';

const STOP_TIMEOUT_MS = 120_000;
const INFO_INTERVAL_MS = 10_000;
const RCON_RETRY_MS = 5_000;
const ALIVE_INTERVAL_MS = 3_000;

/** Rust uploads a render of each new world to Facepunch and logs the public link. */
const MAP_IMAGE_RE = /Image uploaded to backend: (https:\/\/files\.facepunch\.com\/\S+?\.(?:jpe?g|png|webp))(?:\s|$)/;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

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
@Injectable()
export class ServerService implements OnModuleInit, OnApplicationShutdown {
  private state: ServerState = 'not_installed';
  private settings: ServerSettings | null = null;
  private pid: number | null = null;
  private startedAt: Date | null = null;
  private stopRequested = false;
  private restartAfterStop = false;
  private task: TaskInfo | null = null;
  private info: ServerInfo | null = null;
  private lastExit: PanelStatus['server']['lastExit'] = null;
  private currentMap: CurrentMap | null = null;
  private tail: LogTail | null = null;
  private rcon: RconClient | null = null;
  private rconConnecting = false;
  private timers: ReturnType<typeof setInterval>[] = [];
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  /** The background task in progress (install, update, Oxide), for callers that wait on it. */
  private taskRun: Promise<void> | null = null;

  constructor(
    private readonly log: ConsoleService,
    private readonly settingsService: SettingsService,
    private readonly steamcmd: SteamCmdService,
    private readonly oxide: OxideService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.settings = await this.settingsService.load();
    this.state = existsSync(paths.rustExe) ? 'stopped' : 'not_installed';
    this.currentMap = await readFile(paths.currentMap, 'utf8')
      .then((text) => JSON.parse(text) as CurrentMap)
      .catch(() => null);

    const pid = await this.readPidFile();
    if (pid === null) return;
    if (await isRustProcess(pid)) {
      this.log.write('panel', `Знайдено запущений сервер (PID ${pid}), підключаюся до нього.`);
      // Without a log there is nothing to wait for, so assume it is up.
      this.state = existsSync(paths.rustLog) ? 'starting' : 'running';
      this.beginRun(pid, null);
    } else {
      await rm(paths.pidFile, { force: true });
    }
  }

  /** Stops watching the server without stopping it: it outlives the panel. */
  onApplicationShutdown(): void {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    void this.tail?.stop();
    this.rcon?.close();
  }

  getStatus(): PanelStatus {
    return {
      bootId: this.log.bootId,
      panel: { version: PANEL_VERSION, node: process.version },
      server: {
        state: this.state,
        installed: existsSync(paths.rustExe),
        pid: this.pid,
        startedAt: this.startedAt?.toISOString() ?? null,
        rconConnected: this.rcon?.connected ?? false,
        info: this.info,
        lastExit: this.lastExit,
        map: this.currentMap,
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
      throw new ConflictException('Спершу зупини сервер.');
    }
    const kind = this.state === 'not_installed' ? 'install' : 'update';
    this.beginTask(kind, kind === 'install' ? 'installing' : 'updating');
    this.taskRun = this.runTask(() => this.updateRust(kind));
  }

  /** Installs (or reinstalls) Oxide over the server files. */
  async installOxide(): Promise<void> {
    if (this.state !== 'stopped') {
      throw new ConflictException(
        this.state === 'not_installed'
          ? 'Спершу встанови сервер.'
          : 'Зупини сервер, щоб встановити Oxide: він замінює файли, які сервер тримає відкритими.',
      );
    }
    this.beginTask('oxide', 'updating');
    this.taskRun = this.runTask(() => this.installOxideFiles());
  }

  /** Updates Rust and waits for it, Oxide reinstall included. Never rejects: check the result. */
  async updateAndWait(): Promise<void> {
    await this.update();
    await this.taskRun;
  }

  async installOxideAndWait(): Promise<void> {
    await this.installOxide();
    await this.taskRun;
  }

  /** Stops the server (saving the world) and waits until the process is gone. */
  async stopAndWait(timeoutMs = 180_000): Promise<void> {
    if (!this.isActive()) return;
    if (this.state !== 'stopping') await this.stop();
    await this.waitFor(() => !this.isActive(), timeoutMs);
  }

  isInstalled(): boolean {
    return existsSync(paths.rustExe);
  }

  /** An install, update or Oxide task is running (and SteamCMD with it). */
  isBusy(): boolean {
    return this.task !== null;
  }

  isRunning(): boolean {
    return this.state === 'running';
  }

  /** The server process exists: settings saved now apply only after a restart. */
  isActive(): boolean {
    return this.state === 'running' || this.state === 'starting' || this.state === 'stopping';
  }

  /** New settings were saved. A running server keeps the ones it started with. */
  settingsChanged(settings: ServerSettings): void {
    if (this.isActive()) return;
    this.settings = settings;
    this.log.statusChanged();
  }

  /** Runs a console command over RCON for other modules; null while the console is not connected. */
  async runCommand(command: string, timeoutMs = 15_000): Promise<string | null> {
    if (!this.rcon?.connected) return null;
    return this.rcon.command(command, timeoutMs);
  }

  async start(): Promise<void> {
    if (this.state !== 'stopped') {
      throw new ConflictException(
        this.state === 'not_installed' ? 'Спершу встанови сервер.' : 'Сервер уже працює або зайнятий.',
      );
    }
    this.state = 'starting';
    try {
      this.settings = await this.settingsService.load();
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
      child.on('error', (err) => this.log.write('panel', `Помилка процесу сервера: ${err.message}`));
      child.unref();

      const pid = child.pid!;
      await writeFile(paths.pidFile, String(pid));
      this.log.write(
        'panel',
        `Сервер запускається (PID ${pid}). Перший запуск генерує карту — це може зайняти 5–10 хвилин.`,
      );
      this.beginRun(pid, child);
      this.log.statusChanged();
    } catch (err) {
      this.state = 'stopped';
      this.log.statusChanged();
      throw new InternalServerErrorException(`Не вдалося запустити сервер: ${errorText(err)}`);
    }
  }

  async stop(): Promise<void> {
    if ((this.state !== 'running' && this.state !== 'starting') || this.pid === null) {
      throw new ConflictException('Сервер не запущено.');
    }
    const pid = this.pid;
    this.stopRequested = true;
    this.setState('stopping');

    if (this.rcon?.connected) {
      this.log.write('panel', 'Зберігаю світ і зупиняю сервер…');
      try {
        await this.rcon.command('server.save', 60_000);
      } catch (err) {
        this.log.write('panel', `Збереження не підтверджено: ${errorText(err)}`);
      }
      this.rcon?.send('quit');
      this.stopTimer = setTimeout(() => {
        this.log.write('panel', 'Сервер не зупинився за 2 хвилини — завершую процес примусово.');
        void killTree(pid);
      }, STOP_TIMEOUT_MS);
    } else {
      this.log.write('panel', 'Консоль сервера ще не підключена — завершую процес без збереження.');
      await killTree(pid);
    }
  }

  async restart(): Promise<void> {
    if (this.state !== 'running') throw new ConflictException('Сервер не запущено.');
    this.restartAfterStop = true;
    await this.stop();
  }

  async command(text: string): Promise<void> {
    const command = text.trim();
    if (!command) throw new BadRequestException('Порожня команда.');
    if (!this.rcon?.connected) throw new ConflictException('Консоль ще не підключена до сервера.');

    this.log.write('command', `> ${command}`);
    try {
      const output = await this.rcon.command(command);
      for (const line of output.split(/\r?\n/)) {
        if (line.trim()) this.log.write('reply', line);
      }
    } catch (err) {
      this.log.write('panel', `Команда не виконалась: ${errorText(err)}`);
    }
  }

  private beginTask(kind: TaskKind, state: ServerState): void {
    this.state = state;
    this.task = { kind, stage: 'Підготовка', progress: null };
    this.log.statusChanged();
  }

  /** Runs a background task; whatever happens, the server ends up stopped (or not installed). */
  private async runTask(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (err) {
      this.log.write('panel', `Помилка: ${errorText(err)}`);
    } finally {
      this.task = null;
      this.state = existsSync(paths.rustExe) ? 'stopped' : 'not_installed';
      this.log.statusChanged();
    }
  }

  private async updateRust(kind: 'install' | 'update'): Promise<void> {
    await this.steamcmd.ensureInstalled((text) => this.log.write('panel', text));
    this.setTask('Підключення до Steam', null);
    this.log.write(
      'panel',
      kind === 'install' ? 'Встановлюю сервер Rust через SteamCMD…' : 'Оновлюю сервер Rust через SteamCMD…',
    );

    const onLine = (text: string) => this.log.write('steamcmd', text);
    const onProgress = (stage: string, progress: number | null) => this.setTask(stage, progress);
    let result = await this.steamcmd.updateRust(onLine, onProgress);
    if (result === 'failed') {
      // The first run of SteamCMD updates itself and sometimes exits before the job.
      this.log.write('panel', 'SteamCMD не підтвердив успіх — пробую ще раз…');
      result = await this.steamcmd.updateRust(onLine, onProgress);
    }
    if (result === 'failed') {
      this.log.write('panel', 'Не вдалося встановити сервер. Подробиці — у рядках SteamCMD вище.');
      return;
    }
    this.log.write('panel', kind === 'install' ? 'Сервер встановлено.' : 'Сервер оновлено.');

    // New server files replace Oxide's patched ones, so put Oxide back.
    if (result === 'installed' && (await this.oxide.isWanted())) {
      this.task = { kind: 'oxide', stage: 'Підготовка', progress: null };
      this.log.statusChanged();
      this.log.write('panel', 'Оновлення Rust затерло Oxide — встановлюю його знову…');
      await this.installOxideFiles();
    }
  }

  private async installOxideFiles(): Promise<void> {
    await this.oxide.install(
      (text) => this.log.write('panel', text),
      (stage) => this.setTask(stage, null),
    );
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
    this.log.write('server', text);

    const mapImage = MAP_IMAGE_RE.exec(text);
    if (mapImage && this.settings) void this.saveCurrentMap(mapImage[1], this.settings);

    if (this.state === 'starting' && text.includes('Server startup complete')) {
      this.setState('running');
      this.log.write('panel', 'Сервер готовий — можна заходити.');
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
    this.log.write(
      'panel',
      expected ? 'Сервер зупинено.' : `Сервер несподівано завершив роботу${code !== null ? ` (код ${code})` : ''}.`,
    );
    this.log.statusChanged();

    if (this.restartAfterStop) {
      this.restartAfterStop = false;
      if (expected) {
        this.start().catch((err) => this.log.write('panel', errorText(err)));
      }
    }
  }

  private async ensureRcon(): Promise<void> {
    if (this.state !== 'running' || this.rcon?.connected || this.rconConnecting || !this.settings) return;
    this.rconConnecting = true;
    const { rconPort, rconPassword } = this.settings;
    const client = new RconClient(`ws://127.0.0.1:${rconPort}/${encodeURIComponent(rconPassword)}`, () => {
      if (this.state === 'running') this.log.write('panel', "Зв'язок із консоллю сервера втрачено, перепідключаюся…");
      this.log.statusChanged();
    });
    try {
      await client.connect();
      if (this.state !== 'running') {
        client.close();
        return;
      }
      this.rcon?.close();
      this.rcon = client;
      this.log.write('panel', 'Консоль підключено до сервера (RCON).');
      this.log.statusChanged();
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
        this.log.statusChanged();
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
    if (changed) this.log.statusChanged();
  }

  private async saveCurrentMap(imageUrl: string, settings: ServerSettings): Promise<void> {
    if (this.currentMap?.imageUrl === imageUrl) return;
    this.currentMap = { seed: settings.seed, size: settings.worldSize, imageUrl, capturedAt: new Date().toISOString() };
    this.log.statusChanged();
    await writeFile(paths.currentMap, JSON.stringify(this.currentMap, null, 2) + '\n', 'utf8').catch(() => {});
  }

  /** Resolves once `done()` holds, checking on every status change. */
  private waitFor(done: () => boolean, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (done()) return resolve();
      const check = () => {
        if (!done()) return;
        cleanup();
        resolve();
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('сервер не відповів вчасно'));
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        this.log.events.off('status', check);
      };
      this.log.events.on('status', check);
    });
  }

  private setState(state: ServerState): void {
    this.state = state;
    this.log.statusChanged();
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
