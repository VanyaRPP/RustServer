import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { RUST_APP_ID, STEAMCMD_URL, paths } from '../config';
import { LogTail } from '../lib/log-tail';

// Windows' own bsdtar, which can unpack .zip. A plain "tar" could resolve to
// Git's GNU tar, which cannot.
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');

const STAGES: Record<string, string> = {
  downloading: 'Завантаження',
  'verifying install': 'Перевірка файлів',
  'verifying update': 'Перевірка файлів',
  validating: 'Перевірка файлів',
  preallocating: 'Підготовка місця на диску',
  committing: 'Запис файлів',
  reconfiguring: 'Налаштування',
};

const PROGRESS_RE = /Update state \(0x[0-9a-f]+\) ([a-z ]+?), progress: ([\d.]+)/i;
const SUCCESS_RE = new RegExp(`Success! App '${RUST_APP_ID}' (fully installed|already up to date)`, 'i');
/** "[2026-12-10 01:44:13] " at the start of each console_log.txt line. */
const LOG_TIMESTAMP_RE = /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\]\s*/;

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${path.basename(command)} завершився з кодом ${code}`)),
    );
  });
}

/** SteamCMD: downloads itself on first use, then installs and updates Rust Dedicated Server. */
@Injectable()
export class SteamCmdService {
  /** Downloads and unpacks SteamCMD into runtime/steamcmd, unless it is already there. */
  async ensureInstalled(log: (text: string) => void): Promise<void> {
    if (existsSync(paths.steamcmdExe)) return;

    await mkdir(paths.steamcmd, { recursive: true });
    log('Завантажую SteamCMD із сайту Valve…');
    const res = await fetch(STEAMCMD_URL);
    if (!res.ok) throw new Error(`не вдалося завантажити SteamCMD (HTTP ${res.status})`);

    const zip = path.join(paths.steamcmd, 'steamcmd.zip');
    await writeFile(zip, Buffer.from(await res.arrayBuffer()));
    await run(TAR, ['-xf', zip, '-C', paths.steamcmd]);
    await rm(zip, { force: true });

    if (!existsSync(paths.steamcmdExe)) throw new Error('в архіві SteamCMD немає steamcmd.exe');
    log('SteamCMD готовий.');
  }

  /**
   * Installs or updates Rust Dedicated Server.
   * Resolves true only when SteamCMD reports success.
   */
  async updateRust(
    onLine: (text: string) => void,
    onProgress: (stage: string, progress: number | null) => void,
  ): Promise<boolean> {
    await mkdir(paths.rust, { recursive: true });
    const args = ['+force_install_dir', paths.rust, '+login', 'anonymous', '+app_update', String(RUST_APP_ID), '+quit'];

    let success = false;
    let lastLogged = '';

    const handleLine = (raw: string) => {
      const line = raw.replace(LOG_TIMESTAMP_RE, '').trim();
      if (!line) return;

      const match = PROGRESS_RE.exec(line);
      if (match) {
        const stage = STAGES[match[1].toLowerCase()] ?? match[1];
        const progress = Number(match[2]);
        onProgress(stage, Number.isFinite(progress) ? progress : null);
        // Progress is shown in the UI; the console gets one line per 10%.
        const key = `${stage}:${Math.floor(progress / 10)}`;
        if (key !== lastLogged) {
          lastLogged = key;
          onLine(line);
        }
        return;
      }

      if (SUCCESS_RE.test(line)) success = true;
      onLine(line);
    };

    // SteamCMD buffers its stdout when it is not a terminal, so progress would
    // only arrive at the very end. Its console_log.txt gets the same lines live.
    const tail = new LogTail(paths.steamcmdConsoleLog, handleLine, { fromEnd: true });
    await tail.start();
    let code: number | null;
    try {
      const child = spawn(paths.steamcmdExe, args, { cwd: paths.steamcmd, windowsHide: true, stdio: 'ignore' });
      code = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
      });
    } finally {
      await tail.stop();
    }

    if (code !== 0) onLine(`SteamCMD завершився з кодом ${code}`);
    return success;
  }
}
