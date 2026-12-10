'use client';

import { useMemo, useState } from 'react';
import type { PermissionGroup } from '@rust-panel/shared';
import { useI18n } from '@/lib/i18n';
import { descendants, groupsByName, inheritedByGroup } from '@/lib/permissions';
import { Button, Card } from '../ui';
import { PermissionChecklist } from './PermissionChecklist';
import { Chip, inputClass, playerLabel, PlayerPicker, type PermissionActions, type ReadyOverview } from './shared';

const BUILTIN = new Set(['default', 'admin']);
const GROUP_NAME_RE = /^[a-z0-9_-]{1,32}$/;

function NewGroupForm({
  groups,
  actions,
  onCreated,
}: {
  groups: PermissionGroup[];
  actions: PermissionActions;
  onCreated: (name: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [parent, setParent] = useState('');
  const clean = name.trim().toLowerCase();
  const valid = GROUP_NAME_RE.test(clean) && !groups.some((g) => g.name === clean);

  const create = async () => {
    if (!valid) return;
    if (await actions.createGroup(clean, title.trim(), parent)) {
      setName('');
      setTitle('');
      setParent('');
      onCreated(clean);
    }
  };

  return (
    <Card title={t('permissions.groups.new')}>
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <label className="grid gap-1 text-xs text-zinc-400">
          {t('permissions.groups.name')}
          <input
            value={name}
            onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
            placeholder={t('permissions.groups.namePlaceholder')}
            maxLength={32}
            className={`${inputClass} font-mono`}
          />
        </label>
        <label className="grid gap-1 text-xs text-zinc-400">
          {t('permissions.groups.title')}
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={64} className={inputClass} />
        </label>
        <label className="grid gap-1 text-xs text-zinc-400">
          {t('permissions.groups.parent')}
          <select value={parent} onChange={(e) => setParent(e.target.value)} className={inputClass}>
            <option value="">{t('permissions.groups.noParent')}</option>
            {groups.map((g) => (
              <option key={g.name} value={g.name}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="primary" disabled={actions.busy || !valid}>
          {t('permissions.groups.create')}
        </Button>
        {clean && !GROUP_NAME_RE.test(clean) && <p className="text-xs text-red-300">{t('permissions.groups.badName')}</p>}
        {groups.some((g) => g.name === clean) && <p className="text-xs text-red-300">{t('permissions.groups.exists')}</p>}
      </form>
    </Card>
  );
}

function GroupDetail({
  group,
  overview,
  actions,
  onRemoved,
}: {
  group: PermissionGroup;
  overview: ReadyOverview;
  actions: PermissionActions;
  onRemoved: () => void;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState(group.title);
  // Follow a title changed elsewhere, unless it is being edited here.
  const [knownTitle, setKnownTitle] = useState(group.title);
  if (knownTitle !== group.title) {
    setKnownTitle(group.title);
    setTitle(group.title);
  }

  const byName = useMemo(() => groupsByName(overview.groups), [overview.groups]);
  const inherited = useMemo(() => inheritedByGroup(group.name, byName), [group.name, byName]);
  const blocked = useMemo(() => descendants(group.name, overview.groups), [group.name, overview.groups]);
  const users = useMemo(() => new Map(overview.users.map((u) => [u.steamId, u])), [overview.users]);
  const candidates = overview.users.filter((u) => !group.members.includes(u.steamId));
  const builtin = BUILTIN.has(group.name);

  const remove = async () => {
    if (!window.confirm(t('permissions.groups.confirmDelete', { group: group.name }))) return;
    if (await actions.removeGroup(group.name)) onRemoved();
  };

  return (
    <Card title={t('permissions.groups.detailTitle', { group: group.name })}>
      <div className="grid gap-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-xs text-zinc-400">
            {t('permissions.groups.title')}
            <span className="flex gap-2">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={64}
                className={`${inputClass} w-56`}
              />
              {title.trim() !== group.title && (
                <Button
                  className="!px-2.5 !py-1"
                  variant="primary"
                  disabled={actions.busy}
                  onClick={() => void actions.updateGroup(group.name, { title: title.trim() })}
                >
                  {t('common.save')}
                </Button>
              )}
            </span>
          </label>
          <label className="grid gap-1 text-xs text-zinc-400">
            {t('permissions.groups.parent')}
            <select
              value={group.parent ?? ''}
              disabled={actions.busy}
              onChange={(e) => void actions.updateGroup(group.name, { parent: e.target.value || null })}
              className={`${inputClass} w-48`}
            >
              <option value="">{t('permissions.groups.noParent')}</option>
              {overview.groups
                .filter((g) => g.name !== group.name && !blocked.has(g.name))
                .map((g) => (
                  <option key={g.name} value={g.name}>
                    {g.name}
                  </option>
                ))}
            </select>
          </label>
          {!builtin && (
            <Button variant="danger" className="ml-auto" disabled={actions.busy} onClick={() => void remove()}>
              {t('permissions.groups.delete')}
            </Button>
          )}
        </div>
        {builtin && (
          <p className="-mt-2 text-xs text-zinc-500">
            {t(group.name === 'default' ? 'permissions.groups.defaultNote' : 'permissions.groups.adminNote')}
          </p>
        )}

        <section>
          <h3 className="text-sm font-medium text-zinc-200">
            {t('permissions.groups.members')}{' '}
            <span className="text-xs font-normal text-zinc-500">{group.members.length}</span>
          </h3>
          {group.name === 'default' ? (
            <p className="mt-1 text-sm text-zinc-400">
              {t('permissions.groups.everyone', { count: group.members.length })}
            </p>
          ) : (
            <>
              {group.members.length === 0 ? (
                <p className="mt-1 text-sm text-zinc-400">{t('permissions.groups.noMembers')}</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {group.members.map((id) => {
                    const label = playerLabel(users.get(id) ?? { steamId: id, name: '' });
                    return (
                      <Chip
                        key={id}
                        title={id}
                        disabled={actions.busy}
                        onRemove={() => void actions.setMember(group.name, id, false)}
                        removeLabel={t('permissions.groups.removeMember', { name: label })}
                      >
                        {label}
                      </Chip>
                    );
                  })}
                </div>
              )}
              <div className="mt-2">
                <PlayerPicker
                  candidates={candidates}
                  busy={actions.busy}
                  action={t('permissions.groups.addMember')}
                  onPick={(steamId) => actions.setMember(group.name, steamId, true)}
                />
              </div>
            </>
          )}
        </section>

        <section>
          <h3 className="mb-2 text-sm font-medium text-zinc-200">{t('permissions.groups.permissions')}</h3>
          <PermissionChecklist
            permissions={overview.permissions}
            granted={new Set(group.permissions)}
            inherited={inherited}
            busy={actions.busy}
            onChange={(permissions, grant) => void actions.setPermissions('group', group.name, permissions, grant)}
          />
        </section>
      </div>
    </Card>
  );
}

export function GroupsTab({ overview, actions }: { overview: ReadyOverview; actions: PermissionActions }) {
  const { t, plural } = useI18n();
  const [selected, setSelected] = useState('default');
  const group = overview.groups.find((g) => g.name === selected) ?? overview.groups[0];

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="grid gap-4">
        <Card title={t('permissions.tab.groups')}>
          <ul className="-mx-2 grid gap-0.5">
            {overview.groups.map((g) => (
              <li key={g.name}>
                <button
                  type="button"
                  onClick={() => setSelected(g.name)}
                  aria-current={g.name === group?.name ? 'true' : undefined}
                  className={
                    'w-full rounded-md px-2 py-1.5 text-left transition-colors ' +
                    (g.name === group?.name ? 'bg-zinc-800' : 'hover:bg-zinc-800/60')
                  }
                >
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-sm text-zinc-100">{g.name}</span>
                    {g.title && g.title !== g.name && <span className="truncate text-xs text-zinc-400">{g.title}</span>}
                    {BUILTIN.has(g.name) && <Chip tone="muted">Oxide</Chip>}
                  </span>
                  <span className="block text-xs text-zinc-500">
                    {plural('permissions.groups.membersCount', g.members.length)} ·{' '}
                    {plural('permissions.groups.permissionsCount', g.permissions.length)}
                    {g.parent && ` · ${t('permissions.groups.inherits', { group: g.parent })}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <NewGroupForm groups={overview.groups} actions={actions} onCreated={setSelected} />
      </div>
      {group && (
        <GroupDetail
          key={group.name}
          group={group}
          overview={overview}
          actions={actions}
          onRemoved={() => setSelected('default')}
        />
      )}
    </div>
  );
}
