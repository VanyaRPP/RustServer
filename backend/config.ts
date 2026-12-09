import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Project root. Works both from source (backend/) and from the build
// (dist/panel.mjs): each sits exactly one level below the root.
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PANEL_VERSION = '0.1.0';

// The panel listens on localhost only unless told otherwise.
export const HOST = process.env.PANEL_HOST ?? '127.0.0.1';
export const PORT = Number(process.env.PANEL_PORT ?? 3000);

// Everything downloaded or generated at run time lives here and stays out of git.
export const RUNTIME_DIR = path.resolve(process.env.PANEL_RUNTIME_DIR ?? path.join(ROOT, 'runtime'));

export const paths = {
  steamcmd: path.join(RUNTIME_DIR, 'steamcmd'),
  rust: path.join(RUNTIME_DIR, 'rust'),
  rustExe: path.join(RUNTIME_DIR, 'rust', 'RustDedicated.exe'),
  webDist: path.join(ROOT, 'dist', 'web'),
};
