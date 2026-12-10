'use client';

import { useCallback, useEffect, useState } from 'react';
import type { MetricsRange, MetricsSeries } from '@rust-panel/shared';
import { get } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { LANGS } from '@/locales';
import { Card } from '../ui';
import { CHART_COLORS, LineChart } from './LineChart';

const RANGES: MetricsRange[] = ['1h', '6h', '24h', '7d'];
const REFRESH_MS = 15_000;

const gb = (bytes: number) => bytes / 1024 ** 3;

/** CPU, memory, FPS and players over time: for the server and for the whole computer. */
export function Monitoring() {
  const { t, lang, error: errorText, formatTime, formatDateTime } = useI18n();
  const [range, setRange] = useState<MetricsRange>('1h');
  const [data, setData] = useState<MetricsSeries | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [table, setTable] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await get<MetricsSeries>(`/api/metrics?range=${range}`));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [range, errorText]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (!data) return <p className="text-sm text-zinc-400">{error ?? t('common.loading')}</p>;

  const times = data.points.map((p) => p.t);
  const timeLabel = (time: number) => (range === '7d' || range === '24h' ? formatDateTime(time) : formatTime(time));
  const locale = LANGS.find((l) => l.code === lang)?.locale;
  const axisTime = (time: number) =>
    range === '7d'
      ? new Date(time).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
      : new Date(time).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const latest = [...data.points].reverse();
  const last = <K extends keyof (typeof data.points)[number]>(key: K) => latest.find((p) => p[key] !== null)?.[key] ?? null;

  const percent = (v: number) => `${v.toFixed(v < 10 ? 1 : 0)}%`;
  const gigabytes = (v: number) => t('monitoring.gb', { value: gb(v).toFixed(gb(v) < 10 ? 1 : 0) });
  const whole = (v: number) => String(Math.round(v));
  const empty = t('monitoring.noData');
  const serverEmpty = t('monitoring.serverOff');

  const tiles = [
    { label: t('monitoring.tile.cpu'), value: last('cpuServer') },
    { label: t('monitoring.tile.memory'), value: last('memServer') },
    { label: t('monitoring.tile.fps'), value: last('fps') },
    { label: t('monitoring.tile.players'), value: last('players') },
  ];
  const tileText = [
    (v: number) => percent(v),
    (v: number) => gigabytes(v),
    (v: number) => whole(v),
    (v: number) => whole(v),
  ];

  return (
    <div className="grid max-w-6xl gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg bg-zinc-900 p-1 ring-1 ring-zinc-800" role="radiogroup" aria-label={t('monitoring.range')}>
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={range === r}
              onClick={() => setRange(r)}
              className={
                'rounded-md px-3 py-1.5 text-sm transition-colors ' +
                (range === r ? 'bg-zinc-800 font-medium text-white' : 'text-zinc-400 hover:text-zinc-100')
              }
            >
              {t(`monitoring.range.${r}`)}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-zinc-400">
          <input type="checkbox" checked={table} onChange={(e) => setTable(e.target.checked)} className="accent-accent-500" />
          {t('monitoring.asTable')}
        </label>
      </div>
      {error && <p className="text-sm text-red-300">{error}</p>}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((tile, i) => (
          <div key={tile.label} className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
            <dt className="text-xs text-zinc-400">{tile.label}</dt>
            <dd className="mt-0.5 text-xl font-semibold text-zinc-100">
              {tile.value === null ? '—' : tileText[i](tile.value)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="-mt-2 text-xs text-zinc-500">{t('monitoring.tilesNote')}</p>

      <div className={`grid gap-4 lg:grid-cols-2 ${loading ? 'opacity-90' : ''}`}>
        <Card title={t('monitoring.cpu.title')}>
          <LineChart
            times={times}
            series={[
              { label: t('monitoring.series.server'), color: CHART_COLORS[0], values: data.points.map((p) => p.cpuServer) },
              { label: t('monitoring.series.computer'), color: CHART_COLORS[1], values: data.points.map((p) => p.cpuSystem) },
            ]}
            fixedMax={100}
            formatValue={percent}
            formatAxis={(v) => `${v}%`}
            formatTime={timeLabel}
            formatTick={axisTime}
            emptyText={empty}
          />
          <p className="mt-1 text-xs text-zinc-500">{t('monitoring.cpu.note', { cores: data.cpuCount })}</p>
        </Card>
        <Card title={t('monitoring.memory.title')}>
          <LineChart
            times={times}
            series={[
              // In GB here, so the axis gets round numbers.
              { label: t('monitoring.series.server'), color: CHART_COLORS[0], values: data.points.map((p) => (p.memServer === null ? null : gb(p.memServer))) },
              { label: t('monitoring.series.computerUsed'), color: CHART_COLORS[1], values: data.points.map((p) => (p.memSystem === null ? null : gb(p.memSystem))) },
            ]}
            fixedMax={gb(data.memTotal)}
            formatValue={(v) => t('monitoring.gb', { value: v.toFixed(v < 10 ? 1 : 0) })}
            formatAxis={whole}
            formatTime={timeLabel}
            formatTick={axisTime}
            emptyText={empty}
          />
          <p className="mt-1 text-xs text-zinc-500">{t('monitoring.memory.note', { total: gb(data.memTotal).toFixed(0) })}</p>
        </Card>
        <Card title={t('monitoring.fps.title')}>
          <LineChart
            times={times}
            series={[{ label: t('monitoring.fps.series'), color: CHART_COLORS[0], values: data.points.map((p) => p.fps) }]}
            formatValue={whole}
            formatAxis={whole}
            formatTime={timeLabel}
            formatTick={axisTime}
            emptyText={serverEmpty}
          />
          <p className="mt-1 text-xs text-zinc-500">{t('monitoring.fps.note')}</p>
        </Card>
        <Card title={t('monitoring.players.title')}>
          <LineChart
            times={times}
            series={[{ label: t('monitoring.players.series'), color: CHART_COLORS[0], values: data.points.map((p) => p.players) }]}
            formatValue={(v) => v.toFixed(Number.isInteger(v) ? 0 : 1)}
            formatAxis={whole}
            formatTime={timeLabel}
            formatTick={axisTime}
            emptyText={serverEmpty}
          />
        </Card>
      </div>

      {table && (
        <Card title={t('monitoring.table.title')}>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="sticky top-0 bg-zinc-900 text-zinc-400">
                <tr>
                  <th className="py-1 pr-3 font-normal">{t('monitoring.table.time')}</th>
                  <th className="py-1 pr-3 font-normal">{t('monitoring.table.cpuServer')}</th>
                  <th className="py-1 pr-3 font-normal">{t('monitoring.table.cpuComputer')}</th>
                  <th className="py-1 pr-3 font-normal">{t('monitoring.table.memServer')}</th>
                  <th className="py-1 pr-3 font-normal">{t('monitoring.table.memComputer')}</th>
                  <th className="py-1 pr-3 font-normal">FPS</th>
                  <th className="py-1 font-normal">{t('monitoring.table.players')}</th>
                </tr>
              </thead>
              <tbody className="text-zinc-200">
                {latest.map((p) => (
                  <tr key={p.t} className="border-t border-zinc-800">
                    <td className="py-1 pr-3 text-zinc-400">{timeLabel(p.t)}</td>
                    <td className="py-1 pr-3">{p.cpuServer === null ? '—' : percent(p.cpuServer)}</td>
                    <td className="py-1 pr-3">{p.cpuSystem === null ? '—' : percent(p.cpuSystem)}</td>
                    <td className="py-1 pr-3">{p.memServer === null ? '—' : gigabytes(p.memServer)}</td>
                    <td className="py-1 pr-3">{p.memSystem === null ? '—' : gigabytes(p.memSystem)}</td>
                    <td className="py-1 pr-3">{p.fps === null ? '—' : whole(p.fps)}</td>
                    <td className="py-1">{p.players === null ? '—' : p.players}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="text-xs text-zinc-500">{t('monitoring.note')}</p>
    </div>
  );
}
