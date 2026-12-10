'use client';

import { useEffect, useState } from 'react';
import type { RustMapsLimits } from '@rust-panel/shared';
import { del, get, put } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button } from '../ui';

/** Form for the RustMaps API key. The panel checks the key with RustMaps before saving it. */
export function RustMapsKeyForm({ onSaved }: { onSaved: () => void }) {
  const { t, rich, error: errorText } = useI18n();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await put('/api/maps/key', { apiKey: key });
      setKey('');
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="text-sm text-zinc-300">{t('settings.rustMapsKey.intro')}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-zinc-400">
        <li>
          {rich('settings.rustMapsKey.step1', {
            link: (text) => (
              <a
                href="https://rustmaps.com"
                target="_blank"
                rel="noreferrer"
                className="text-accent-400 hover:underline"
              >
                {text}
              </a>
            ),
          })}
        </li>
        <li>
          {rich('settings.rustMapsKey.step2', {
            link: (text) => (
              <a
                href="https://rustmaps.com/dashboard"
                target="_blank"
                rel="noreferrer"
                className="text-accent-400 hover:underline"
              >
                {text}
              </a>
            ),
          })}
        </li>
      </ol>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={t('settings.rustMapsKey.keyLabel')}
          aria-label={t('settings.rustMapsKey.keyLabel')}
          autoComplete="off"
          className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm placeholder:text-zinc-500 focus:border-accent-500 focus:outline-none"
        />
        <Button type="submit" variant="primary" disabled={busy || key.trim().length < 8}>
          {busy ? t('settings.rustMapsKey.checking') : t('settings.rustMapsKey.saveKey')}
        </Button>
      </form>
      <p className="mt-2 text-xs text-zinc-500">{t('settings.rustMapsKey.storage')}</p>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </div>
  );
}

/** Key status, monthly usage and removal, for the settings page. */
export function RustMapsKeySection({ keySet, onChanged }: { keySet: boolean; onChanged: () => void }) {
  const { t, error: errorText } = useI18n();
  const [limits, setLimits] = useState<RustMapsLimits | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!keySet) return;
    let alive = true;
    get<RustMapsLimits>('/api/maps/limits')
      .then((data) => alive && setLimits(data))
      .catch((err) => alive && setError(errorText(err)));
    return () => {
      alive = false;
    };
  }, [keySet]);

  // The form itself sits in the map preview card, where it is needed.
  if (!keySet) {
    return <p className="text-sm text-zinc-400">{t('settings.rustMapsKey.noKey')}</p>;
  }

  const remove = async () => {
    if (!window.confirm(t('settings.rustMapsKey.confirmRemove'))) return;
    setBusy(true);
    try {
      await del('/api/maps/key');
      setLimits(null);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-sm text-zinc-200">{t('settings.rustMapsKey.keySet')}</p>
        {limits && (
          <p className="text-sm text-zinc-400">
            {t('settings.rustMapsKey.monthly', { current: limits.monthly.current, allowed: limits.monthly.allowed })}
          </p>
        )}
        {error && <p className="text-sm text-red-300">{error}</p>}
      </div>
      <Button variant="danger" disabled={busy} onClick={remove}>
        {t('settings.rustMapsKey.removeKey')}
      </Button>
    </div>
  );
}
