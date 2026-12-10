'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { CurrentMap, PanelStatus, ServerInfo, TaskInfo } from '@rust-panel/shared';
import { post } from '@/lib/api';
import { usePanel } from '@/lib/panel';
import { Button, Card, Dot, formatDuration, STATE_LABEL } from './ui';
import { UpdatesCard } from './updates/UpdatesCard';

type Action = 'update' | 'start' | 'stop' | 'restart';

/** Current time, refreshed every second while `active`. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function Progress({ task }: { task: TaskInfo }) {
  const pct = task.progress === null ? null : Math.min(100, Math.max(0, task.progress));
  return (
    <div className="mt-3">
      <div className="flex justify-between text-sm text-zinc-300">
        <span>{task.stage}</span>
        {pct !== null && <span className="tabular-nums">{pct.toFixed(1)}%</span>}
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-800">
        <div
          className={`h-full rounded-full bg-sky-500 transition-[width] duration-500 ${pct === null ? 'w-1/3 animate-pulse' : ''}`}
          style={pct === null ? undefined : { width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function Stats({ info }: { info: ServerInfo }) {
  const waiting = info.queued + info.joining;
  const items = [
    { label: 'Гравці', value: `${info.players} / ${info.maxPlayers}`, hint: waiting ? `ще ${waiting} заходять` : '' },
    { label: 'FPS сервера', value: String(Math.round(info.fps)), hint: '' },
    { label: 'Працює', value: formatDuration(info.uptimeSec), hint: '' },
    { label: 'Пам’ять', value: `${(info.memoryMb / 1024).toFixed(1)} ГБ`, hint: '' },
  ];
  return (
    <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="rounded-md bg-zinc-950/60 px-3 py-2">
          <dt className="text-xs text-zinc-400">{item.label}</dt>
          <dd className="mt-0.5 text-base font-medium tabular-nums">{item.value}</dd>
          {item.hint && <dd className="text-xs text-zinc-400">{item.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

function describe(server: PanelStatus['server'], now: number): string {
  switch (server.state) {
    case 'not_installed':
      return 'Файли сервера ще не завантажено. Знадобиться близько 6 ГБ на диску; час залежить від швидкості інтернету.';
    case 'installing':
    case 'updating':
      return 'Сервер завантажується через SteamCMD. Подробиці — у консолі.';
    case 'stopped':
      return server.lastExit && !server.lastExit.expected
        ? `Сервер несподівано завершив роботу о ${new Date(server.lastExit.at).toLocaleTimeString('uk-UA')}. Подробиці — у консолі.`
        : 'Сервер зупинено.';
    case 'starting': {
      const elapsed = server.startedAt ? formatDuration((now - Date.parse(server.startedAt)) / 1000) : '';
      return `Сервер завантажується${elapsed ? ` (${elapsed})` : ''}. Перший запуск генерує карту — це може зайняти 5–10 хвилин.`;
    }
    case 'running':
      return server.rconConnected ? 'Сервер працює — можна заходити.' : 'Сервер працює. Підключаю консоль…';
    case 'stopping':
      return 'Зберігаю світ і зупиняю сервер…';
  }
}

function ServerCard({ status }: { status: PanelStatus }) {
  const { server, task } = status;
  const [pending, setPending] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(server.state === 'starting');
  const label = STATE_LABEL[server.state];
  const players = server.info?.players ?? 0;

  const run = async (action: Action, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setPending(action);
    setError(null);
    try {
      await post(`/api/server/${action}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(null);
    }
  };

  const askIfPlayers = (question: string) => (players > 0 ? `Гравців онлайн: ${players}. ${question}` : undefined);
  const busy = pending !== null;

  return (
    <Card title="Сервер Rust" className="sm:col-span-2">
      <p className="flex items-center gap-2 text-lg font-medium">
        <Dot tone={label.tone} />
        {label.text}
      </p>
      <p className="mt-1 text-sm text-zinc-400">
        {task?.kind === 'oxide' ? 'Встановлюю Oxide. Подробиці — у консолі.' : describe(server, now)}
      </p>
      {server.state === 'not_installed' && (
        <p className="mt-1 text-sm text-zinc-400">
          Маєш архів сервера від друга?{' '}
          <Link href="/transfer" className="text-accent-400 hover:underline">
            Імпортуй його
          </Link>{' '}
          перед встановленням — тоді одразу підтягнуться його налаштування й плагіни.
        </p>
      )}

      {task && <Progress task={task} />}
      {server.state === 'running' && server.info && <Stats info={server.info} />}

      <div className="mt-4 flex flex-wrap gap-2">
        {server.state === 'not_installed' && (
          <Button variant="primary" disabled={busy} onClick={() => run('update')}>
            Встановити сервер
          </Button>
        )}
        {server.state === 'stopped' && (
          <>
            <Button variant="primary" disabled={busy} onClick={() => run('start')}>
              Запустити
            </Button>
            <Button disabled={busy} onClick={() => run('update')}>
              Оновити
            </Button>
          </>
        )}
        {server.state === 'running' && (
          <Button disabled={busy} onClick={() => run('restart', askIfPlayers('Перезапустити сервер?'))}>
            Перезапустити
          </Button>
        )}
        {(server.state === 'running' || server.state === 'starting') && (
          <Button variant="danger" disabled={busy} onClick={() => run('stop', askIfPlayers('Зупинити сервер?'))}>
            Зупинити
          </Button>
        )}
      </div>

      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </Card>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  // The clipboard API exists only on localhost or HTTPS. Checked after mount:
  // the page is pre-rendered without a browser, and the markup must match.
  const [canCopy, setCanCopy] = useState(false);
  useEffect(() => setCanCopy(Boolean(navigator.clipboard)), []);
  if (!canCopy) return null;
  return (
    <button
      type="button"
      className="shrink-0 rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? 'Скопійовано' : 'Копіювати'}
    </button>
  );
}

/** The world from the server's latest start, as Rust rendered it for Facepunch. */
function MapCard({ map }: { map: CurrentMap }) {
  return (
    <Card title="Карта">
      <a href={map.imageUrl} target="_blank" rel="noreferrer" title="Відкрити зображення повністю">
        {/* eslint-disable-next-line @next/next/no-img-element -- remote image in a static export */}
        <img src={map.imageUrl} alt="Карта сервера" className="aspect-square w-full rounded-md bg-zinc-950 object-cover" />
      </a>
      <p className="mt-2 text-sm text-zinc-400">
        Розмір {map.size} · сід {map.seed}
      </p>
      <p className="text-xs text-zinc-500">
        З останнього запуску, {new Date(map.capturedAt).toLocaleString('uk-UA')}. Нову карту видно після запуску.
      </p>
    </Card>
  );
}

function ConnectCard({ connect }: { connect: PanelStatus['connect'] }) {
  return (
    <Card title="Як підключитися">
      <p className="text-sm text-zinc-300">У грі натисни F1 і введи команду:</p>
      <ul className="mt-2 space-y-2">
        {connect.addresses.map((a) => {
          const command = `client.connect ${a.address}:${connect.port}`;
          return (
            <li key={a.address}>
              <p className="text-xs text-zinc-400">{a.name}</p>
              <div className="mt-0.5 flex items-center justify-between gap-2 rounded-md bg-zinc-950/60 px-3 py-1.5">
                <code className="truncate font-mono text-sm">{command}</code>
                <CopyButton text={command} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-zinc-400">
        Друзям поза твоєю мережею потрібен відкритий порт {connect.port}/UDP на роутері або спільна VPN, наприклад
        Tailscale.
      </p>
    </Card>
  );
}

export function Overview() {
  const { status } = usePanel();

  if (!status) return <p className="text-sm text-zinc-400">Підключення до панелі…</p>;

  return (
    <div className="grid max-w-4xl gap-4 sm:grid-cols-2">
      <ServerCard status={status} />
      <UpdatesCard />
      {status.server.map && <MapCard map={status.server.map} />}
      <ConnectCard connect={status.connect} />
      <Card title="Панель">
        <p className="flex items-center gap-2 text-lg font-medium">
          <Dot tone="ok" />
          Працює
        </p>
        <p className="mt-1 text-sm text-zinc-400">
          Версія {status.panel.version} · Node.js {status.panel.node}
        </p>
      </Card>
    </div>
  );
}
