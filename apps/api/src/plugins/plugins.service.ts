import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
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
import { OxideService } from '../oxide/oxide.service';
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
  if (!NAME_RE.test(name)) throw new BadRequestException('Некоректна назва плагіна.');
  return path.join(paths.oxidePlugins, `${name}.cs`);
}

function configFile(name: string): string {
  if (!NAME_RE.test(name)) throw new BadRequestException('Некоректна назва плагіна.');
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
    if (!(await this.oxide.status()).installed) throw new ConflictException('Спершу встанови Oxide.');

    const plugin = await downloadPlugin(slug);
    if (!INFO_RE.test(plugin.source)) throw new BadGatewayException('Завантажений файл не схожий на плагін Oxide.');

    const file = pluginFile(plugin.name);
    const existed = existsSync(file);
    await mkdir(paths.oxidePlugins, { recursive: true });
    await writeFile(file, plugin.source, 'utf8');
    // Lets the updates check drop this plugin from its list without asking uMod again.
    this.log.events.emit('plugin-changed', plugin.name);

    const when = this.server.isRunning()
      ? 'Oxide завантажить його за кілька секунд.'
      : 'Він завантажиться під час наступного запуску сервера.';
    this.log.write('panel', `${existed ? 'Оновлено' : 'Встановлено'} плагін ${plugin.title} v${plugin.version}. ${when}`);
  }

  /** Deletes the plugin's source; Oxide unloads it. Its config and data stay. */
  async remove(name: string): Promise<void> {
    const file = pluginFile(name);
    if (!existsSync(file)) throw new NotFoundException('Такого плагіна немає.');
    await rm(file);
    this.log.events.emit('plugin-changed', name);
    this.log.write('panel', `Видалено плагін ${name}. Його налаштування й дані лишилися в oxide/config і oxide/data.`);
  }

  /**
   * The plugin's config (oxide/config/<name>.json) and data files: oxide/data/<name>.json,
   * oxide/data/<name>_….json (or with "-" or "."), and everything in oxide/data/<name>/.
   */
  async listFiles(name: string): Promise<PluginFile[]> {
    if (!NAME_RE.test(name)) throw new BadRequestException('Некоректна назва плагіна.');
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
    if (!info) throw new NotFoundException('Такого файлу немає.');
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
      throw new BadRequestException(`Це не коректний JSON: ${(err as Error).message}`);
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
    this.log.write(
      'panel',
      `${name}: збережено ${rel}.` +
        (reloaded ? ' Плагін перезавантажено.' : ' Зміни застосуються під час запуску сервера.') +
        (backup ? ` Попередня версія — ${backup}.` : ''),
    );
    return { backup, reloaded };
  }

  /** Runs one of the plugin's known console commands (see plugin-tools.ts). */
  async runTool(name: string, toolId: string, arg: string | undefined): Promise<PluginToolResult> {
    const tool = PLUGIN_TOOLS[name]?.[toolId];
    if (!tool) throw new NotFoundException('У цього плагіна немає такого інструмента.');
    if (tool.arg && !tool.arg.pattern.test(arg ?? '')) throw new BadRequestException(tool.arg.error);
    if (!this.server.isRunning()) throw new ConflictException('Запусти сервер: команда виконується на ньому.');

    const plugin = (await this.readInstalled()).find((p) => p.name === name);
    if (!plugin) throw new ConflictException('Плагін не встановлено.');
    if (!this.loadedTitles.has(plugin.title)) throw new ConflictException('Oxide ще не завантажив плагін. Подробиці — у консолі.');

    const command = tool.command(arg ?? '');
    const output = await this.server.runCommand(command);
    if (output === null) throw new ConflictException('Консоль ще не підключена до сервера.');
    this.log.write('panel', `${plugin.title}: ${tool.label}.`);
    return { output };
  }

  private resolveFile(name: string, rel: string): string {
    if (!NAME_RE.test(name)) throw new BadRequestException('Некоректна назва плагіна.');
    if (!FILE_PATH_RE.test(rel) || rel.split('/').some((part) => part === '..' || part === '.')) {
      throw new BadRequestException('Некоректний шлях до файлу.');
    }
    const belongs = rel === `config/${name}.json` || isOwnDataFile(name, rel) || rel.startsWith(`data/${name}/`);
    if (!belongs) throw new BadRequestException('Цей файл не належить плагіну.');
    const root = path.resolve(paths.oxideRoot);
    const abs = path.resolve(root, rel);
    if (!abs.startsWith(root + path.sep)) throw new BadRequestException('Некоректний шлях до файлу.');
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
      if (!NAME_RE.test(name)) continue;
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
