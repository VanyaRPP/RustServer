import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { paths } from '../config';
import { stripBom } from '../lib/text';

interface PanelConfig {
  rustMapsApiKey?: string;
}

/** The panel's own settings in runtime/panel.json. Holds secrets: nothing here goes to the browser. */
@Injectable()
export class PanelConfigService {
  async rustMapsKey(): Promise<string | null> {
    return (await this.read()).rustMapsApiKey || null;
  }

  async setRustMapsKey(key: string | null): Promise<void> {
    const config = await this.read();
    if (key) config.rustMapsApiKey = key;
    else delete config.rustMapsApiKey;
    await mkdir(path.dirname(paths.panelConfig), { recursive: true });
    await writeFile(paths.panelConfig, JSON.stringify(config, null, 2) + '\n', 'utf8');
  }

  private async read(): Promise<PanelConfig> {
    try {
      return JSON.parse(stripBom(await readFile(paths.panelConfig, 'utf8'))) as PanelConfig;
    } catch {
      return {};
    }
  }
}
