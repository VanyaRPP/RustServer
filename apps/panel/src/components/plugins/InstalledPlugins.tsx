'use client';

import { useEffect, useRef, useState } from 'react';
import type { InstalledPlugin } from '@rust-panel/shared';
import { del, errorMessage, post } from '@/lib/api';
import { usePanel } from '@/lib/panel';
import { Button, Card } from '../ui';
import { PluginFiles } from './PluginFiles';
import { PLUGIN_EXTRAS } from './pluginExtras';

function LoadedBadge({ loaded }: { loaded: boolean | null }) {
  if (loaded === null) return null;
  return loaded ? (
    <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-xs text-emerald-300 ring-1 ring-emerald-900 ring-inset">
      Працює
    </span>
  ) : (
    <span
      className="rounded bg-amber-950 px-1.5 py-0.5 text-xs text-amber-200 ring-1 ring-amber-900 ring-inset"
      title="Oxide ще компілює плагін або не зміг його завантажити. Подробиці — у консолі."
    >
      Не завантажено
    </span>
  );
}

function PluginRow({
  plugin,
  serverRunning,
  onChanged,
}: {
  plugin: InstalledPlugin;
  serverRunning: boolean;
  onChanged: () => void;
}) {
  const [managing, setManaging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { updates, refreshUpdates } = usePanel();
  const update = updates?.plugins.find((u) => u.name === plugin.name);
  const Extras = PLUGIN_EXTRAS[plugin.name];
  const rowRef = useRef<HTMLLIElement>(null);

  // "Configure" in the recommended list opens this section (lib/recommended.ts).
  useEffect(() => {
    const open = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== plugin.name) return;
      setManaging(true);
      requestAnimationFrame(() => rowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    };
    window.addEventListener('open-plugin', open);
    return () => window.removeEventListener('open-plugin', open);
  }, [plugin.name]);

  const upgrade = async () => {
    if (!update) return;
    setBusy(true);
    setError(null);
    try {
      await post('/api/plugins/install', { slug: update.slug });
      await refreshUpdates();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Видалити плагін «${plugin.title}»? Його налаштування й дані залишаться.`)) return;
    setBusy(true);
    setError(null);
    try {
      await del(`/api/plugins/${plugin.name}`);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <li ref={rowRef} className="scroll-mt-6 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{plugin.title}</span>
            {plugin.version && <span className="text-sm text-zinc-400">v{plugin.version}</span>}
            <LoadedBadge loaded={plugin.loaded} />
          </p>
          <p className="text-xs text-zinc-500">
            {plugin.author ? `${plugin.author} · ` : ''}
            {plugin.name}.cs
          </p>
          {plugin.description && <p className="mt-1 text-sm text-zinc-400">{plugin.description}</p>}
        </div>
        <div className="flex shrink-0 gap-2">
          {update && (
            <Button variant="primary" disabled={busy} onClick={upgrade}>
              Оновити до v{update.latest}
            </Button>
          )}
          <Button disabled={busy} onClick={() => setManaging((v) => !v)}>
            {managing ? 'Сховати' : 'Керування'}
          </Button>
          <Button variant="danger" disabled={busy} onClick={remove}>
            Видалити
          </Button>
        </div>
      </div>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
      {managing && (
        <div className="mt-3 grid gap-3">
          {Extras && <Extras ready={serverRunning && plugin.loaded === true} />}
          <PluginFiles name={plugin.name} />
        </div>
      )}
    </li>
  );
}

export function InstalledPlugins({
  plugins,
  serverRunning,
  onChanged,
}: {
  plugins: InstalledPlugin[];
  serverRunning: boolean;
  onChanged: () => void;
}) {
  return (
    <Card title={`Встановлені плагіни · ${plugins.length}`}>
      {plugins.length === 0 ? (
        <p className="text-sm text-zinc-400">Плагінів ще немає. Знайди їх у каталозі нижче.</p>
      ) : (
        <ul className="mt-1 divide-y divide-zinc-800">
          {plugins.map((plugin) => (
            <PluginRow key={plugin.name} plugin={plugin} serverRunning={serverRunning} onChanged={onChanged} />
          ))}
        </ul>
      )}
      {!serverRunning && plugins.length > 0 && (
        <p className="mt-3 text-xs text-zinc-500">Чи працюють плагіни, видно лише коли сервер запущено.</p>
      )}
    </Card>
  );
}
