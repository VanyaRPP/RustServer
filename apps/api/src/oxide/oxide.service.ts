import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import type { Msg, OxideStatus } from '@rust-panel/shared';
import { USER_AGENT, paths } from '../config';
import { extractZip } from '../lib/processes';
import { msg } from '../messages';
import { platform } from '../platform';

// uMod's own download link (umod.org/games/rust/download) redirects to these GitHub releases.
const RELEASE_API = 'https://api.github.com/repos/OxideMod/Oxide.Rust/releases/latest';
// Each release has a build per system: Oxide.Rust.zip for Windows, Oxide.Rust-linux.zip for Linux.
const LATEST_ZIP = `https://github.com/OxideMod/Oxide.Rust/releases/latest/download/${platform.oxideAsset}`;

interface Manifest {
  version: string | null;
  installedAt: string;
}

/**
 * Oxide (uMod), the framework that runs plugins. Its zip holds
 * RustDedicated_Data/Managed/*.dll, unpacked over the server's own files, so
 * every Rust update through SteamCMD wipes it and it has to be installed again.
 */
@Injectable()
export class OxideService {
  async status(): Promise<OxideStatus> {
    const manifest = await this.readManifest();
    return {
      installed: manifest !== null && existsSync(paths.oxideCoreDll),
      version: manifest?.version ?? null,
    };
  }

  /** The latest Oxide release tag on GitHub; null if GitHub does not answer. */
  async latestVersion(): Promise<string | null> {
    return (await this.latestRelease()).version;
  }

  /** Oxide was installed through the panel, so it should come back after Rust updates. */
  async isWanted(): Promise<boolean> {
    return (await this.readManifest()) !== null;
  }

  /**
   * Marks Oxide as wanted without installing it (an imported server used it):
   * installing or updating Rust then puts Oxide in.
   */
  async markWanted(): Promise<void> {
    if (await this.isWanted()) return;
    const manifest: Manifest = { version: null, installedAt: '' };
    await writeFile(paths.oxideManifest, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }

  /** Downloads the latest Oxide release and unpacks it over the server. The server must be stopped. */
  async install(log: (message: Msg) => void, onStage: (stage: Msg) => void): Promise<void> {
    onStage(msg('stage.findingRelease'));
    const { url, version } = await this.latestRelease();

    onStage(msg('stage.downloading'));
    log(msg('oxide.downloading', { version: version ?? '' }));
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) throw new Error(`could not download Oxide (HTTP ${res.status})`);
    await mkdir(paths.downloads, { recursive: true });
    const zip = path.join(paths.downloads, platform.oxideAsset);
    await writeFile(zip, Buffer.from(await res.arrayBuffer()));

    onStage(msg('stage.unpacking'));
    try {
      await extractZip(zip, paths.rust);
    } finally {
      await rm(zip, { force: true });
    }
    if (!existsSync(paths.oxideCoreDll)) throw new Error('no Oxide.Core.dll after unpacking');

    const manifest: Manifest = { version, installedAt: new Date().toISOString() };
    await writeFile(paths.oxideManifest, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    await mkdir(paths.oxidePlugins, { recursive: true });
    log(msg('oxide.installed', { version: version ?? '' }));
  }

  /** The latest release's download link and tag; falls back to GitHub's "latest" link. */
  private async latestRelease(): Promise<{ url: string; version: string | null }> {
    try {
      const res = await fetch(RELEASE_API, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': USER_AGENT },
      });
      if (res.ok) {
        const release = (await res.json()) as {
          tag_name?: string;
          assets?: { name: string; browser_download_url: string }[];
        };
        const asset = release.assets?.find((a) => a.name === platform.oxideAsset);
        if (asset) return { url: asset.browser_download_url, version: release.tag_name ?? null };
      }
    } catch {
      // Fall back below.
    }
    return { url: LATEST_ZIP, version: null };
  }

  private async readManifest(): Promise<Manifest | null> {
    try {
      return JSON.parse(await readFile(paths.oxideManifest, 'utf8')) as Manifest;
    } catch {
      return null;
    }
  }
}
