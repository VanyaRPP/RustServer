// Builds the Linux release, release/rust-panel-linux-x64.tar.gz: a folder "rust-panel" with Node.js,
// the API in one file, the built panel and a start script. Nothing to install but the system
// packages SteamCMD and Oxide need. Works on any OS: the archive is written here, with Linux file
// modes. Use `npm run linux:dist`, which builds the panel and the API first.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { apiBundleOptions } from './api-bundle.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const releaseDir = path.join(root, 'release');
const panelOut = path.join(root, 'apps', 'panel', 'out');
const TOP = 'rust-panel';
const ARCHIVE = 'rust-panel-linux-x64.tar.gz';
// The Node.js this is built with: the API is built and checked on it.
const NODE_VERSION = process.version;
const NODE_DIST = `node-${NODE_VERSION}-linux-x64`;

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// --- tar (ustar), just what this needs ---

function* readTar(buffer) {
  for (let offset = 0; offset + 512 <= buffer.length; ) {
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) return;
    const field = (start, end) => header.toString('utf8', start, end).replace(/\0[\s\S]*$/, '');
    const name = field(0, 100);
    const prefix = field(345, 500);
    const size = Number.parseInt(field(124, 136).trim() || '0', 8);
    yield { name: prefix ? `${prefix}/${name}` : name, data: buffer.subarray(offset + 512, offset + 512 + size) };
    offset += 512 + Math.ceil(size / 512) * 512;
  }
}

function tarHeader(name, size, mode, type, mtime) {
  const header = Buffer.alloc(512);
  let prefix = '';
  if (Buffer.byteLength(name) > 100) {
    // Split at a slash: up to 155 bytes of folders in "prefix", the rest in "name".
    const cut = [...name.matchAll(/\//g)]
      .map((m) => m.index)
      .find((i) => Buffer.byteLength(name.slice(0, i)) <= 155 && Buffer.byteLength(name.slice(i + 1)) <= 100);
    if (cut === undefined) throw new Error(`Path too long for tar: ${name}`);
    prefix = name.slice(0, cut);
    name = name.slice(cut + 1);
  }
  const octal = (value, length) => value.toString(8).padStart(length - 1, '0') + '\0';
  header.write(name, 0, 100, 'utf8');
  header.write(octal(mode, 8), 100);
  header.write(octal(0, 8), 108);
  header.write(octal(0, 8), 116);
  header.write(octal(size, 12), 124);
  header.write(octal(mtime, 12), 136);
  header.write('        ', 148);
  header.write(type, 156);
  header.write('ustar\0', 257);
  header.write('00', 263);
  header.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(octal(sum, 7) + ' ', 148);
  return header;
}

function writeTar(entries) {
  const mtime = Math.floor(Date.now() / 1000);
  const parts = [];
  for (const entry of entries) {
    if (entry.data === undefined) {
      parts.push(tarHeader(`${entry.name}/`, 0, 0o755, '5', mtime));
    } else {
      parts.push(tarHeader(entry.name, entry.data.length, entry.mode ?? 0o644, '0', mtime), Buffer.from(entry.data));
      const pad = (512 - (entry.data.length % 512)) % 512;
      if (pad) parts.push(Buffer.alloc(pad));
    }
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

// --- what goes in ---

/** The official Node.js build for Linux x64, checked against nodejs.org's checksums; kept in release/.cache. */
async function nodeForLinux() {
  const base = `https://nodejs.org/dist/${NODE_VERSION}`;
  const file = `${NODE_DIST}.tar.gz`;
  const sums = await fetch(`${base}/SHASUMS256.txt`).then((res) => {
    if (!res.ok) throw new Error(`nodejs.org: HTTP ${res.status} for SHASUMS256.txt`);
    return res.text();
  });
  const expected = sums
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .find(([, name]) => name === file)?.[0];
  if (!expected) throw new Error(`nodejs.org lists no ${file}`);

  const cache = path.join(releaseDir, '.cache', file);
  let archive = existsSync(cache) ? readFileSync(cache) : null;
  if (!archive || sha256(archive) !== expected) {
    console.log(`Downloading ${file} from nodejs.org…`);
    const res = await fetch(`${base}/${file}`);
    if (!res.ok) throw new Error(`nodejs.org: HTTP ${res.status} for ${file}`);
    archive = Buffer.from(await res.arrayBuffer());
    if (sha256(archive) !== expected) throw new Error(`${file} does not match nodejs.org's checksum`);
    mkdirSync(path.dirname(cache), { recursive: true });
    writeFileSync(cache, archive);
  }

  let node = null;
  let license = null;
  for (const entry of readTar(gunzipSync(archive))) {
    if (entry.name === `${NODE_DIST}/bin/node`) node = Buffer.from(entry.data);
    if (entry.name === `${NODE_DIST}/LICENSE`) license = Buffer.from(entry.data);
  }
  if (!node || !license) throw new Error(`${file} has no bin/node or LICENSE`);
  return { node, license };
}

function panelFiles(dir = panelOut, prefix = `${TOP}/panel`) {
  const entries = [{ name: prefix }];
  for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) entries.push(...panelFiles(full, `${prefix}/${item.name}`));
    else if (item.isFile()) entries.push({ name: `${prefix}/${item.name}`, data: readFileSync(full) });
  }
  return entries;
}

const launcher = `#!/bin/sh
# Starts Rust Panel on http://127.0.0.1:3000. On a remote machine, reach it through an SSH tunnel:
#   ssh -L 3000:127.0.0.1:3000 user@your-server
# The Rust server and the panel's data live in ./runtime next to this script, unless
# PANEL_RUNTIME_DIR says otherwise; PANEL_PORT and PANEL_HOST change where the panel listens.
here=$(cd "$(dirname "$0")" && pwd)
if [ "$(uname -m)" != x86_64 ]; then
  echo "Rust Panel and the Rust server need a 64-bit x86 machine (x86_64); this one is $(uname -m)." >&2
  exit 1
fi
export PANEL_STATIC_DIR="$here/panel"
export PANEL_RUNTIME_DIR="\${PANEL_RUNTIME_DIR:-$here/runtime}"
exec "$here/node" "$here/api.cjs" "$@"
`;

const readme = (version) => `Rust Panel ${version} for Linux (x86_64)
https://github.com/VanyaRPP/EasyRustServer

A local control panel for a Rust game server: installs and updates it, starts and stops it, and
manages plugins, players, permissions, wipes and backups, in a browser.

First, what SteamCMD and Oxide need (Debian and Ubuntu names):

  sudo apt install lib32gcc-s1 unzip zip

Then start it, as an ordinary user rather than root:

  ./rust-panel/rust-panel

and open http://localhost:3000. On a remote machine keep the panel on 127.0.0.1 (it has no login
yet) and reach it through an SSH tunnel from your own computer:

  ssh -L 3000:127.0.0.1:3000 user@your-server

The Rust server, its world and the panel's settings go to rust-panel/runtime. To update the panel,
stop it and unpack the new archive over this one: runtime/ stays as it is. The Rust server keeps
running while the panel is stopped.

To keep the panel running, see the systemd unit in the README on GitHub.

Node.js ${NODE_VERSION} is included; its license is in node.LICENSE.
`;

// --- build ---

const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
if (!existsSync(path.join(panelOut, 'index.html'))) {
  console.error(`No ${panelOut}: run "npm run build" first (npm run linux:dist does).`);
  process.exit(1);
}

const bundled = await build({ ...apiBundleOptions(path.join(releaseDir, 'api.cjs')), write: false });
const api = Buffer.from(bundled.outputFiles[0].contents);
const { node, license } = await nodeForLinux();

const archive = gzipSync(
  writeTar([
    { name: TOP },
    { name: `${TOP}/rust-panel`, data: Buffer.from(launcher), mode: 0o755 },
    { name: `${TOP}/node`, data: node, mode: 0o755 },
    { name: `${TOP}/node.LICENSE`, data: license },
    { name: `${TOP}/api.cjs`, data: api },
    { name: `${TOP}/README.txt`, data: Buffer.from(readme(version)) },
    ...panelFiles(),
  ]),
  { level: 9 },
);
mkdirSync(releaseDir, { recursive: true });
writeFileSync(path.join(releaseDir, ARCHIVE), archive);
console.log(`Built release/${ARCHIVE}: Rust Panel ${version}, Node.js ${NODE_VERSION}, ${(archive.length / 1024 ** 2).toFixed(0)} MB`);
