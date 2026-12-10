import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import type {
  CatalogPage,
  ConsoleLine,
  InstalledPlugin,
  PluginFile,
  PluginFileContent,
  PluginsOverview,
  PluginToolResult,
  SaveFileResult,
} from '@rust-panel/shared';
import { paths } from '../config';
import { ConsoleService } from '../console/console.service';
import { badGateway, badRequest, conflict, msg, notFound } from '../messages';
import { OxideService } from '../oxide/oxide.service';
import { BRIDGE_NAME } from '../permissions/bridge-plugin';
import { ServerService } from '../server/server.service';
import { PLUGIN_TOOLS } from './plugin-tools';
import { downloadPlugin, searchCatalog } from './umod';

/** "config/Name.json" or "data/Name/…/File.json", relative to the oxide folder. */
const FILE_PATH_RE = /^(config|data)\/[A-Za-z0-9_\-. ]+(\/[A-Za-z0-9_\-. ]+){0,3}\.json$/;
const MAX_DATA_DEPTH = 3;
const MAX_FILES = 200;

/** "data/Name.json" or "data/Name_extra.json" (also "-" or "."). `name` is checked by NAME_RE: no regex specials. */
function isOwnDataFile(name: string, rel: string): boolean {
  return new RegExp(`^data/${name}([_.-][A-Za-z0-9_\\-. ]*)?\\.json$`).test(rel);
}

/** Plugin class/file name, such as "GatherManager". Also guards against path tricks. */
const NAME_RE = /^[A-Za-z0-9_]{1,100}$/;
const STRING = '"((?:[^"\\\\]|\\\\.)*)"';
/** [Info("Title", "Author", "1.2.3")] */
const INFO_RE = new RegExp(`\\[Info\\(\\s*${STRING}\\s*,\\s*${STRING}\\s*,\\s*"?([^")\\s]+)"?\\s*\\)\\]`);
/** [Description("...")] */
const DESCRIPTION_RE = new RegExp(`\\[Description\\(\\s*${STRING}\\s*\\)\\]`);
// Oxide's own log lines, e.g. "Loaded plugin Gather Manager v2.2.78 by Mughisi".
const LOADED_LINE_RE = /^Loaded plugin (.+?) v\S+ by .+$/;
const UNLOADED_LINE_RE = /^Unloaded plugin (.+?) v\S+ by .+$/;
const OXIDE_START_RE = /^Loading Oxide Core v/;

function pluginFile(name: string): string {
  if (!NAME_RE.test(name)) throw badRequest('plugins.badName');
  return path.join(paths.oxidePlugins, `${name}.cs`);
}

function configFile(name: string): string {
  if (!NAME_RE.test(name)) throw badRequest('plugins.badName');
  return path.join(paths.oxideConfig, `${name}.json`);
}

/** Oxide plugins: files in oxide/plugins, their configs, and the uMod catalog. */
@Injectable()
export class PluginsService {
  /**
   * Titles of the plugins Oxide reports as loaded, followed from the server log.
   * (Asking with `oxide.plugins` would print the list into the server console every time.)
   */
  private readonly loadedTitles = new Set<string>();

  constructor(
    private readonly log: ConsoleService,
    private readonly oxide: OxideService,
    private readonly server: ServerService,
  ) {
    this.log.events.on('line', (line: ConsoleLine) => this.trackLoaded(line));
  }

  /** Oxide has loaded the plugin with this title in the current server run. */
  isLoaded(title: string): boolean {
    return this.loadedTitles.has(title);
  }

  async overview(): Promise<PluginsOverview> {
    const oxide = await this.oxide.status();
    const files = await this.readInstalled();
    const running = this.server.isRunning();
    return {
      oxide,
      serverRunning: running,
      plugins: files.map((plugin) => ({
        ...plugin,
        loaded: running && oxide.installed ? this.loadedTitles.has(plugin.title) : null,
      })),
    };
  }

  catalog(query: string, page: number): Promise<CatalogPage> {
    return searchCatalog(query.trim(), page);
  }

  /** Installs a plugin from uMod, or updates it if it is already there. */
  async install(slug: string): Promise<void> {
    if (!(await this.oxide.status()).installed) throw conflict('oxide.installFirst');

    const plugin = await downloadPlugin(slug);
    if (!INFO_RE.test(plugin.source)) throw badGateway('plugins.notPlugin');

    const file = pluginFile(plugin.name);
    const existed = existsSync(file);
    await mkdir(paths.oxidePlugins, { recursive: true });
    await writeFile(file, plugin.source, 'utf8');
    // Lets the updates check drop this plugin from its list without asking uMod again.
    this.log.events.emit('plugin-changed', plugin.name);

    const running = this.server.isRunning();
    const code = existed
      ? running
        ? 'plugins.updatedRunning'
        : 'plugins.updatedStopped'
      : running
        ? 'plugins.installedRunning'
        : 'plugins.installedStopped';
    this.log.write('panel', msg(code, { title: plugin.title, version: plugin.version }));
  }

  /** Deletes the plugin's source; Oxide unloads it. Its config and data stay. */
  async remove(name: string): Promise<void> {
    const file = pluginFile(name);
    if (!existsSync(file)) throw notFound('plugins.notFound');
    await rm(file);
    this.log.events.emit('plugin-changed', name);
    this.log.write('panel', msg('plugins.removed', { name }));
  }

  /**
   * The plugin's config (oxide/config/<name>.json) and data files: oxide/data/<name>.json,
   * oxide/data/<name>_….json (or with "-" or "."), and everything in oxide/data/<name>/.
   */
  async listFiles(name: string): Promise<PluginFile[]> {
    if (!NAME_RE.test(name)) throw badRequest('plugins.badName');
    const files: PluginFile[] = [];
    const config = await this.fileInfo(`config/${name}.json`);
    if (config) files.push(config);

    const dataRoot = await readdir(path.join(paths.oxideRoot, 'data'), { withFileTypes: true }).catch(() => []);
    for (const entry of dataRoot.sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = `data/${entry.name}`;
      if (entry.isFile() && isOwnDataFile(name, rel)) {
        const info = await this.fileInfo(rel);
        if (info) files.push(info);
      }
    }
    await this.collectData(`data/${name}`, 0, files);
    return files;
  }

  async readPluginFile(name: string, rel: string): Promise<PluginFileContent> {
    const abs = this.resolveFile(name, rel);
    const info = await this.fileInfo(rel);
    if (!info) throw notFound('plugins.fileNotFound');
    return { ...info, content: await readFile(abs, 'utf8') };
  }

  /**
   * Writes a plugin file (an edit or an import). Keeps the previous version under
   * runtime/backups/plugins and reloads the plugin if the server is running.
   */
  async writePluginFile(name: string, rel: string, content: string): Promise<SaveFileResult> {
    const abs = this.resolveFile(name, rel);
    try {
      JSON.parse(content);
    } catch (err) {
      throw badRequest('json.invalid', { error: (err as Error).message });
    }

    let backup: string | null = null;
    if (existsSync(abs)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const target = path.join(paths.backups, 'plugins', name, stamp, rel);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(abs, target);
      backup = path.relative(path.dirname(paths.backups), target).split(path.sep).join('/');
    }
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content, 'utf8');

    const reloaded = this.server.isRunning() && existsSync(pluginFile(name));
    if (reloaded) await this.server.runCommand(`oxide.reload ${name}`).catch(() => null);
    this.log.write('panel', msg(reloaded ? 'plugins.fileSavedReloaded' : 'plugins.fileSavedLater', { name, file: rel }));
    if (backup) this.log.write('panel', msg('plugins.previousVersion', { name, file: rel, backup }));
    return { backup, reloaded };
  }

  /** Runs one of the plugin's known console commands (see plugin-tools.ts). */
  async runTool(name: string, toolId: string, arg: string | undefined): Promise<PluginToolResult> {
    const tool = PLUGIN_TOOLS[name]?.[toolId];
    if (!tool) throw notFound('plugins.noTool');
    if (tool.arg && !tool.arg.pattern.test(arg ?? '')) throw badRequest(tool.arg.error);
    if (!this.server.isRunning()) throw conflict('plugins.toolNeedsServer');

    const plugin = (await this.readInstalled()).find((p) => p.name === name);
    if (!plugin) throw conflict('plugins.notInstalled');
    if (!this.loadedTitles.has(plugin.title)) throw conflict('plugins.notLoaded');

    const replies: string[] = [];
    for (const command of tool.commands(arg ?? '')) {
      const output = await this.server.runCommand(command);
      if (output === null) throw conflict('console.notConnected');
      if (output.trim()) replies.push(output.trim());
    }
    this.log.write('panel', msg(tool.label, { title: plugin.title }));
    return { output: replies.join('\n') };
  }

  private resolveFile(name: string, rel: string): string {
    if (!NAME_RE.test(name)) throw badRequest('plugins.badName');
    if (!FILE_PATH_RE.test(rel) || rel.split('/').some((part) => part === '..' || part === '.')) {
      throw badRequest('plugins.badPath');
    }
    const belongs = rel === `config/${name}.json` || isOwnDataFile(name, rel) || rel.startsWith(`data/${name}/`);
    if (!belongs) throw badRequest('plugins.notOwnFile');
    const root = path.resolve(paths.oxideRoot);
    const abs = path.resolve(root, rel);
    if (!abs.startsWith(root + path.sep)) throw badRequest('plugins.badPath');
    return abs;
  }

  private async fileInfo(rel: string): Promise<PluginFile | null> {
    try {
      const s = await stat(path.join(paths.oxideRoot, rel));
      if (!s.isFile()) return null;
      return { path: rel, kind: rel.startsWith('config/') ? 'config' : 'data', size: s.size, modifiedAt: s.mtime.toISOString() };
    } catch {
      return null;
    }
  }

  /** Data files in a plugin's data folder, a few levels deep. */
  private async collectData(rel: string, depth: number, into: PluginFile[]): Promise<void> {
    if (depth > MAX_DATA_DEPTH || into.length >= MAX_FILES) return;
    const entries = await readdir(path.join(paths.oxideRoot, rel), { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) await this.collectData(child, depth + 1, into);
      else if (entry.isFile() && entry.name.endsWith('.json') && FILE_PATH_RE.test(child)) {
        const info = await this.fileInfo(child);
        if (info && into.length < MAX_FILES) into.push(info);
      }
    }
  }

  /** Plugins in oxide/plugins with their [Info] title, author and version. */
  async readInstalled(): Promise<Omit<InstalledPlugin, 'loaded'>[]> {
    let files: string[];
    try {
      files = await readdir(paths.oxidePlugins);
    } catch {
      return [];
    }

    const plugins: Omit<InstalledPlugin, 'loaded'>[] = [];
    for (const file of files.filter((f) => f.endsWith('.cs')).sort()) {
      const name = file.slice(0, -3);
      // The panel's own helper (permissions/bridge-plugin.ts) is not the user's plugin.
      if (!NAME_RE.test(name) || name === BRIDGE_NAME) continue;
      const source = await readFile(path.join(paths.oxidePlugins, file), 'utf8').catch(() => '');
      const info = INFO_RE.exec(source);
      plugins.push({
        name,
        title: info?.[1] ?? name,
        author: info?.[2] ?? null,
        version: info?.[3] ?? null,
        description: DESCRIPTION_RE.exec(source)?.[1] ?? null,
        hasConfig: existsSync(configFile(name)),
      });
    }
    return plugins;
  }

  private trackLoaded(line: ConsoleLine): void {
    if (line.source !== 'server') return;
    if (OXIDE_START_RE.test(line.text)) {
      this.loadedTitles.clear(); // A new server run.
      return;
    }
    const loaded = LOADED_LINE_RE.exec(line.text);
    if (loaded) {
      this.loadedTitles.add(loaded[1]);
      return;
    }
    const unloaded = UNLOADED_LINE_RE.exec(line.text);
    if (unloaded) this.loadedTitles.delete(unloaded[1]);
  }
}
