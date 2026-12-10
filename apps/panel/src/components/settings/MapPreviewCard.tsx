'use client';

import { useEffect, useState } from 'react';
import type { MapBiomes, MapDetails, MapPreview } from '@rust-panel/shared';
import { get, post } from '@/lib/api';
import { useI18n, type I18n } from '@/lib/i18n';
import type { UiKey } from '@/locales';
import { Button, Card, Dot } from '../ui';
import { RustMapsKeyForm } from './RustMapsKey';

const POLL_MS = 10_000;

const STATE_TEXT: Record<string, UiKey> = {
  InQueue: 'settings.mapPreview.state.inQueue',
  Generating: 'settings.mapPreview.state.generating',
  Processing: 'settings.mapPreview.state.processing',
  Uploading: 'settings.mapPreview.state.uploading',
};

/** What RustMaps is doing with the map; a state without a text of its own is shown as RustMaps names it. */
function progressText(t: I18n['t'], state: string, queuePosition: number | null): string {
  const key: UiKey | undefined = STATE_TEXT[state];
  const text = key ? t(key) : t('settings.mapPreview.state.other', { state });
  return queuePosition
    ? t('settings.mapPreview.progressQueued', { state: text, position: queuePosition })
    : t('settings.mapPreview.progress', { state: text });
}

const BIOMES: { key: keyof MapBiomes; label: UiKey; color: string }[] = [
  { key: 'forest', label: 'settings.mapPreview.biome.forest', color: 'bg-emerald-600' },
  { key: 'snow', label: 'settings.mapPreview.biome.snow', color: 'bg-zinc-200' },
  { key: 'desert', label: 'settings.mapPreview.biome.desert', color: 'bg-amber-400' },
  { key: 'tundra', label: 'settings.mapPreview.biome.tundra', color: 'bg-lime-800' },
  { key: 'jungle', label: 'settings.mapPreview.biome.jungle', color: 'bg-green-400' },
];

function BiomeBar({ biomes }: { biomes: MapBiomes }) {
  const { t } = useI18n();
  const shown = BIOMES.filter((b) => biomes[b.key] > 0);
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-zinc-800">
        {shown.map((b) => (
          <div key={b.key} className={b.color} style={{ width: `${biomes[b.key]}%` }} />
        ))}
      </div>
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-400">
        {shown.map((b) => (
          <span key={b.key} className="flex items-center gap-1">
            <span className={`inline-block h-2 w-2 rounded-sm ${b.color}`} aria-hidden="true" />
            {t(b.label)} {Math.round(biomes[b.key])}%
          </span>
        ))}
      </p>
    </div>
  );
}

function ReadyMap({ map, serverSaveVersion }: { map: MapDetails; serverSaveVersion: number | null }) {
  const { t, rich } = useI18n();
  const { saveVersion } = map;
  const outdated = serverSaveVersion !== null && saveVersion !== null && saveVersion < serverSaveVersion;
  const stats = [
    ['settings.mapPreview.stat.monuments', map.totalMonuments],
    ['settings.mapPreview.stat.land', map.landPercentage === null ? '—' : `${map.landPercentage}%`],
    ['settings.mapPreview.stat.rivers', map.rivers],
    ['settings.mapPreview.stat.lakes', map.lakes],
    ['settings.mapPreview.stat.islands', map.islands],
    ['settings.mapPreview.stat.buildableRocks', map.buildableRocks],
  ] as const;

  return (
    <div>
      <a href={map.imageFullUrl} target="_blank" rel="noreferrer" title={t('settings.mapPreview.openFull')}>
        {/* eslint-disable-next-line @next/next/no-img-element -- remote image in a static export */}
        <img
          src={map.imageUrl}
          alt={t('settings.mapPreview.imageAlt')}
          className="aspect-square w-full rounded-md bg-zinc-950 object-contain"
        />
      </a>

      {outdated && (
        <p className="mt-2 rounded-md border border-amber-900 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
          {t('settings.mapPreview.outdated', { mapVersion: saveVersion, serverVersion: serverSaveVersion })}
        </p>
      )}

      <dl className="mt-3 grid grid-cols-3 gap-2">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-md bg-zinc-950/60 px-2.5 py-1.5">
            <dt className="text-xs text-zinc-400">{t(label)}</dt>
            <dd className="text-sm font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {map.biomes && (
        <div className="mt-3">
          <BiomeBar biomes={map.biomes} />
        </div>
      )}

      {map.monuments.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {map.monuments.map((m) => (
            <li key={m.type} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">
              {m.type}
              {m.count > 1 && <span className="text-zinc-500"> ×{m.count}</span>}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 text-xs text-zinc-500">
        {rich('settings.mapPreview.source', {
          link: (text) => (
            <a href={map.url} target="_blank" rel="noreferrer" className="text-zinc-400 underline hover:text-zinc-200">
              {text}
            </a>
          ),
        })}
      </p>
    </div>
  );
}

/** Preview of the map for a size and seed, from RustMaps. */
export function MapPreviewCard({
  size,
  seed,
  onKeyChanged,
}: {
  size: number | null;
  seed: number | null;
  onKeyChanged: () => void;
}) {
  const { t, error: errorText } = useI18n();
  const [preview, setPreview] = useState<MapPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  /** Bumped to fetch again: after a key change, and while RustMaps generates. */
  const [reload, setReload] = useState(0);

  const valid = size !== null && seed !== null;

  useEffect(() => {
    if (!valid) return;
    let alive = true;
    setLoading(true);
    setError(null);
    get<MapPreview>(`/api/maps/preview?size=${size}&seed=${seed}`)
      .then((data) => alive && setPreview(data))
      .catch((err) => {
        if (!alive) return;
        // Drop what is shown: it may be another seed's map, under this one's title.
        setPreview(null);
        setError(errorText(err));
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [size, seed, valid, reload]);

  // RustMaps takes a few minutes: check again until the map is ready.
  useEffect(() => {
    if (preview?.status !== 'generating') return;
    const timer = setTimeout(() => setReload((n) => n + 1), POLL_MS);
    return () => clearTimeout(timer);
  }, [preview]);

  const generate = async () => {
    if (!valid) return;
    setGenerating(true);
    setError(null);
    try {
      setPreview(await post<MapPreview>('/api/maps/generate', { size, seed }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setGenerating(false);
    }
  };

  let body;
  if (!valid) {
    body = <p className="text-sm text-zinc-400">{t('settings.mapPreview.invalid')}</p>;
  } else if (!preview) {
    body = <p className="text-sm text-zinc-400">{loading ? t('settings.mapPreview.loading') : ''}</p>;
  } else if (preview.status === 'no_key') {
    body = (
      <RustMapsKeyForm
        onSaved={() => {
          onKeyChanged();
          setReload((n) => n + 1);
        }}
      />
    );
  } else if (preview.status === 'missing') {
    body = (
      <div>
        <p className="text-sm text-zinc-300">
          {t(preview.cancelled ? 'settings.mapPreview.cancelled' : 'settings.mapPreview.missing')}
        </p>
        <p className="mt-1 text-sm text-zinc-400">{t('settings.mapPreview.missingHint')}</p>
        <Button className="mt-3" variant="primary" disabled={generating} onClick={generate}>
          {generating ? t('settings.mapPreview.sending') : t('settings.mapPreview.generate')}
        </Button>
      </div>
    );
  } else if (preview.status === 'generating') {
    body = (
      <div>
        <p className="flex items-center gap-2 text-sm text-zinc-200">
          <Dot tone="busy" />
          {progressText(t, preview.state, preview.queuePosition)}
        </p>
        <p className="mt-1 text-sm text-zinc-400">{t('settings.mapPreview.generatingHint')}</p>
      </div>
    );
  } else {
    body = <ReadyMap map={preview.map} serverSaveVersion={preview.serverSaveVersion} />;
  }

  return (
    <Card title={valid ? t('settings.mapPreview.titleFor', { size, seed }) : t('settings.mapPreview.title')}>
      <div className={loading && preview ? 'opacity-60 transition-opacity' : ''}>{body}</div>
      {error && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-red-300">
          {error}
          {valid && !loading && (
            <button
              type="button"
              onClick={() => setReload((n) => n + 1)}
              className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-100 hover:bg-zinc-700"
            >
              {t('settings.mapPreview.retry')}
            </button>
          )}
        </p>
      )}
    </Card>
  );
}
