import type { ComponentType } from 'react';
import { BetterLootTools } from './BetterLootTools';
import { StackSizeTools } from './StackSizeTools';

/**
 * Extra tools for plugins the panel knows, by plugin name. `ready` is true when
 * the server runs and Oxide has loaded the plugin. Add an entry here for the next one,
 * and list the plugin in lib/recommended.ts.
 */
export const PLUGIN_EXTRAS: Record<string, ComponentType<{ ready: boolean }>> = {
  BetterLoot: BetterLootTools,
  StackSizeController: StackSizeTools,
};
