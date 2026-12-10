import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import type { BackupInfo, BackupKind, WipeKind } from '@rust-panel/shared';
import { paths } from '../config';
import { badRequest, notFound } from '../messages';
import { SettingsService } from '../settings/settings.service';
import { backupWorthy, describeSave, wipeFiles } from './world-files';

/** world-20261210-063000, wipe-…, restore-… in runtime/backups. */
const NAME_RE = /^(world|wipe|restore)-\d{8}-\d{6}$/;
const MANIFEST = 'backup.json';

interface Manifest {
  kind: BackupKind;
  createdAt: string;
  identity: string;
  worldSize: number | null;
  seed: number | null;
  saveVersion: number | null;
}

function stamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

async function folderSize(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await folderSize(full);
    else if (entry.isFile()) total += (await stat(full)).size;
  }
  return total;
}

/**
 * Copies of the world in runtime/backups/<name>/: `world/` (the files of server/<identity>, without
 * caches rebuilt from the seed), `oxide/` (plugins' config and data) and backup.json. Wipes and
 * restores move what they replace into one too, so nothing is ever lost without a copy.
 */
@Injectable()
export class BackupsService {
  constructor(private readonly settings: SettingsService) {}

  async list(): Promise<BackupInfo[]> {
    const result: BackupInfo[] = [];
    for (const name of await readdir(paths.backups).catch(() => [] as string[])) {
      if (!NAME_RE.test(name)) continue;
      const dir = path.join(paths.backups, name);
      try {
        const m = JSON.parse(await readFile(path.join(dir, MANIFEST), 'utf8')) as Manifest;
        result.push({
          name,
          kind: m.kind,
          createdAt: m.createdAt,
          size: await folderSize(dir),
          worldSize: m.worldSize,
          seed: m.seed,
          saveVersion: m.saveVersion,
          withPlugins: existsSync(path.join(dir, 'oxide')),
        });
      } catch {
        // Not one of ours, or half written.
      }
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** The save format of the current world; null when there is none. */
  async currentSaveVersion(): Promise<number | null> {
    const names = await readdir(await this.worldDir()).catch(() => [] as string[]);
    const versions = names.map(describeSave).filter((s) => s !== null).map((s) => s.saveVersion);
    return versions.length ? Math.max(...versions) : null;
  }

  /** Copies the world and the plugins' data. The caller saves the world first if the server runs. */
  async create(kind: 'auto' | 'manual'): Promise<BackupInfo> {
    const world = await this.worldDir();
    const dir = path.join(paths.backups, `world-${stamp()}`);
    await mkdir(dir, { recursive: true });
    try {
      if (existsSync(world)) {
        await cp(world, path.join(dir, 'world'), {
          recursive: true,
          // Folders (cfg/) whole; files only if worth keeping.
          filter: (source) => source === world || path.dirname(source) !== world || backupWorthy(path.basename(source)),
        });
      }
      for (const part of ['data', 'config']) {
        const source = path.join(paths.oxideRoot, part);
        if (existsSync(source)) {
          await cp(source, path.join(dir, 'oxide', part), { recursive: true, filter: (s) => !s.endsWith('.bak') });
        }
      }
      await this.writeManifest(dir, kind, path.join(dir, 'world'));
    } catch (err) {
      await rm(dir, { recursive: true, force: true });
      throw err;
    }
    return (await this.list()).find((b) => b.name === path.basename(dir))!;
  }

  /** Moves out what a wipe of this kind removes; the server must be stopped. Returns the backup's name. */
  async moveOutForWipe(kind: WipeKind): Promise<string> {
    const world = await this.worldDir();
    const names = await readdir(world).catch(() => [] as string[]);
    const dir = path.join(paths.backups, `wipe-${stamp()}`);
    await mkdir(path.join(dir, 'world'), { recursive: true });
    for (const name of wipeFiles(names, kind)) {
      await rename(path.join(world, name), path.join(dir, 'world', name));
    }
    await this.writeManifest(dir, 'wipe', path.join(dir, 'world'));
    return path.basename(dir);
  }

  /**
   * Puts a backup in place; the server must be stopped. What it replaces goes into a "restore"
   * backup first. Settings get the backup's map size and seed, or Rust would make a new map.
   */
  async restore(name: string): Promise<{ safety: string }> {
    const dir = this.dirOf(name);
    const manifest = JSON.parse(await readFile(path.join(dir, MANIFEST), 'utf8')) as Manifest;
    const world = await this.worldDir();

    const safety = path.join(paths.backups, `restore-${stamp()}`);
    await mkdir(path.join(safety, 'world'), { recursive: true });
    for (const file of wipeFiles(await readdir(world).catch(() => [] as string[]), 'full')) {
      await rename(path.join(world, file), path.join(safety, 'world', file));
    }
    const withPlugins = existsSync(path.join(dir, 'oxide'));
    if (withPlugins) {
      for (const part of ['data', 'config']) {
        const current = path.join(paths.oxideRoot, part);
        if (existsSync(current)) {
          await mkdir(path.join(safety, 'oxide'), { recursive: true });
          await rename(current, path.join(safety, 'oxide', part));
        }
      }
    }
    await this.writeManifest(safety, 'restore', path.join(safety, 'world'));

    await mkdir(world, { recursive: true });
    // cfg/ (admins and bans) stays as it is now: a backup brings back the world, not who is banned.
    await cp(path.join(dir, 'world'), world, {
      recursive: true,
      filter: (source) => path.basename(source) !== 'cfg' || path.dirname(source) !== path.join(dir, 'world'),
    });
    if (withPlugins) {
      for (const part of ['data', 'config']) {
        const source = path.join(dir, 'oxide', part);
        if (existsSync(source)) await cp(source, path.join(paths.oxideRoot, part), { recursive: true });
      }
    }

    if (manifest.worldSize && manifest.seed) {
      const settings = await this.settings.load();
      if (settings.worldSize !== manifest.worldSize || settings.seed !== manifest.seed) {
        await this.settings.save({ ...settings, worldSize: manifest.worldSize, seed: manifest.seed });
      }
    }
    return { safety: path.basename(safety) };
  }

  async remove(name: string): Promise<void> {
    await rm(this.dirOf(name), { recursive: true, force: true });
  }

  /** Keeps the newest `keep` automatic backups. */
  async prune(keep: number): Promise<void> {
    const auto = (await this.list()).filter((b) => b.kind === 'auto');
    for (const old of auto.slice(keep)) await this.remove(old.name);
  }

  private dirOf(name: string): string {
    if (!NAME_RE.test(name)) throw badRequest('backups.badName');
    const dir = path.join(paths.backups, name);
    if (!existsSync(path.join(dir, MANIFEST))) throw notFound('backups.notFound');
    return dir;
  }

  private async worldDir(): Promise<string> {
    return path.join(paths.serverData, (await this.settings.load()).identity);
  }

  private async writeManifest(dir: string, kind: BackupKind, worldCopy: string): Promise<void> {
    const settings = await this.settings.load();
    const save = (await readdir(worldCopy).catch(() => [] as string[])).map(describeSave).find((s) => s !== null);
    const manifest: Manifest = {
      kind,
      createdAt: new Date().toISOString(),
      identity: settings.identity,
      worldSize: save?.worldSize ?? null,
      seed: save?.seed ?? null,
      saveVersion: save?.saveVersion ?? null,
    };
    await writeFile(path.join(dir, MANIFEST), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }
}
