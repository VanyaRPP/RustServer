'use client';

import { useState } from 'react';
import type { PlayerRole } from '@rust-panel/shared';
import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { UiKey } from '@/locales';
import { Button } from '../ui';

export const ROLE_LABEL: Record<PlayerRole, UiKey> = {
  owner: 'players.role.owner',
  moderator: 'players.role.moderator',
  player: 'players.role.player',
};

const BAN_TERMS: { label: UiKey; hours: number | null }[] = [
  { label: 'players.banTerm.oneHour', hours: 1 },
  { label: 'players.banTerm.oneDay', hours: 24 },
  { label: 'players.banTerm.sevenDays', hours: 24 * 7 },
  { label: 'players.banTerm.thirtyDays', hours: 24 * 30 },
  { label: 'players.banTerm.permanent', hours: null },
];

const inputClass =
  'min-w-0 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm placeholder:text-zinc-500 focus:border-accent-500 focus:outline-none';

type Panel = 'kick' | 'ban' | null;

export interface PlayerActionsProps {
  steamId: string;
  online: boolean;
  muted: boolean;
  banned: boolean;
  role: PlayerRole;
  onChanged: () => void;
}

/** Kick, mute, ban and role controls for one player. Kick and mute need the player online. */
export function PlayerActions({ steamId, online, muted, banned, role, onChanged }: PlayerActionsProps) {
  const { t, error: errorText } = useI18n();
  const [panel, setPanel] = useState<Panel>(null);
  const [reason, setReason] = useState('');
  const [term, setTerm] = useState(1);
  const [newRole, setNewRole] = useState<PlayerRole>(role);
  // The role changed elsewhere (the player's other row on this page, or in the game): follow it,
  // or this select would keep the old role and offer to "apply" it.
  const [knownRole, setKnownRole] = useState<PlayerRole>(role);
  if (knownRole !== role) {
    setKnownRole(role);
    setNewRole(role);
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await post(`/api/players/${steamId}/${path}`, body);
      setPanel(null);
      setReason('');
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const open = (next: Panel) => {
    setPanel(panel === next ? null : next);
    setReason('');
    setError(null);
  };

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        {online && (
          <>
            <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => open('kick')}>
              {t('players.actions.kick')}
            </Button>
            <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => act(muted ? 'unmute' : 'mute')}>
              {muted ? t('players.actions.unmute') : t('players.actions.mute')}
            </Button>
          </>
        )}
        {banned ? (
          <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => act('unban')}>
            {t('players.actions.unban')}
          </Button>
        ) : (
          <Button className="!px-2.5 !py-1" variant="danger" disabled={busy} onClick={() => open('ban')}>
            {t('players.actions.ban')}
          </Button>
        )}
        <span className="flex items-center gap-1.5">
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as PlayerRole)}
            disabled={busy}
            aria-label={t('players.actions.role')}
            className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm focus:border-accent-500 focus:outline-none"
          >
            {(Object.keys(ROLE_LABEL) as PlayerRole[]).map((r) => (
              <option key={r} value={r}>
                {t(ROLE_LABEL[r])}
              </option>
            ))}
          </select>
          {newRole !== role && (
            <Button className="!px-2.5 !py-1" variant="primary" disabled={busy} onClick={() => act('role', { role: newRole })}>
              {t('players.actions.applyRole')}
            </Button>
          )}
        </span>
      </div>

      {panel === 'kick' && (
        <form
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act('kick', { reason });
          }}
        >
          <input
            className={`${inputClass} flex-1`}
            value={reason}
            maxLength={120}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('players.actions.reasonPlaceholder')}
            aria-label={t('players.kick.reasonLabel')}
            autoFocus
          />
          <Button type="submit" variant="danger" disabled={busy}>
            {t('players.kick.submit')}
          </Button>
          <Button disabled={busy} onClick={() => setPanel(null)}>
            {t('common.cancel')}
          </Button>
        </form>
      )}

      {panel === 'ban' && (
        <form
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act('ban', { reason, hours: BAN_TERMS[term].hours });
          }}
        >
          <input
            className={`${inputClass} flex-1`}
            value={reason}
            maxLength={120}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('players.actions.reasonPlaceholder')}
            aria-label={t('players.ban.reasonLabel')}
            autoFocus
          />
          <select
            className={inputClass}
            value={term}
            onChange={(e) => setTerm(Number(e.target.value))}
            aria-label={t('players.ban.termLabel')}
          >
            {BAN_TERMS.map((item, i) => (
              <option key={item.label} value={i}>
                {t(item.label)}
              </option>
            ))}
          </select>
          <Button type="submit" variant="danger" disabled={busy}>
            {t('players.ban.submit')}
          </Button>
          <Button disabled={busy} onClick={() => setPanel(null)}>
            {t('common.cancel')}
          </Button>
        </form>
      )}

      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </div>
  );
}
