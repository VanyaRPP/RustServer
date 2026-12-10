// Builds what the desktop app ships:
//   dist/api.cjs  — the whole API (apps/api/dist) in one file, so no node_modules are needed;
//   dist/main.js  — Electron's main process.
// Run `npm run build` at the repository root first: this bundles apps/api/dist, not the sources.
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..');
const apiEntry = path.resolve(desktop, '..', 'api', 'dist', 'main.js');

if (!existsSync(apiEntry)) {
  console.error(`No ${apiEntry}: run "npm run build" at the repository root first.`);
  process.exit(1);
}

// Nest loads these only if they are installed; the panel uses none of them.
const optional = [
  '@nestjs/microservices',
  '@nestjs/microservices/*',
  '@nestjs/websockets',
  '@nestjs/websockets/*',
  '@nestjs/platform-express',
  '@fastify/view',
  '@fastify/multipart',
  'class-transformer/storage',
];

await build({
  entryPoints: [apiEntry],
  outfile: path.join(desktop, 'dist', 'api.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: optional,
  // Nest reads class names at run time (DI, error messages).
  keepNames: true,
  logLevel: 'warning',
});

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
