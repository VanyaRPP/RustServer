'use client';

import { useState } from 'react';
import { errorMessage, post } from '@/lib/api';
import { openPluginManagement, RECOMMENDED } from '@/lib/recommended';
import { Button, Card } from '../ui';

/** Curated plugins with panel tools, at the top of the plugins page. */
export function Recommended({
  installed,
  oxideInstalled,
  onInstalled,
}: {
  /** Installed plugin name → version. */
  installed: Map<string, string | null>;
  oxideInstalled: boolean;
  onInstalled: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const missing = RECOMMENDED.filter((p) => !installed.has(p.name));

  const install = async (slugs: string[]) => {
    setError(null);
    try {
      for (const slug of slugs) {
        setBusy(slug);
        await post('/api/plugins/install', { slug });
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
      onInstalled();
    }
  };

  return (
    <Card title="Рекомендовані плагіни">
      <p className="text-sm text-zinc-400">
        Перевірені плагіни для нового сервера. Для кожного в панелі є власні інструменти — не треба копатися в JSON.
      </p>
      <ul className="mt-3 divide-y divide-zinc-800">
        {RECOMMENDED.map((p) => {
          const isInstalled = installed.has(p.name);
          return (
            <li key={p.slug} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 max-w-xl">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{p.title}</span>
                  {isInstalled && (
                    <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-xs text-emerald-300 ring-1 ring-emerald-900 ring-inset">
                      Встановлено{installed.get(p.name) ? ` · v${installed.get(p.name)}` : ''}
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-sm text-zinc-400">{p.summary}</p>
                <p className="mt-0.5 text-xs text-zinc-500">У панелі: {p.inPanel}</p>
              </div>
              {isInstalled ? (
                <Button onClick={() => openPluginManagement(p.name)}>Налаштувати</Button>
              ) : (
                <Button variant="primary" disabled={!oxideInstalled || busy !== null} onClick={() => void install([p.slug])}>
                  {busy === p.slug ? 'Встановлюю…' : 'Встановити'}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {missing.length > 1 && (
        <Button
          className="mt-3"
          variant="primary"
          disabled={!oxideInstalled || busy !== null}
          onClick={() => void install(missing.map((p) => p.slug))}
        >
          Встановити всі ({missing.length})
        </Button>
      )}
      {!oxideInstalled && <p className="mt-3 text-sm text-zinc-400">Спершу встанови Oxide (вище).</p>}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </Card>
  );
}
