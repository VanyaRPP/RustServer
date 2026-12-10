// Console commands a plugin offers, that the panel may run for it. Only these:
// the panel never sends a command typed by the browser on a plugin's behalf.

export interface PluginTool {
  /** For the panel log: what was done. */
  label: string;
  /** The argument the command takes, if any, and how it must look. */
  arg?: { pattern: RegExp; error: string };
  command: (arg: string) => string;
}

export const PLUGIN_TOOLS: Record<string, Record<string, PluginTool>> = {
  // Better Loot: https://umod.org/plugins/better-loot. All three commands are RCON-only.
  BetterLoot: {
    // Downloads a loot setup shared from looty.cc and applies it.
    'looty-import': {
      label: 'імпорт налаштувань з Looty',
      arg: { pattern: /^[A-Za-z0-9_-]{3,100}$/, error: 'Код Looty — літери, цифри, «-» або «_».' },
      command: (code) => `looty ${code}`,
    },
    // Copies LootTables, LootGroups, Blacklist and GatherRates to *.json.bak (one copy, overwritten each time).
    backup: { label: 'резервна копія луту', command: () => 'bl-backup' },
    // Puts the *.json.bak copies back.
    restore: { label: 'відновлення луту з резервної копії', command: () => 'bl-restore' },
  },
};
