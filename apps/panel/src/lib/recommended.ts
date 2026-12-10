import type { UiKey } from '@/locales';

/**
 * Plugins the panel recommends for a new server, in groups. All are free uMod plugins.
 * - `inPanel`: the plugin has its own tools in the panel (components/plugins/pluginExtras.tsx).
 * - `access`: the plugin does nothing until a permission is granted; the panel can grant it
 *   with the plugin's "grant-access" tool (apps/api/src/plugins/plugin-tools.ts).
 * Keep those two files in step with this list.
 */
export interface RecommendedPlugin {
  /** uMod slug, for installing. */
  slug: string;
  /** Class and file name, as installed. */
  name: string;
  title: string;
  /** What it does. */
  summary: UiKey;
  /** What the panel adds for it. */
  inPanel?: UiKey;
  /** Who gets the plugin's permission from the panel's button. */
  access?: 'players' | 'admins';
}

export interface RecommendedGroup {
  title: UiKey;
  plugins: RecommendedPlugin[];
}

export const RECOMMENDED_GROUPS: RecommendedGroup[] = [
  {
    title: 'recommended.group.loot',
    plugins: [
      {
        slug: 'better-loot',
        name: 'BetterLoot',
        title: 'Better Loot',
        summary: 'recommended.betterLoot.summary',
        inPanel: 'recommended.betterLoot.inPanel',
      },
      {
        slug: 'stack-size-controller',
        name: 'StackSizeController',
        title: 'Stack Size Controller',
        summary: 'recommended.stackSize.summary',
        inPanel: 'recommended.stackSize.inPanel',
      },
    ],
  },
  {
    title: 'recommended.group.players',
    plugins: [
      {
        slug: 'nteleportation',
        name: 'NTeleportation',
        title: 'NTeleportation',
        summary: 'recommended.nteleportation.summary',
        access: 'players',
      },
      {
        slug: 'remover-tool',
        name: 'RemoverTool',
        title: 'Remover Tool',
        summary: 'recommended.removerTool.summary',
        access: 'players',
      },
      {
        slug: 'furnace-splitter',
        name: 'FurnaceSplitter',
        title: 'Furnace Splitter',
        summary: 'recommended.furnaceSplitter.summary',
        access: 'players',
      },
    ],
  },
  {
    title: 'recommended.group.rules',
    plugins: [
      {
        slug: 'no-decay',
        name: 'NoDecay',
        title: 'No Decay',
        summary: 'recommended.noDecay.summary',
        access: 'players',
      },
      {
        slug: 'instant-craft',
        name: 'InstantCraft',
        title: 'Instant Craft',
        summary: 'recommended.instantCraft.summary',
        access: 'players',
      },
    ],
  },
  {
    title: 'recommended.group.admins',
    plugins: [
      {
        slug: 'vanish',
        name: 'Vanish',
        title: 'Vanish',
        summary: 'recommended.vanish.summary',
        access: 'admins',
      },
      {
        slug: 'admin-radar',
        name: 'AdminRadar',
        title: 'Admin Radar',
        summary: 'recommended.adminRadar.summary',
      },
      {
        slug: 'death-notes',
        name: 'DeathNotes',
        title: 'Death Notes',
        summary: 'recommended.deathNotes.summary',
      },
    ],
  },
];

/** Opens a plugin's "Manage" section on the plugins page and scrolls to it. */
export function openPluginManagement(name: string): void {
  window.dispatchEvent(new CustomEvent('open-plugin', { detail: name }));
}
