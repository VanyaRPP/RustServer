import { randomBytes, randomInt } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import type { GameRules } from '@rust-panel/shared';
import { paths } from '../config';
import { stripBom } from '../lib/text';
import { defaultGameRules, sanitizeGameRules } from './game-rules';

export interface ServerSettings {
  hostname: string;
  description: string;
  worldSize: number;
  seed: number;
  maxPlayers: number;
  /** Game port (UDP). */
  port: number;
  /** WebRCON port (TCP), used by the panel's console. */
  rconPort: number;
  rconPassword: string;
  /** Folder name under server/ where the world and player data are saved. */
  identity: string;
  /** Rust's console variables the panel sets (game-rules.ts). */
  gameRules: GameRules;
}

function defaults(): ServerSettings {
  return {
    hostname: 'My Rust Server',
    description: 'A Rust server run with Rust Panel',
    worldSize: 3000,
    seed: randomInt(1, 2_147_483_647),
    maxPlayers: 10,
    port: 28015,
    rconPort: 28016,
    // Hex only: a value starting with "-" would be read as a command-line flag.
    rconPassword: randomBytes(16).toString('hex'),
    identity: 'main',
    gameRules: defaultGameRules(),
  };
}

/** Server settings in runtime/settings.json. */
@Injectable()
export class SettingsService {
  /**
   * Reads the settings. Missing values are filled in from the defaults and saved
   * right away, so the generated seed and RCON password stay the same.
   */
  async load(): Promise<ServerSettings> {
    let stored: Partial<ServerSettings> = {};
    try {
      // Notepad may save with a BOM, which JSON.parse rejects.
      stored = JSON.parse(stripBom(await readFile(paths.settings, 'utf8')));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new Error(`could not read ${paths.settings}: ${(err as Error).message}`);
      }
    }

    const base = defaults();
    // Each rule checked on its own: a hand-edited file must not start the server with nonsense.
    const settings = { ...base, ...stored, gameRules: sanitizeGameRules(stored.gameRules) };
    if (Object.keys(base).some((key) => !(key in stored))) await this.save(settings);
    return settings;
  }

  async save(settings: ServerSettings): Promise<void> {
    await mkdir(path.dirname(paths.settings), { recursive: true });
    await writeFile(paths.settings, JSON.stringify(settings, null, 2) + '\n', 'utf8');
  }
}
