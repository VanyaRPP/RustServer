import type { PermissionDef, PermissionGroup, PermissionUser } from '@rust-panel/shared';

// What follows from Oxide's rules: a group has its own permissions plus its parent's (and so on up);
// a player has their own plus those of every group they are in.

export type GroupsByName = ReadonlyMap<string, PermissionGroup>;

export function groupsByName(groups: PermissionGroup[]): GroupsByName {
  return new Map(groups.map((g) => [g.name, g]));
}

/** The group, then its parent, its parent's parent… (stops on a loop). */
export function groupChain(name: string, groups: GroupsByName): PermissionGroup[] {
  const chain: PermissionGroup[] = [];
  const seen = new Set<string>();
  for (let g = groups.get(name); g && !seen.has(g.name); g = g.parent ? groups.get(g.parent) : undefined) {
    chain.push(g);
    seen.add(g.name);
  }
  return chain;
}

/** Every permission a group has, mapped to the group in its chain that grants it (its own name first). */
export function groupPermissions(name: string, groups: GroupsByName): Map<string, string> {
  const result = new Map<string, string>();
  for (const g of groupChain(name, groups)) {
    for (const p of g.permissions) if (!result.has(p)) result.set(p, g.name);
  }
  return result;
}

/** What a group inherits, without its own permissions. */
export function inheritedByGroup(name: string, groups: GroupsByName): Map<string, string> {
  const all = groupPermissions(name, groups);
  for (const [p, from] of all) if (from === name) all.delete(p);
  return all;
}

/** Permissions a player gets through their groups, mapped to one group that gives each. */
export function fromGroups(groupNames: string[], groups: GroupsByName): Map<string, string> {
  const result = new Map<string, string>();
  for (const name of groupNames) {
    for (const [p, from] of groupPermissions(name, groups)) if (!result.has(p)) result.set(p, from);
  }
  return result;
}

/** True when the player has the permission, directly or through a group. */
export function userHas(user: PermissionUser, permission: string, groups: GroupsByName): boolean {
  return user.permissions.includes(permission) || fromGroups(user.groups, groups).has(permission);
}

/** Groups that inherit from `name`, directly or not: they cannot become its parent. */
export function descendants(name: string, groups: PermissionGroup[]): Set<string> {
  const byName = groupsByName(groups);
  const result = new Set<string>();
  for (const g of groups) {
    if (g.name !== name && groupChain(g.name, byName).some((c) => c.name === name)) result.add(g.name);
  }
  return result;
}

export interface PluginSection {
  /** null: no loaded plugin matches the prefix. */
  plugin: string | null;
  permissions: string[];
}

/** Permissions grouped by the plugin that registered them, plugins in alphabetical order, unknown last. */
export function byPlugin(permissions: PermissionDef[]): PluginSection[] {
  const sections = new Map<string | null, string[]>();
  for (const p of permissions) {
    const list = sections.get(p.plugin) ?? [];
    list.push(p.name);
    sections.set(p.plugin, list);
  }
  return [...sections.entries()]
    .map(([plugin, list]) => ({ plugin, permissions: list.sort() }))
    .sort((a, b) => (a.plugin === null ? 1 : b.plugin === null ? -1 : a.plugin.localeCompare(b.plugin)));
}

export const STEAM_ID_RE = /^7656119\d{10}$/;
