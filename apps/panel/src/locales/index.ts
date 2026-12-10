// The panel's own texts, one JSON file per area and language. English is the source: its keys
// are the type the compiler checks every `t('…')` against, and the other languages must have
// them all. What the API says (errors, console lines, stages) lives in packages/shared/messages.
//
// Plural keys end with a CLDR category: `_one` and `_other` in English; `_one`, `_few`, `_many`
// and `_other` in Ukrainian and Russian. Use them through `plural('key', count)`.
import enCommon from './en/common.json';
import enConsole from './en/console.json';
import enMaintenance from './en/maintenance.json';
import enMonitoring from './en/monitoring.json';
import enNetwork from './en/network.json';
import enOverview from './en/overview.json';
import enPermissions from './en/permissions.json';
import enPlayers from './en/players.json';
import enPlugins from './en/plugins.json';
import enRecommended from './en/recommended.json';
import enSettings from './en/settings.json';
import enTools from './en/tools.json';
import enTransfer from './en/transfer.json';
import enUpdates from './en/updates.json';
import ruCommon from './ru/common.json';
import ruConsole from './ru/console.json';
import ruMaintenance from './ru/maintenance.json';
import ruMonitoring from './ru/monitoring.json';
import ruNetwork from './ru/network.json';
import ruOverview from './ru/overview.json';
import ruPermissions from './ru/permissions.json';
import ruPlayers from './ru/players.json';
import ruPlugins from './ru/plugins.json';
import ruRecommended from './ru/recommended.json';
import ruSettings from './ru/settings.json';
import ruTools from './ru/tools.json';
import ruTransfer from './ru/transfer.json';
import ruUpdates from './ru/updates.json';
import ukCommon from './uk/common.json';
import ukConsole from './uk/console.json';
import ukMaintenance from './uk/maintenance.json';
import ukMonitoring from './uk/monitoring.json';
import ukNetwork from './uk/network.json';
import ukOverview from './uk/overview.json';
import ukPermissions from './uk/permissions.json';
import ukPlayers from './uk/players.json';
import ukPlugins from './uk/plugins.json';
import ukRecommended from './uk/recommended.json';
import ukSettings from './uk/settings.json';
import ukTools from './uk/tools.json';
import ukTransfer from './uk/transfer.json';
import ukUpdates from './uk/updates.json';

const en = {
  ...enCommon,
  ...enOverview,
  ...enNetwork,
  ...enConsole,
  ...enSettings,
  ...enPlugins,
  ...enRecommended,
  ...enTools,
  ...enPlayers,
  ...enPermissions,
  ...enMaintenance,
  ...enMonitoring,
  ...enTransfer,
  ...enUpdates,
};

export type UiKey = keyof typeof en;

type PluralBase<K> = K extends `${infer Base}_other` ? Base : never;
/** "players.count" for the keys "players.count_one", "players.count_other"… */
export type PluralKey = PluralBase<UiKey>;

const uk: Record<UiKey, string> = {
  ...ukCommon,
  ...ukOverview,
  ...ukNetwork,
  ...ukConsole,
  ...ukSettings,
  ...ukPlugins,
  ...ukRecommended,
  ...ukTools,
  ...ukPlayers,
  ...ukPermissions,
  ...ukMaintenance,
  ...ukMonitoring,
  ...ukTransfer,
  ...ukUpdates,
};

const ru: Record<UiKey, string> = {
  ...ruCommon,
  ...ruOverview,
  ...ruNetwork,
  ...ruConsole,
  ...ruSettings,
  ...ruPlugins,
  ...ruRecommended,
  ...ruTools,
  ...ruPlayers,
  ...ruPermissions,
  ...ruMaintenance,
  ...ruMonitoring,
  ...ruTransfer,
  ...ruUpdates,
};

export const LANGS = [
  { code: 'en', name: 'English', locale: 'en-GB' },
  { code: 'uk', name: 'Українська', locale: 'uk-UA' },
  { code: 'ru', name: 'Русский', locale: 'ru-RU' },
] as const;

export type Lang = (typeof LANGS)[number]['code'];

export const DEFAULT_LANG: Lang = 'en';

export const UI: Record<Lang, Record<UiKey, string>> = { en, uk, ru };
