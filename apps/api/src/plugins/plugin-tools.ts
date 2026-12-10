import type { MessageCode } from '../messages';

// Console commands a plugin offers, that the panel may run for it. Only these:
// the panel never sends a command typed by the browser on a plugin's behalf.

export interface PluginTool {
  /** Written to the panel console when the tool has run; takes {title}. */
  label: MessageCode;
  /** The argument the commands take, if any, and how it must look. */
  arg?: { pattern: RegExp; error: MessageCode };
  /** Console commands, run in order. */
  commands: (arg: string) => string[];
}

/**
 * Grants the plugin's permissions to an Oxide group: "default" is every player,
 * "admin" is the server's owners. Without them these plugins do nothing.
 */
const grantAccess = (group: 'default' | 'admin', ...permissions: string[]): PluginTool => ({
  label: 'plugins.tool.grantAccess',
  commands: () => permissions.map((permission) => `oxide.grant group ${group} ${permission}`),
});

export const PLUGIN_TOOLS: Record<string, Record<string, PluginTool>> = {
  // Better Loot: https://umod.org/plugins/better-loot. All three commands are RCON-only.
  BetterLoot: {
    // Downloads a loot setup shared from looty.cc and applies it.
    'looty-import': {
      label: 'plugins.tool.lootyImport',
      arg: { pattern: /^[A-Za-z0-9_-]{3,100}$/, error: 'plugins.lootyCodeFormat' },
      commands: (code) => [`looty ${code}`],
    },
    // Copies LootTables, LootGroups, Blacklist and GatherRates to *.json.bak (one copy, overwritten each time).
    backup: { label: 'plugins.tool.backup', commands: () => ['bl-backup'] },
    // Puts the *.json.bak copies back.
    restore: { label: 'plugins.tool.restore', commands: () => ['bl-restore'] },
  },

  // The recommended plugins that need a permission (apps/panel/src/lib/recommended.ts).
  // /home and /tpr; accepting a request (/tpa) needs no permission of its own by default.
  NTeleportation: { 'grant-access': grantAccess('default', 'nteleportation.home', 'nteleportation.tpr') },
  // /remove on the player's own buildings.
  RemoverTool: { 'grant-access': grantAccess('default', 'removertool.normal') },
  FurnaceSplitter: { 'grant-access': grantAccess('default', 'furnacesplitter.use') },
  // By default No Decay protects only what belongs to players with this permission.
  NoDecay: { 'grant-access': grantAccess('default', 'nodecay.use') },
  InstantCraft: { 'grant-access': grantAccess('default', 'instantcraft.use') },
  // /vanish; owners are in Oxide's "admin" group.
  Vanish: { 'grant-access': grantAccess('admin', 'vanish.allow') },
};
