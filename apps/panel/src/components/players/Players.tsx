'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PlayerRole, PlayersOverview } from '@rust-panel/shared';
import { get } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import { Button, Card } from '../ui';
import { PlayerActions, ROLE_LABEL } from './PlayerActions';

const REFRESH_MS = 5000;
const STEAM_ID_RE = /^7656119\d{10}$/;

function steamProfile(steamId: string) {
  return `https://steamcommunity.com/profiles/${steamId}`;
}

function Badge({ tone, children }: { tone: 'accent' | 'sky' | 'red' | 'zinc'; children: ReactNode }) {
  const look = {
    accent: 'bg-accent-600/20 text-accent-400 ring-accent-600/40',
    sky: 'bg-sky-950 text-sky-300 ring-sky-900',
    red: 'bg-red-950 text-red-300 ring-red-900',
    zinc: 'bg-zinc-800 text-zinc-300 ring-zinc-700',
  }[tone];
  return <span className={`rounded px-1.5 py-0.5 text-xs ring-1 ring-inset ${look}`}>{children}</span>;
}

function RoleBadge({ role }: { role: PlayerRole }) {
  const { t } = useI18n();
  if (role === 'player') return null;
  return <Badge tone={role === 'owner' ? 'accent' : 'sky'}>{t(ROLE_LABEL[role])}</Badge>;
}

function Identity({ name, steamId, children }: { name: string; steamId: string; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-medium break-all">{name}</span>
        {children}
      </p>
      <a
        href={steamProfile(steamId)}
        target="_blank"
        rel="noreferrer"
        className="font-mono text-xs text-zinc-500 hover:text-zinc-300 hover:underline"
        title={t('players.steamProfile')}
      >
        {steamId}
      </a>
    </div>
  );
}

/** Ban or give a role to someone by Steam ID, e.g. a friend who has not joined yet. */
function ByIdForm({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n();
  const [steamId, setSteamId] = useState('');
  const valid = STEAM_ID_RE.test(steamId.trim());
  return (
    <div className="mt-4 rounded-md border border-dashed border-zinc-700 p-3">
      <p className="text-sm text-zinc-300">{t('players.byId.title')}</p>
      <p className="text-xs text-zinc-500">{t('players.byId.hint')}</p>
      <input
        value={steamId}
        onChange={(e) => setSteamId(e.target.value.replace(/\D/g, ''))}
        placeholder="7656119…"
        aria-label="Steam ID"
        inputMode="numeric"
        maxLength={17}
        className="mt-2 w-full max-w-60 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-sm placeholder:text-zinc-500 focus:border-accent-500 focus:outline-none"
      />
      {valid && (
        <PlayerActions
          steamId={steamId.trim()}
          online={false}
          muted={false}
          banned={false}
          role="player"
          onChanged={() => {
            setSteamId('');
            onChanged();
          }}
        />
      )}
    </div>
  );
}

export function Players() {
  const { t, error: errorText, formatDateTime, duration } = useI18n();
  const { status } = usePanel();
  const [data, setData] = useState<PlayersOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setData(await get<PlayersOverview>('/api/players'));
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

  // Refresh right away when the server starts, stops or its console connects.
  const stateKey = `${status?.server.state}:${status?.server.rconConnected}`;
  useEffect(() => {
    void refresh();
  }, [stateKey, refresh]);

  const roles = useMemo(() => new Map((data?.staff ?? []).map((s) => [s.steamId, s.role] as const)), [data]);
  const banned = useMemo(() => new Set((data?.bans ?? []).map((b) => b.steamId)), [data]);
  const onlineIds = useMemo(() => new Set((data?.online ?? []).map((p) => p.steamId)), [data]);
  const mutedIds = useMemo(
    () => new Set((data?.online ?? []).filter((p) => p.muted).map((p) => p.steamId)),
    [data],
  );

  if (!data) return <p className="text-sm text-zinc-400">{error ?? t('common.loading')}</p>;

  const roleOf = (steamId: string): PlayerRole => roles.get(steamId) ?? 'player';
  const offline = data.known.filter((p) => !onlineIds.has(p.steamId));

  return (
    <div className="grid max-w-4xl gap-4">
      {error && <p className="text-sm text-red-300">{error}</p>}
      {!data.serverRunning && (
        <p className="rounded-md border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm text-zinc-400">
          {t('players.serverStopped')}
        </p>
      )}

      {data.serverRunning && (
        <Card title={t('players.online.title', { count: data.online?.length ?? 0 })}>
          {data.online === null ? (
            <p className="text-sm text-zinc-400">{t('players.online.connecting')}</p>
          ) : data.online.length === 0 ? (
            <p className="text-sm text-zinc-400">{t('players.online.empty')}</p>
          ) : (
            <ul className="divide-y divide-zinc-800">
              {data.online.map((p) => (
                <li key={p.steamId} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <Identity name={p.name} steamId={p.steamId}>
                      <RoleBadge role={roleOf(p.steamId)} />
                      {p.muted && <Badge tone="zinc">{t('players.online.muted')}</Badge>}
                    </Identity>
                    <p className="text-xs text-zinc-400 tabular-nums">
                      {t('players.online.stats', {
                        time: duration(p.connectedSeconds),
                        ping: p.ping,
                        health: Math.round(p.health),
                      })}
                    </p>
                  </div>
                  <PlayerActions
                    steamId={p.steamId}
                    online
                    muted={p.muted}
                    banned={banned.has(p.steamId)}
                    role={roleOf(p.steamId)}
                    onChanged={refresh}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Card title={t('players.bans.title', { count: data.bans.length })}>
        {data.bans.length === 0 ? (
          <p className="text-sm text-zinc-400">{t('players.bans.empty')}</p>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {data.bans.map((b) => (
              <li key={b.steamId} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <Identity name={b.name || t('players.noName')} steamId={b.steamId} />
                <div className="text-right text-sm">
                  <p className="text-zinc-300">{b.reason || t('players.bans.noReason')}</p>
                  <p className="text-xs text-zinc-500">
                    {b.expiresAt
                      ? t('players.bans.until', { date: formatDateTime(b.expiresAt) })
                      : t('players.bans.permanent')}
                  </p>
                </div>
                <PlayerActions steamId={b.steamId} online={false} muted={false} banned role={roleOf(b.steamId)} onChanged={refresh} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('players.staff.title', { count: data.staff.length })}>
        {data.staff.length === 0 ? (
          <p className="text-sm text-zinc-400">{t('players.staff.empty')}</p>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {data.staff.map((s) => (
              <li key={s.steamId} className="py-3 first:pt-0 last:pb-0">
                <Identity name={s.name || t('players.noName')} steamId={s.steamId}>
                  <RoleBadge role={s.role} />
                  {onlineIds.has(s.steamId) && <Badge tone="zinc">{t('players.staff.online')}</Badge>}
                </Identity>
                <PlayerActions
                  steamId={s.steamId}
                  online={onlineIds.has(s.steamId)}
                  muted={mutedIds.has(s.steamId)}
                  banned={banned.has(s.steamId)}
                  role={s.role}
                  onChanged={refresh}
                />
              </li>
            ))}
          </ul>
        )}
        <ByIdForm onChanged={refresh} />
      </Card>

      <Card title={t('players.known.title', { count: offline.length })}>
        {offline.length === 0 ? (
          <p className="text-sm text-zinc-400">{t('players.known.empty')}</p>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {offline.map((p) => (
              <li key={p.steamId} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <Identity name={p.name} steamId={p.steamId}>
                    <RoleBadge role={roleOf(p.steamId)} />
                    {banned.has(p.steamId) && <Badge tone="red">{t('players.known.banned')}</Badge>}
                  </Identity>
                  <p className="text-xs text-zinc-400">
                    {t('players.known.lastSeen', { date: formatDateTime(p.lastSeen) })}
                  </p>
                </div>
                <PlayerActions
                  steamId={p.steamId}
                  online={false}
                  muted={false}
                  banned={banned.has(p.steamId)}
                  role={roleOf(p.steamId)}
                  onChanged={refresh}
                />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="text-xs text-zinc-500">{t('players.filesNote')}</p>
      {!data.serverRunning && data.known.length === 0 && (
        <Button className="justify-self-start" onClick={refresh}>
          {t('players.refresh')}
        </Button>
      )}
    </div>
  );
}
