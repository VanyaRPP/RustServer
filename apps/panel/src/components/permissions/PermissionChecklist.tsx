'use client';

import { useMemo, useState } from 'react';
import type { PermissionDef } from '@rust-panel/shared';
import { useI18n } from '@/lib/i18n';
import { byPlugin } from '@/lib/permissions';
import { inputClass } from './shared';

const smallButton =
  'rounded px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40 disabled:hover:bg-transparent';

/**
 * Every permission, by plugin, with a checkbox each. `granted` are the target's own; `inherited`
 * come from a group (permission → group) and can only be changed in that group.
 */
export function PermissionChecklist({
  permissions,
  granted,
  inherited,
  busy,
  onChange,
}: {
  permissions: PermissionDef[];
  granted: ReadonlySet<string>;
  inherited: ReadonlyMap<string, string>;
  busy: boolean;
  onChange: (permissions: string[], grant: boolean) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const sections = useMemo(() => byPlugin(permissions), [permissions]);

  if (permissions.length === 0) return <p className="text-sm text-zinc-400">{t('permissions.checklist.none')}</p>;

  const q = query.trim().toLowerCase();
  const shown = sections
    .map((s) => ({
      ...s,
      permissions:
        !q || (s.plugin ?? '').toLowerCase().includes(q) ? s.permissions : s.permissions.filter((p) => p.includes(q)),
    }))
    .filter((s) => s.permissions.length > 0);

  return (
    <div>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('permissions.checklist.search')}
        aria-label={t('permissions.checklist.search')}
        className={`${inputClass} w-full max-w-sm`}
      />
      {shown.length === 0 && <p className="mt-3 text-sm text-zinc-400">{t('permissions.checklist.empty')}</p>}
      <div className="mt-3 grid gap-3">
        {shown.map((s) => {
          const own = s.permissions.filter((p) => granted.has(p));
          const missing = s.permissions.filter((p) => !granted.has(p) && !inherited.has(p));
          const has = s.permissions.length - missing.length;
          return (
            <section key={s.plugin ?? ''} className="rounded-md border border-zinc-800 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-medium text-zinc-200">
                  {s.plugin ?? t('permissions.checklist.other')}{' '}
                  <span className="text-xs font-normal text-zinc-500">
                    {t('permissions.checklist.count', { granted: has, total: s.permissions.length })}
                  </span>
                </h4>
                <span className="flex gap-1">
                  <button
                    type="button"
                    className={smallButton}
                    disabled={busy || missing.length === 0}
                    onClick={() => onChange(missing, true)}
                  >
                    {t('permissions.checklist.grantAll')}
                  </button>
                  <button
                    type="button"
                    className={smallButton}
                    disabled={busy || own.length === 0}
                    onClick={() => onChange(own, false)}
                  >
                    {t('permissions.checklist.revokeAll')}
                  </button>
                </span>
              </div>
              <ul className="mt-1.5 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                {s.permissions.map((p) => {
                  const direct = granted.has(p);
                  const from = inherited.get(p);
                  return (
                    <li key={p}>
                      <label className="flex items-start gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={direct || from !== undefined}
                          // An inherited permission is removed in the group that gives it.
                          disabled={busy || (!direct && from !== undefined)}
                          onChange={(e) => onChange([p], e.target.checked)}
                          className="mt-0.5 accent-accent-500"
                        />
                        <span className="min-w-0">
                          <span className="font-mono text-xs break-all text-zinc-200">{p}</span>
                          {from && (
                            <span className="ml-1.5 text-xs text-zinc-500">
                              {t('permissions.checklist.from', { group: from })}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
