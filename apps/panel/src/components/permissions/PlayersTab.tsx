'use client';

import { useMemo, useState } from 'react';
import type { PermissionUser } from '@rust-panel/shared';
import { useI18n } from '@/lib/i18n';
import { fromGroups, groupsByName, STEAM_ID_RE } from '@/lib/permissions';
import { Button, Card } from '../ui';
import { PermissionChecklist } from './PermissionChecklist';
import { Chip, inputClass, playerLabel, steamProfile, type PermissionActions, type ReadyOverview } from './shared';

function PlayerDetail({
  user,
  overview,
  actions,
}: {
  user: PermissionUser;
  overview: ReadyOverview;
  actions: PermissionActions;
}) {
  const { t } = useI18n();
  const byName = useMemo(() => groupsByName(overview.groups), [overview.groups]);
  const inherited = useMemo(() => fromGroups(user.groups, byName), [user.groups, byName]);

  return (
    <Card title={playerLabel(user)}>
      <div className="grid gap-5">
        <a
          href={steamProfile(user.steamId)}
          target="_blank"
          rel="noreferrer"
          className="-mt-1 font-mono text-xs text-zinc-500 hover:text-zinc-300 hover:underline"
          title={t('permissions.players.steamProfile')}
        >
          {user.steamId}
        </a>

        <section>
          <h3 className="text-sm font-medium text-zinc-200">{t('permissions.players.groups')}</h3>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
            {overview.groups.map((g) => {
              const isDefault = g.name === 'default';
              return (
                <label
                  key={g.name}
                  className="flex items-center gap-1.5 text-sm"
                  title={isDefault ? t('permissions.players.defaultAlways') : undefined}
                >
                  <input
                    type="checkbox"
                    checked={isDefault || user.groups.includes(g.name)}
                    disabled={actions.busy || isDefault}
                    onChange={(e) => void actions.setMember(g.name, user.steamId, e.target.checked)}
                    className="accent-accent-500"
                  />
                  <span className="font-mono">{g.name}</span>
                </label>
              );
            })}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-medium text-zinc-200">{t('permissions.players.permissions')}</h3>
          <PermissionChecklist
            permissions={overview.permissions}
            granted={new Set(user.permissions)}
            inherited={inherited}
            busy={actions.busy}
            onChange={(permissions, grant) => void actions.setPermissions('user', user.steamId, permissions, grant)}
          />
        </section>
      </div>
    </Card>
  );
}

/** Players Oxide knows (everyone who has joined since Oxide was installed), from the player's side. */
export function PlayersTab({ overview, actions }: { overview: ReadyOverview; actions: PermissionActions }) {
  const { t, plural } = useI18n();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [typed, setTyped] = useState('');

  const q = query.trim().toLowerCase();
  const shown = q
    ? overview.users.filter((u) => u.name.toLowerCase().includes(q) || u.steamId.includes(q))
    : overview.users;
  // A Steam ID typed in may belong to someone Oxide has not seen: they get an empty record.
  const user =
    selected === null
      ? null
      : (overview.users.find((u) => u.steamId === selected) ?? { steamId: selected, name: '', groups: [], permissions: [] });

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
      <Card title={t('permissions.tab.players')}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('permissions.players.search')}
          aria-label={t('permissions.players.search')}
          className={`${inputClass} w-full`}
        />
        {overview.users.length === 0 && <p className="mt-3 text-sm text-zinc-400">{t('permissions.players.empty')}</p>}
        <ul className="-mx-2 mt-2 grid max-h-[60vh] gap-0.5 overflow-y-auto">
          {shown.map((u) => {
            const groups = u.groups.filter((g) => g !== 'default');
            return (
              <li key={u.steamId}>
                <button
                  type="button"
                  onClick={() => setSelected(u.steamId)}
                  aria-current={u.steamId === selected ? 'true' : undefined}
                  className={
                    'w-full rounded-md px-2 py-1.5 text-left transition-colors ' +
                    (u.steamId === selected ? 'bg-zinc-800' : 'hover:bg-zinc-800/60')
                  }
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm break-all text-zinc-100">{playerLabel(u)}</span>
                    {groups.map((g) => (
                      <Chip key={g} tone="accent">
                        {g}
                      </Chip>
                    ))}
                  </span>
                  <span className="block text-xs text-zinc-500">
                    {u.name && <span className="font-mono">{u.steamId} · </span>}
                    {plural('permissions.players.own', u.permissions.length)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <form
          className="mt-3 flex gap-2 border-t border-zinc-800 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!STEAM_ID_RE.test(typed)) return;
            setSelected(typed);
            setTyped('');
          }}
        >
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
            placeholder={t('permissions.players.byId')}
            aria-label={t('permissions.players.byId')}
            inputMode="numeric"
            maxLength={17}
            className={`${inputClass} min-w-0 flex-1 font-mono`}
          />
          <Button type="submit" className="!px-2.5 !py-1" disabled={!STEAM_ID_RE.test(typed)}>
            {t('permissions.players.open')}
          </Button>
        </form>
      </Card>

      {user ? (
        <PlayerDetail key={user.steamId} user={user} overview={overview} actions={actions} />
      ) : (
        <p className="text-sm text-zinc-400">{t('permissions.players.select')}</p>
      )}
    </div>
  );
}
