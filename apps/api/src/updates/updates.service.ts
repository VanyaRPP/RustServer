import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import type { Msg, OxideUpdateInfo, PluginUpdateInfo, RustUpdateInfo, UpdatesStatus } from '@rust-panel/shared';
import { ConsoleService } from '../console/console.service';
import { badRequest, conflict, errorMsg, errorText, msg } from '../messages';
import { isNewer } from '../lib/versions';
import { OxideService } from '../oxide/oxide.service';
import { PluginsService } from '../plugins/plugins.service';
import { findPluginByName } from '../plugins/umod';
import { ServerService } from '../server/server.service';
import { SteamCmdService } from '../steamcmd/steamcmd.service';
import { PanelUpdateService } from './panel-update.service';

const FIRST_CHECK_MS = 20_000;
const CHECK_EVERY_MS = 60 * 60_000;


export interface ApplyParts {
  rust: boolean;
  oxide: boolean;
  plugins: boolean;
}

/**
 * Checks for new Rust builds (SteamCMD), Oxide releases (GitHub) and plugin
 * releases (uMod), and applies them in order: stop the server, update Rust
 * (which puts Oxide back), update Oxide, update plugins, start the server again.
 */
@Injectable()
export class UpdatesService implements OnModuleInit, OnApplicationShutdown {
  private checking = false;
  private applying = false;
  private run: Promise<void> | null = null;
  private stage: Msg | null = null;
  private checkedAt: string | null = null;
  private errors: Msg[] = [];
  private rust: RustUpdateInfo | null = null;
  private oxideInfo: OxideUpdateInfo | null = null;
  private plugins: PluginUpdateInfo[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(
    private readonly log: ConsoleService,
    private readonly server: ServerService,
    private readonly steamcmd: SteamCmdService,
    private readonly oxide: OxideService,
    private readonly pluginsService: PluginsService,
    private readonly panel: PanelUpdateService,
  ) {
    // A restart of the panel would cut an update or a SteamCMD run short.
    this.panel.addBlocker(() =>
      this.applying ? msg('updates.alreadyRunning') : this.server.isBusy() ? msg('server.busyTask') : null,
    );
    // A plugin was updated or removed: it no longer needs an update.
    this.log.events.on('plugin-changed', (name: string) => {
      this.plugins = this.plugins.filter((p) => p.name !== name);
    });
  }

  onModuleInit(): void {
    const check = () => void this.check().catch(() => null);
    this.timers.push(setTimeout(check, FIRST_CHECK_MS), setInterval(check, CHECK_EVERY_MS));
  }

  onApplicationShutdown(): void {
    for (const timer of this.timers) clearTimeout(timer);
  }

  status(): UpdatesStatus {
    return {
      checking: this.checking,
      applying: this.applying,
      stage: this.stage,
      checkedAt: this.checkedAt,
      errors: this.errors,
      rust: this.rust,
      oxide: this.oxideInfo,
      plugins: this.plugins,
      available: Boolean(this.rust?.updateAvailable || this.oxideInfo?.updateAvailable || this.plugins.length),
      panel: this.panel.status(),
    };
  }

  async check(): Promise<UpdatesStatus> {
    if (this.checking || this.applying) return this.status();
    this.checking = true;
    const hadUpdates = this.status().available;
    const errors: Msg[] = [];
    try {
      const [rust, oxide, plugins] = await Promise.all([
        this.panel.check().catch((err) => {
          errors.push(msg('updates.checkFailedPanel', { error: errorText(err) }));
        }),
        this.checkRust().catch((err) => {
          errors.push(msg('updates.checkFailedRust', { error: errorText(err) }));
          return this.rust;
        }),
        this.checkOxide().catch((err) => {
          errors.push(msg('updates.checkFailedOxide', { error: errorText(err) }));
          return this.oxideInfo;
        }),
        this.checkPlugins().catch((err) => {
          errors.push(msg('updates.checkFailedPlugins', { error: errorText(err) }));
          return this.plugins;
        }),
      ]).then(([, ...rest]) => rest);
      this.rust = rust;
      this.oxideInfo = oxide;
      this.plugins = plugins;
      this.errors = errors;
      this.checkedAt = new Date().toISOString();
    } finally {
      this.checking = false;
    }

    const now = this.status();
    if (now.available && !hadUpdates) this.log.write('panel', msg('updates.available', { list: this.describe() }));
    return now;
  }

  /** Starts "update all" in the background; `status().stage` follows it. */
  apply(parts: ApplyParts): void {
    if (this.applying) throw conflict('updates.alreadyRunning');
    if (this.checking) throw conflict('updates.checking');
    if (this.server.isBusy()) throw conflict('server.busyTask');
    if (this.panel.busy()) throw conflict('panelUpdate.inProgress');

    const rust = parts.rust && Boolean(this.rust?.updateAvailable);
    const oxide = parts.oxide && Boolean(this.oxideInfo?.updateAvailable);
    const plugins = parts.plugins ? this.plugins : [];
    if (!rust && !oxide && plugins.length === 0) {
      throw badRequest('updates.nothing');
    }

    this.applying = true;
    this.stage = msg('stage.preparing');
    this.run = this.runApply(rust, oxide, plugins);
  }

  /** Like apply(), but resolves when the update is over (the schedule waits for it). */
  async applyAndWait(parts: ApplyParts): Promise<void> {
    this.apply(parts);
    await this.run;
  }

  private async runApply(rust: boolean, oxide: boolean, plugins: PluginUpdateInfo[]): Promise<void> {
    // Rust and Oxide replace files the running server holds open; plugins reload on the fly.
    const restart = (rust || oxide) && this.server.isActive();
    this.log.write('panel', msg('updates.applying', { list: this.describe(rust, oxide, plugins) }));
    try {
      if (restart) {
        this.setStage(msg('stage.stoppingServer'));
        await this.server.stopAndWait();
      }
      if (rust) {
        this.setStage(msg('stage.updatingRust'));
        await this.server.updateAndWait();
        const build = await this.steamcmd.installedRustBuild();
        if (build !== this.rust?.latestBuild) throw new Error('Rust was not updated; see the SteamCMD lines in the console');
      }
      if (oxide) {
        // A Rust update has already put the newest Oxide back.
        const current = await this.oxide.status();
        if (current.version !== this.oxideInfo?.latest) {
          this.setStage(msg('stage.updatingOxide'));
          await this.server.installOxideAndWait();
        }
      }
      for (const plugin of plugins) {
        this.setStage(msg('stage.updatingPlugin', { title: plugin.title }));
        await this.pluginsService.install(plugin.slug);
      }
      this.log.write('panel', msg('updates.done'));
    } catch (err) {
      this.log.write('panel', msg('updates.aborted', { error: errorText(err) }));
    } finally {
      // Whatever happened, bring the server back if it was running.
      if (restart && !this.server.isActive() && this.server.isInstalled()) {
        this.setStage(msg('stage.startingServer'));
        await this.server.start().catch((err) => this.log.write('panel', errorMsg(err)));
      }
      this.applying = false;
      this.stage = null;
      await this.check().catch(() => null);
    }
  }

  private async checkRust(): Promise<RustUpdateInfo | null> {
    if (!this.server.isInstalled()) return null;
    // SteamCMD is busy installing or updating; keep the last answer.
    if (this.server.isBusy()) return this.rust;
    const installedBuild = await this.steamcmd.installedRustBuild();
    const latest = await this.steamcmd.latestRustBuild();
    return {
      installedBuild,
      latestBuild: latest.buildId,
      releasedAt: latest.updatedAt,
      updateAvailable: installedBuild !== null && installedBuild !== latest.buildId,
    };
  }

  private async checkOxide(): Promise<OxideUpdateInfo | null> {
    const status = await this.oxide.status();
    if (!status.installed) return null;
    const latest = await this.oxide.latestVersion();
    if (latest === null) throw new Error('GitHub did not answer');
    return {
      installed: status.version,
      latest,
      updateAvailable: status.version !== null && isNewer(latest, status.version),
    };
  }

  private async checkPlugins(): Promise<PluginUpdateInfo[]> {
    const updates: PluginUpdateInfo[] = [];
    // One at a time, to go easy on uMod.
    for (const plugin of await this.pluginsService.readInstalled()) {
      if (!plugin.version) continue;
      const found = await findPluginByName(plugin.name);
      if (found && isNewer(found.version, plugin.version)) {
        updates.push({ name: plugin.name, title: plugin.title, slug: found.slug, installed: plugin.version, latest: found.version });
      }
    }
    return updates;
  }

  private describe(
    rust = Boolean(this.rust?.updateAvailable),
    oxide = Boolean(this.oxideInfo?.updateAvailable),
    plugins = this.plugins,
  ): string {
    const parts: string[] = [];
    if (rust) parts.push(`Rust ${this.rust?.latestBuild}`);
    if (oxide) parts.push(`Oxide ${this.oxideInfo?.latest}`);
    for (const plugin of plugins) parts.push(`${plugin.title} ${plugin.latest}`);
    return parts.join(', ');
  }

  private setStage(stage: Msg): void {
    this.stage = stage;
    this.log.statusChanged();
  }
}
