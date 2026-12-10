import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import type { DesktopHost, Msg, PanelUpdateStatus } from '@rust-panel/shared';
import { PANEL_VERSION, paths, RELEASES_URL, USER_AGENT } from '../config';
import { ConsoleService } from '../console/console.service';
import { isNewer } from '../lib/versions';
import { badRequest, conflict, errorText, msg, type MessageCode } from '../messages';

/** The release's file for Windows (see .github/workflows/release.yml). */
const ASSET_NAME = 'RustPanel.exe';
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
/** A failed automatic install is tried again after this long, not on every check. */
const AUTO_RETRY_MS = 60 * 60_000;
/** How often an automatic install that had to wait (a wipe, an update) looks again. */
const AUTO_TICK_MS = 5 * 60_000;

interface Release {
  version: string;
  url: string;
  publishedAt: string | null;
  asset: { url: string; size: number; sha256: string } | null;
}

interface Stored {
  auto?: boolean;
  /** The version that ran last time, to say in the console that it was updated. */
  lastVersion?: string;
}

/** Something else is running that a restart of the panel would cut short; says what, or null. */
export type UpdateBlocker = () => Msg | null;

function desktopHost(): DesktopHost | null {
  return (globalThis as { rustPanelDesktopHost?: DesktopHost }).rustPanelDesktopHost ?? null;
}

/**
 * Rust Panel's own updates: the newest GitHub release, compared with this version. The Windows app
 * downloads the new exe next to itself, checks its size and SHA-256 against what GitHub publishes,
 * swaps it in and restarts. The Rust server is not touched: it runs on while the panel restarts.
 */
@Injectable()
export class PanelUpdateService implements OnModuleInit, OnApplicationShutdown {
  private release: Release | null = null;
  private auto = true;
  private stage: PanelUpdateStatus['stage'] = 'idle';
  private progress: number | null = null;
  private error: Msg | null = null;
  private lastAutoTry = 0;
  private announced: string | null = null;
  private readonly blockers: UpdateBlocker[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly log: ConsoleService) {}

  async onModuleInit(): Promise<void> {
    const stored = await this.readStored();
    this.auto = stored.auto ?? true;
    if (stored.lastVersion && stored.lastVersion !== PANEL_VERSION) {
      this.log.write('panel', msg('panelUpdate.updated', { from: stored.lastVersion, to: PANEL_VERSION }));
    }
    if (stored.lastVersion !== PANEL_VERSION) await this.writeStored({ ...stored, lastVersion: PANEL_VERSION });
    this.timer = setInterval(() => this.autoInstall(), AUTO_TICK_MS);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Other services say here when a restart of the panel must wait. */
  addBlocker(blocker: UpdateBlocker): void {
    this.blockers.push(blocker);
  }

  /** The panel is downloading or installing itself: nothing else should start now. */
  busy(): boolean {
    return this.stage !== 'idle';
  }

  status(): PanelUpdateStatus {
    const latest = this.release?.version ?? null;
    return {
      current: PANEL_VERSION,
      latest,
      available: latest !== null && isNewer(latest, PANEL_VERSION),
      releaseUrl: this.release?.url || null,
      publishedAt: this.release?.publishedAt ?? null,
      canInstall: desktopHost() !== null,
      auto: this.auto,
      stage: this.stage,
      progress: this.progress,
      error: this.error,
    };
  }

  /** Asks GitHub for the newest release. Throws when it does not answer. */
  async check(): Promise<void> {
    const res = await fetch(RELEASES_URL, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
    const data = (await res.json()) as {
      tag_name?: unknown;
      html_url?: unknown;
      published_at?: unknown;
      assets?: { name?: unknown; size?: unknown; digest?: unknown; browser_download_url?: unknown }[];
    };
    const version = typeof data.tag_name === 'string' ? data.tag_name.replace(/^v/, '') : '';
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('GitHub: the latest release has no version tag');
    const asset = (data.assets ?? []).find((a) => a.name === ASSET_NAME);
    const sha256 = typeof asset?.digest === 'string' ? /^sha256:([0-9a-f]{64})$/i.exec(asset.digest)?.[1] : undefined;
    this.release = {
      version,
      url: typeof data.html_url === 'string' ? data.html_url : '',
      publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
      asset:
        asset && typeof asset.browser_download_url === 'string' && typeof asset.size === 'number' && sha256
          ? { url: asset.browser_download_url, size: asset.size, sha256: sha256.toLowerCase() }
          : null,
    };

    if (this.status().available && this.announced !== version) {
      this.announced = version;
      this.log.write('panel', msg('panelUpdate.available', { version, current: PANEL_VERSION }));
    }
    this.autoInstall();
  }

  async setAuto(enabled: boolean): Promise<void> {
    this.auto = enabled;
    await this.writeStored({ ...(await this.readStored()), auto: enabled });
    this.log.write('panel', msg(enabled ? 'panelUpdate.autoOn' : 'panelUpdate.autoOff'));
    this.autoInstall();
  }

  /** Starts downloading and installing the new version in the background; `status()` follows it. */
  install(): void {
    const host = desktopHost();
    const release = this.release;
    if (!host) throw conflict('panelUpdate.cannotInstall');
    if (this.stage !== 'idle') throw conflict('panelUpdate.alreadyRunning');
    if (!release || !isNewer(release.version, PANEL_VERSION)) throw badRequest('panelUpdate.nothing');
    if (!release.asset) throw conflict('panelUpdate.noFile', { version: release.version });
    const blocked = this.blocked();
    if (blocked) throw conflict(blocked.code as MessageCode, blocked.params);

    this.stage = 'downloading';
    this.progress = 0;
    this.error = null;
    void this.run(host, release.version, release.asset);
  }

  /** When on: installs a new version as soon as nothing else is running. */
  private autoInstall(): void {
    const s = this.status();
    if (!this.auto || !s.available || !s.canInstall || s.stage !== 'idle' || !this.release?.asset) return;
    if (Date.now() - this.lastAutoTry < AUTO_RETRY_MS || this.blocked()) return;
    this.lastAutoTry = Date.now();
    try {
      this.install();
    } catch {
      // Tried again later.
    }
  }

  private blocked(): Msg | null {
    for (const blocker of this.blockers) {
      const reason = blocker();
      if (reason) return reason;
    }
    return null;
  }

  private async run(host: DesktopHost, version: string, asset: NonNullable<Release['asset']>): Promise<void> {
    const file = `${host.exePath}.download`;
    this.log.write('panel', msg('panelUpdate.downloading', { version }));
    try {
      await this.download(asset, file);
      this.stage = 'restarting';
      this.progress = null;
      this.log.write('panel', msg('panelUpdate.installing', { version }));
      // A moment for the page to show "restarting" before the panel goes away.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await host.installUpdate(file);
    } catch (err) {
      await rm(file, { force: true }).catch(() => {});
      this.stage = 'idle';
      this.progress = null;
      this.error = msg('panelUpdate.failed', { version, error: errorText(err) });
      this.log.write('panel', this.error);
    }
  }

  private async download(asset: NonNullable<Release['asset']>, file: string): Promise<void> {
    const res = await fetch(asset.url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const hash = createHash('sha256');
    let received = 0;
    const count = new Transform({
      transform: (chunk: Buffer, _encoding, done) => {
        hash.update(chunk);
        received += chunk.length;
        this.progress = Math.min(1, received / asset.size);
        done(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body as WebReadableStream<Uint8Array>), count, createWriteStream(file));
    const sha256 = hash.digest('hex');
    if (received !== asset.size || sha256 !== asset.sha256) {
      throw new Error(
        `the file does not match the release (${received} of ${asset.size} bytes, SHA-256 ${sha256.slice(0, 12)}…)`,
      );
    }
  }

  private async readStored(): Promise<Stored> {
    try {
      const data = JSON.parse(await readFile(paths.panelUpdate, 'utf8')) as Stored;
      return {
        ...(typeof data.auto === 'boolean' ? { auto: data.auto } : {}),
        ...(typeof data.lastVersion === 'string' ? { lastVersion: data.lastVersion } : {}),
      };
    } catch {
      return {};
    }
  }

  private async writeStored(stored: Stored): Promise<void> {
    await writeFile(paths.panelUpdate, JSON.stringify(stored, null, 2) + '\n', 'utf8').catch(() => {});
  }
}
