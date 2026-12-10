'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { CurrentMap, PanelStatus, ServerInfo, TaskInfo } from '@rust-panel/shared';
import { post } from '@/lib/api';
import { useI18n, type I18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import { ReachabilityCard } from './overview/ReachabilityCard';
import { Button, Card, Dot, STATE_TONE } from './ui';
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
  const { msg } = useI18n();
  const pct = task.progress === null ? null : Math.min(100, Math.max(0, task.progress));
  return (
    <div className="mt-3">
      <div className="flex justify-between text-sm text-zinc-300">
        <span>{msg(task.stage)}</span>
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
  const { t, duration } = useI18n();
  const waiting = info.queued + info.joining;
  const items = [
    {
      label: t('overview.stats.players'),
      value: `${info.players} / ${info.maxPlayers}`,
      hint: waiting ? t('overview.stats.joining', { count: waiting }) : '',
    },
    { label: t('overview.stats.fps'), value: String(Math.round(info.fps)), hint: '' },
    { label: t('overview.stats.uptime'), value: duration(info.uptimeSec), hint: '' },
    {
      label: t('overview.stats.memory'),
      value: t('overview.stats.memoryValue', { gb: (info.memoryMb / 1024).toFixed(1) }),
      hint: '',
    },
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

function describe(server: PanelStatus['server'], now: number, { t, formatTime, duration }: I18n): string {
  switch (server.state) {
    case 'not_installed':
      return t('overview.describe.notInstalled');
    case 'installing':
    case 'updating':
      return t('overview.describe.downloading');
    case 'stopped':
      return server.lastExit && !server.lastExit.expected
        ? t('overview.describe.crashed', { time: formatTime(server.lastExit.at) })
        : t('overview.describe.stopped');
    case 'starting':
      return server.startedAt
        ? t('overview.describe.startingFor', { elapsed: duration((now - Date.parse(server.startedAt)) / 1000) })
        : t('overview.describe.starting');
    case 'running':
      return server.rconConnected ? t('overview.describe.running') : t('overview.describe.runningNoConsole');
    case 'stopping':
      return t('overview.describe.stopping');
  }
}

function ServerCard({ status }: { status: PanelStatus }) {
  const i18n = useI18n();
  const { t, rich } = i18n;
  const { server, task } = status;
  const [pending, setPending] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(server.state === 'starting');
  const players = server.info?.players ?? 0;

  const run = async (action: Action, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setPending(action);
    setError(null);
    try {
      await post(`/api/server/${action}`);
    } catch (err) {
      setError(i18n.error(err));
    } finally {
      setPending(null);
    }
  };

  /** Asks before interrupting people who are playing. */
  const askIfPlayers = (key: 'overview.confirm.restart' | 'overview.confirm.stop') =>
    players > 0 ? t(key, { count: players }) : undefined;
  const busy = pending !== null;

  return (
    <Card title={t('overview.server.title')} className="sm:col-span-2">
      <p className="flex items-center gap-2 text-lg font-medium">
        <Dot tone={STATE_TONE[server.state]} />
        {t(`state.${server.state}`)}
      </p>
      <p className="mt-1 text-sm text-zinc-400">
        {task?.kind === 'oxide' ? t('overview.describe.installingOxide') : describe(server, now, i18n)}
      </p>
      {server.state === 'not_installed' && (
        <p className="mt-1 text-sm text-zinc-400">
          {rich('overview.importHint', {
            link: (text) => (
              <Link href="/transfer" className="text-accent-400 hover:underline">
                {text}
              </Link>
            ),
          })}
        </p>
      )}

      {task && <Progress task={task} />}
      {server.state === 'running' && server.info && <Stats info={server.info} />}

      <div className="mt-4 flex flex-wrap gap-2">
        {server.state === 'not_installed' && (
          <Button variant="primary" disabled={busy} onClick={() => run('update')}>
            {t('overview.action.install')}
          </Button>
        )}
        {server.state === 'stopped' && (
          <>
            <Button variant="primary" disabled={busy} onClick={() => run('start')}>
              {t('overview.action.start')}
            </Button>
            <Button disabled={busy} onClick={() => run('update')}>
              {t('overview.action.update')}
            </Button>
          </>
        )}
        {server.state === 'running' && (
          <Button disabled={busy} onClick={() => run('restart', askIfPlayers('overview.confirm.restart'))}>
            {t('overview.action.restart')}
          </Button>
        )}
        {(server.state === 'running' || server.state === 'starting') && (
          <Button variant="danger" disabled={busy} onClick={() => run('stop', askIfPlayers('overview.confirm.stop'))}>
            {t('overview.action.stop')}
          </Button>
        )}
      </div>

      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </Card>
  );
}

function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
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
      {copied ? t('common.copied') : t('common.copy')}
    </button>
  );
}

/** The world from the server's latest start, as Rust rendered it for Facepunch. */
function MapCard({ map }: { map: CurrentMap }) {
  const { t, formatDateTime } = useI18n();
  return (
    <Card title={t('overview.map.title')}>
      <a href={map.imageUrl} target="_blank" rel="noreferrer" title={t('overview.map.open')}>
        {/* eslint-disable-next-line @next/next/no-img-element -- remote image in a static export */}
        <img
          src={map.imageUrl}
          alt={t('overview.map.alt')}
          className="aspect-square w-full rounded-md bg-zinc-950 object-cover"
        />
      </a>
      <p className="mt-2 text-sm text-zinc-400">{t('overview.map.details', { size: map.size, seed: map.seed })}</p>
      <p className="text-xs text-zinc-500">{t('overview.map.captured', { time: formatDateTime(map.capturedAt) })}</p>
    </Card>
  );
}

function ConnectCard({ connect }: { connect: PanelStatus['connect'] }) {
  const { t } = useI18n();
  return (
    <Card title={t('overview.connect.title')}>
      <p className="text-sm text-zinc-300">{t('overview.connect.hint')}</p>
      <ul className="mt-2 space-y-2">
        {connect.addresses.map((a) => {
          const command = `client.connect ${a.address}:${connect.port}`;
          return (
            <li key={a.address}>
              <p className="text-xs text-zinc-400">{a.local ? t('overview.connect.thisComputer') : a.name}</p>
              <div className="mt-0.5 flex items-center justify-between gap-2 rounded-md bg-zinc-950/60 px-3 py-1.5">
                <code className="truncate font-mono text-sm">{command}</code>
                <CopyButton text={command} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-zinc-400">{t('overview.connect.remote', { port: connect.port })}</p>
    </Card>
  );
}

export function Overview() {
  const { t } = useI18n();
  const { status } = usePanel();

  if (!status) return <p className="text-sm text-zinc-400">{t('overview.connecting')}</p>;

  return (
    <div className="grid max-w-4xl gap-4 sm:grid-cols-2">
      <ServerCard status={status} />
      <UpdatesCard />
      {status.server.map && <MapCard map={status.server.map} />}
      <ConnectCard connect={status.connect} />
      <ReachabilityCard />
      <Card title={t('overview.panel.title')}>
        <p className="flex items-center gap-2 text-lg font-medium">
          <Dot tone="ok" />
          {t('state.running')}
        </p>
        <p className="mt-1 text-sm text-zinc-400">
          {t('overview.panel.version', { version: status.panel.version, node: status.panel.node })}
        </p>
      </Card>
    </div>
  );
}
