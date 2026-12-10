// esbuild options for the whole API (apps/api/dist) in one file, so no node_modules are needed.
// Used by the Windows app (apps/desktop/scripts/bundle.mjs) and the Linux archive (linux-dist.mjs).
// Run `npm run build` at the repository root first: this bundles apps/api/dist, not the sources.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiEntry = path.join(root, 'apps', 'api', 'dist', 'main.js');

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

/** @returns {import('esbuild').BuildOptions} */
export function apiBundleOptions(outfile) {
  if (!existsSync(apiEntry)) {
    console.error(`No ${apiEntry}: run "npm run build" at the repository root first.`);
    process.exit(1);
  }
  return {
    entryPoints: [apiEntry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: optional,
    // Nest reads class names at run time (DI, error messages).
    keepNames: true,
    logLevel: 'warning',
  };
}
