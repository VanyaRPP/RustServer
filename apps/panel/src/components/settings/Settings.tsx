'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { EditableSettings, SaveSettingsResult, SettingsOverview } from '@rust-panel/shared';
import { get, post, put } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import { Button, Card } from '../ui';
import { DataFolderCard } from './DataFolderCard';
import { GameRulesCard } from './GameRulesCard';
import { MapPreviewCard } from './MapPreviewCard';
import { RustMapsKeySection } from './RustMapsKey';

type Form = Record<keyof EditableSettings, string>;

const SIZE_PRESETS = [2500, 3000, 3500, 4000, 4500];
const PREVIEW_DELAY_MS = 700;

function toForm(s: EditableSettings): Form {
  return {
    hostname: s.hostname,
    description: s.description,
    maxPlayers: String(s.maxPlayers),
    worldSize: String(s.worldSize),
    seed: String(s.seed),
    port: String(s.port),
    rconPort: String(s.rconPort),
  };
}

function fromForm(f: Form): EditableSettings {
  return {
    hostname: f.hostname,
    description: f.description,
    maxPlayers: Number(f.maxPlayers),
    worldSize: Number(f.worldSize),
    seed: Number(f.seed),
    port: Number(f.port),
    rconPort: Number(f.rconPort),
  };
}

/** An integer within [min, max], or null. */
function intIn(value: string, min: number, max: number): number | null {
  const n = Number(value);
  return /^\d+$/.test(value.trim()) && n >= min && n <= max ? n : null;
}

function randomSeed(): number {
  return (crypto.getRandomValues(new Uint32Array(1))[0] % 2_147_483_647) + 1;
}

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

const inputClass =
  'w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm placeholder:text-zinc-500 focus:border-accent-500 focus:outline-none';

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm text-zinc-300">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

export function Settings() {
  const { t, error: errorText } = useI18n();
  const { status } = usePanel();
  const [overview, setOverview] = useState<SettingsOverview | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SaveSettingsResult | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await get<SettingsOverview>('/api/settings');
      setOverview(data);
      setForm((current) => current ?? toForm(data.server));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [errorText]);

  useEffect(() => {
    void load();
  }, [load]);

  const previewSize = useDebounced(form ? intIn(form.worldSize, 1000, 6000) : null, PREVIEW_DELAY_MS);
  const previewSeed = useDebounced(form ? intIn(form.seed, 1, 2_147_483_647) : null, PREVIEW_DELAY_MS);

  if (!overview || !form) {
    return <p className="text-sm text-zinc-400">{error ?? t('settings.form.loading')}</p>;
  }

  const saved = toForm(overview.server);
  const dirty = (Object.keys(form) as (keyof Form)[]).some((k) => form[k] !== saved[k]);
  const newWorld = form.seed !== saved.seed || form.worldSize !== saved.worldSize;

  const set = (key: keyof Form) => (value: string) => {
    setForm({ ...form, [key]: value });
    setResult(null);
  };

  const save = async () => {
    if (newWorld && !window.confirm(t('settings.form.confirmNewWorld'))) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const values = fromForm(form);
      const outcome = await put<SaveSettingsResult>('/api/settings', values);
      setOverview({ ...overview, server: values });
      setForm(toForm(values));
      setResult(outcome);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const restart = async () => {
    setError(null);
    try {
      await post('/api/server/restart');
      setResult(null);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const running = status?.server.state === 'running';

  return (
    <div className="grid max-w-6xl items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="grid gap-4">
        <Card title={t('settings.server.title')}>
          <div className="grid gap-4">
            <Field label={t('settings.server.name')} hint={t('settings.server.nameHint')}>
              <input className={inputClass} value={form.hostname} maxLength={64} onChange={(e) => set('hostname')(e.target.value)} />
            </Field>
            <Field label={t('settings.server.description')}>
              <textarea
                className={inputClass}
                rows={3}
                maxLength={1000}
                value={form.description}
                onChange={(e) => set('description')(e.target.value)}
              />
            </Field>
            <Field label={t('settings.server.maxPlayers')}>
              <input
                className={`${inputClass} max-w-32`}
                inputMode="numeric"
                value={form.maxPlayers}
                onChange={(e) => set('maxPlayers')(e.target.value)}
              />
            </Field>
          </div>
        </Card>

        <Card title={t('settings.map.title')}>
          <div className="grid gap-4">
            <Field label={t('settings.map.size')} hint={t('settings.map.sizeHint')}>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className={`${inputClass} max-w-32`}
                  inputMode="numeric"
                  value={form.worldSize}
                  onChange={(e) => set('worldSize')(e.target.value)}
                />
                {SIZE_PRESETS.map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => set('worldSize')(String(size))}
                    className={`rounded px-2 py-1 text-xs ${
                      form.worldSize === String(size) ? 'bg-accent-500 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                    }`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={t('settings.map.seed')} hint={t('settings.map.seedHint')}>
              <div className="flex gap-2">
                <input
                  className={`${inputClass} max-w-48`}
                  inputMode="numeric"
                  value={form.seed}
                  onChange={(e) => set('seed')(e.target.value)}
                />
                <Button onClick={() => set('seed')(String(randomSeed()))}>{t('settings.map.randomSeed')}</Button>
              </div>
            </Field>
            {newWorld && (
              <p className="rounded-md border border-amber-900 bg-amber-950/40 px-3 py-2 text-sm text-amber-200">
                {t('settings.map.newWorldWarning')}
              </p>
            )}
          </div>
        </Card>

        <Card title={t('settings.network.title')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('settings.network.gamePort')} hint={t('settings.network.gamePortHint')}>
              <input className={inputClass} inputMode="numeric" value={form.port} onChange={(e) => set('port')(e.target.value)} />
            </Field>
            <Field label={t('settings.network.rconPort')} hint={t('settings.network.rconPortHint')}>
              <input
                className={inputClass}
                inputMode="numeric"
                value={form.rconPort}
                onChange={(e) => set('rconPort')(e.target.value)}
              />
            </Field>
          </div>
        </Card>

        <Card title="RustMaps">
          <RustMapsKeySection keySet={overview.rustMapsKeySet} onChanged={load} />
        </Card>

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled={busy || !dirty} onClick={save}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
          <Button disabled={busy || !dirty} onClick={() => setForm(saved)}>
            {t('settings.form.discard')}
          </Button>
          {result && (
            <span className="text-sm text-emerald-300">
              {result.restartRequired ? t('settings.form.savedRestart') : t('settings.form.savedNextStart')}
            </span>
          )}
          {result?.restartRequired && running && <Button onClick={restart}>{t('settings.form.restartNow')}</Button>}
        </div>
        {error && <p className="text-sm text-red-300">{error}</p>}

        <GameRulesCard rules={overview.gameRules} onSaved={load} />
        <DataFolderCard info={overview.dataFolder} />
      </div>

      <div className="lg:sticky lg:top-6">
        <MapPreviewCard size={previewSize} seed={previewSeed} onKeyChanged={load} />
      </div>
    </div>
  );
}
