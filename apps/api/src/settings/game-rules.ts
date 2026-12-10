import type { GameRules } from '@rust-panel/shared';

// Rust's own console variables the panel offers as "game rules". Each was checked on a live
// server with `find <name>` (Rust 2637, December 2026); the defaults are Rust's own, so a server
// whose rules were never touched plays exactly as before.

const URL_RE = /^https?:\/\/[^\s"]{1,290}$/;
/** Server browser tags: words and commas (see the Rust wiki for the list). */
const TAGS_RE = /^[a-z0-9]+(,[a-z0-9]+)*$/i;

type Rule =
  | { key: keyof GameRules; convar: string; kind: 'bool'; fallback: boolean }
  | { key: keyof GameRules; convar: string; kind: 'number'; fallback: number; min: number; max: number; step: 'int' | 'any' }
  | { key: keyof GameRules; convar: string; kind: 'text'; fallback: string; pattern: RegExp };

export const GAME_RULES: Rule[] = [
  { key: 'pve', convar: 'server.pve', kind: 'bool', fallback: false },
  { key: 'radiation', convar: 'server.radiation', kind: 'bool', fallback: true },
  { key: 'stability', convar: 'server.stability', kind: 'bool', fallback: true },
  { key: 'upkeep', convar: 'decay.upkeep', kind: 'bool', fallback: true },
  { key: 'decayScale', convar: 'decay.scale', kind: 'number', fallback: 1, min: 0, max: 10, step: 'any' },
  { key: 'events', convar: 'server.events', kind: 'bool', fallback: true },
  { key: 'bradley', convar: 'bradley.enabled', kind: 'bool', fallback: true },
  { key: 'teamSize', convar: 'relationshipmanager.maxteamsize', kind: 'number', fallback: 8, min: 0, max: 128, step: 'int' },
  { key: 'saveInterval', convar: 'server.saveinterval', kind: 'number', fallback: 600, min: 60, max: 3600, step: 'int' },
  { key: 'idleKick', convar: 'server.idlekick', kind: 'number', fallback: 30, min: 0, max: 1440, step: 'int' },
  { key: 'globalChat', convar: 'chat.globalchat', kind: 'bool', fallback: true },
  { key: 'headerImage', convar: 'server.headerimage', kind: 'text', fallback: '', pattern: URL_RE },
  { key: 'logoImage', convar: 'server.logoimage', kind: 'text', fallback: '', pattern: URL_RE },
  { key: 'url', convar: 'server.url', kind: 'text', fallback: '', pattern: URL_RE },
  { key: 'tags', convar: 'server.tags', kind: 'text', fallback: '', pattern: TAGS_RE },
];

export function defaultGameRules(): GameRules {
  return Object.fromEntries(GAME_RULES.map((r) => [r.key, r.fallback])) as unknown as GameRules;
}

/** One value checked against its rule; undefined when it does not fit. */
function valid(rule: Rule, value: unknown): boolean | number | string | undefined {
  switch (rule.kind) {
    case 'bool':
      return typeof value === 'boolean' ? value : undefined;
    case 'number':
      return typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= rule.min &&
        value <= rule.max &&
        (rule.step === 'any' || Number.isInteger(value))
        ? value
        : undefined;
    case 'text': {
      if (typeof value !== 'string') return undefined;
      const text = value.trim();
      return text === '' || rule.pattern.test(text) ? text : undefined;
    }
  }
}

/** The rules from settings.json or an import: each value checked, anything missing or wrong from `base`. */
export function sanitizeGameRules(input: unknown, base: GameRules = defaultGameRules()): GameRules {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  return Object.fromEntries(GAME_RULES.map((r) => [r.key, valid(r, source[r.key]) ?? base[r.key]])) as unknown as GameRules;
}

/** The first given value that does not fit its rule, for error messages; null when all fit. Absent ones are kept. */
export function invalidGameRule(input: Record<string, unknown>): keyof GameRules | null {
  return GAME_RULES.find((r) => r.key in input && valid(r, input[r.key]) === undefined)?.key ?? null;
}

const asConsole = (value: boolean | number | string) => (typeof value === 'string' ? `"${value}"` : String(value));

/** Command-line arguments for the server. Empty texts are left out: Rust's own default is empty. */
export function gameRuleArgs(rules: GameRules): string[] {
  return GAME_RULES.flatMap((r) => {
    const value = rules[r.key];
    return value === '' ? [] : [`+${r.convar}`, String(value)];
  });
}

/**
 * Console commands that set every rule on a running server. Sent after each start too: Rust also
 * reads cfg/serverauto.cfg, which keeps values changed in the game and would win over the
 * command line.
 */
export function gameRuleCommands(rules: GameRules): string[] {
  return GAME_RULES.map((r) => `${r.convar} ${asConsole(rules[r.key])}`);
}
