import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import type { Msg } from '@rust-panel/shared';
import { RUST_APP_ID, paths } from '../config';
import { LogTail } from '../lib/log-tail';
import { extractTarGz, extractZip } from '../lib/processes';
import { msg, PanelException, type MessageCode } from '../messages';
import { IS_WINDOWS, platform } from '../platform';

/** How a SteamCMD run ended: files changed, nothing to do, or failure. */
export type UpdateResult = 'installed' | 'up_to_date' | 'failed';

/** SteamCMD's "Update state" names → our stage messages. */
const STAGES: Record<string, MessageCode> = {
  downloading: 'stage.downloading',
  'verifying install': 'stage.verifying',
  'verifying update': 'stage.verifying',
  validating: 'stage.verifying',
  preallocating: 'stage.preallocating',
  committing: 'stage.committing',
  reconfiguring: 'stage.reconfiguring',
};

const PROGRESS_RE = /Update state \(0x[0-9a-f]+\) ([a-z ]+?), progress: ([\d.]+)/i;
const SUCCESS_RE = new RegExp(`Success! App '${RUST_APP_ID}' (fully installed|already up to date)`, 'i');
/** "[2026-12-10 01:44:13] " at the start of each console_log.txt line. */
const LOG_TIMESTAMP_RE = /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\]\s*/;
const BUILD_RE = /"buildid"\s+"(\d+)"/;
/** The public branch in `app_info_print` output: "branches" { "public" { "buildid" "…" … } }. */
const PUBLIC_BRANCH_RE = /"branches"\s*\{\s*"public"\s*\{([^}]*)\}/;
const INFO_TIMEOUT_MS = 120_000;

/**
 * On Linux, steamcmd.sh starts a 32-bit program. Without the system's 32-bit libraries the shell
 * cannot run it and exits with "command not found" (127) or "cannot execute" (126).
 */
function checkCouldStart(code: number | null): void {
  if (!IS_WINDOWS && (code === 126 || code === 127)) throw new PanelException(500, 'steam.needs32bit');
}

/** SteamCMD: downloads itself on first use, then installs and updates Rust Dedicated Server. */
@Injectable()
export class SteamCmdService {
  /** One SteamCMD at a time: two would fight over SteamCMD's own files. */
  private queue: Promise<unknown> = Promise.resolve();

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** The installed build, from SteamCMD's app manifest; null before the first install. */
  async installedRustBuild(): Promise<string | null> {
    try {
      return BUILD_RE.exec(await readFile(paths.rustManifest, 'utf8'))?.[1] ?? null;
    } catch {
      return null;
    }
  }

  /** The latest public build on Steam. Asks SteamCMD, which takes a few seconds. */
  async latestRustBuild(): Promise<{ buildId: string; updatedAt: string | null }> {
    if (!existsSync(paths.steamcmdExe)) throw new Error('SteamCMD is not installed yet');
    const output = await this.exclusive(() =>
      this.capture(['+login', 'anonymous', '+app_info_update', '1', '+app_info_print', String(RUST_APP_ID), '+quit']),
    );
    const branch = PUBLIC_BRANCH_RE.exec(output)?.[1] ?? '';
    const buildId = BUILD_RE.exec(branch)?.[1];
    if (!buildId) throw new Error('SteamCMD did not report the latest build');
    const updated = /"timeupdated"\s+"(\d+)"/.exec(branch)?.[1];
    return { buildId, updatedAt: updated ? new Date(Number(updated) * 1000).toISOString() : null };
  }

  /** Runs SteamCMD and returns everything it printed. Its piped output arrives when it exits. */
  private capture(args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(paths.steamcmdExe, args, {
        cwd: paths.steamcmd,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let output = '';
      child.stdout!.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
      child.stderr!.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('SteamCMD did not answer within 2 minutes'));
      }, INFO_TIMEOUT_MS);
      child.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        try {
          checkCouldStart(code);
          resolve(output);
        } catch (err) {
          reject(err);
        }
      });
    });
  }

  /** Downloads and unpacks SteamCMD into runtime/steamcmd, unless it is already there. */
  async ensureInstalled(log: (message: Msg) => void): Promise<void> {
    if (existsSync(paths.steamcmdExe)) return;

    await mkdir(paths.steamcmd, { recursive: true });
    log(msg('steam.downloading'));
    const res = await fetch(platform.steamcmdUrl);
    if (!res.ok) throw new Error(`could not download SteamCMD (HTTP ${res.status})`);

    // steamcmd.zip for Windows, steamcmd_linux.tar.gz for Linux.
    const archive = path.join(paths.steamcmd, path.basename(new URL(platform.steamcmdUrl).pathname));
    await writeFile(archive, Buffer.from(await res.arrayBuffer()));
    try {
      if (archive.endsWith('.zip')) await extractZip(archive, paths.steamcmd);
      else await extractTarGz(archive, paths.steamcmd);
    } finally {
      await rm(archive, { force: true });
    }

    if (!existsSync(paths.steamcmdExe)) throw new Error(`the SteamCMD archive has no ${platform.steamcmdBin}`);
    log(msg('steam.ready'));
  }

  /** Installs or updates Rust Dedicated Server. Success counts only when SteamCMD reports it. */
  updateRust(
    onLine: (text: string) => void,
    onProgress: (stage: Msg, progress: number | null) => void,
  ): Promise<UpdateResult> {
    return this.exclusive(() => this.runUpdate(onLine, onProgress));
  }

  private async runUpdate(
    onLine: (text: string) => void,
    onProgress: (stage: Msg, progress: number | null) => void,
  ): Promise<UpdateResult> {
    await mkdir(paths.rust, { recursive: true });
    const args = ['+force_install_dir', paths.rust, '+login', 'anonymous', '+app_update', String(RUST_APP_ID), '+quit'];

    let result: UpdateResult = 'failed';
    let lastLogged = '';

    const handleLine = (raw: string) => {
      const line = raw.replace(LOG_TIMESTAMP_RE, '').trim();
      if (!line) return;

      const match = PROGRESS_RE.exec(line);
      if (match) {
        const known = STAGES[match[1].toLowerCase()];
        const stage = known ? msg(known) : msg('stage.other', { name: match[1] });
        const progress = Number(match[2]);
        onProgress(stage, Number.isFinite(progress) ? progress : null);
        // Progress is shown in the UI; the console gets one line per 10%.
        const key = `${stage.text}:${Math.floor(progress / 10)}`;
        if (key !== lastLogged) {
          lastLogged = key;
          onLine(line);
        }
        return;
      }

      const success = SUCCESS_RE.exec(line);
      if (success) result = success[1].toLowerCase() === 'fully installed' ? 'installed' : 'up_to_date';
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

    checkCouldStart(code);
    if (code !== 0) onLine(`SteamCMD exited with code ${code}`);
    return result;
  }
}
