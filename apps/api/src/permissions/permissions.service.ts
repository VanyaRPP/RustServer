import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import type {
  PermissionGroup,
  PermissionsOverview,
  PermissionsUnavailable,
  PermissionTarget,
  PermissionUser,
} from '@rust-panel/shared';
import { paths } from '../config';
import { ConsoleService } from '../console/console.service';
import { badRequest, conflict, notFound, msg, PanelException } from '../messages';
import { OxideService } from '../oxide/oxide.service';
import { PlayersService, STEAM_ID_RE } from '../players/players.service';
import { PluginsService } from '../plugins/plugins.service';
import { ServerService } from '../server/server.service';
import { BRIDGE_NAME, BRIDGE_SOURCE, BRIDGE_TITLE } from './bridge-plugin';

/** Oxide lowercases group names; the panel also keeps them to what is safe everywhere. */
export const GROUP_NAME_RE = /^[a-z0-9_-]{1,32}$/;
/** Oxide's own groups: every player is in "default", owners join "admin" when they connect. */
const BUILTIN_GROUPS = new Set(['default', 'admin']);

/** What the helper plugin answers to `rustpanel.permissions`. */
interface Snapshot {
  permissions: { name: string; plugin: string | null }[];
  groups: { name: string; title: string; rank: number; parent: string | null; permissions: string[]; members: string[] }[];
  users: { id: string; name: string | null; groups: string[]; permissions: string[] }[];
}

type ReadResult = { status: 'ready'; snapshot: Snapshot } | { status: 'unavailable'; reason: PermissionsUnavailable };

/** What `rustpanel.change` takes; see bridge-plugin.ts. */
type Change =
  | { action: 'grant' | 'revoke'; target: PermissionTarget; name: string; permissions: string[] }
  | { action: 'createGroup'; group: string; title: string; parent: string }
  | { action: 'updateGroup'; group: string; title?: string; setParent: boolean; parent: string }
  | { action: 'removeGroup'; group: string }
  | { action: 'addMember' | 'removeMember'; group: string; name: string };

function parseSnapshot(reply: string): Snapshot | null {
  try {
    const data = JSON.parse(reply) as Partial<Snapshot>;
    return Array.isArray(data.permissions) && Array.isArray(data.groups) && Array.isArray(data.users)
      ? (data as Snapshot)
      : null;
  } catch {
    return null;
  }
}

const byName = (a: string, b: string) => a.localeCompare(b);

/**
 * Oxide groups and permissions, read from and changed in the running server through the panel's
 * helper plugin (bridge-plugin.ts). Oxide keeps them in binary files that only it reads, and knows
 * a plugin's permissions only while the plugin is loaded, so all of this needs a running server.
 */
@Injectable()
export class PermissionsService {
  constructor(
    private readonly log: ConsoleService,
    private readonly server: ServerService,
    private readonly oxide: OxideService,
    private readonly plugins: PluginsService,
    private readonly players: PlayersService,
  ) {}

  async overview(): Promise<PermissionsOverview> {
    const result = await this.read();
    return result.status === 'ready' ? this.toOverview(result.snapshot) : result;
  }

  async setPermissions(
    target: PermissionTarget,
    name: string,
    permissions: string[],
    grant: boolean,
  ): Promise<PermissionsOverview> {
    const snapshot = await this.ready();
    const list = [...new Set(permissions)];
    const known = new Set(snapshot.permissions.map((p) => p.name));
    const unknown = list.find((p) => !known.has(p));
    if (unknown) throw badRequest('perms.unknownPermission', { permission: unknown });
    if (target === 'group') this.requireGroup(snapshot, name);
    else this.checkSteamId(name);

    await this.change({ action: grant ? 'grant' : 'revoke', target, name, permissions: list });
    const text = list.join(', ');
    this.log.write(
      'panel',
      target === 'group'
        ? msg(grant ? 'perms.grantedGroup' : 'perms.revokedGroup', { group: name, list: text })
        : msg(grant ? 'perms.grantedUser' : 'perms.revokedUser', { player: this.playerText(snapshot, name), list: text }),
    );
    return this.overview();
  }

  async createGroup(name: string, title: string | undefined, parent: string | undefined): Promise<PermissionsOverview> {
    const snapshot = await this.ready();
    if (!GROUP_NAME_RE.test(name)) throw badRequest('perms.groupName');
    if (snapshot.groups.some((g) => g.name === name)) throw conflict('perms.groupExists', { group: name });
    if (parent) this.requireGroup(snapshot, parent);

    await this.change({ action: 'createGroup', group: name, title: title?.trim() || name, parent: parent ?? '' });
    this.log.write('panel', msg('perms.groupCreated', { group: name }));
    return this.overview();
  }

  /** `parent`: a group to inherit from, null to inherit from none, undefined to leave it. */
  async updateGroup(name: string, title: string | undefined, parent: string | null | undefined): Promise<PermissionsOverview> {
    const snapshot = await this.ready();
    this.requireGroup(snapshot, name);
    if (parent) {
      this.requireGroup(snapshot, parent);
      if (this.inheritsFrom(snapshot, parent, name)) throw badRequest('perms.parentLoop');
    }

    await this.change({
      action: 'updateGroup',
      group: name,
      ...(title !== undefined ? { title: title.trim() || name } : {}),
      setParent: parent !== undefined,
      parent: parent ?? '',
    });
    this.log.write('panel', msg('perms.groupUpdated', { group: name }));
    return this.overview();
  }

  async removeGroup(name: string): Promise<PermissionsOverview> {
    const snapshot = await this.ready();
    this.requireGroup(snapshot, name);
    if (BUILTIN_GROUPS.has(name)) throw conflict('perms.builtinGroup', { group: name });

    await this.change({ action: 'removeGroup', group: name });
    this.log.write('panel', msg('perms.groupRemoved', { group: name }));
    return this.overview();
  }

  async setMember(group: string, steamId: string, member: boolean): Promise<PermissionsOverview> {
    const snapshot = await this.ready();
    this.requireGroup(snapshot, group);
    this.checkSteamId(steamId);
    // Oxide adds every player to "default" when they join, whatever the panel does.
    if (group === 'default') throw conflict('perms.defaultGroup');

    await this.change({ action: member ? 'addMember' : 'removeMember', group, name: steamId });
    const player = this.playerText(snapshot, steamId);
    this.log.write('panel', msg(member ? 'perms.memberAdded' : 'perms.memberRemoved', { player, group }));
    return this.overview();
  }

  /** Writes the helper plugin when it is missing or differs from this panel's version; Oxide loads it by itself. */
  private async ensureBridge(): Promise<void> {
    const file = path.join(paths.oxidePlugins, `${BRIDGE_NAME}.cs`);
    if ((await readFile(file, 'utf8').catch(() => null)) === BRIDGE_SOURCE) return;
    await mkdir(paths.oxidePlugins, { recursive: true });
    await writeFile(file, BRIDGE_SOURCE, 'utf8');
    this.log.write('panel', msg('perms.bridgeInstalled', { file: `oxide/plugins/${BRIDGE_NAME}.cs` }));
  }

  private async read(): Promise<ReadResult> {
    if (!(await this.oxide.status()).installed) return { status: 'unavailable', reason: 'no_oxide' };
    await this.ensureBridge();
    if (!this.server.isRunning()) return { status: 'unavailable', reason: 'not_running' };

    const reply = await this.server.runCommand('rustpanel.permissions', 15_000);
    if (reply === null) return { status: 'unavailable', reason: 'console' };
    const snapshot = parseSnapshot(reply);
    if (snapshot) return { status: 'ready', snapshot };
    // Before Oxide has compiled the plugin, the server does not know the command.
    if (!this.plugins.isLoaded(BRIDGE_TITLE)) return { status: 'unavailable', reason: 'loading' };
    throw new PanelException(502, 'perms.bridgeError', { error: reply.trim().slice(0, 200) || 'no answer' });
  }

  private async ready(): Promise<Snapshot> {
    const result = await this.read();
    if (result.status === 'ready') return result.snapshot;
    switch (result.reason) {
      case 'no_oxide':
        throw conflict('oxide.installFirst');
      case 'not_running':
        throw conflict('perms.serverOff');
      case 'console':
        throw conflict('console.notConnected');
      case 'loading':
        throw conflict('perms.loading');
    }
  }

  private async change(change: Change): Promise<void> {
    // Base64 keeps titles with spaces or quotes in one console argument.
    const payload = Buffer.from(JSON.stringify(change), 'utf8').toString('base64');
    const reply = await this.server.runCommand(`rustpanel.change ${payload}`, 15_000);
    if (reply === null) throw conflict('console.notConnected');

    let result: { ok?: boolean; error?: string | null };
    try {
      result = JSON.parse(reply) as typeof result;
    } catch {
      throw new PanelException(502, 'perms.bridgeError', { error: reply.trim().slice(0, 200) || 'no answer' });
    }
    if (result.ok) return;
    // The panel checks all of this first; these are for changes made in the game meanwhile.
    const group = 'group' in change ? change.group : change.name;
    switch (result.error) {
      case 'no_group':
        throw notFound('perms.unknownGroup', { group });
      case 'group_exists':
        throw conflict('perms.groupExists', { group });
      case 'bad_parent':
        throw badRequest('perms.parentLoop');
      case 'no_permission':
        throw badRequest('perms.unknownPermission', {
          permission: 'permissions' in change ? change.permissions.join(', ') : '',
        });
      default:
        throw new PanelException(502, 'perms.bridgeError', { error: result.error ?? 'unknown' });
    }
  }

  private toOverview(snapshot: Snapshot): PermissionsOverview {
    const builtinFirst = (a: PermissionGroup, b: PermissionGroup) => {
      const order = (g: PermissionGroup) => (g.name === 'default' ? 0 : g.name === 'admin' ? 1 : 2);
      return order(a) - order(b) || b.rank - a.rank || byName(a.name, b.name);
    };
    const groups: PermissionGroup[] = snapshot.groups
      .map((g) => ({
        name: g.name,
        title: g.title || g.name,
        rank: g.rank ?? 0,
        parent: g.parent || null,
        permissions: [...(g.permissions ?? [])].sort(byName),
        members: [...new Set(g.members ?? [])].sort(),
      }))
      .sort(builtinFirst);

    const users: PermissionUser[] = snapshot.users
      .map((u) => ({
        steamId: u.id,
        name: this.displayName(u.id, u.name),
        groups: [...(u.groups ?? [])].sort(byName),
        permissions: [...(u.permissions ?? [])].sort(byName),
      }))
      .sort((a, b) => byName(a.name.toLowerCase(), b.name.toLowerCase()) || byName(a.steamId, b.steamId));

    const permissions = snapshot.permissions
      .map((p) => ({ name: p.name, plugin: p.plugin ?? (p.name.startsWith('oxide.') ? 'Oxide' : null) }))
      .sort((a, b) => byName(a.name, b.name));

    return { status: 'ready', permissions, groups, users };
  }

  /** Oxide calls players it has not seen "Unnamed"; the panel may know better. */
  private displayName(steamId: string, oxideName: string | null): string {
    const fromOxide = oxideName && oxideName !== 'Unnamed' ? oxideName : null;
    return fromOxide ?? this.players.knownName(steamId) ?? '';
  }

  /** "Name (76561198…)" for the console, or just the Steam ID when nobody knows the name. */
  private playerText(snapshot: Snapshot, steamId: string): string {
    const user = snapshot.users.find((u) => u.id === steamId);
    const name = this.displayName(steamId, user?.name ?? null);
    return name ? `${name} (${steamId})` : steamId;
  }

  private requireGroup(snapshot: Snapshot, name: string): void {
    if (!snapshot.groups.some((g) => g.name === name)) throw notFound('perms.unknownGroup', { group: name });
  }

  private checkSteamId(steamId: string): void {
    if (!STEAM_ID_RE.test(steamId)) throw badRequest('players.badSteamId');
  }

  /** True when `group` is `ancestor` or inherits from it, directly or through other groups. */
  private inheritsFrom(snapshot: Snapshot, group: string, ancestor: string): boolean {
    const parents = new Map(snapshot.groups.map((g) => [g.name, g.parent || null]));
    const seen = new Set<string>();
    for (let current: string | null = group; current && !seen.has(current); current = parents.get(current) ?? null) {
      if (current === ancestor) return true;
      seen.add(current);
    }
    return false;
  }
}
