'use client';

import { useEffect, useMemo, useState } from 'react';
import type { PluginFileContent, SaveFileResult } from '@rust-panel/shared';
import { get, put } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { UiKey } from '@/locales';
import { Button } from '../ui';
import { savedNotice } from './FileEditor';

// Stack Size Controller (https://umod.org/plugins/stack-size-controller), config v4.
// How the plugin picks a stack size for an item:
//   base = IndividualItemStackSize[item] (vanilla by default)
//   item multiplier set      → base × item multiplier
//   else category mult. > 1  → base × category multiplier (instead of the global one)
//   else                     → base × global multiplier

const PATH = 'config/StackSizeController.json';
const PRESETS = [1, 2, 3, 5, 10];
const MAX_MULTIPLIER = 100_000;

/** Rust's item categories. All, Common, Search and Favourite are menu tabs that no item belongs to. */
const CATEGORIES: { key: string; label: UiKey }[] = [
  { key: 'Resources', label: 'tools.stackSize.category.resources' },
  { key: 'Construction', label: 'tools.stackSize.category.construction' },
  { key: 'Items', label: 'tools.stackSize.category.items' },
  { key: 'Weapon', label: 'tools.stackSize.category.weapon' },
  { key: 'Ammunition', label: 'tools.stackSize.category.ammunition' },
  { key: 'Tool', label: 'tools.stackSize.category.tool' },
  { key: 'Attire', label: 'tools.stackSize.category.attire' },
  { key: 'Medical', label: 'tools.stackSize.category.medical' },
  { key: 'Food', label: 'tools.stackSize.category.food' },
  { key: 'Component', label: 'tools.stackSize.category.component' },
  { key: 'Electrical', label: 'tools.stackSize.category.electrical' },
  { key: 'Traps', label: 'tools.stackSize.category.traps' },
  { key: 'Fun', label: 'tools.stackSize.category.fun' },
  { key: 'Misc', label: 'tools.stackSize.category.misc' },
];

/** Shown as "Wood 1000 → 5000" to make the multipliers concrete. */
const EXAMPLES: { item: string; label: UiKey; category: string }[] = [
  { item: 'wood', label: 'tools.stackSize.example.wood', category: 'Resources' },
  { item: 'stones', label: 'tools.stackSize.example.stones', category: 'Resources' },
  { item: 'metal.fragments', label: 'tools.stackSize.example.metalFragments', category: 'Resources' },
  { item: 'sulfur', label: 'tools.stackSize.example.sulfur', category: 'Resources' },
  { item: 'lowgradefuel', label: 'tools.stackSize.example.lowGradeFuel', category: 'Resources' },
  { item: 'ammo.rifle', label: 'tools.stackSize.example.rifleAmmo', category: 'Ammunition' },
  { item: 'bandage', label: 'tools.stackSize.example.bandage', category: 'Medical' },
];

interface SscConfig {
  GlobalStackMultiplier: number;
  CategoryStackMultipliers: Record<string, number>;
  IndividualItemStackMultipliers: Record<string, number>;
  IndividualItemStackSize: Record<string, number>;
  AllowStackingItemsWithDurability: boolean;
  RevertStackSizesToVanillaOnUnload: boolean;
  [key: string]: unknown;
}

/** The editable part, with numbers as typed. */
interface Form {
  global: string;
  categories: Record<string, string>;
  items: { item: string; multiplier: string }[];
  durability: boolean;
  revert: boolean;
}

function toForm(c: SscConfig): Form {
  return {
    global: String(c.GlobalStackMultiplier),
    categories: Object.fromEntries(CATEGORIES.map(({ key }) => [key, String(c.CategoryStackMultipliers[key] ?? 1)])),
    items: Object.entries(c.IndividualItemStackMultipliers).map(([item, m]) => ({ item, multiplier: String(m) })),
    durability: c.AllowStackingItemsWithDurability,
    revert: c.RevertStackSizesToVanillaOnUnload,
  };
}

/** A multiplier from the form, or null if it is not a sensible number. */
/** The plugin lists every item it knows. Own keys only: "constructor" is not an item. */
function isKnownItem(config: SscConfig, item: string): boolean {
  return Object.hasOwn(config.IndividualItemStackSize, item);
}

function multiplier(text: string): number | null {
  const n = Number(text.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= MAX_MULTIPLIER ? n : null;
}

function stackSize(base: number, item: string, category: string, form: Form): number | null {
  const own = form.items.find((i) => i.item === item);
  const ofCategory = multiplier(form.categories[category] ?? '1');
  const factor = own
    ? multiplier(own.multiplier)
    : // An invalid category multiplier gives no result, rather than quietly falling back to the global one.
      ofCategory === null || ofCategory > 1
      ? ofCategory
      : multiplier(form.global);
  return factor === null ? null : Math.max(1, Math.round(base * factor));
}

const inputClass =
  'w-20 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm tabular-nums focus:border-accent-500 focus:outline-none';

/** Stack sizes for Stack Size Controller: writes its config, then the plugin is reloaded. */
export function StackSizeTools() {
  const { t, error: errorText } = useI18n();
  const [config, setConfig] = useState<SscConfig | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [newItem, setNewItem] = useState('');
  const [newMultiplier, setNewMultiplier] = useState('2');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    get<PluginFileContent>(`/api/plugins/StackSizeController/file?path=${encodeURIComponent(PATH)}`)
      .then((file) => {
        if (!alive) return;
        const parsed = JSON.parse(file.content) as SscConfig;
        setConfig(parsed);
        setForm(toForm(parsed));
      })
      .catch((err) => alive && setError(errorText(err)));
    return () => {
      alive = false;
    };
  }, []);

  const itemNames = useMemo(() => Object.keys(config?.IndividualItemStackSize ?? {}).sort(), [config]);

  if (!config || !form) {
    return (
      <div className="rounded-md border border-zinc-800 bg-zinc-950/40 p-3 text-sm text-zinc-400">
        {error ?? t('tools.stackSize.loading')}
      </div>
    );
  }

  const change = (next: Partial<Form>) => {
    setForm({ ...form, ...next });
    setNotice(null);
  };

  const invalid =
    multiplier(form.global) === null ||
    Object.values(form.categories).some((v) => multiplier(v) === null) ||
    form.items.some((i) => multiplier(i.multiplier) === null);

  const addItem = () => {
    const item = newItem.trim();
    if (!isKnownItem(config, item) || multiplier(newMultiplier) === null) return;
    change({ items: [...form.items.filter((i) => i.item !== item), { item, multiplier: newMultiplier }] });
    setNewItem('');
  };

  const save = async () => {
    if (invalid) return;
    const next: SscConfig = {
      ...config,
      GlobalStackMultiplier: multiplier(form.global)!,
      CategoryStackMultipliers: {
        ...config.CategoryStackMultipliers,
        ...Object.fromEntries(Object.entries(form.categories).map(([k, v]) => [k, multiplier(v)!])),
      },
      IndividualItemStackMultipliers: Object.fromEntries(form.items.map((i) => [i.item, multiplier(i.multiplier)!])),
      AllowStackingItemsWithDurability: form.durability,
      RevertStackSizesToVanillaOnUnload: form.revert,
    };
    setBusy(true);
    setError(null);
    try {
      const result = await put<SaveFileResult>('/api/plugins/StackSizeController/file', {
        path: PATH,
        content: JSON.stringify(next, null, 2),
      });
      setConfig(next);
      setNotice(savedNotice(t, result));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950/40 p-3">
      <p className="text-sm text-zinc-300">{t('tools.stackSize.title')}</p>

      <div className="mt-3">
        <p className="text-sm text-zinc-200">{t('tools.stackSize.global')}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <input
            className={inputClass}
            inputMode="decimal"
            value={form.global}
            aria-label={t('tools.stackSize.global')}
            onChange={(e) => change({ global: e.target.value })}
          />
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => change({ global: String(p) })}
              className={`rounded px-2 py-1 text-xs ${
                multiplier(form.global) === p ? 'bg-accent-500 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              x{p}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <p className="text-sm text-zinc-200">{t('tools.stackSize.categories')}</p>
        <p className="text-xs text-zinc-500">{t('tools.stackSize.categoriesHint')}</p>
        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
          {CATEGORIES.map(({ key, label }) => (
            <label key={key} className="flex items-center justify-between gap-2 text-sm text-zinc-300">
              {t(label)}
              <input
                className={inputClass}
                inputMode="decimal"
                value={form.categories[key]}
                aria-label={t('tools.stackSize.multiplierFor', { name: t(label) })}
                onChange={(e) => change({ categories: { ...form.categories, [key]: e.target.value } })}
              />
            </label>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <p className="text-sm text-zinc-200">{t('tools.stackSize.items')}</p>
        <p className="text-xs text-zinc-500">{t('tools.stackSize.itemsHint')}</p>
        {form.items.length > 0 && (
          <ul className="mt-2 space-y-1">
            {form.items.map((entry, index) => (
              <li key={entry.item} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-zinc-300">{entry.item}</span>
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={entry.multiplier}
                  aria-label={t('tools.stackSize.multiplierFor', { name: entry.item })}
                  onChange={(e) =>
                    change({ items: form.items.map((it, i) => (i === index ? { ...it, multiplier: e.target.value } : it)) })
                  }
                />
                <button
                  type="button"
                  className="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  onClick={() => change({ items: form.items.filter((_, i) => i !== index) })}
                >
                  {t('tools.stackSize.remove')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            list="ssc-items"
            value={newItem}
            onChange={(e) => setNewItem(e.target.value)}
            placeholder={t('tools.stackSize.itemPlaceholder')}
            aria-label={t('tools.stackSize.itemLabel')}
            className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-xs focus:border-accent-500 focus:outline-none"
          />
          <datalist id="ssc-items">
            {itemNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <input
            className={inputClass}
            inputMode="decimal"
            value={newMultiplier}
            aria-label={t('tools.stackSize.newMultiplierLabel')}
            onChange={(e) => setNewMultiplier(e.target.value)}
          />
          <Button
            className="!px-2.5 !py-1"
            disabled={!isKnownItem(config, newItem.trim()) || multiplier(newMultiplier) === null}
            onClick={addItem}
          >
            {t('tools.stackSize.add')}
          </Button>
        </div>
      </div>

      <div className="mt-4 space-y-1 text-sm text-zinc-300">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.durability} onChange={(e) => change({ durability: e.target.checked })} />
          {t('tools.stackSize.durability')}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.revert} onChange={(e) => change({ revert: e.target.checked })} />
          {t('tools.stackSize.revert')}
        </label>
      </div>

      <div className="mt-4">
        <p className="text-sm text-zinc-200">{t('tools.stackSize.preview')}</p>
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {EXAMPLES.filter((e) => config.IndividualItemStackSize[e.item]).map((e) => {
            const base = config.IndividualItemStackSize[e.item];
            const result = stackSize(base, e.item, e.category, form);
            return (
              <li key={e.item} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300 tabular-nums">
                {t(e.label)}: {base} → <span className="text-zinc-100">{result ?? '?'}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={busy || invalid} onClick={save}>
          {busy ? t('common.saving') : t('common.save')}
        </Button>
        <Button disabled={busy} onClick={() => change(toForm(config))}>
          {t('tools.stackSize.discard')}
        </Button>
        {invalid && (
          <span className="text-sm text-red-300">{t('tools.stackSize.invalid', { max: MAX_MULTIPLIER })}</span>
        )}
        {notice && <span className="text-sm text-emerald-300">{notice}</span>}
      </div>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </div>
  );
}
