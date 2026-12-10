import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ConnectAddress } from '@rust-panel/shared';
import { PanelException } from '../messages';
import { IS_WINDOWS } from '../platform';

const execFileAsync = promisify(execFile);

// Windows' own bsdtar, which packs and unpacks .zip. A plain "tar" could resolve to
// Git's GNU tar, which cannot.
const WINDOWS_TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');

/** Runs an archiver; `failed` names what it was doing, for the error. */
async function archive(program: string, args: string[], failed: string, cwd?: string): Promise<void> {
  try {
    await execFileAsync(program, args, { cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  } catch (err) {
    const { code, stderr } = err as { code?: unknown; stderr?: string };
    // Linux has no zip tools out of the box, and nothing else there can write a .zip.
    if (code === 'ENOENT' && !IS_WINDOWS) throw new PanelException(500, 'system.zipTools');
    const detail = stderr?.trim();
    throw new Error(`${failed}${detail ? `: ${detail}` : ''}`);
  }
}

/**
 * Packs `entries` (names inside `cwd`) into a .zip: with bsdtar on Windows, which picks the
 * format from the extension, and with `zip` on Linux. Either system unpacks the other's archive.
 */
export async function createZip(zip: string, cwd: string, entries: string[]): Promise<void> {
  const failed = `could not create ${path.basename(zip)}`;
  if (IS_WINDOWS) await archive(WINDOWS_TAR, ['-a', '-c', '-f', zip, '-C', cwd, ...entries], failed);
  else await archive('zip', ['-r', '-q', zip, ...entries], failed, cwd);
}

/** Unpacks a .zip into `dest`, overwriting files that are already there. */
export async function extractZip(zip: string, dest: string): Promise<void> {
  const failed = `could not unpack ${path.basename(zip)}`;
  if (IS_WINDOWS) await archive(WINDOWS_TAR, ['-xf', zip, '-C', dest], failed);
  else await archive('unzip', ['-o', '-q', zip, '-d', dest], failed);
}

/** Unpacks a .tar.gz into `dest` (SteamCMD for Linux comes as one). */
export async function extractTarGz(file: string, dest: string): Promise<void> {
  await archive('tar', ['-xzf', file, '-C', dest], `could not unpack ${path.basename(file)}`);
}

/** On Linux a process that has exited but was not collected yet (a zombie) still answers signals. */
function isZombie(pid: number): boolean {
  if (IS_WINDOWS) return false;
  try {
    // "pid (name) S ...": the state follows the name, which may itself contain brackets.
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z');
  } catch {
    return false;
  }
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
  return !isZombie(pid);
}

/** True when the process with this PID is a Rust server (a PID from an old run may belong to anything). */
export async function isRustProcess(pid: number): Promise<boolean> {
  try {
    if (IS_WINDOWS) {
      const { stdout } = await execFileAsync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
        windowsHide: true,
      });
      return stdout.toLowerCase().includes('"rustdedicated.exe"');
    }
    // The command line, with NUL between the arguments; the first one is the program.
    const [program = ''] = (await readFile(`/proc/${pid}/cmdline`, 'utf8')).split('\0');
    return path.basename(program) === 'RustDedicated' && !isZombie(pid);
  } catch {
    return false;
  }
}

/** Ends the process and what it started, without asking. */
export async function killTree(pid: number): Promise<void> {
  if (IS_WINDOWS) {
    await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
    return;
  }
  try {
    // The server is started detached, so it leads its own process group.
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }
}

/** IPv4 addresses of this computer's network adapters, for the "how to connect" hints. */
export function lanAddresses(): ConnectAddress[] {
  const result: ConnectAddress[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const entry of list ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.')) {
        result.push({ name, address: entry.address });
      }
    }
  }
  return result;
}
