import { execFile } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ConnectAddress } from '@rust-panel/shared';

const execFileAsync = promisify(execFile);

// Windows' own bsdtar, which can unpack .zip. A plain "tar" could resolve to
// Git's GNU tar, which cannot.
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');

/** Packs `entries` (names inside `cwd`) into a .zip. bsdtar picks the format from the extension. */
export async function createZip(zip: string, cwd: string, entries: string[]): Promise<void> {
  try {
    await execFileAsync(TAR, ['-a', '-c', '-f', zip, '-C', cwd, ...entries], { windowsHide: true });
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr?.trim();
    throw new Error(`не вдалося створити ${path.basename(zip)}${stderr ? `: ${stderr}` : ''}`);
  }
}

/** Unpacks a .zip into `dest`, overwriting files that are already there. */
export async function extractZip(zip: string, dest: string): Promise<void> {
  try {
    await execFileAsync(TAR, ['-xf', zip, '-C', dest], { windowsHide: true });
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr?.trim();
    throw new Error(`не вдалося розпакувати ${path.basename(zip)}${stderr ? `: ${stderr}` : ''}`);
  }
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export async function isRustProcess(pid: number): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
      windowsHide: true,
    });
    return stdout.toLowerCase().includes('"rustdedicated.exe"');
  } catch {
    return false;
  }
}

export async function killTree(pid: number): Promise<void> {
  await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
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
