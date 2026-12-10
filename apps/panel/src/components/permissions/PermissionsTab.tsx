'use client';

import { useMemo, useState } from 'react';
import type { PermissionUser } from '@rust-panel/shared';
import { useI18n } from '@/lib/i18n';
import { byPlugin, fromGroups, groupPermissions, groupsByName } from '@/lib/permissions';
import { Button, Card } from '../ui';
import { Chip, inputClass, playerLabel, PlayerPicker, type PermissionActions, type ReadyOverview } from './shared';

/** Everything about one permission: who has it and how. */
interface Holders {
  /** Groups granted it directly. */
  groups: string[];
  /** Groups that get it from a parent: group → the group that grants it. */
  viaParent: [string, string][];
  /** Players granted it directly. */
  players: PermissionUser[];
  /** Everyone who ends up with it, directly or through a group. */
  everyone: PermissionUser[];
  /** The default group has it, so every player does. */
  allPlayers: boolean;
}

/** Which players and groups have which permission: the view from the permission's side. */
export function PermissionsTab({ overview, actions }: { overview: ReadyOverview; actions: PermissionActions }) {
  const { t, plural } = useI18n();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const holders = useMemo(() => {
    const byName = groupsByName(overview.groups);
    const groupAll = new Map(overview.groups.map((g) => [g.name, groupPermissions(g.name, byName)]));
    const userAll = new Map(
      overview.users.map((u) => [u.steamId, new Set([...u.permissions, ...fromGroups(u.groups, byName).keys()])]),
    );
    const result = new Map<string, Holders>();
    for (const { name: p } of overview.permissions) {
      const groups: string[] = [];
      const viaParent: [string, string][] = [];
      for (const g of overview.groups) {
        const from = groupAll.get(g.name)?.get(p);
        if (from === g.name) groups.push(g.name);
        else if (from) viaParent.push([g.name, from]);
      }
      result.set(p, {
        groups,
        viaParent,
        players: overview.users.filter((u) => u.permissions.includes(p)),
        everyone: overview.users.filter((u) => userAll.get(u.steamId)?.has(p)),
        allPlayers: groupAll.get('default')?.has(p) ?? false,
      });
    }
    return result;
  }, [overview]);

  const q = query.trim().toLowerCase();
  const sections = byPlugin(overview.permissions)
    .map((s) => ({
      ...s,
      permissions:
        !q || (s.plugin ?? '').toLowerCase().includes(q) ? s.permissions : s.permissions.filter((p) => p.includes(q)),
    }))
    .filter((s) => s.permissions.length > 0);

  if (overview.permissions.length === 0) {
    return (
      <Card title={t('permissions.tab.permissions')}>
        <p className="text-sm text-zinc-400">{t('permissions.checklist.none')}</p>
      </Card>
    );
  }

  return (
    <div className="grid max-w-5xl gap-4">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('permissions.list.search')}
        aria-label={t('permissions.list.search')}
        className={`${inputClass} w-full max-w-md`}
      />
      {sections.length === 0 && <p className="text-sm text-zinc-400">{t('permissions.checklist.empty')}</p>}
      {sections.map((s) => (
        <Card key={s.plugin ?? ''} title={s.plugin ?? t('permissions.checklist.other')}>
          <ul className="divide-y divide-zinc-800">
            {s.permissions.map((p) => {
              const h = holders.get(p)!;
              const editing = open === p;
              const nobody = h.groups.length === 0 && h.viaParent.length === 0 && h.players.length === 0;
              return (
                <li key={p} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-sm break-all text-zinc-100">{p}</p>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {h.allPlayers
                          ? t('permissions.list.everyone')
                          : nobody
                            ? t('permissions.list.nobody')
                            : plural('permissions.list.havingIt', h.everyone.length)}
                      </p>
                    </div>
                    <Button className="!px-2.5 !py-1" onClick={() => setOpen(editing ? null : p)}>
                      {editing ? t('permissions.list.done') : t('permissions.list.edit')}
                    </Button>
                  </div>

                  {!nobody && !editing && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {h.groups.map((g) => (
                        <Chip key={g} tone="accent">
                          {g}
                        </Chip>
                      ))}
                      {h.viaParent.map(([g, from]) => (
                        <Chip key={g} tone="muted" title={t('permissions.list.viaTitle', { group: g, parent: from })}>
                          {t('permissions.list.via', { group: g, parent: from })}
                        </Chip>
                      ))}
                      {h.players.map((u) => (
                        <Chip key={u.steamId} title={u.steamId}>
                          {playerLabel(u)}
                        </Chip>
                      ))}
                    </div>
                  )}

                  {editing && (
                    <div className="mt-2 grid gap-3 rounded-md bg-zinc-950/60 p-3">
                      <div>
                        <p className="text-xs text-zinc-400">{t('permissions.list.groups')}</p>
                        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                          {overview.groups.map((g) => {
                            const direct = h.groups.includes(g.name);
                            const from = h.viaParent.find(([name]) => name === g.name)?.[1];
                            return (
                              <label key={g.name} className="flex items-center gap-1.5 text-sm">
                                <input
                                  type="checkbox"
                                  checked={direct || from !== undefined}
                                  disabled={actions.busy || (!direct && from !== undefined)}
                                  onChange={(e) => void actions.setPermissions('group', g.name, [p], e.target.checked)}
                                  className="accent-accent-500"
                                />
                                <span className="font-mono">{g.name}</span>
                                {from && !direct && (
                                  <span className="text-xs text-zinc-500">
                                    {t('permissions.checklist.from', { group: from })}
                                  </span>
                                )}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-zinc-400">{t('permissions.list.players')}</p>
                        {h.players.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {h.players.map((u) => (
                              <Chip
                                key={u.steamId}
                                title={u.steamId}
                                disabled={actions.busy}
                                onRemove={() => void actions.setPermissions('user', u.steamId, [p], false)}
                                removeLabel={t('permissions.list.revokeFrom', { name: playerLabel(u) })}
                              >
                                {playerLabel(u)}
                              </Chip>
                            ))}
                          </div>
                        )}
                        <div className="mt-2">
                          <PlayerPicker
                            candidates={overview.users.filter((u) => !u.permissions.includes(p))}
                            busy={actions.busy}
                            action={t('permissions.list.give')}
                            onPick={(steamId) => actions.setPermissions('user', steamId, [p], true)}
                          />
                        </div>
                      </div>
                      {!h.allPlayers && h.everyone.length > 0 && (
                        <p className="text-xs text-zinc-500">
                          {t('permissions.list.everyoneList', { names: h.everyone.map(playerLabel).join(', ') })}
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </div>
  );
}
