import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { CatalogPage, ConsoleLine, InstalledPlugin, PluginConfig, PluginsOverview } from '@rust-panel/shared';
import { paths } from '../config';
import { ConsoleService } from '../console/console.service';
import { OxideService } from '../oxide/oxide.service';
import { ServerService } from '../server/server.service';
import { downloadPlugin, searchCatalog } from './umod';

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

  async getConfig(name: string): Promise<PluginConfig> {
    const file = configFile(name);
    if (!existsSync(file)) return { name, exists: false, content: '' };
    return { name, exists: true, content: await readFile(file, 'utf8') };
  }

  /** Saves a plugin's config and, if the server is running, reloads the plugin so it takes effect. */
  async saveConfig(name: string, content: string): Promise<void> {
    const file = configFile(name);
    try {
      JSON.parse(content);
    } catch (err) {
      throw new BadRequestException(`Це не коректний JSON: ${(err as Error).message}`);
    }
    await mkdir(paths.oxideConfig, { recursive: true });
    await writeFile(file, content, 'utf8');

    if (this.server.isRunning() && existsSync(pluginFile(name))) {
      await this.server.runCommand(`oxide.reload ${name}`).catch(() => null);
      this.log.write('panel', `Налаштування ${name} збережено, плагін перезавантажено.`);
    } else {
      this.log.write('panel', `Налаштування ${name} збережено. Вони застосуються під час запуску сервера.`);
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
