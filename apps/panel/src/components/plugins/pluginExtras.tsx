import type { ComponentType } from 'react';
import { BetterLootTools } from './BetterLootTools';

/**
 * Extra tools for plugins the panel knows, by plugin name. `ready` is true when
 * the server runs and Oxide has loaded the plugin. Add an entry here for the next one.
 */
export const PLUGIN_EXTRAS: Record<string, ComponentType<{ ready: boolean }>> = {
  BetterLoot: BetterLootTools,
};
