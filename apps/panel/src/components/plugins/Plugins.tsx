'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PluginsOverview } from '@rust-panel/shared';
import { get } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import { Catalog } from './Catalog';
import { InstalledPlugins } from './InstalledPlugins';
import { OxideCard } from './OxideCard';
import { Recommended } from './Recommended';

/** Oxide compiles plugins in the background, so the list is refreshed every few seconds. */
const REFRESH_MS = 5000;

export function Plugins() {
  const { error: errorText } = useI18n();
  const { status } = usePanel();
  const [overview, setOverview] = useState<PluginsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setOverview(await get<PluginsOverview>('/api/plugins'));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [errorText]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  // Refresh right away when the server starts or stops, or an Oxide install ends.
  const stateKey = `${status?.server.state}:${status?.server.rconConnected}:${status?.task?.kind ?? ''}`;
  useEffect(() => {
    void refresh();
  }, [stateKey, refresh]);

  const installed = useMemo(
    () => new Map((overview?.plugins ?? []).map((p) => [p.name, p.version] as const)),
    [overview],
  );

  return (
    <div className="grid max-w-4xl gap-4">
      {error && <p className="text-sm text-red-300">{error}</p>}
      <OxideCard oxide={overview?.oxide ?? null} status={status} />
      {overview && (
        <Recommended installed={installed} oxideInstalled={overview.oxide.installed} onInstalled={refresh} />
      )}
      {overview && (
        <InstalledPlugins plugins={overview.plugins} serverRunning={overview.serverRunning} onChanged={refresh} />
      )}
      <Catalog installed={installed} oxideInstalled={overview?.oxide.installed ?? false} onInstalled={refresh} />
    </div>
  );
}
