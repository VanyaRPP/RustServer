'use client';

import { useState, type ReactNode } from 'react';
import type { PermissionsOverview, PermissionTarget, PermissionUser } from '@rust-panel/shared';
import { useI18n } from '@/lib/i18n';
import { STEAM_ID_RE } from '@/lib/permissions';
import { Button } from '../ui';

export type ReadyOverview = Extract<PermissionsOverview, { status: 'ready' }>;

/** What the tabs may change. Each resolves to true when the change went through. */
export interface PermissionActions {
  busy: boolean;
  setPermissions: (target: PermissionTarget, name: string, permissions: string[], grant: boolean) => Promise<boolean>;
  createGroup: (name: string, title: string, parent: string) => Promise<boolean>;
  updateGroup: (name: string, changes: { title?: string; parent?: string | null }) => Promise<boolean>;
  removeGroup: (name: string) => Promise<boolean>;
  setMember: (group: string, steamId: string, member: boolean) => Promise<boolean>;
}

export const inputClass =
  'min-w-0 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm placeholder:text-zinc-500 focus:border-accent-500 focus:outline-none disabled:opacity-60';

export function Chip({
  tone = 'zinc',
  title,
  children,
  onRemove,
  removeLabel,
  disabled,
}: {
  tone?: 'accent' | 'zinc' | 'muted';
  title?: string;
  children: ReactNode;
  onRemove?: () => void;
  removeLabel?: string;
  disabled?: boolean;
}) {
  const look = {
    accent: 'bg-accent-600/20 text-accent-300 ring-accent-600/40',
    zinc: 'bg-zinc-800 text-zinc-200 ring-zinc-700',
    muted: 'bg-transparent text-zinc-400 ring-zinc-700 ring-dashed',
  }[tone];
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs ring-1 ring-inset ${look}`}>
      {children}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled}
          aria-label={removeLabel}
          title={removeLabel}
          className="-mr-0.5 rounded px-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100 disabled:opacity-50"
        >
          ×
        </button>
      )}
    </span>
  );
}

export function steamProfile(steamId: string): string {
  return `https://steamcommunity.com/profiles/${steamId}`;
}

/** A player's name, or their Steam ID when Oxide and the panel have never seen a name. */
export function playerLabel(user: Pick<PermissionUser, 'name' | 'steamId'>): string {
  return user.name || user.steamId;
}

/** Picks a player from a list, or takes a Steam ID of someone who is not in it yet. */
export function PlayerPicker({
  candidates,
  busy,
  action,
  onPick,
}: {
  candidates: PermissionUser[];
  busy: boolean;
  /** The button's text. */
  action: string;
  onPick: (steamId: string) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState('');
  const [typed, setTyped] = useState('');
  const steamId = typed.trim() || chosen;
  const valid = STEAM_ID_RE.test(steamId);

  const pick = async () => {
    if (!valid) return;
    if (await onPick(steamId)) {
      setChosen('');
      setTyped('');
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {candidates.length > 0 && (
        <select
          value={chosen}
          onChange={(e) => {
            setChosen(e.target.value);
            setTyped('');
          }}
          disabled={busy}
          aria-label={t('permissions.picker.player')}
          className={`${inputClass} max-w-56`}
        >
          <option value="">{t('permissions.picker.choose')}</option>
          {candidates.map((u) => (
            <option key={u.steamId} value={u.steamId}>
              {playerLabel(u)}
            </option>
          ))}
        </select>
      )}
      <input
        value={typed}
        onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
        placeholder={candidates.length > 0 ? t('permissions.picker.orSteamId') : t('permissions.picker.steamId')}
        aria-label={t('permissions.picker.steamId')}
        inputMode="numeric"
        maxLength={17}
        disabled={busy}
        className={`${inputClass} w-44 font-mono`}
      />
      <Button className="!px-2.5 !py-1" variant="primary" disabled={busy || !valid} onClick={() => void pick()}>
        {action}
      </Button>
    </div>
  );
}
