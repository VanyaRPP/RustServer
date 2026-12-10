// Where the Windows app keeps its data, and moving it. Plain Node (no Electron) so it can be tested
// on its own.
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** The app's own settings, next to the exe: a portable app carries them with it. */
export const SETTINGS_FILE = 'RustPanel.json';

export interface DesktopSettings {
  /** The data folder the user chose; absent: the default next to the exe. */
  dataDir?: string;
}

export function readSettings(dir: string): DesktopSettings {
  try {
    const data = JSON.parse(readFileSync(path.join(dir, SETTINGS_FILE), 'utf8')) as DesktopSettings;
    return typeof data.dataDir === 'string' && path.isAbsolute(data.dataDir) ? { dataDir: data.dataDir } : {};
  } catch {
    return {};
  }
}

export async function saveSettings(dir: string, settings: DesktopSettings): Promise<void> {
  await writeFile(path.join(dir, SETTINGS_FILE), JSON.stringify(settings, null, 2) + '\n', 'utf8');
}

const normal = (p: string) => {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

export function samePath(a: string, b: string): boolean {
  return normal(a) === normal(b);
}

/** True when `child` is somewhere inside `parent` (not the same folder). */
export function isInside(child: string, parent: string): boolean {
  const relative = path.relative(normal(parent), normal(child));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** The folder holds a panel's data (its server settings). */
export function hasPanelData(dir: string): boolean {
  return existsSync(path.join(dir, 'settings.json'));
}

export async function isEmptyDir(dir: string): Promise<boolean> {
  try {
    return (await readdir(dir)).length === 0;
  } catch {
    return true;
  }
}

/** Creates the folder if needed and checks a file can be written in it. */
export async function checkWritable(dir: string): Promise<boolean> {
  const probe = path.join(dir, '.rust-panel-write-test');
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(probe, '');
    await rm(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

/** Total size of the files in a folder; links are not followed. */
export async function folderSize(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await folderSize(full);
    else if (entry.isFile()) total += (await lstat(full)).size;
  }
  return total;
}

async function copyTree(from: string, to: string, onBytes: (bytes: number) => void): Promise<void> {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) await copyTree(source, target, onBytes);
    else if (entry.isFile()) {
      await copyFile(source, target);
      onBytes((await lstat(source)).size);
    }
  }
}

/**
 * Moves the data folder `from` to `to`, which must not exist or be empty. On one drive this is a
 * rename; between drives the files are copied, checked by size, and only then removed from `from`.
 * Resolves with `leftovers` when the copy went through but `from` could not be removed completely.
 */
export async function moveFolder(
  from: string,
  to: string,
  onProgress: (done: number, total: number) => void,
): Promise<{ leftovers: boolean }> {
  if (existsSync(to)) {
    if (!(await isEmptyDir(to))) throw new Error(`${to} is not empty`);
    await rmdir(to);
  }
  await mkdir(path.dirname(to), { recursive: true });
  try {
    await rename(from, to);
    return { leftovers: false };
  } catch (err) {
    // Another drive (EXDEV), or Windows refusing to rename a folder in use: copy instead.
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EXDEV' && code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') throw err;
  }

  const total = await folderSize(from);
  let done = 0;
  let reported = 0;
  onProgress(0, total);
  try {
    await copyTree(from, to, (bytes) => {
      done += bytes;
      // Every 1%, not every file: a Rust install has thousands.
      if (done - reported >= total / 100 || done === total) {
        reported = done;
        onProgress(done, total);
      }
    });
    const copied = await folderSize(to);
    if (copied !== total) throw new Error(`copied ${copied} bytes of ${total}`);
  } catch (err) {
    await rm(to, { recursive: true, force: true });
    throw err;
  }

  try {
    await rm(from, { recursive: true, force: true });
    return { leftovers: existsSync(from) };
  } catch {
    return { leftovers: true };
  }
}
