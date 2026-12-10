<p align="center"><img src="apps/desktop/build/icon.png" width="96" alt=""></p>

# Rust Panel

**English** · [Українська](README.uk.md)

A local control panel for your own Rust game server, in the browser or as a single Windows exe.
It installs and updates the server, starts and stops it, and gives you a console, settings with map
previews, Oxide plugins from the uMod catalog, player management, and a one-file export of the
whole setup for a friend.

The interface is in English, Ukrainian and Russian; the switch is at the bottom of the sidebar.

It runs on Windows and on Linux. On Linux it is an archive with everything inside, Node.js
included, and you open the panel in a browser (see [Linux](#linux)). Rust has no server build for
macOS.

## Download

Get `RustPanel.exe` from the [latest release](https://github.com/VanyaRPP/EasyRustServer/releases/latest).
It is portable: no installer, about 110 MB.

1. Put the exe in a folder on a disk with about 7 GB free. The server and all data go into
   `RustPanel-data` next to it; you can choose another folder later (Settings → Data folder).
2. Run it and press **Install the server** on the Overview page.
3. Press **Start**, then join from the game with the command the panel shows.

The exe is not signed, so Windows may show "Windows protected your PC": choose **More info** →
**Run anyway**.

**On Linux**, take `rust-panel-linux-x64.tar.gz` from the same release; see [Linux](#linux).

## What it does

- **Install and update** the server through SteamCMD (about 6 GB). The panel downloads SteamCMD
  itself from Valve.
- **Start, stop, restart.** The world is saved (`server.save`) before the server stops.
- **Console:** a live log of the server and the panel, commands over WebRCON, command history
  with the arrow keys.
- **Overview:** server state, players online, FPS, uptime, memory, the commands for joining, and
  a minimap of the current world (the image Rust itself uploads to Facepunch when it generates
  the map).
- **Settings:** name, description, player slots, map size and seed (with a random-seed button),
  ports. They apply the next time the server starts; a new seed or size means a new world.
- **Game rules:** Rust's own console variables with plain labels: PvE, radiation, events
  (patrol helicopter, airdrops, cargo ship), Bradley, upkeep, decay speed, building stability,
  team size, idle kick, global chat, save interval, and the server browser page (header image,
  logo, website, tags). Defaults are Rust's own. A running server takes them as soon as they are
  saved; each start sets them again, as Rust's own `serverauto.cfg` could otherwise override
  the command line.
- **Map preview before you start** through the RustMaps API v4: image, monuments, biomes, land,
  rivers. If nobody has generated that seed yet, the panel can ask RustMaps to do it (a few
  minutes; it counts against the account's monthly limit). You need your own API key from
  rustmaps.com.
- **Updates:** every hour, and on request, the panel compares
  - the Rust build with the latest on Steam (`app_info_print` through SteamCMD against
    `appmanifest_258550.acf`);
  - Oxide with the latest release on GitHub;
  - every plugin with its latest version on uMod.

  When something is out, a banner appears on every page. **Update all** stops the server (saving
  first), updates Rust (Oxide is put back afterwards), Oxide and the plugins, and starts the
  server again if it was running. Plugins can also be updated on their own, without a restart.
- **The panel updates itself** (the Windows app): with the hourly check it asks GitHub for
  the latest Rust Panel release. A new `RustPanel.exe` is downloaded next to the running one and
  checked against the size and SHA-256 that GitHub publishes for it; then the panel closes, a
  hidden PowerShell puts the new exe in place and starts it. It takes about half a minute and the
  Rust server keeps running. "Install new versions by themselves" (on by default, in the Updates
  card) does it as soon as nothing else runs (a wipe, a backup, an update); off, the panel only
  shows a banner and an **Update the panel** button. On Linux, and run from source, it just says
  a new version is out and links to it.
- **Players:**
  - who is online: time in game, ping, health, muted chat;
  - a history of players who have joined (`runtime/players.json`), with "last seen";
  - kick with a reason, mute and unmute chat;
  - ban for an hour, a day, a week, a month or permanently, with a reason; unban;
  - roles: owner (full admin) or moderator; they can be given by Steam ID before the player
    ever joins.

  While the server runs, bans and roles change over RCON and are saved at once
  (`server.writecfg`). While it is stopped, the panel edits `cfg/bans.cfg` and `cfg/users.cfg`,
  and the changes apply from the next start. A Rust player has one group, so a ban removes the
  owner or moderator role.
- **Plugins (Oxide / uMod):**
  - one button installs Oxide (the latest release on GitHub, which is where the umod.org
    download leads);
  - the uMod catalog with search; one click installs or updates a plugin — only `.cs` files
    from umod.org;
  - the list of installed plugins, showing whether Oxide has loaded each;
  - **Manage** for a plugin: its config and data files (`oxide/data/<Plugin>…`) — editing with
    a JSON check, export (download the file) and import. Before a file is overwritten, the
    previous version goes to `runtime/backups/plugins/`; afterwards the plugin is reloaded;
  - removing a plugin (its settings and data stay).
- **Recommended plugins** at the top of the Plugins page, in four groups
  (`apps/panel/src/lib/recommended.ts`):

  | Group | Plugins |
  |---|---|
  | Loot and stacks | Better Loot, Stack Size Controller |
  | Player comfort | NTeleportation, Remover Tool, Furnace Splitter |
  | Game rules | No Decay, Instant Craft |
  | For admins | Vanish, Admin Radar, Death Notes |

  Several of them do nothing until a permission is granted. The panel says so on the plugin's
  row and grants it with one button: to all players (Oxide's `default` group) or, for Vanish, to
  admins.
  - **Stack Size Controller:** a multiplier for everything, multipliers per category, individual
    items, with "was → will be" examples. The logic is the plugin's: an item's multiplier beats
    its category's; a category multiplier above 1 replaces the global one (it is not multiplied
    by it). The plugin has not been updated since 2024: its reference commands `itemsearch` and
    `listcategoryitems` crash on newer Rust items, but the stacks themselves are applied.
  - **Better Loot:** a link to the [Looty](https://looty.cc/betterloot) loot editor, applying a
    setup from Looty by its code (the plugin's own `looty <code>` command), backup and restore
    of the loot tables (`bl-backup` / `bl-restore`).

  Tools for other plugins go in `apps/api/src/plugins/plugin-tools.ts` and
  `apps/panel/src/components/plugins/pluginExtras.tsx`.
- **Permissions (Oxide groups and permissions):**
  - groups: create one, give it a title, let it inherit from another, delete it (Oxide's own
    `default` and `admin` stay); add and remove players;
  - every permission the loaded plugins have registered, by plugin, with a checkbox for a group
    or a player; what comes from a group or a parent group is shown as such;
  - the view from a permission: which groups and which players have it, and everyone who ends
    up with it;
  - the view from a player: their groups, their own permissions and those their groups give.

  Oxide knows permissions only while the server runs, so the page works with a running server.
  The panel reads and changes them through its own small plugin, `oxide/plugins/RustPanel.cs`,
  which it writes there itself, keeps out of the plugin list and lets answer only the server
  console: Oxide's own `oxide.show` would print every answer into the server log.
- **Maintenance:**
  - **wipe in one click:** the map; the map and blueprints; or everything (also deaths, stats,
    clans and contacts). Admins, bans, plugins and their settings stay. Optionally a new random
    seed. Everything removed is moved into a backup first;
  - **backups of the world** with the plugins' settings and data, by hand or every N hours
    (keeping the last N); restore one in a click (what it replaces becomes a backup too, and the
    settings get the backup's map size and seed);
  - **a schedule:** a daily restart; updates installed by themselves (as soon as one comes out,
    or only at a set time); backups; a monthly (first Thursday, like Facepunch's forced wipe) or
    weekly wipe;
  - **warnings in the game's chat** before a restart, update or wipe (10, 5 and 1 minutes by
    default, your own text), sent only when someone is online; a countdown can be called off.

  The schedule runs while the panel runs, by the computer's clock, and keeps its last runs.
- **Monitoring:** CPU and memory of the Rust server and of the whole computer, the server's FPS
  and players, over the last hour, 6 hours, a day or a week, with a table view. The panel
  measures every 15 seconds while it runs (the server process through one long-running
  PowerShell on Windows, through `/proc` on Linux) and keeps a week in `runtime/metrics.json`.
- **Access from the internet** (on the Overview): the address the internet sees (asked of
  api.ipify.org), the router over UPnP (its outside address and whether the game port is
  forwarded, with buttons to forward it to this computer or remove that), whether there is
  another router or the provider's CGNAT in front (then forwarding alone cannot work, and a
  shared VPN such as Tailscale is the way), and the Windows firewall rule for the server. A
  computer cannot test itself from outside: the final proof is a friend joining.
- **Export / Import:** pack the server's settings, plugins with their configs and data, and
  optionally the world and the admin and ban lists, into one archive, and import such an archive
  on another computer.

### Oxide and Rust updates

Oxide replaces a few of the server's files (`RustDedicated_Data/Managed`), so every Rust update
through SteamCMD wipes it. The panel remembers that Oxide is installed (`runtime/oxide.json`) and,
after a Rust update that changed files, installs the latest Oxide again by itself. A server with
Oxide is listed as Modded in the server browser.

Oxide can only be installed on a stopped server. Removing it from the panel is not possible yet.

The server runs as its own process and does not stop when you close the panel. The next time the
panel starts, it finds the server and attaches to it again.

## Giving your server to a friend

1. **Export / Import** → **Create archive** (with the world and the admins if you like) →
   **Download**.
2. Send your friend `RustPanel.exe` and the archive.
3. The friend puts the exe in a folder with about 7 GB free, runs it, imports the archive on
   **Export / Import**, then presses **Install the server** on the Overview page: the panel
   downloads Rust and installs Oxide, and the plugins are already in place. The world carries
   over only if both of you have the same Rust version.

The archive never contains the RCON password or the RustMaps key.

## The Windows app

The exe is an Electron window over the same API and panel:

- if a panel already answers on port 3000 (for example one started with `npm start`), the exe
  just opens a window on it;
- otherwise it starts the API inside itself. The data (SteamCMD, the Rust server, settings) is
  in `RustPanel-data` next to the exe, or in a `runtime` folder next to it if there is one (an
  exe dropped into a checkout of this repository works with the same server);
- **Settings → Data folder → Change folder…** puts the data anywhere else, for example on a
  bigger drive. With the server stopped, choose a folder: the app offers to move the data there
  (on the same drive a rename, between drives a copy with progress, checked before the old
  folder is removed) or to start empty there, then restarts. A folder that already has a Rust
  Panel server is simply used. The choice is kept in `RustPanel.json` next to the exe; if that
  drive is missing at start, the app offers the default folder. `PANEL_RUNTIME_DIR` still wins
  over all of this. The tray's **Change the data folder…** opens the same card;
- closing the window hides the panel to the tray (it keeps watching the server); **Exit** in the
  tray menu stops the panel. The Rust server keeps running in both cases;
- links to Looty, RustMaps, uMod and Steam open in your usual browser.

The API is bundled into one file for the exe (`apps/desktop/dist/api.cjs`), so there is no
`node_modules` inside.

## Running from source

You need Node.js 22.12 or newer.

```powershell
npm install
npm run build
npm start
```

Open http://localhost:3000.

All commands run from the repository root.

| Command | What it does |
|---|---|
| `npm install` | Installs the dependencies of every package |
| `npm run dev` | Development: the panel on http://localhost:3001 (Next, hot reload), the API on port 3000 (Nest in watch mode). Next forwards `/api` to the API |
| `npm run build` | Builds the panel (`apps/panel/out`) and the API (`apps/api/dist`) |
| `npm start` | Runs the built panel on http://localhost:3000 |
| `npm run typecheck` | Type-checks every package |
| `npm run desktop` | Builds everything and opens the Windows app without packaging it |
| `npm run desktop:dist` | Builds `apps/desktop/release/RustPanel.exe` |
| `npm run icons -w @rust-panel/desktop` | Renders `apps/desktop/build/icon.svg` into the exe, tray and browser icons |
| `npm run release:version -- 0.4.0` | Sets the version in every package |

## Linux

Rust Dedicated Server and Oxide both have Linux builds, and the panel installs and runs them the
same way as on Windows.

> Linux support is new. Building from source, SteamCMD, the Oxide install, process handling and
> archives were tested on Debian 12. A full server install and a real server start on Linux have
> not been tested yet, so expect rough edges there. The release archive was tried on a clean
> Debian 12 with no Node.js installed.

What you need first (Debian or Ubuntu names):

```bash
sudo apt install lib32gcc-s1 unzip zip
```

- `lib32gcc-s1`: SteamCMD is a 32-bit program and needs the system's 32-bit libraries;
- `unzip` and `zip`: for installing Oxide and for Export / Import;
- at least 10 GB of free disk space.

If one of them is missing, the panel says which and how to install it.

**From the release** (x86_64): `rust-panel-linux-x64.tar.gz` holds Node.js, the panel and a start
script, so nothing else is needed:

```bash
wget https://github.com/VanyaRPP/EasyRustServer/releases/latest/download/rust-panel-linux-x64.tar.gz
tar -xzf rust-panel-linux-x64.tar.gz
./rust-panel/rust-panel
```

The Rust server and the panel's data go to `rust-panel/runtime`. To update, stop the panel and
unpack the new archive over the old one: `runtime/` stays as it is.

**From source**, with Node.js 22.12 or newer, build and start the panel as in
[Running from source](#running-from-source). The variable skips downloading Electron, which only
the Windows app needs:

```bash
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install
npm run build
npm start
```

Use an ordinary user, not root. SteamCMD keeps its own files in `~/Steam`; everything else is in
`runtime/`, as on Windows.

**On a remote machine**, do not open the panel to the network: it has no login yet. Leave it on
`127.0.0.1` and reach it through an SSH tunnel from your own computer, then open
http://localhost:3000 there:

```bash
ssh -L 3000:127.0.0.1:3000 user@your-server
```

Players only need the game port (28015/UDP by default) open in the machine's firewall.

**To keep the panel running**, a systemd unit along these lines works (adjust the user and
paths). `KillMode=process` matters: the Rust server is a process of its own, and without it
systemd would stop the server every time the panel restarts.

```ini
[Unit]
Description=Rust Panel
After=network-online.target
Wants=network-online.target

[Service]
User=rust
WorkingDirectory=/home/rust/rust-panel
ExecStart=/home/rust/rust-panel/rust-panel
Restart=on-failure
KillMode=process

[Install]
WantedBy=multi-user.target
```

Run from source, use `WorkingDirectory=/home/rust/RustServer` and
`ExecStart=/usr/bin/node apps/api/dist/main.js` instead.

An archive exported on Windows imports on Linux and the other way round.

## Releases

A release is a tag. GitHub Actions (`.github/workflows/release.yml`) builds the exe on Windows
and the Linux archive on Linux (and starts the archive once to check it), and attaches both to a
GitHub release with generated notes. The Windows app updates itself from the release's
`RustPanel.exe`, so keep that name.

`npm run linux:dist` builds the Linux archive into `release/` on any system: it takes the
official Node.js for Linux of the version it runs on, checked against nodejs.org's checksums.

```powershell
npm run release:version -- 0.4.0
git commit -am "Release 0.4.0"
git tag v0.4.0
git push origin main v0.4.0
```

The workflow refuses a tag that does not match the version in `package.json`.

## Stack and layout

A monorepo on npm workspaces:

| Path | What it is |
|---|---|
| `apps/api` | The API: NestJS 12 on Fastify, built with SWC. In production it also serves the built panel |
| `apps/panel` | The interface: Next.js 16 (App Router), React, Tailwind CSS. Built statically into `apps/panel/out` |
| `apps/desktop` | The Windows app: Electron, tray, one portable exe |
| `packages/shared` | Shared by the API and the panel: types, and the API's message catalogs |
| `runtime/` | Created at run time, not in git (see below) |

In production this is **one process**: Nest serves both `/api` and the panel's static pages.
State and the log reach the browser over Server-Sent Events (`/api/events`).

What differs between Windows and Linux (file names, SteamCMD's download, the Oxide build, the
server's environment) is in `apps/api/src/platform.ts`; finding and ending processes and packing
archives are in `apps/api/src/lib/processes.ts`.

API modules (`apps/api/src`):

| Module | In charge of |
|---|---|
| `console/` | The panel console: a line buffer and events for the browser |
| `settings/` | `runtime/settings.json` (the server) and `runtime/panel.json` (the RustMaps key) |
| `maps/` | Map previews through RustMaps |
| `players/` | Online players, history, kick, mute, bans, roles |
| `permissions/` | Oxide groups and permissions, through the helper plugin `RustPanel.cs` |
| `updates/` | Checking for Rust, Oxide and plugin updates; "Update all" |
| `maintenance/` | Wipes, world backups and restores, the schedule, warnings in chat |
| `metrics/` | CPU, memory, FPS and players over time |
| `network/` | The access check: public address, the router over UPnP, the firewall |
| `transfer/` | Exporting the server to an archive for a friend, and importing one |
| `steamcmd/` | Downloading SteamCMD, installing and updating the server |
| `oxide/` | Installing Oxide |
| `server/` | The server process, RCON, status, the event stream, commands, background tasks (install, update, Oxide) |
| `plugins/` | Oxide plugins: the list, the uMod catalog, installing, removing, settings, tools |
| `lib/` | Reading logs, the RCON client, processes, serving Next's static export |

### Languages

- Everything the API says to people (errors, the panel's own console lines, task stages) is a
  code with parameters, defined in English in `packages/shared/messages/en.json`, with `uk.json`
  and `ru.json` beside it. The API answers with the code and the English text; the panel shows
  the code in the viewer's language.
- The panel's own texts are in `apps/panel/src/locales/<language>/<area>.json`. English is the
  source: its keys are the type every `t('…')` call is checked against, and the compiler requires
  the other languages to have them all.
- Another language is a new folder there, a new file in `packages/shared/messages`, and an entry
  in `LANGS` in `apps/panel/src/locales/index.ts`.
- The tray menu of the Windows app follows the Windows language.
- Server output is shown as Rust and the plugins print it, untranslated.

## What is in `runtime/`

| Path | Contents |
|---|---|
| `steamcmd/` | SteamCMD |
| `rust/` | The Rust server's files; the world and players are in `rust/server/<identity>/` |
| `rust/oxide/` | Oxide: `plugins/` (`.cs`), `config/` (plugin settings), `data/`, `logs/` |
| `oxide.json` | The Oxide version installed through the panel |
| `logs/rust.log` | The log of the server's current run |
| `settings.json` | Server settings, including the RCON password |
| `panel.json` | Panel settings, including the RustMaps API key. A secret: it is never sent to the browser and never exported |
| `map.json` | The link to the map image from the latest start |
| `players.json` | Players the panel has seen on the server |
| `backups/` | World backups (`world-…`), what wipes and restores replaced (`wipe-…`, `restore-…`), previous versions of plugin files, and everything an import replaced |
| `schedule.json`, `schedule-state.json` | The maintenance schedule, and what it last ran |
| `metrics.json` | A week of monitoring readings |
| `exports/` | Archives for friends |
| `server.pid` | The PID of the running server |

## Configuration

Most options are on the Settings page. All of them live in `runtime/settings.json` (the file
appears after the panel's first start):

| Field | Default | What it is |
|---|---|---|
| `hostname` | `My Rust Server` | The name in the server browser |
| `description` | `A Rust server run with Rust Panel` | The description |
| `worldSize` | `3000` | Map size. A bigger map takes longer to start and more memory |
| `seed` | random | The map generation seed |
| `maxPlayers` | `10` | Player slots |
| `port` | `28015` | Game port (UDP) |
| `rconPort` | `28016` | RCON port (TCP); the panel's console works through it |
| `rconPassword` | random | RCON password |
| `identity` | `main` | The folder the world is saved in |

Environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `PANEL_HOST` | `127.0.0.1` | The address the API listens on |
| `PANEL_PORT` | `3000` | The API's port |
| `PANEL_RUNTIME_DIR` | `./runtime` | Where the Rust server and the panel's data live |
| `PANEL_STATIC_DIR` | `apps/panel/out` | The built panel the API serves |
| `PANEL_API_URL` | `http://127.0.0.1:3000` | Where `next dev` forwards `/api` (development only) |
| `PANEL_RELEASES_URL` | GitHub's latest release | Where the panel looks for its new version, e.g. to try an update before publishing it |

## Security

By default the panel is reachable only from this computer. It starts processes and runs commands
on the server, and there is no password login yet, so do not open it to the network
(`PANEL_HOST=0.0.0.0`) until there is one.

Rust Panel is not affiliated with Facepunch Studios, uMod, RustMaps or Looty.
