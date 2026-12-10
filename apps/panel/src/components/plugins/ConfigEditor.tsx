'use client';

import { useEffect, useState } from 'react';
import type { PluginConfig } from '@rust-panel/shared';
import { errorMessage, get, put } from '@/lib/api';
import { Button } from '../ui';

/** Edits oxide/config/<name>.json. Checks the JSON before saving. */
export function ConfigEditor({ name, serverRunning, onClose }: { name: string; serverRunning: boolean; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    get<PluginConfig>(`/api/plugins/${name}/config`)
      .then((config) => {
        if (!alive) return;
        setText(config.content);
        setSaved(config.content);
      })
      .catch((err) => alive && setError(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [name]);

  const save = async () => {
    if (text === null) return;
    try {
      JSON.parse(text);
    } catch (err) {
      setError(`Це не коректний JSON: ${errorMessage(err)}`);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await put(`/api/plugins/${name}/config`, { content: text });
      setSaved(text);
      setNotice(serverRunning ? 'Збережено, плагін перезавантажено.' : 'Збережено. Застосується під час запуску сервера.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const dirty = text !== null && text !== saved;

  return (
    <div className="mt-3 rounded-md border border-zinc-800 bg-zinc-950/60 p-3">
      {text === null ? (
        <p className="text-sm text-zinc-400">{error ?? 'Завантаження налаштувань…'}</p>
      ) : (
        <>
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setNotice(null);
            }}
            spellCheck={false}
            aria-label={`Налаштування ${name}`}
            rows={16}
            className="w-full resize-y rounded-md border border-zinc-700 bg-zinc-950 p-3 font-mono text-xs leading-5 focus:border-accent-500 focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={busy || !dirty} onClick={save}>
              Зберегти
            </Button>
            <Button disabled={busy} onClick={onClose}>
              Закрити
            </Button>
            {notice && <span className="text-sm text-emerald-300">{notice}</span>}
            {dirty && !notice && <span className="text-sm text-zinc-400">Є незбережені зміни</span>}
          </div>
          {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
        </>
      )}
    </div>
  );
}
