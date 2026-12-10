// Builds what the desktop app ships:
//   dist/api.cjs  — the whole API (apps/api/dist) in one file, so no node_modules are needed;
//   dist/main.js  — Electron's main process.
// Run `npm run build` at the repository root first: this bundles apps/api/dist, not the sources.
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apiBundleOptions } from '../../../scripts/api-bundle.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..');

await build(apiBundleOptions(path.join(desktop, 'dist', 'api.cjs')));

// The window's preload script (sandboxed: only `electron` itself can be required there).
await build({
  entryPoints: [path.join(desktop, 'src', 'preload.ts')],
  outfile: path.join(desktop, 'dist', 'preload.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
  logLevel: 'warning',
});

await build({
  entryPoints: [path.join(desktop, 'src', 'main.ts')],
  outfile: path.join(desktop, 'dist', 'main.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
  logLevel: 'warning',
});

console.log('Bundled dist/api.cjs, dist/preload.js and dist/main.js');
