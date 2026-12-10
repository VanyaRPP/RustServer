'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PermissionsOverview } from '@rust-panel/shared';
import { del, get, patch, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import { Button, Card, Dot } from '../ui';
import { GroupsTab } from './GroupsTab';
import { PermissionsTab } from './PermissionsTab';
import { PlayersTab } from './PlayersTab';
import type { PermissionActions } from './shared';

type Tab = 'groups' | 'permissions' | 'players';
const TABS: Tab[] = ['groups', 'permissions', 'players'];

/** Quickly while the helper plugin loads; otherwise slowly, to pick up changes made in the game. */
const WAITING_MS = 3000;
const IDLE_MS = 20_000;

export function Permissions() {
  const { t, error: errorText } = useI18n();
  const { status } = usePanel();
  const [overview, setOverview] = useState<PermissionsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('groups');

  const load = useCallback(async () => {
    try {
      setOverview(await get<PermissionsOverview>('/api/permissions'));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [errorText]);

  // Again whenever the server starts, stops or its console connects.
  const serverState = status?.server.state;
  const rcon = status?.server.rconConnected;
  useEffect(() => {
    void load();
  }, [load, serverState, rcon]);

  const waiting = overview?.status === 'unavailable' && (overview.reason === 'loading' || overview.reason === 'console');
  useEffect(() => {
    const timer = setInterval(() => void load(), waiting ? WAITING_MS : IDLE_MS);
    return () => clearInterval(timer);
  }, [load, waiting]);

  const run = useCallback(
    async (call: () => Promise<PermissionsOverview>) => {
      setBusy(true);
      setError(null);
      try {
        setOverview(await call());
        return true;
      } catch (err) {
        setError(errorText(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );

  const actions = useMemo<PermissionActions>(() => {
    const group = (name: string) => `/api/permissions/groups/${encodeURIComponent(name)}`;
    return {
      busy,
      setPermissions: (target, name, permissions, grant) =>
        run(() => post(`/api/permissions/${grant ? 'grant' : 'revoke'}`, { target, name, permissions })),
      createGroup: (name, title, parent) =>
        run(() => post('/api/permissions/groups', { name, ...(title ? { title } : {}), ...(parent ? { parent } : {}) })),
      updateGroup: (name, changes) => run(() => patch(group(name), changes)),
      removeGroup: (name) => run(() => del(group(name))),
      setMember: (name, steamId, member) =>
        run(() => (member ? post(`${group(name)}/members`, { steamId }) : del(`${group(name)}/members/${steamId}`))),
    };
  }, [busy, run]);

  const errorLine = error && (
    <p className="flex flex-wrap items-center gap-x-3 rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">
      {error}
      <button type="button" onClick={() => setError(null)} className="text-xs text-red-300 underline hover:text-red-100">
        {t('permissions.dismiss')}
      </button>
    </p>
  );

  if (!overview) return error ? errorLine : <p className="text-sm text-zinc-400">{t('common.loading')}</p>;

  if (overview.status === 'unavailable') {
    const link =
      overview.reason === 'no_oxide'
        ? { href: '/plugins', label: t('permissions.goPlugins') }
        : overview.reason === 'not_running'
          ? { href: '/', label: t('permissions.goOverview') }
          : null;
    return (
      <div className="grid max-w-2xl gap-3">
        {errorLine}
        <Card title={t('nav.permissions')}>
          <p className="flex items-start gap-2 text-sm text-zinc-300">
            {waiting && <Dot tone="busy" />}
            {t(`permissions.unavailable.${overview.reason}`)}
          </p>
          {link && (
            <Link href={link.href} className="mt-2 inline-block text-sm text-accent-400 hover:underline">
              {link.label}
            </Link>
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg bg-zinc-900 p-1 ring-1 ring-zinc-800" role="tablist">
          {TABS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              onClick={() => setTab(name)}
              className={
                'rounded-md px-3 py-1.5 text-sm transition-colors ' +
                (tab === name ? 'bg-zinc-800 font-medium text-white' : 'text-zinc-400 hover:text-zinc-100')
              }
            >
              {t(`permissions.tab.${name}`)}
            </button>
          ))}
        </div>
        <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => void load()}>
          {t('permissions.refresh')}
        </Button>
      </div>
      {errorLine}
      {tab === 'groups' && <GroupsTab overview={overview} actions={actions} />}
      {tab === 'permissions' && <PermissionsTab overview={overview} actions={actions} />}
      {tab === 'players' && <PlayersTab overview={overview} actions={actions} />}
      <p className="max-w-3xl text-xs text-zinc-500">{t('permissions.bridgeNote')}</p>
    </div>
  );
}
