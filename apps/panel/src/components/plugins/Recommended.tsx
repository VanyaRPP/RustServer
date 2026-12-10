'use client';

import { useState } from 'react';
import type { PluginToolResult } from '@rust-panel/shared';
import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { openPluginManagement, RECOMMENDED_GROUPS, type RecommendedPlugin } from '@/lib/recommended';
import { Button, Card } from '../ui';

/** Grants the plugin's permission to players or admins, and shows what Oxide answered. */
function AccessRow({ plugin, to }: { plugin: RecommendedPlugin; to: 'players' | 'admins' }) {
  const { t, error: errorText } = useI18n();
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const grant = async () => {
    setBusy(true);
    setError(null);
    setReply(null);
    try {
      const result = await post<PluginToolResult>(`/api/plugins/${plugin.name}/tools/grant-access`, {});
      setReply(result.output || t('recommended.access.granted'));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1.5">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-amber-200/90">
        {t(`recommended.access.${to}.note`)}
        <button
          type="button"
          disabled={busy}
          onClick={() => void grant()}
          className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
        >
          {busy ? t('recommended.access.granting') : t(`recommended.access.${to}.grant`)}
        </button>
      </p>
      {reply && <p className="mt-1 font-mono text-xs whitespace-pre-wrap text-zinc-400">{reply}</p>}
      {error && <p className="mt-1 text-xs text-red-300">{error}</p>}
    </div>
  );
}

/** Curated plugins for a new server, at the top of the plugins page. */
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
  const { t, error: errorText } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const install = async (slugs: string[]) => {
    setError(null);
    try {
      for (const slug of slugs) {
        setBusy(slug);
        await post('/api/plugins/install', { slug });
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
      onInstalled();
    }
  };

  return (
    <Card title={t('recommended.title')}>
      <p className="text-sm text-zinc-400">{t('recommended.intro')}</p>
      {RECOMMENDED_GROUPS.map((group) => {
        const missing = group.plugins.filter((p) => !installed.has(p.name));
        return (
          <section key={group.title} className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-zinc-200">{t(group.title)}</h3>
              {missing.length > 1 && (
                <button
                  type="button"
                  disabled={!oxideInstalled || busy !== null}
                  onClick={() => void install(missing.map((p) => p.slug))}
                  className="rounded px-2 py-1 text-xs text-accent-400 hover:bg-zinc-800 disabled:opacity-50"
                >
                  {t('recommended.installGroup', { count: missing.length })}
                </button>
              )}
            </div>
            <ul className="mt-1 divide-y divide-zinc-800">
              {group.plugins.map((p) => {
                const isInstalled = installed.has(p.name);
                const version = installed.get(p.name);
                return (
                  <li key={p.slug} className="flex flex-wrap items-start justify-between gap-3 py-3">
                    <div className="max-w-xl min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{p.title}</span>
                        {isInstalled && (
                          <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-xs text-emerald-300 ring-1 ring-emerald-900 ring-inset">
                            {version ? t('recommended.installedVersion', { version }) : t('recommended.installed')}
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-sm text-zinc-400">{t(p.summary)}</p>
                      {p.inPanel && (
                        <p className="mt-0.5 text-xs text-zinc-500">
                          {t('recommended.inPanel', { text: t(p.inPanel) })}
                        </p>
                      )}
                      {isInstalled && p.access && <AccessRow plugin={p} to={p.access} />}
                    </div>
                    {isInstalled ? (
                      <Button onClick={() => openPluginManagement(p.name)}>{t('recommended.configure')}</Button>
                    ) : (
                      <Button
                        variant="primary"
                        disabled={!oxideInstalled || busy !== null}
                        onClick={() => void install([p.slug])}
                      >
                        {busy === p.slug ? t('common.installing') : t('common.install')}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {!oxideInstalled && <p className="mt-3 text-sm text-zinc-400">{t('recommended.oxideFirst')}</p>}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </Card>
  );
}
