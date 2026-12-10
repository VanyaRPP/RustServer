'use client';

import { useState, type ReactNode } from 'react';
import type { UpdatesStatus } from '@rust-panel/shared';
import { post, put } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import { Button, Card, Dot } from '../ui';

/** Rust Panel itself: its version, the newest release, and updating to it. */
function PanelRow() {
  const { t, msg, error: errorText, formatDateTime } = useI18n();
  const { updates, setUpdates } = usePanel();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!updates) return null;
  const p = updates.panel;

  const call = async (send: () => Promise<UpdatesStatus>) => {
    setBusy(true);
    setError(null);
    try {
      setUpdates(await send());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const install = () => {
    if (window.confirm(t('updates.panel.confirm', { version: String(p.latest) }))) {
      void call(() => post<UpdatesStatus>('/api/updates/panel/install'));
    }
  };

  return (
    <Row label={t('updates.panel.label')} ok={p.latest ? !p.available : null}>
      {p.stage === 'downloading' ? (
        <>
          <p>{t('updates.panel.downloading', { version: String(p.latest), percent: Math.round((p.progress ?? 0) * 100) })}</p>
          <div className="mt-1.5 h-1.5 w-56 max-w-full overflow-hidden rounded-full bg-zinc-800">
            <div className="h-full rounded-full bg-sky-400 transition-[width]" style={{ width: `${(p.progress ?? 0) * 100}%` }} />
          </div>
        </>
      ) : p.stage === 'restarting' ? (
        t('updates.panel.restarting', { version: String(p.latest) })
      ) : p.available ? (
        <>
          <p>
            {t('updates.panel.new', {
              latest: String(p.latest),
              current: p.current,
              date: p.publishedAt ? formatDateTime(p.publishedAt) : '…',
            })}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {p.canInstall ? (
              <Button variant="primary" className="!px-2.5 !py-1" disabled={busy} onClick={install}>
                {t('updates.panel.install')}
              </Button>
            ) : (
              p.releaseUrl && (
                <a href={p.releaseUrl} target="_blank" rel="noreferrer" className="rounded-md bg-zinc-800 px-2.5 py-1 text-zinc-100 hover:bg-zinc-700">
                  {t('updates.panel.download')}
                </a>
              )
            )}
            {p.releaseUrl && p.canInstall && (
              <a href={p.releaseUrl} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">
                {t('updates.panel.whatsNew')}
              </a>
            )}
          </div>
          {!p.canInstall && <p className="mt-1 text-xs text-zinc-500">{t('updates.panel.manual')}</p>}
        </>
      ) : p.latest ? (
        t('updates.panel.current', { version: p.current })
      ) : (
        t('updates.panel.installed', { version: p.current })
      )}
      {p.canInstall && p.stage === 'idle' && (
        <label className="mt-2 flex items-start gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            className="mt-0.5 accent-accent-500"
            checked={p.auto}
            disabled={busy}
            onChange={(e) => {
              const enabled = e.target.checked;
              void call(() => put<UpdatesStatus>('/api/updates/panel/auto', { enabled }));
            }}
          />
          <span>
            {t('updates.panel.auto')}
            <span className="block text-xs text-zinc-500">{t('updates.panel.autoHint')}</span>
          </span>
        </label>
      )}
      {p.error && <p className="mt-1 text-red-300">{msg(p.error)}</p>}
      {error && <p className="mt-1 text-red-300">{error}</p>}
    </Row>
  );
}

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
  const { t, msg, error: errorText, formatDateTime } = useI18n();
  const { updates, setUpdates, status } = usePanel();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = async (path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      setUpdates(await post<UpdatesStatus>(path, body));
    } catch (err) {
      setError(errorText(err));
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
        t('updates.confirm.restart') +
          (players > 0 ? ` ${t('updates.confirm.players', { count: players })}` : '') +
          ` ${t('updates.confirm.continue')}`,
      );
      if (!ok) return;
    }
    void call('/api/updates/apply', {});
  };

  if (!updates) {
    return (
      <Card title={t('updates.card.title')} className="sm:col-span-2">
        <p className="text-sm text-zinc-400">{t('common.loading')}</p>
      </Card>
    );
  }

  const { rust, oxide, plugins } = updates;
  const working = busy || updates.checking || updates.applying;
  const restartNeeded = Boolean(rust?.updateAvailable || oxide?.updateAvailable);

  return (
    <section id="updates" className="scroll-mt-6 sm:col-span-2">
      <Card title={t('updates.card.title')}>
        <div className="divide-y divide-zinc-800/60">
          <PanelRow />
          <Row label={t('updates.rust.label')} ok={rust?.installedBuild ? !rust.updateAvailable : null}>
            {!rust
              ? // Before the first check there is nothing to say yet, installed or not.
                t(updates.checkedAt ? 'updates.rust.notInstalled' : 'updates.card.notChecked')
              : rust.updateAvailable
                ? rust.releasedAt
                  ? t('updates.rust.newDated', {
                      latest: rust.latestBuild,
                      date: formatDateTime(rust.releasedAt),
                      installed: String(rust.installedBuild),
                    })
                  : t('updates.rust.new', { latest: rust.latestBuild, installed: String(rust.installedBuild) })
                : rust.installedBuild
                  ? t('updates.rust.current', { build: rust.installedBuild })
                  : t('updates.rust.installedUnknown', { latest: rust.latestBuild })}
          </Row>
          <Row label="Oxide" ok={oxide ? !oxide.updateAvailable : null}>
            {!oxide
              ? t(updates.checkedAt ? 'updates.oxide.notInstalled' : 'updates.card.notChecked')
              : oxide.updateAvailable
                ? t('updates.oxide.new', { latest: String(oxide.latest), installed: String(oxide.installed) })
                : oxide.installed !== null
                  ? t('updates.oxide.current', { version: oxide.installed })
                  : t('updates.oxide.currentUnknown')}
          </Row>
          <Row label={t('updates.plugins.label')} ok={updates.checkedAt ? plugins.length === 0 : null}>
            {plugins.length === 0 ? (
              t(updates.checkedAt ? 'updates.plugins.none' : 'updates.card.notChecked')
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
            {updates.stage ? msg(updates.stage) : t('updates.preparing')}…
          </p>
        )}

        {updates.available && !updates.applying && (
          <p className="mt-3 text-sm text-zinc-400">
            {restartNeeded ? t('updates.card.restartNote') : t('updates.card.pluginsNote')}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {updates.available && (
            <Button variant="primary" disabled={working} onClick={updateAll}>
              {t('updates.card.updateAll')}
            </Button>
          )}
          {restartNeeded && plugins.length > 0 && (
            <Button disabled={working} onClick={() => void call('/api/updates/apply', { rust: false, oxide: false, plugins: true })}>
              {t('updates.card.pluginsOnly')}
            </Button>
          )}
          <Button disabled={working} onClick={() => void call('/api/updates/check')}>
            {updates.checking ? t('updates.card.checking') : t('updates.card.check')}
          </Button>
          <span className="text-xs text-zinc-500">
            {updates.checkedAt
              ? t('updates.card.checked', { date: formatDateTime(updates.checkedAt) })
              : t('updates.card.notChecked')}
            {' · '}
            {t('updates.card.hourly')}
          </span>
        </div>

        {updates.errors.length > 0 && (
          <ul className="mt-3 text-sm text-red-300">
            {updates.errors.map((e) => (
              <li key={e.code + e.text}>{msg(e)}</li>
            ))}
          </ul>
        )}
        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      </Card>
    </section>
  );
}
