'use client';

import { useEffect, useState } from 'react';
import type { MapBiomes, MapDetails, MapPreview } from '@rust-panel/shared';
import { errorMessage, get, post } from '@/lib/api';
import { Button, Card, Dot } from '../ui';
import { RustMapsKeyForm } from './RustMapsKey';

const POLL_MS = 10_000;

const STATE_TEXT: Record<string, string> = {
  InQueue: 'у черзі',
  Generating: 'генерує карту',
  Processing: 'малює зображення',
  Uploading: 'публікує карту',
  Cancelled: 'генерацію скасовано',
};

const BIOMES: { key: keyof MapBiomes; label: string; color: string }[] = [
  { key: 'forest', label: 'Ліс', color: 'bg-emerald-600' },
  { key: 'snow', label: 'Сніг', color: 'bg-zinc-200' },
  { key: 'desert', label: 'Пустеля', color: 'bg-amber-400' },
  { key: 'tundra', label: 'Тундра', color: 'bg-lime-800' },
  { key: 'jungle', label: 'Джунглі', color: 'bg-green-400' },
];

function BiomeBar({ biomes }: { biomes: MapBiomes }) {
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
            {b.label} {Math.round(biomes[b.key])}%
          </span>
        ))}
      </p>
    </div>
  );
}

function ReadyMap({ map, serverSaveVersion }: { map: MapDetails; serverSaveVersion: number | null }) {
  const outdated = serverSaveVersion !== null && map.saveVersion !== null && map.saveVersion < serverSaveVersion;
  const stats = [
    ['Монументів', map.totalMonuments],
    ['Суша', map.landPercentage === null ? '—' : `${map.landPercentage}%`],
    ['Річки', map.rivers],
    ['Озера', map.lakes],
    ['Острови', map.islands],
    ['Скелі під базу', map.buildableRocks],
  ] as const;

  return (
    <div>
      <a href={map.imageFullUrl} target="_blank" rel="noreferrer" title="Відкрити зображення повністю">
        {/* eslint-disable-next-line @next/next/no-img-element -- remote image in a static export */}
        <img
          src={map.imageUrl}
          alt="Превʼю карти"
          className="aspect-square w-full rounded-md bg-zinc-950 object-contain"
        />
      </a>

      {outdated && (
        <p className="mt-2 rounded-md border border-amber-900 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
          Превʼю зроблене для старішої версії Rust (збереження v{map.saveVersion}, на сервері v{serverSaveVersion}).
          Карта може трохи відрізнятися.
        </p>
      )}

      <dl className="mt-3 grid grid-cols-3 gap-2">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-md bg-zinc-950/60 px-2.5 py-1.5">
            <dt className="text-xs text-zinc-400">{label}</dt>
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
        Дані й зображення —{' '}
        <a href={map.url} target="_blank" rel="noreferrer" className="text-zinc-400 underline hover:text-zinc-200">
          сторінка карти на RustMaps
        </a>
        .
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
      .catch((err) => alive && setError(errorMessage(err)))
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
      setError(errorMessage(err));
    } finally {
      setGenerating(false);
    }
  };

  let body;
  if (!valid) {
    body = <p className="text-sm text-zinc-400">Вкажи розмір від 1000 до 6000 і сід, щоб побачити карту.</p>;
  } else if (!preview) {
    body = <p className="text-sm text-zinc-400">{loading ? 'Завантажую превʼю…' : ''}</p>;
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
        <p className="text-sm text-zinc-300">Цю карту на RustMaps ще ніхто не генерував.</p>
        <p className="mt-1 text-sm text-zinc-400">
          Генерація займає кілька хвилин і рахується в місячний ліміт твого акаунта RustMaps.
        </p>
        <Button className="mt-3" variant="primary" disabled={generating} onClick={generate}>
          {generating ? 'Надсилаю…' : 'Згенерувати превʼю'}
        </Button>
      </div>
    );
  } else if (preview.status === 'generating') {
    body = (
      <div>
        <p className="flex items-center gap-2 text-sm text-zinc-200">
          <Dot tone="busy" />
          RustMaps {STATE_TEXT[preview.state] ?? preview.state}
          {preview.queuePosition ? ` (місце в черзі: ${preview.queuePosition})` : ''}…
        </p>
        <p className="mt-1 text-sm text-zinc-400">Зазвичай це кілька хвилин. Превʼю з’явиться тут само.</p>
      </div>
    );
  } else {
    body = <ReadyMap map={preview.map} serverSaveVersion={preview.serverSaveVersion} />;
  }

  return (
    <Card title={valid ? `Превʼю карти · ${size} · сід ${seed}` : 'Превʼю карти'}>
      <div className={loading && preview ? 'opacity-60 transition-opacity' : ''}>{body}</div>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </Card>
  );
}
