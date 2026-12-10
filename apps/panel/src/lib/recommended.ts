/**
 * Plugins the panel recommends for a new server, each with its own tools in the
 * panel (components/plugins/pluginExtras.tsx). Keep the two lists in step.
 */
export interface RecommendedPlugin {
  /** uMod slug, for installing. */
  slug: string;
  /** Class and file name, as installed. */
  name: string;
  title: string;
  summary: string;
  /** What the panel adds for it. */
  inPanel: string;
}

export const RECOMMENDED: RecommendedPlugin[] = [
  {
    slug: 'better-loot',
    name: 'BetterLoot',
    title: 'Better Loot',
    summary: 'Свій лут у ящиках, бочках, у NPC і за місії, а також швидкість добування ресурсів.',
    inPanel: 'Застосування налаштувань з редактора Looty за кодом, резервні копії луту.',
  },
  {
    slug: 'stack-size-controller',
    name: 'StackSizeController',
    title: 'Stack Size Controller',
    summary: 'Більші стаки предметів: для всього одразу, для категорій чи окремих предметів.',
    inPanel: 'Множники стаків прямо в панелі, з прикладами «було → стане».',
  },
];

/** Opens a plugin's "Manage" section on the plugins page and scrolls to it. */
export function openPluginManagement(name: string): void {
  window.dispatchEvent(new CustomEvent('open-plugin', { detail: name }));
}
