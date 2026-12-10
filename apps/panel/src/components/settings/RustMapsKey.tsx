'use client';

import { useEffect, useState } from 'react';
import type { RustMapsLimits } from '@rust-panel/shared';
import { del, errorMessage, get, put } from '@/lib/api';
import { Button } from '../ui';

/** Form for the RustMaps API key. The panel checks the key with RustMaps before saving it. */
export function RustMapsKeyForm({ onSaved }: { onSaved: () => void }) {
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
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="text-sm text-zinc-300">
        Щоб бачити карту до запуску, панелі потрібен ключ API RustMaps (на безкоштовному акаунті він є):
      </p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-zinc-400">
        <li>
          Зареєструйся на{' '}
          <a href="https://rustmaps.com" target="_blank" rel="noreferrer" className="text-accent-400 hover:underline">
            rustmaps.com
          </a>
          .
        </li>
        <li>
          У{' '}
          <a
            href="https://rustmaps.com/dashboard"
            target="_blank"
            rel="noreferrer"
            className="text-accent-400 hover:underline"
          >
            кабінеті
          </a>{' '}
          скопіюй API-ключ і встав сюди.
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
          placeholder="Ключ API RustMaps"
          aria-label="Ключ API RustMaps"
          autoComplete="off"
          className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm placeholder:text-zinc-500 focus:border-accent-500 focus:outline-none"
        />
        <Button type="submit" variant="primary" disabled={busy || key.trim().length < 8}>
          {busy ? 'Перевіряю…' : 'Зберегти ключ'}
        </Button>
      </form>
      <p className="mt-2 text-xs text-zinc-500">Ключ зберігається лише на цьому комп’ютері, у runtime/panel.json.</p>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </div>
  );
}

/** Key status, monthly usage and removal, for the settings page. */
export function RustMapsKeySection({ keySet, onChanged }: { keySet: boolean; onChanged: () => void }) {
  const [limits, setLimits] = useState<RustMapsLimits | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!keySet) return;
    let alive = true;
    get<RustMapsLimits>('/api/maps/limits')
      .then((data) => alive && setLimits(data))
      .catch((err) => alive && setError(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [keySet]);

  // The form itself sits in the map preview card, where it is needed.
  if (!keySet) {
    return (
      <p className="text-sm text-zinc-400">
        Ключ ще не додано. Встав його в картці «Превʼю карти» — тоді там буде видно карту до запуску.
      </p>
    );
  }

  const remove = async () => {
    if (!window.confirm('Видалити ключ RustMaps з панелі?')) return;
    setBusy(true);
    try {
      await del('/api/maps/key');
      setLimits(null);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-sm text-zinc-200">Ключ додано.</p>
        {limits && (
          <p className="text-sm text-zinc-400">
            Згенеровано карт за місяць: {limits.monthly.current} з {limits.monthly.allowed}
          </p>
        )}
        {error && <p className="text-sm text-red-300">{error}</p>}
      </div>
      <Button variant="danger" disabled={busy} onClick={remove}>
        Видалити ключ
      </Button>
    </div>
  );
}
