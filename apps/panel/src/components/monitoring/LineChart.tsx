'use client';

import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';

// A time line chart in plain SVG: one y-axis, 2px lines, a crosshair that snaps to the nearest
// point with one tooltip for every series, a legend for two or more series. Colours were checked
// with the dataviz validator against the panel's card colour (#18181b): blue and orange pass
// colour-blind separation and 3:1 contrast.

export interface ChartSeries {
  label: string;
  /** --chart-1 or --chart-2 below. */
  color: string;
  values: (number | null)[];
}

const HEIGHT = 180;
const PAD = { top: 10, right: 12, bottom: 22, left: 48 };

export const CHART_COLORS = ['#338ced', '#e76624'] as const;

/** Round tick values from 0 up to at least `max`. */
function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

export function LineChart({
  times,
  series,
  formatValue,
  formatAxis,
  formatTime,
  formatTick = formatTime,
  fixedMax,
  emptyText,
}: {
  times: number[];
  series: ChartSeries[];
  /** For the tooltip. */
  formatValue: (value: number) => string;
  /** For the y-axis, shorter. */
  formatAxis: (value: number) => string;
  formatTime: (time: number) => string;
  /** For the time axis, shorter; the tooltip's format by default. */
  formatTick?: (time: number) => string;
  /** A fixed top, e.g. 100 for percent. */
  fixedMax?: number;
  emptyText: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const hasData = series.some((s) => s.values.some((v) => v !== null));
  const max = useMemo(() => {
    const top = Math.max(0, ...series.flatMap((s) => s.values.filter((v): v is number => v !== null)));
    return fixedMax ?? top;
  }, [series, fixedMax]);
  const yTicks = ticks(fixedMax ?? max);
  const yTop = yTicks[yTicks.length - 1] || 1;

  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const t0 = times[0] ?? 0;
  const t1 = times[times.length - 1] ?? 1;
  const x = (t: number) => PAD.left + (t1 === t0 ? plotW / 2 : ((t - t0) / (t1 - t0)) * plotW);
  const y = (v: number) => PAD.top + plotH - (v / yTop) * plotH;

  // Lines break where nothing was measured.
  const paths = series.map((s) => {
    let d = '';
    let open = false;
    s.values.forEach((v, i) => {
      if (v === null) {
        open = false;
        return;
      }
      d += `${open ? 'L' : 'M'}${x(times[i]).toFixed(1)},${y(v).toFixed(1)}`;
      open = true;
    });
    return d;
  });

  const xTickCount = Math.max(2, Math.min(6, Math.floor(plotW / 110)));
  const xTicks = times.length
    ? Array.from({ length: xTickCount }, (_, i) => t0 + ((t1 - t0) * i) / (xTickCount - 1))
    : [];

  const onMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!times.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const t = t0 + ((px - PAD.left) / plotW) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < times.length; i++) if (Math.abs(times[i] - t) < Math.abs(times[best] - t)) best = i;
    setHover(best);
  };

  const tooltipLeft = hover !== null ? Math.min(Math.max(x(times[hover]) + 10, 0), width - 170) : 0;

  return (
    <div>
      {series.length > 1 && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
          {series.map((s) => (
            <li key={s.label} className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3.5 rounded-full" style={{ background: s.color }} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div ref={box} className="relative">
        {!hasData ? (
          <p className="flex items-center justify-center text-sm text-zinc-500" style={{ height: HEIGHT }}>
            {emptyText}
          </p>
        ) : (
          <>
            <svg
              width={width}
              height={HEIGHT}
              role="img"
              aria-label={series.map((s) => s.label).join(', ')}
              onPointerMove={onMove}
              onPointerLeave={() => setHover(null)}
              className="block touch-none select-none"
            >
              {yTicks.map((v) => (
                <g key={v}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke={v === 0 ? '#3f3f46' : '#27272a'} strokeWidth={1} />
                  <text x={PAD.left - 6} y={y(v)} dy="0.32em" textAnchor="end" className="fill-zinc-500 text-[10px] tabular-nums">
                    {formatAxis(v)}
                  </text>
                </g>
              ))}
              {xTicks.map((t, i) => (
                <text
                  key={i}
                  x={x(t)}
                  y={HEIGHT - 6}
                  textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
                  className="fill-zinc-500 text-[10px] tabular-nums"
                >
                  {formatTick(t)}
                </text>
              ))}
              {paths.map((d, i) => (
                <path key={series[i].label} d={d} fill="none" stroke={series[i].color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              ))}
              {hover !== null && (
                <g>
                  <line x1={x(times[hover])} x2={x(times[hover])} y1={PAD.top} y2={PAD.top + plotH} stroke="#52525b" strokeWidth={1} />
                  {series.map((s) =>
                    s.values[hover] === null ? null : (
                      <circle key={s.label} cx={x(times[hover])} cy={y(s.values[hover]!)} r={4} fill={s.color} stroke="#18181b" strokeWidth={2} />
                    ),
                  )}
                </g>
              )}
            </svg>
            {hover !== null && (
              <div
                className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-md border border-zinc-700 bg-zinc-950/95 px-2.5 py-1.5 text-xs shadow-lg"
                style={{ left: tooltipLeft }}
              >
                <p className="text-zinc-400">{formatTime(times[hover])}</p>
                {series.map((s) => (
                  <p key={s.label} className="mt-0.5 flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-3 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                    <span className="font-semibold text-zinc-100 tabular-nums">
                      {s.values[hover] === null ? '—' : formatValue(s.values[hover]!)}
                    </span>
                    <span className="text-zinc-400">{s.label}</span>
                  </p>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
