import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import type {
  BanEntry,
  ConsoleLine,
  KnownPlayer,
  OnlinePlayer,
  PlayerRole,
  PlayersOverview,
  StaffEntry,
} from '@rust-panel/shared';
import { paths } from '../config';
import { ConsoleService } from '../console/console.service';
import { cfgDir, cleanArg, editCfg, readCfg, type CfgEntry } from '../lib/server-cfg';
import { badRequest, conflict, msg } from '../messages';
import { ServerService } from '../server/server.service';
import { SettingsService } from '../settings/settings.service';

/** Individual Steam accounts: 7656119 followed by 10 digits. */
export const STEAM_ID_RE = /^7656119\d{10}$/;
/** "Name with steamid 76561198000000000 joined from ip …" */
const JOIN_RE = /^(.+) with steamid (7656119\d{10}) joined from ip /;
const POLL_MS = 15_000;
const WRITECFG_EVERY_MS = 60_000;
const SAVE_DELAY_MS = 2_000;

interface RawPlayer {
  SteamID: string;
  DisplayName: string;
  Ping?: number;
  ConnectedSeconds?: number;
  Health?: number;
  IsMuted?: boolean;
}

interface RawBan {
  steamid: string;
  username?: string;
  notes?: string;
  expiry?: number;
}

function toBan(steamId: string, name: string, reason: string, expiry: number): BanEntry {
  return { steamId, name, reason, expiresAt: expiry > 0 ? new Date(expiry * 1000).toISOString() : null };
}

const isActiveBan = (expiry: number) => expiry === -1 || expiry * 1000 > Date.now();

/**
 * Players: who is online (RCON `playerlist`), who has been seen (runtime/players.json),
 * bans and roles. While the server runs, changes go through RCON and are saved
 * with `server.writecfg`; while it is stopped, the cfg files are edited directly.
 */
@Injectable()
export class PlayersService implements OnModuleInit, OnApplicationShutdown {
  private readonly history = new Map<string, KnownPlayer>();
  private online: OnlinePlayer[] | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastWriteCfg = 0;

  constructor(
    private readonly log: ConsoleService,
    private readonly server: ServerService,
    private readonly settings: SettingsService,
  ) {
    this.log.events.on('line', (line: ConsoleLine) => this.onLine(line));
  }

  async onModuleInit(): Promise<void> {
    try {
      const stored = JSON.parse(await readFile(paths.playersHistory, 'utf8')) as KnownPlayer[];
      for (const p of stored) if (STEAM_ID_RE.test(p.steamId)) this.history.set(p.steamId, p);
    } catch {
      // No history yet.
    }
    // Keeps "last seen" current even when nobody has the page open.
    this.timer = setInterval(() => void this.refreshOnline().catch(() => null), POLL_MS);
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      await this.saveHistory();
    }
  }

  async overview(): Promise<PlayersOverview> {
    const running = this.server.isRunning();
    const online = running ? await this.refreshOnline().catch(() => null) : null;
    const [bans, staff] = await Promise.all([this.bans(running), this.staff(running)]);
    return {
      serverRunning: running,
      online,
      known: [...this.history.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)),
      bans,
      staff,
    };
  }

  async kick(steamId: string, reason: string | undefined): Promise<void> {
    this.checkId(steamId);
    this.requireOnline(steamId);
    // Reasons and notes below end up in the game and its config files, so they are in English.
    const why = cleanArg(reason, 120) || 'Kicked from the panel';
    await this.rcon(`kick ${steamId} "${why}"`);
    this.log.write('panel', msg('players.kicked', { name: this.nameOf(steamId), reason: why }));
  }

  /** Bans for `hours`, or for good when hours is null. An online player is kicked too. */
  async ban(steamId: string, reason: string | undefined, hours: number | null): Promise<void> {
    this.checkId(steamId);
    const name = this.nameOf(steamId);
    const why = cleanArg(reason, 120) || 'Banned from the panel';

    if (this.server.isRunning()) {
      // banid takes the duration in hours.
      await this.rcon(`banid ${steamId} "${cleanArg(name, 64)}" "${why}"${hours ? ` ${hours}` : ''}`);
      if (this.online?.some((p) => p.steamId === steamId)) await this.rcon(`kick ${steamId} "Banned: ${why}"`);
      await this.writeCfg();
    } else {
      const expiry = hours ? Math.floor(Date.now() / 1000) + hours * 3600 : -1;
      await this.editFile('bans.cfg', (entries) => [
        ...entries.filter((e) => e.steamId !== steamId),
        { kind: 'banid', steamId, name, reason: why, expiry },
      ]);
    }
    this.log.write(
      'panel',
      hours
        ? msg('players.bannedHours', { name, steamId, hours, reason: why })
        : msg('players.bannedForever', { name, steamId, reason: why }),
    );
  }

  async unban(steamId: string): Promise<void> {
    this.checkId(steamId);
    if (this.server.isRunning()) {
      await this.rcon(`unban ${steamId}`);
      await this.writeCfg();
    } else {
      await this.editFile('bans.cfg', (entries) => entries.filter((e) => e.steamId !== steamId));
    }
    this.log.write('panel', msg('players.unbanned', { name: this.nameOf(steamId), steamId }));
  }

  /** Owner = full admin (auth level 2), moderator = auth level 1, player = neither. */
  async setRole(steamId: string, role: PlayerRole): Promise<void> {
    this.checkId(steamId);
    const name = this.nameOf(steamId);

    if (this.server.isRunning()) {
      await this.rcon(`removeowner ${steamId}`);
      await this.rcon(`removemoderator ${steamId}`);
      if (role === 'owner') await this.rcon(`ownerid ${steamId} "${cleanArg(name, 64)}" "Set from the panel"`);
      if (role === 'moderator') await this.rcon(`moderatorid ${steamId} "${cleanArg(name, 64)}" "Set from the panel"`);
      await this.writeCfg();
    } else {
      await this.editFile('users.cfg', (entries) => {
        const rest = entries.filter((e) => e.steamId !== steamId);
        if (role === 'player') return rest;
        const kind = role === 'owner' ? 'ownerid' : 'moderatorid';
        return [...rest, { kind, steamId, name, reason: 'Set from the panel', expiry: -1 }];
      });
    }
    const code = ({ owner: 'players.roleOwner', moderator: 'players.roleModerator', player: 'players.rolePlayer' } as const)[
      role
    ];
    this.log.write('panel', msg(code, { name, steamId }));
  }

  async setMuted(steamId: string, muted: boolean): Promise<void> {
    this.checkId(steamId);
    this.requireOnline(steamId);
    await this.rcon(`${muted ? 'mute' : 'unmute'} ${steamId}`);
    this.log.write('panel', msg(muted ? 'players.muted' : 'players.unmuted', { name: this.nameOf(steamId) }));
  }

  // --- reading ---

  private async refreshOnline(): Promise<OnlinePlayer[] | null> {
    if (!this.server.isRunning()) {
      this.online = null;
      return null;
    }
    const output = await this.server.runCommand('playerlist', 5000);
    if (output === null) return (this.online = null);

    const players = (JSON.parse(output) as RawPlayer[]).map(
      (p): OnlinePlayer => ({
        steamId: String(p.SteamID),
        name: p.DisplayName,
        ping: p.Ping ?? 0,
        connectedSeconds: p.ConnectedSeconds ?? 0,
        health: p.Health ?? 0,
        muted: p.IsMuted ?? false,
      }),
    );
    for (const p of players) this.seen(p.steamId, p.name);
    this.online = players;
    return players;
  }

  private async bans(running: boolean): Promise<BanEntry[]> {
    if (running) {
      const output = await this.server.runCommand('bans', 5000).catch(() => null);
      if (output !== null) {
        // Steam IDs come as bare numbers, too large for JavaScript numbers: quote them first.
        const raw = JSON.parse(output.replace(/"steamid"\s*:\s*(\d+)/g, '"steamid":"$1"')) as RawBan[];
        return raw
          .filter((b) => isActiveBan(b.expiry ?? -1))
          .map((b) => toBan(b.steamid, this.displayName(b.steamid, b.username), b.notes ?? '', b.expiry ?? -1));
      }
    }
    return (await this.readFile('bans.cfg'))
      .filter((e) => e.kind === 'banid' && isActiveBan(e.expiry))
      .map((e) => toBan(e.steamId, this.displayName(e.steamId, e.name), e.reason, e.expiry));
  }

  private async staff(running: boolean): Promise<StaffEntry[]> {
    // Roles given in game (F1) reach users.cfg only when the server saves its config.
    if (running && Date.now() - this.lastWriteCfg > WRITECFG_EVERY_MS) await this.writeCfg().catch(() => null);
    return (await this.readFile('users.cfg'))
      .filter((e) => e.kind === 'ownerid' || e.kind === 'moderatorid')
      .map((e) => ({
        steamId: e.steamId,
        name: this.displayName(e.steamId, e.name),
        role: e.kind === 'ownerid' ? 'owner' : 'moderator',
      }));
  }

  /** The name seen in game beats the one saved with the ban or role (often "Unknown player"). */
  private displayName(steamId: string, saved: string | undefined): string {
    return this.history.get(steamId)?.name || saved || '';
  }

  // --- helpers ---

  private onLine(line: ConsoleLine): void {
    if (line.source !== 'server') return;
    const join = JOIN_RE.exec(line.text);
    if (join) this.seen(join[2], join[1]);
  }

  private seen(steamId: string, name: string): void {
    const now = new Date().toISOString();
    const before = this.history.get(steamId);
    this.history.set(steamId, { steamId, name, firstSeen: before?.firstSeen ?? now, lastSeen: now });
    this.saveTimer ??= setTimeout(() => {
      this.saveTimer = null;
      void this.saveHistory();
    }, SAVE_DELAY_MS);
  }

  private async saveHistory(): Promise<void> {
    await writeFile(paths.playersHistory, JSON.stringify([...this.history.values()], null, 2) + '\n', 'utf8').catch(
      () => {},
    );
  }

  /** The name the panel has seen the player use, if any. */
  knownName(steamId: string): string | null {
    return this.online?.find((p) => p.steamId === steamId)?.name ?? this.history.get(steamId)?.name ?? null;
  }

  private nameOf(steamId: string): string {
    return (
      this.online?.find((p) => p.steamId === steamId)?.name ?? this.history.get(steamId)?.name ?? 'Unknown player'
    );
  }

  private checkId(steamId: string): void {
    if (!STEAM_ID_RE.test(steamId)) throw badRequest('players.badSteamId');
  }

  private requireOnline(steamId: string): void {
    if (!this.server.isRunning()) throw conflict('server.notRunning');
    if (!this.online?.some((p) => p.steamId === steamId)) throw conflict('players.notOnline');
  }

  private async rcon(command: string): Promise<string> {
    const output = await this.server.runCommand(command);
    if (output === null) throw conflict('console.notConnected');
    return output;
  }

  private async writeCfg(): Promise<void> {
    await this.rcon('server.writecfg');
    this.lastWriteCfg = Date.now();
  }

  private async cfgFile(name: string): Promise<string> {
    const { identity } = await this.settings.load();
    return path.join(cfgDir(paths.serverData, identity), name);
  }

  private async readFile(name: string): Promise<CfgEntry[]> {
    return readCfg(await this.cfgFile(name));
  }

  /** Only while the server is not running: it rewrites these files when it saves or stops. */
  private async editFile(name: string, change: (entries: CfgEntry[]) => CfgEntry[]): Promise<void> {
    if (this.server.isActive()) {
      throw conflict('players.waitTransition');
    }
    await editCfg(await this.cfgFile(name), change);
  }
}
