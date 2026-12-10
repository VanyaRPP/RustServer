'use client';

import { useState, type ReactNode } from 'react';
import type { UpdatesStatus } from '@rust-panel/shared';
import { errorMessage, post } from '@/lib/api';
import { usePanel } from '@/lib/panel';
import { Button, Card, Dot } from '../ui';

const formatTime = (iso: string) => new Date(iso).toLocaleString('uk-UA');

function Row({ label, ok, children }: { label: string; ok: boolean | null; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 py-1.5">
      <span className="mt-1.5">
        <Dot tone={ok === null ? 'off' : ok ? 'ok' : 'busy'} />
      </span>
      <div className="min-w-0">
        <p className="text-sm text-zinc-200">{label}</p>
        <div className="text-sm text-zinc-400">{children}</div>
      </div>
    </div>
  );
}

/** Versions of Rust, Oxide and plugins, and the "update all" button. Anchored as #updates. */
export function UpdatesCard() {
  const { updates, setUpdates, status } = usePanel();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = async (path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      setUpdates(await post<UpdatesStatus>(path, body));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const updateAll = () => {
    const needsRestart = updates?.rust?.updateAvailable || updates?.oxide?.updateAvailable;
    const running = status?.server.state === 'running' || status?.server.state === 'starting';
    if (needsRestart && running) {
      const players = status?.server.info?.players ?? 0;
      const ok = window.confirm(
        'Сервер зупиниться зі збереженням світу, оновиться і запуститься знову (кілька хвилин).' +
          (players > 0 ? ` Гравців онлайн: ${players} — їх відключить на цей час.` : '') +
          ' Продовжити?',
      );
      if (!ok) return;
    }
    void call('/api/updates/apply', {});
  };

  if (!updates) {
    return (
      <Card title="Оновлення" className="sm:col-span-2">
        <p className="text-sm text-zinc-400">Завантаження…</p>
      </Card>
    );
  }

  const { rust, oxide, plugins } = updates;
  const working = busy || updates.checking || updates.applying;
  const restartNeeded = Boolean(rust?.updateAvailable || oxide?.updateAvailable);

  return (
    <section id="updates" className="scroll-mt-6 sm:col-span-2">
      <Card title="Оновлення">
        <div className="divide-y divide-zinc-800/60">
          <Row label="Сервер Rust" ok={rust ? !rust.updateAvailable : null}>
            {!rust
              ? 'Сервер не встановлено.'
              : rust.updateAvailable
                ? `Вийшла нова збірка ${rust.latestBuild}${rust.releasedAt ? ` (${formatTime(rust.releasedAt)})` : ''}, у тебе ${rust.installedBuild}.`
                : `Збірка ${rust.installedBuild} — актуальна.`}
          </Row>
          <Row label="Oxide" ok={oxide ? !oxide.updateAvailable : null}>
            {!oxide
              ? 'Не встановлено.'
              : oxide.updateAvailable
                ? `Вийшла версія ${oxide.latest}, у тебе ${oxide.installed}.`
                : `Версія ${oxide.installed ?? 'невідома'} — актуальна.`}
          </Row>
          <Row label="Плагіни" ok={plugins.length === 0}>
            {plugins.length === 0 ? (
              'Оновлень немає.'
            ) : (
              <ul>
                {plugins.map((p) => (
                  <li key={p.name}>
                    {p.title}: {p.installed} → {p.latest}
                  </li>
                ))}
              </ul>
            )}
          </Row>
        </div>

        {updates.applying && (
          <p className="mt-3 flex items-center gap-2 text-sm text-sky-200">
            <Dot tone="busy" />
            {updates.stage ?? 'Підготовка'}…
          </p>
        )}

        {updates.available && !updates.applying && (
          <p className="mt-3 text-sm text-zinc-400">
            {restartNeeded
              ? 'Rust і Oxide оновлюються на зупиненому сервері: панель сама зупинить його зі збереженням і запустить знову. Плагіни оновлюються без перезапуску.'
              : 'Плагіни оновлюються без перезапуску сервера.'}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {updates.available && (
            <Button variant="primary" disabled={working} onClick={updateAll}>
              Оновити все
            </Button>
          )}
          {restartNeeded && plugins.length > 0 && (
            <Button disabled={working} onClick={() => void call('/api/updates/apply', { rust: false, oxide: false, plugins: true })}>
              Лише плагіни
            </Button>
          )}
          <Button disabled={working} onClick={() => void call('/api/updates/check')}>
            {updates.checking ? 'Перевіряю…' : 'Перевірити зараз'}
          </Button>
          <span className="text-xs text-zinc-500">
            {updates.checkedAt ? `Перевірено ${formatTime(updates.checkedAt)}` : 'Ще не перевіряли'} · панель перевіряє щогодини
          </span>
        </div>

        {updates.errors.length > 0 && (
          <ul className="mt-3 text-sm text-red-300">
            {updates.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      </Card>
    </section>
  );
}
