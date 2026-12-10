'use client';

import { useEffect, useMemo, useState } from 'react';
import type { PluginFileContent, SaveFileResult } from '@rust-panel/shared';
import { errorMessage, get, put } from '@/lib/api';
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
const CATEGORIES: { key: string; label: string }[] = [
  { key: 'Resources', label: 'Ресурси' },
  { key: 'Construction', label: 'Будівництво' },
  { key: 'Items', label: 'Предмети' },
  { key: 'Weapon', label: 'Зброя' },
  { key: 'Ammunition', label: 'Набої' },
  { key: 'Tool', label: 'Інструменти' },
  { key: 'Attire', label: 'Одяг' },
  { key: 'Medical', label: 'Медицина' },
  { key: 'Food', label: 'Їжа' },
  { key: 'Component', label: 'Компоненти' },
  { key: 'Electrical', label: 'Електрика' },
  { key: 'Traps', label: 'Пастки' },
  { key: 'Fun', label: 'Розваги' },
  { key: 'Misc', label: 'Різне' },
];

/** Shown as "Wood 1000 → 5000" to make the multipliers concrete. */
const EXAMPLES: { item: string; label: string; category: string }[] = [
  { item: 'wood', label: 'Дерево', category: 'Resources' },
  { item: 'stones', label: 'Каміння', category: 'Resources' },
  { item: 'metal.fragments', label: 'Фрагменти металу', category: 'Resources' },
  { item: 'sulfur', label: 'Сірка', category: 'Resources' },
  { item: 'lowgradefuel', label: 'Паливо', category: 'Resources' },
  { item: 'ammo.rifle', label: '5.56 набої', category: 'Ammunition' },
  { item: 'bandage', label: 'Бинти', category: 'Medical' },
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
function multiplier(text: string): number | null {
  const n = Number(text.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= MAX_MULTIPLIER ? n : null;
}

function stackSize(base: number, item: string, category: string, form: Form): number | null {
  const own = form.items.find((i) => i.item === item);
  const factor = own
    ? multiplier(own.multiplier)
    : (multiplier(form.categories[category] ?? '1') ?? 1) > 1
      ? multiplier(form.categories[category])
      : multiplier(form.global);
  return factor === null ? null : Math.max(1, Math.round(base * factor));
}

const inputClass =
  'w-20 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm tabular-nums focus:border-accent-500 focus:outline-none';

/** Stack sizes for Stack Size Controller: writes its config, then the plugin is reloaded. */
export function StackSizeTools() {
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
      .catch((err) => alive && setError(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, []);

  const itemNames = useMemo(() => Object.keys(config?.IndividualItemStackSize ?? {}).sort(), [config]);

  if (!config || !form) {
    return (
      <div className="rounded-md border border-zinc-800 bg-zinc-950/40 p-3 text-sm text-zinc-400">
        {error ?? 'Завантаження налаштувань стаків…'}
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
    if (!config.IndividualItemStackSize[item] || multiplier(newMultiplier) === null) return;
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
      setNotice(savedNotice(result));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950/40 p-3">
      <p className="text-sm text-zinc-300">Розміри стаків</p>

      <div className="mt-3">
        <p className="text-sm text-zinc-200">Множник для всього</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <input
            className={inputClass}
            inputMode="decimal"
            value={form.global}
            aria-label="Множник для всього"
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
        <p className="text-sm text-zinc-200">Категорії</p>
        <p className="text-xs text-zinc-500">
          Множник категорії більший за 1 замінює загальний для неї (а не множиться на нього). 1 — діє загальний.
        </p>
        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
          {CATEGORIES.map(({ key, label }) => (
            <label key={key} className="flex items-center justify-between gap-2 text-sm text-zinc-300">
              {label}
              <input
                className={inputClass}
                inputMode="decimal"
                value={form.categories[key]}
                aria-label={`Множник: ${label}`}
                onChange={(e) => change({ categories: { ...form.categories, [key]: e.target.value } })}
              />
            </label>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <p className="text-sm text-zinc-200">Окремі предмети</p>
        <p className="text-xs text-zinc-500">Мають пріоритет над категорією і загальним множником.</p>
        {form.items.length > 0 && (
          <ul className="mt-2 space-y-1">
            {form.items.map((entry, index) => (
              <li key={entry.item} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-zinc-300">{entry.item}</span>
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={entry.multiplier}
                  aria-label={`Множник: ${entry.item}`}
                  onChange={(e) =>
                    change({ items: form.items.map((it, i) => (i === index ? { ...it, multiplier: e.target.value } : it)) })
                  }
                />
                <button
                  type="button"
                  className="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  onClick={() => change({ items: form.items.filter((_, i) => i !== index) })}
                >
                  Прибрати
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
            placeholder="Назва предмета, напр. scrap"
            aria-label="Предмет"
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
            aria-label="Множник нового предмета"
            onChange={(e) => setNewMultiplier(e.target.value)}
          />
          <Button
            className="!px-2.5 !py-1"
            disabled={!config.IndividualItemStackSize[newItem.trim()] || multiplier(newMultiplier) === null}
            onClick={addItem}
          >
            Додати
          </Button>
        </div>
      </div>

      <div className="mt-4 space-y-1 text-sm text-zinc-300">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.durability} onChange={(e) => change({ durability: e.target.checked })} />
          Складати в стаки речі з міцністю (зброя, інструменти)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.revert} onChange={(e) => change({ revert: e.target.checked })} />
          Повертати ванільні стаки, коли плагін вимикають
        </label>
      </div>

      <div className="mt-4">
        <p className="text-sm text-zinc-200">Як буде</p>
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {EXAMPLES.filter((e) => config.IndividualItemStackSize[e.item]).map((e) => {
            const base = config.IndividualItemStackSize[e.item];
            const result = stackSize(base, e.item, e.category, form);
            return (
              <li key={e.item} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300 tabular-nums">
                {e.label}: {base} → <span className="text-zinc-100">{result ?? '?'}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={busy || invalid} onClick={save}>
          {busy ? 'Зберігаю…' : 'Зберегти'}
        </Button>
        <Button disabled={busy} onClick={() => change(toForm(config))}>
          Скасувати зміни
        </Button>
        {invalid && <span className="text-sm text-red-300">Множники — числа більші за 0.</span>}
        {notice && <span className="text-sm text-emerald-300">{notice}</span>}
      </div>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </div>
  );
}
