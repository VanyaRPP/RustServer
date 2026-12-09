import { randomBytes, randomInt } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { paths } from './config';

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
}

function defaults(): ServerSettings {
  return {
    hostname: 'Сервер друзів',
    description: 'Локальний сервер Rust',
    worldSize: 3000,
    seed: randomInt(1, 2_147_483_647),
    maxPlayers: 10,
    port: 28015,
    rconPort: 28016,
    // Hex only: a value starting with "-" would be read as a command-line flag.
    rconPassword: randomBytes(16).toString('hex'),
    identity: 'main',
  };
}

async function saveSettings(settings: ServerSettings): Promise<void> {
  await mkdir(path.dirname(paths.settings), { recursive: true });
  await writeFile(paths.settings, JSON.stringify(settings, null, 2) + '\n', 'utf8');
}

/**
 * Reads runtime/settings.json. Missing values are filled in from the defaults and
 * saved right away, so the generated seed and RCON password stay the same.
 */
export async function loadSettings(): Promise<ServerSettings> {
  let stored: Partial<ServerSettings> = {};
  try {
    // Notepad may save with a BOM, which JSON.parse rejects.
    stored = JSON.parse((await readFile(paths.settings, 'utf8')).replace(/^﻿/, ''));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error(`не вдалося прочитати ${paths.settings}: ${(err as Error).message}`);
    }
  }

  const base = defaults();
  const settings = { ...base, ...stored };
  if (Object.keys(base).some((key) => !(key in stored))) await saveSettings(settings);
  return settings;
}
