import { existsSync } from 'node:fs';
import { cp, lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { ExportFile, ImportPreview, ImportResult, TransferManifest } from '@rust-panel/shared';
import { PANEL_VERSION, paths } from '../config';
import { ConsoleService } from '../console/console.service';
import { createZip, extractZip } from '../lib/processes';
import { badRequest, conflict, msg, notFound, PanelException } from '../messages';
import { OxideService } from '../oxide/oxide.service';
import { PluginsService } from '../plugins/plugins.service';
import { ServerService } from '../server/server.service';
import { sanitizeGameRules } from '../settings/game-rules';
import { SettingsService, type ServerSettings } from '../settings/settings.service';
import { SteamCmdService } from '../steamcmd/steamcmd.service';

const FORMAT = 'rust-panel-export';
const FORMAT_VERSION = 1;
const EXPORT_NAME_RE = /^[A-Za-z0-9._-]{1,120}\.zip$/;
const IMPORT_ID_RE = /^[0-9]{8}-[0-9]{6}-[0-9]{3}$/;
const IDENTITY_RE = /^[A-Za-z0-9_-]{1,32}$/;
/** Parts of the oxide folder that make up a server's plugins. Logs stay behind. */
const OXIDE_PARTS = ['plugins', 'config', 'data', 'lang', 'oxide.config.json'];
/**
 * Not exported from the world folder: caches Rust rebuilds from the seed (map, navmesh,
 * occlusion…), older save copies, and files tied to this machine.
 */
const WORLD_SKIP_RE =
  /\.(map|navmesh)$|_(occlusion|oceanpatrol)_\d+\.dat$|\.sav\.\d+$|^companion\.id$|^Log\.EAC\.txt$|^command_history$/i;
const ADMIN_FILES = ['users.cfg', 'bans.cfg'];

/** 20261210-031530-123: sorts by time, safe as a file name. */
function stamp(date = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return (
    `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-` +
    `${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}-${p(date.getMilliseconds(), 3)}`
  );
}

/** ASCII bit of a server name for the file name (a name without Latin letters gives nothing, hence the fallback). */
function slug(text: string): string {
  return (
    text
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'server'
  );
}

/** Copies a file or folder, skipping links (an archive must not point outside itself). */
async function copyTree(from: string, to: string, skip: (name: string) => boolean = () => false): Promise<void> {
  await cp(from, to, {
    recursive: true,
    errorOnExist: false,
    force: true,
    filter: async (source) => {
      if (skip(path.basename(source))) return false;
      return !(await lstat(source)).isSymbolicLink();
    },
  });
}

/**
 * Export and import of a server for a friend: settings, Oxide plugins with their
 * configs and data, optionally admins/bans and the world. Never the game files,
 * the RCON password or the RustMaps key.
 */
@Injectable()
export class TransferService implements OnModuleInit {
  constructor(
    private readonly log: ConsoleService,
    private readonly server: ServerService,
    private readonly settings: SettingsService,
    private readonly oxide: OxideService,
    private readonly plugins: PluginsService,
    private readonly steamcmd: SteamCmdService,
  ) {}

  /** Leftovers of an interrupted export or import. */
  async onModuleInit(): Promise<void> {
    for (const entry of await readdir(paths.exports).catch(() => [] as string[])) {
      if (entry.startsWith('.staging-')) await rm(path.join(paths.exports, entry), { recursive: true, force: true });
    }
    await rm(paths.imports, { recursive: true, force: true });
  }

  async listExports(): Promise<ExportFile[]> {
    const files: ExportFile[] = [];
    for (const name of await readdir(paths.exports).catch(() => [] as string[])) {
      if (!EXPORT_NAME_RE.test(name)) continue;
      const s = await stat(path.join(paths.exports, name));
      files.push({ name, size: s.size, createdAt: s.mtime.toISOString() });
    }
    return files.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  exportPath(name: string): string {
    if (!EXPORT_NAME_RE.test(name)) throw badRequest('transfer.badName');
    const file = path.join(paths.exports, name);
    if (!existsSync(file)) throw notFound('transfer.notFound');
    return file;
  }

  async deleteExport(name: string): Promise<void> {
    await rm(this.exportPath(name));
  }

  async createExport(options: { world: boolean; admins: boolean }): Promise<ExportFile> {
    if (this.server.isBusy()) throw conflict('server.busyTask');
    const current = await this.settings.load();
    if (!IDENTITY_RE.test(current.identity)) throw conflict('transfer.badIdentity');

    if (options.world && this.server.isRunning()) {
      // Get what is in memory onto disk first.
      this.log.write('panel', msg('transfer.savingWorld'));
      await this.server.runCommand('server.save', 60_000).catch(() => null);
    }

    const id = stamp();
    const staging = path.join(paths.exports, `.staging-${id}`);
    await mkdir(staging, { recursive: true });
    try {
      // Settings without the RCON password: the friend's panel makes its own.
      const { rconPassword: _secret, ...shared } = current;
      await writeFile(path.join(staging, 'settings.json'), JSON.stringify(shared, null, 2) + '\n', 'utf8');

      for (const part of OXIDE_PARTS) {
        const from = path.join(paths.oxideRoot, part);
        if (existsSync(from)) await copyTree(from, path.join(staging, 'oxide', part), (n) => n.endsWith('.bak'));
      }

      const serverDir = path.join(paths.serverData, current.identity);
      const target = path.join(staging, 'server', current.identity);
      if (options.world && existsSync(serverDir)) {
        await copyTree(serverDir, target, (n) => WORLD_SKIP_RE.test(n));
        if (!options.admins) for (const f of ADMIN_FILES) await rm(path.join(target, 'cfg', f), { force: true });
      } else if (options.admins) {
        for (const f of ADMIN_FILES) {
          const from = path.join(serverDir, 'cfg', f);
          if (existsSync(from)) await copyTree(from, path.join(target, 'cfg', f));
        }
      }

      const oxide = await this.oxide.status();
      const manifest: TransferManifest = {
        format: FORMAT,
        formatVersion: FORMAT_VERSION,
        createdAt: new Date().toISOString(),
        panelVersion: PANEL_VERSION,
        server: {
          hostname: current.hostname,
          worldSize: current.worldSize,
          seed: current.seed,
          maxPlayers: current.maxPlayers,
          identity: current.identity,
        },
        rustBuild: await this.steamcmd.installedRustBuild(),
        oxide: { wanted: await this.oxide.isWanted(), version: oxide.version },
        plugins: (await this.plugins.readInstalled()).map((p) => ({ name: p.name, title: p.title, version: p.version })),
        includes: { world: options.world, admins: options.admins },
      };
      await writeFile(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

      const name = `rust-${slug(current.hostname)}-${id.slice(0, 15)}.zip`;
      const zip = path.join(paths.exports, name);
      await createZip(zip, staging, await readdir(staging));
      const s = await stat(zip);
      this.log.write('panel', msg('transfer.exported', { name, size: (s.size / 1024 / 1024).toFixed(1) }));
      return { name, size: s.size, createdAt: s.mtime.toISOString() };
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }

  /** Unpacks an uploaded archive and checks it; nothing is changed until it is applied. */
  async stageImport(uploadedZip: string): Promise<ImportPreview> {
    // One staged import at a time: drop earlier ones, but not the upload in hand.
    for (const entry of await readdir(paths.imports).catch(() => [] as string[])) {
      const full = path.join(paths.imports, entry);
      if (full !== uploadedZip) await rm(full, { recursive: true, force: true });
    }
    const id = stamp();
    const dir = this.stagedDir(id);
    try {
      await mkdir(dir, { recursive: true });
      await extractZip(uploadedZip, dir);
    } catch (err) {
      await rm(dir, { recursive: true, force: true });
      // A message of our own (no unzip on this Linux machine) says more than "not an archive".
      if (err instanceof PanelException) throw err;
      throw badRequest('transfer.notArchive');
    } finally {
      await rm(uploadedZip, { force: true });
    }
    try {
      return { id, manifest: await this.readManifest(dir) };
    } catch (err) {
      await rm(dir, { recursive: true, force: true });
      throw err;
    }
  }

  async discardImport(id: string): Promise<void> {
    await rm(this.stagedDir(id), { recursive: true, force: true });
  }

  /**
   * Puts the staged archive in place. Everything it replaces is moved to
   * runtime/backups/import-<time>/ first. The server must not be running.
   */
  async applyImport(id: string): Promise<ImportResult> {
    if (this.server.isActive() || this.server.isBusy()) {
      throw conflict('transfer.stopFirst');
    }
    const dir = this.stagedDir(id);
    if (!existsSync(dir)) throw notFound('transfer.gone');
    const manifest = await this.readManifest(dir);

    const backupName = `import-${stamp()}`;
    const backup = path.join(paths.backups, backupName);
    await mkdir(backup, { recursive: true });

    // Settings: the friend's values, this machine's RCON password.
    const current = await this.settings.load();
    const incoming = JSON.parse(await readFile(path.join(dir, 'settings.json'), 'utf8')) as Partial<ServerSettings>;
    const merged = this.mergeSettings(current, incoming);
    await writeFile(path.join(backup, 'settings.json'), JSON.stringify(current, null, 2) + '\n', 'utf8');
    await this.settings.save(merged);

    // Plugins, their configs and data.
    for (const part of OXIDE_PARTS) {
      const from = path.join(dir, 'oxide', part);
      if (!existsSync(from)) continue;
      const to = path.join(paths.oxideRoot, part);
      if (existsSync(to)) {
        await mkdir(path.join(backup, 'oxide'), { recursive: true });
        await rename(to, path.join(backup, 'oxide', part));
      }
      await copyTree(from, to);
    }

    // World and/or admins.
    const serverFrom = path.join(dir, 'server', merged.identity);
    const serverTo = path.join(paths.serverData, merged.identity);
    if (manifest.includes.world && existsSync(serverFrom)) {
      if (existsSync(serverTo)) {
        await mkdir(path.join(backup, 'server'), { recursive: true });
        await rename(serverTo, path.join(backup, 'server', merged.identity));
      }
      await copyTree(serverFrom, serverTo);
    } else if (manifest.includes.admins) {
      for (const f of ADMIN_FILES) {
        const from = path.join(serverFrom, 'cfg', f);
        if (!existsSync(from)) continue;
        const to = path.join(serverTo, 'cfg', f);
        if (existsSync(to)) await copyTree(to, path.join(backup, 'server', merged.identity, 'cfg', f));
        await copyTree(from, to);
      }
    }

    await rm(dir, { recursive: true, force: true });
    this.server.settingsChanged(merged);

    // Oxide: wanted from now on; installed right away if the game is already here.
    let installingOxide = false;
    if (manifest.oxide.wanted) {
      await this.oxide.markWanted();
      if (this.server.isInstalled() && !(await this.oxide.status()).installed) {
        await this.server.installOxide().catch(() => null);
        installingOxide = true;
      }
    }

    const relBackup = path.relative(path.dirname(paths.backups), backup).split(path.sep).join('/');
    this.log.write(
      'panel',
      msg('transfer.imported', {
        hostname: manifest.server.hostname,
        plugins: manifest.plugins.length,
        backup: relBackup,
      }),
    );
    return { backup: relBackup, serverInstalled: this.server.isInstalled(), installingOxide };
  }

  private stagedDir(id: string): string {
    if (!IMPORT_ID_RE.test(id)) throw badRequest('transfer.badImport');
    return path.join(paths.imports, id);
  }

  private async readManifest(dir: string): Promise<TransferManifest> {
    let manifest: TransferManifest;
    try {
      manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')) as TransferManifest;
    } catch {
      throw badRequest('transfer.noManifest');
    }
    if (manifest.format !== FORMAT) throw badRequest('transfer.notExport');
    if (manifest.formatVersion > FORMAT_VERSION) {
      throw badRequest('transfer.newer');
    }
    if (!existsSync(path.join(dir, 'settings.json'))) throw badRequest('transfer.noSettings');
    if (!IDENTITY_RE.test(manifest.server?.identity ?? '')) throw badRequest('transfer.badArchiveIdentity');
    return manifest;
  }

  /** Takes the friend's settings, checked field by field; keeps this machine's RCON password. */
  private mergeSettings(current: ServerSettings, incoming: Partial<ServerSettings>): ServerSettings {
    const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
    const int = (v: unknown, min: number, max: number) =>
      Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : undefined;
    return {
      ...current,
      hostname: text(incoming.hostname, 64) ?? current.hostname,
      description: typeof incoming.description === 'string' ? incoming.description.slice(0, 1000) : current.description,
      worldSize: int(incoming.worldSize, 1000, 6000) ?? current.worldSize,
      seed: int(incoming.seed, 1, 2_147_483_647) ?? current.seed,
      maxPlayers: int(incoming.maxPlayers, 1, 500) ?? current.maxPlayers,
      port: int(incoming.port, 1024, 65535) ?? current.port,
      rconPort: int(incoming.rconPort, 1024, 65535) ?? current.rconPort,
      identity: IDENTITY_RE.test(incoming.identity ?? '') ? incoming.identity! : current.identity,
      gameRules: sanitizeGameRules(incoming.gameRules, current.gameRules),
    };
  }
}
