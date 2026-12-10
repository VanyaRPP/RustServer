'use client';

import { useEffect, useState } from 'react';
import type { CatalogPage, CatalogPlugin } from '@rust-panel/shared';
import { get, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button, Card } from '../ui';

const SEARCH_DELAY_MS = 400;

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function CatalogRow({
  plugin,
  installedVersion,
  canInstall,
  onInstalled,
}: {
  plugin: CatalogPlugin;
  installedVersion: string | null | undefined;
  canInstall: boolean;
  onInstalled: () => void;
}) {
  const { t, error: errorText } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const installed = installedVersion !== undefined;
  const upToDate = installed && installedVersion === plugin.version;

  const install = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/api/plugins/install', { slug: plugin.slug });
      onInstalled();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const label = busy
    ? t('common.installing')
    : upToDate
      ? t('plugins.catalog.installed')
      : installed
        ? t('plugins.catalog.updateTo', { version: plugin.version })
        : t('common.install');

  return (
    <li className="flex gap-3 py-3 first:pt-0 last:pb-0">
      {plugin.iconUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote icon in a static export
        <img src={plugin.iconUrl} alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-md bg-zinc-800 object-cover" />
      ) : (
        <span className="h-10 w-10 shrink-0 rounded-md bg-zinc-800" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium">{plugin.title}</span>
          <span className="text-sm text-zinc-400">v{plugin.version}</span>
        </p>
        <p className="text-xs text-zinc-500">
          {/* uMod does not give an author or a download count for every plugin. */}
          {[plugin.author, plugin.downloads ? t('plugins.catalog.downloads', { count: plugin.downloads }) : '']
            .filter(Boolean)
            .map((part) => `${part} · `)
            .join('')}
          <a href={plugin.url} target="_blank" rel="noreferrer" className="text-zinc-400 underline hover:text-zinc-200">
            {t('plugins.catalog.umodPage')}
          </a>
        </p>
        <p className="mt-1 line-clamp-2 text-sm text-zinc-400">{plugin.description}</p>
        {error && <p className="mt-1 text-sm text-red-300">{error}</p>}
      </div>
      <div className="shrink-0">
        <Button variant={installed ? 'secondary' : 'primary'} disabled={busy || upToDate || !canInstall} onClick={install}>
          {label}
        </Button>
      </div>
    </li>
  );
}

export function Catalog({
  installed,
  oxideInstalled,
  onInstalled,
}: {
  /** Installed plugin name → its version. */
  installed: Map<string, string | null>;
  oxideInstalled: boolean;
  onInstalled: () => void;
}) {
  const { t, error: errorText } = useI18n();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<CatalogPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const search = useDebounced(query, SEARCH_DELAY_MS);

  useEffect(() => setPage(1), [search]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ q: search, page: String(page) });
    get<CatalogPage>(`/api/plugins/catalog?${params}`)
      .then((data) => alive && setResult(data))
      .catch((err) => alive && setError(errorText(err)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [search, page, errorText]);

  return (
    <Card title={t('plugins.catalog.title')}>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('plugins.catalog.searchPlaceholder')}
        aria-label={t('plugins.catalog.searchLabel')}
        maxLength={100}
        className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm placeholder:text-zinc-500 focus:border-accent-500 focus:outline-none"
      />
      <p className="mt-2 text-xs text-zinc-500">
        {oxideInstalled ? t('plugins.catalog.trustNote') : t('plugins.catalog.needOxide')}
      </p>

      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      {!result && loading && <p className="mt-3 text-sm text-zinc-400">{t('plugins.catalog.searching')}</p>}
      {result && (
        <>
          {result.items.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-400">{t('plugins.catalog.nothingFound')}</p>
          ) : (
            <ul className={`mt-4 divide-y divide-zinc-800 transition-opacity ${loading ? 'opacity-60' : ''}`}>
              {result.items.map((plugin) => (
                <CatalogRow
                  key={plugin.slug}
                  plugin={plugin}
                  installedVersion={installed.has(plugin.name) ? installed.get(plugin.name) : undefined}
                  canInstall={oxideInstalled}
                  onInstalled={onInstalled}
                />
              ))}
            </ul>
          )}
          {result.lastPage > 1 && (
            <div className="mt-4 flex items-center justify-between gap-2">
              <Button disabled={loading || page <= 1} onClick={() => setPage((p) => p - 1)}>
                {t('plugins.catalog.previous')}
              </Button>
              <span className="text-sm text-zinc-400">
                {t('plugins.catalog.pageInfo', { page: result.page, lastPage: result.lastPage, total: result.total })}
              </span>
              <Button disabled={loading || page >= result.lastPage} onClick={() => setPage((p) => p + 1)}>
                {t('plugins.catalog.next')}
              </Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
