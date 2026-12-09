import type { ReactNode } from 'react';
import { useStatus } from '../useStatus';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-900 px-5 py-4">
      <h2 className="text-xs font-medium tracking-wide text-zinc-400 uppercase">{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Dot({ tone }: { tone: 'ok' | 'idle' | 'off' }) {
  const color = { ok: 'bg-emerald-500', idle: 'bg-amber-500', off: 'bg-zinc-600' }[tone];
  return <span className={`inline-block h-2.5 w-2.5 rounded-full ${color}`} aria-hidden="true" />;
}

export function Overview() {
  const status = useStatus();

  if (status.state === 'loading') {
    return <p className="text-sm text-zinc-400">Завантаження…</p>;
  }

  if (status.state === 'error') {
    return (
      <div className="max-w-xl rounded-lg border border-red-900 bg-red-950/40 px-5 py-4">
        <p className="text-sm font-medium text-red-200">Панель не відповідає</p>
        <p className="mt-1 text-sm text-red-300/80">
          Не вдалося отримати статус ({status.message}). Перевір, чи запущено панель.
        </p>
      </div>
    );
  }

  const { panel, server } = status.data;
  const serverState = !server.installed
    ? { tone: 'off' as const, text: 'Не встановлено' }
    : server.running
      ? { tone: 'ok' as const, text: 'Працює' }
      : { tone: 'idle' as const, text: 'Зупинено' };

  return (
    <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <Card title="Сервер Rust">
        <p className="flex items-center gap-2 text-lg font-medium">
          <Dot tone={serverState.tone} />
          {serverState.text}
        </p>
        {!server.installed && (
          <p className="mt-1 text-sm text-zinc-400">Встановлення з панелі ще не реалізовано.</p>
        )}
      </Card>

      <Card title="Панель">
        <p className="flex items-center gap-2 text-lg font-medium">
          <Dot tone="ok" />
          Працює
        </p>
        <p className="mt-1 text-sm text-zinc-400">
          Версія {panel.version} · Node.js {panel.node}
        </p>
      </Card>
    </div>
  );
}
