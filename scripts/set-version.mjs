// Sets the version everywhere it is written: every package.json, the lock file, and the
// PANEL_VERSION the API reports. Usage: npm run release:version -- 0.4.0
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2];

if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error('Usage: npm run release:version -- <major.minor.patch>, for example 0.4.0');
  process.exit(1);
}

const manifests = ['package.json'];
for (const group of ['apps', 'packages']) {
  for (const entry of readdirSync(path.join(root, group), { withFileTypes: true })) {
    if (entry.isDirectory()) manifests.push(path.join(group, entry.name, 'package.json'));
  }
}
for (const file of manifests) {
  const full = path.join(root, file);
  const before = readFileSync(full, 'utf8');
  // Replaces the first "version" only: it is the package's own, above any dependency.
  const after = before.replace(/"version": "[^"]*"/, `"version": "${version}"`);
  if (after === before && !before.includes(`"version": "${version}"`)) throw new Error(`No version field in ${file}`);
  writeFileSync(full, after);
}

const config = path.join(root, 'apps', 'api', 'src', 'config.ts');
const source = readFileSync(config, 'utf8');
const pattern = /export const PANEL_VERSION = '[^']*';/;
if (!pattern.test(source)) throw new Error('No PANEL_VERSION in apps/api/src/config.ts');
writeFileSync(config, source.replace(pattern, `export const PANEL_VERSION = '${version}';`));

// The lock file records each workspace's version.
execSync('npm install --package-lock-only --ignore-scripts', { cwd: root, stdio: 'inherit' });

console.log(`\nVersion ${version} is set. To release it:`);
console.log(`  git commit -am "Release ${version}"`);
console.log(`  git tag v${version}`);
console.log(`  git push origin main v${version}`);
