import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { ServerState } from '@rust-panel/shared';

export function Card({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-zinc-800 bg-zinc-900 px-5 py-4 ${className}`}>
      <h2 className="text-xs font-medium tracking-wide text-zinc-400 uppercase">{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

export type Tone = 'ok' | 'busy' | 'idle' | 'off';

export function Dot({ tone }: { tone: Tone }) {
  const color = {
    ok: 'bg-emerald-500',
    busy: 'bg-sky-400 animate-pulse',
    idle: 'bg-zinc-500',
    off: 'bg-zinc-700',
  }[tone];
  return <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${color}`} aria-hidden="true" />;
}

export const STATE_LABEL: Record<ServerState, { text: string; tone: Tone }> = {
  not_installed: { text: 'Не встановлено', tone: 'off' },
  installing: { text: 'Встановлення…', tone: 'busy' },
  updating: { text: 'Оновлення…', tone: 'busy' },
  stopped: { text: 'Зупинено', tone: 'idle' },
  starting: { text: 'Запускається…', tone: 'busy' },
  running: { text: 'Працює', tone: 'ok' },
  stopping: { text: 'Зупиняється…', tone: 'busy' },
};

type Variant = 'primary' | 'secondary' | 'danger';

export function Button({
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const look = {
    primary: 'bg-accent-500 text-white hover:bg-accent-400',
    secondary: 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
    danger: 'bg-red-950 text-red-200 ring-1 ring-red-900 ring-inset hover:bg-red-900',
  }[variant];
  return (
    <button
      type="button"
      {...props}
      className={`rounded-md px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${look} ${className}`}
    />
  );
}

export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const days = Math.floor(s / 86_400);
  const hours = Math.floor((s % 86_400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days) return `${days} д ${hours} год`;
  if (hours) return `${hours} год ${minutes} хв`;
  if (minutes) return `${minutes} хв`;
  return `${s} с`;
}
