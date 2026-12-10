import { randomInt } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import type {
  BackupInfo,
  JobInfo,
  JobKind,
  MaintenanceOverview,
  Msg,
  Schedule,
  ScheduleRun,
  ScheduleTask,
  WipeKind,
} from '@rust-panel/shared';
import { paths } from '../config';
import { ConsoleService } from '../console/console.service';
import { stripBom } from '../lib/text';
import { conflict, errorMsg, msg, type MessageCode } from '../messages';
import { ServerService } from '../server/server.service';
import { SettingsService } from '../settings/settings.service';
import { UpdatesService } from '../updates/updates.service';
import { PanelUpdateService } from '../updates/panel-update.service';
import { BackupsService } from './backups.service';
import {
  chatText,
  dailyAround,
  defaultSchedule,
  dueOccurrence,
  nextOccurrence,
  sanitizeSchedule,
  wipesAround,
} from './schedule';

const TICK_MS = 30_000;
const HISTORY_SIZE = 30;
/** After an automatic update that did not go through, wait this long before trying again. */
const UPDATE_RETRY_MS = 60 * 60_000;

interface ScheduleState {
  lastRun: Partial<Record<ScheduleTask, string>>;
  history: ScheduleRun[];
}

type RunningJob = JobInfo & { cancelled: boolean };

const WIPED: Record<WipeKind, MessageCode> = {
  map: 'maintenance.wipedMap',
  blueprints: 'maintenance.wipedBlueprints',
  full: 'maintenance.wipedFull',
};

const hhmm = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Restarts, wipes, backups, restores and scheduled updates: one at a time, each optionally
 * counting down with warnings in the game's chat, and the schedule that starts them.
 */
@Injectable()
export class MaintenanceService implements OnModuleInit, OnApplicationShutdown {
  private job: RunningJob | null = null;
  private schedule: Schedule = defaultSchedule();
  private state: ScheduleState = { lastRun: {}, history: [] };
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;

  constructor(
    private readonly log: ConsoleService,
    private readonly server: ServerService,
    private readonly settings: SettingsService,
    private readonly backups: BackupsService,
    private readonly updates: UpdatesService,
    private readonly panelUpdate: PanelUpdateService,
  ) {
    // A restart of the panel would cut a wipe, backup or restore short.
    this.panelUpdate.addBlocker(() => (this.job ? msg('maintenance.busy') : null));
  }

  async onModuleInit(): Promise<void> {
    try {
      this.schedule = sanitizeSchedule(JSON.parse(stripBom(await readFile(paths.schedule, 'utf8'))));
    } catch {
      // No schedule yet: everything off.
    }
    try {
      const state = JSON.parse(stripBom(await readFile(paths.scheduleState, 'utf8'))) as Partial<ScheduleState>;
      this.state = { lastRun: state.lastRun ?? {}, history: Array.isArray(state.history) ? state.history : [] };
    } catch {
      // Nothing has run yet.
    }
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async overview(): Promise<MaintenanceOverview> {
    const now = new Date();
    const last = (task: ScheduleTask) => (this.state.lastRun[task] ? new Date(this.state.lastRun[task]!) : null);
    const iso = (date: Date | null) => date?.toISOString() ?? null;
    const s = this.schedule;
    const lastBackup = last('backups');
    return {
      job: this.job ? this.publicJob(this.job) : null,
      schedule: s,
      next: {
        restart: s.restart.enabled ? iso(nextOccurrence(dailyAround(now, s.restart.time), now, last('restart'))) : null,
        updates:
          s.updates.enabled && s.updates.when === 'time'
            ? iso(nextOccurrence(dailyAround(now, s.updates.time), now, last('updates')))
            : null,
        backups:
          s.backups.enabled
            ? new Date(Math.max(now.getTime(), (lastBackup?.getTime() ?? 0) + s.backups.everyHours * 3_600_000)).toISOString()
            : null,
        wipe: s.wipe.enabled ? iso(nextOccurrence(wipesAround(now, s.wipe), now, last('wipe'))) : null,
      },
      history: this.state.history,
      backups: await this.backups.list(),
      saveVersion: await this.backups.currentSaveVersion(),
    };
  }

  async saveSchedule(input: unknown): Promise<MaintenanceOverview> {
    this.schedule = sanitizeSchedule(input, this.schedule);
    await writeFile(paths.schedule, JSON.stringify(this.schedule, null, 2) + '\n', 'utf8');
    this.log.write('panel', msg('maintenance.scheduleSaved'));
    return this.overview();
  }

  // --- buttons ---

  restartNow(warn: boolean): void {
    if (!this.server.isRunning()) throw conflict('server.notRunning');
    this.start('restart', false, this.actionTime(warn), this.schedule.warnings.restartText, () => this.restartWork());
  }

  wipeNow(kind: WipeKind, newSeed: boolean, warn: boolean): void {
    if (!this.server.isInstalled()) throw conflict('server.installFirst');
    this.start('wipe', false, this.actionTime(warn), this.schedule.warnings.wipeText, () => this.wipeWork(kind, newSeed));
  }

  backupNow(): void {
    if (!this.server.isInstalled()) throw conflict('server.installFirst');
    this.start('backup', false, null, null, () => this.backupWork('manual'));
  }

  restore(name: string): void {
    this.start('restore', false, null, null, () => this.restoreWork(name));
  }

  async removeBackup(name: string): Promise<MaintenanceOverview> {
    if (this.job?.kind === 'restore') throw conflict('maintenance.busy');
    await this.backups.remove(name);
    this.log.write('panel', msg('maintenance.backupRemoved', { name }));
    return this.overview();
  }

  cancel(): void {
    if (this.job?.cancellable) this.job.cancelled = true;
  }

  // --- jobs ---

  /** Now, or in the longest warning time when asked to warn and someone is playing. */
  private actionTime(warn: boolean): Date | null {
    const lead = Math.max(0, ...this.schedule.warnings.minutes);
    return warn && lead > 0 && this.playersOnline() > 0 ? new Date(Date.now() + lead * 60_000) : null;
  }

  private start(
    kind: JobKind,
    scheduled: boolean,
    actionAt: Date | null,
    warnText: string | null,
    work: () => Promise<void>,
    task?: ScheduleTask,
  ): void {
    if (this.job) throw conflict('maintenance.busy');
    if (this.server.isBusy() || this.updates.status().applying) throw conflict('server.busyTask');
    if (this.panelUpdate.busy()) throw conflict('panelUpdate.inProgress');

    const job: RunningJob = {
      kind,
      stage: msg(actionAt ? 'maintenance.stage.waiting' : 'stage.preparing'),
      startedAt: new Date().toISOString(),
      actionAt: actionAt?.toISOString() ?? null,
      scheduled,
      cancellable: actionAt !== null,
      cancelled: false,
    };
    this.job = job;
    if (actionAt && (kind === 'restart' || kind === 'wipe' || kind === 'update')) {
      const planned = { restart: 'maintenance.restartPlanned', wipe: 'maintenance.wipePlanned', update: 'maintenance.updatePlanned' } as const;
      this.log.write('panel', msg(planned[kind], { time: hhmm(actionAt) }));
    }

    void (async () => {
      let result: ScheduleRun['result'] = 'done';
      let note: Msg | undefined;
      try {
        if (actionAt && !(await this.countdown(job, actionAt, warnText))) {
          result = 'cancelled';
          this.log.write('panel', msg('maintenance.cancelled'));
          return;
        }
        job.cancellable = false;
        await work();
      } catch (err) {
        result = 'failed';
        note = errorMsg(err);
        this.log.write('panel', note);
      } finally {
        this.job = null;
        if (task) await this.record(task, result, note);
      }
    })();
  }

  /** Waits until `actionAt`, warning players at each mark. False when called off. */
  private async countdown(job: RunningJob, actionAt: Date, text: string | null): Promise<boolean> {
    for (const minutes of this.schedule.warnings.minutes) {
      const mark = actionAt.getTime() - minutes * 60_000;
      // A mark already well past (started late, or a short lead) is not announced.
      if (mark < Date.now() - 30_000) continue;
      if (!(await this.waitUntil(job, mark))) return false;
      if (text && this.playersOnline() > 0) await this.say(text.replace('{minutes}', String(minutes)));
    }
    return this.waitUntil(job, actionAt.getTime());
  }

  private async waitUntil(job: RunningJob, time: number): Promise<boolean> {
    while (Date.now() < time) {
      if (job.cancelled) return false;
      await sleep(Math.min(1000, time - Date.now()));
    }
    return !job.cancelled;
  }

  private async restartWork(): Promise<void> {
    if (!this.server.isActive()) return;
    this.setStage(msg('stage.stoppingServer'));
    await this.server.stopAndWait();
    this.setStage(msg('stage.startingServer'));
    await this.server.start();
    this.log.write('panel', msg('maintenance.restarted'));
  }

  private async wipeWork(kind: WipeKind, newSeed: boolean): Promise<void> {
    const wasActive = this.server.isActive();
    if (wasActive) {
      this.setStage(msg('stage.stoppingServer'));
      await this.server.stopAndWait();
      if (this.server.isActive()) throw new Error('the server did not stop');
    }
    this.setStage(msg('maintenance.stage.wipe'));
    const backup = await this.backups.moveOutForWipe(kind);
    this.log.write('panel', msg(WIPED[kind], { backup: `backups/${backup}` }));
    if (newSeed) {
      const settings = await this.settings.load();
      const next = { ...settings, seed: randomInt(1, 2_147_483_647) };
      await this.settings.save(next);
      this.server.settingsChanged(next);
      this.log.write('panel', msg('settings.newWorld', { size: next.worldSize, seed: next.seed }));
    }
    if (wasActive) {
      this.setStage(msg('stage.startingServer'));
      await this.server.start();
    }
  }

  private async backupWork(kind: 'auto' | 'manual'): Promise<void> {
    if (this.server.isRunning()) {
      this.setStage(msg('maintenance.stage.saving'));
      await this.server.runCommand('server.save', 60_000).catch(() => null);
    }
    this.setStage(msg('maintenance.stage.backup'));
    const backup: BackupInfo = await this.backups.create(kind);
    if (kind === 'auto') await this.backups.prune(this.schedule.backups.keep);
    this.log.write('panel', msg('maintenance.backedUp', { name: backup.name, size: (backup.size / 1024 / 1024).toFixed(1) }));
  }

  private async restoreWork(name: string): Promise<void> {
    const wasActive = this.server.isActive();
    if (wasActive) {
      this.setStage(msg('stage.stoppingServer'));
      await this.server.stopAndWait();
      if (this.server.isActive()) throw new Error('the server did not stop');
    }
    this.setStage(msg('maintenance.stage.restore'));
    const { safety } = await this.backups.restore(name);
    this.server.settingsChanged(await this.settings.load());
    this.log.write('panel', msg('maintenance.restored', { name, safety: `backups/${safety}` }));
    if (wasActive) {
      this.setStage(msg('stage.startingServer'));
      await this.server.start();
    }
  }

  private async updateWork(): Promise<void> {
    this.setStage(msg('stage.preparing'));
    await this.updates.applyAndWait({ rust: true, oxide: true, plugins: true });
  }

  // --- the schedule ---

  private async tick(): Promise<void> {
    if (this.ticking || this.job || this.server.isBusy() || this.panelUpdate.busy()) return;
    this.ticking = true;
    try {
      const now = new Date();
      const s = this.schedule;
      const lead = Math.max(0, ...s.warnings.minutes) * 60_000;
      const last = (task: ScheduleTask) => (this.state.lastRun[task] ? new Date(this.state.lastRun[task]!) : null);

      if (s.wipe.enabled && this.server.isInstalled()) {
        const occ = dueOccurrence(wipesAround(now, s.wipe), now, lead, last('wipe'));
        if (occ) {
          await this.markRun('wipe', occ);
          const { kind, newSeed } = s.wipe;
          return this.startScheduled('wipe', 'wipe', occ, s.warnings.wipeText, () => this.wipeWork(kind, newSeed));
        }
      }

      if (s.restart.enabled) {
        const occ = dueOccurrence(dailyAround(now, s.restart.time), now, lead, last('restart'));
        if (occ) {
          await this.markRun('restart', occ);
          if (!this.server.isRunning()) return this.record('restart', 'skipped', msg('maintenance.skipStopped'));
          return this.startScheduled('restart', 'restart', occ, s.warnings.restartText, () => this.restartWork());
        }
      }

      if (s.updates.enabled) {
        const u = this.updates.status();
        if (u.available && !u.applying && !u.checking) {
          // Plugins reload on their own; only Rust and Oxide need the server stopped, and so a warning.
          const restarts = Boolean(u.rust?.updateAvailable || u.oxide?.updateAvailable) && this.server.isRunning();
          if (s.updates.when === 'asap') {
            const lastTry = last('updates');
            if (!lastTry || now.getTime() - lastTry.getTime() >= UPDATE_RETRY_MS) {
              await this.markRun('updates', now);
              const actionAt = restarts && this.playersOnline() > 0 && lead > 0 ? new Date(now.getTime() + lead) : null;
              return this.startScheduled('update', 'updates', actionAt, s.warnings.restartText, () => this.updateWork());
            }
          } else {
            const occ = dueOccurrence(dailyAround(now, s.updates.time), now, lead, last('updates'));
            if (occ) {
              await this.markRun('updates', occ);
              return this.startScheduled('update', 'updates', restarts ? occ : null, s.warnings.restartText, () =>
                this.updateWork(),
              );
            }
          }
        }
      }

      if (s.backups.enabled && this.server.isRunning()) {
        const lastBackup = last('backups');
        if (!lastBackup || now.getTime() - lastBackup.getTime() >= s.backups.everyHours * 3_600_000) {
          await this.markRun('backups', now);
          return this.startScheduled('backup', 'backups', null, null, () => this.backupWork('auto'));
        }
      }
    } finally {
      this.ticking = false;
    }
  }

  private startScheduled(
    kind: JobKind,
    task: ScheduleTask,
    actionAt: Date | null,
    warnText: string | null,
    work: () => Promise<void>,
  ): void {
    try {
      // A scheduled job waits for its time even with nobody online; the warnings go out only to players.
      this.start(kind, true, actionAt && actionAt.getTime() > Date.now() ? actionAt : null, warnText, work, task);
    } catch (err) {
      void this.record(task, 'skipped', errorMsg(err));
    }
  }

  private async markRun(task: ScheduleTask, at: Date): Promise<void> {
    this.state.lastRun[task] = at.toISOString();
    await this.saveState();
  }

  private async record(task: ScheduleTask, result: ScheduleRun['result'], note?: Msg): Promise<void> {
    this.state.history = [{ task, at: new Date().toISOString(), result, ...(note ? { note } : {}) }, ...this.state.history].slice(
      0,
      HISTORY_SIZE,
    );
    await this.saveState();
  }

  private async saveState(): Promise<void> {
    await writeFile(paths.scheduleState, JSON.stringify(this.state, null, 2) + '\n', 'utf8').catch(() => {});
  }

  // --- helpers ---

  private setStage(stage: Msg): void {
    if (this.job) this.job.stage = stage;
  }

  private publicJob(job: RunningJob): JobInfo {
    const { cancelled: _cancelled, ...info } = job;
    return { ...info };
  }

  private playersOnline(): number {
    return this.server.getStatus().server.info?.players ?? 0;
  }

  private async say(text: string): Promise<void> {
    await this.server.runCommand(`say "${chatText(text, '')}"`, 5000).catch(() => null);
  }
}
