'use client';

import { useState } from 'react';
import type { PlayerRole } from '@rust-panel/shared';
import { errorMessage, post } from '@/lib/api';
import { Button } from '../ui';

export const ROLE_LABEL: Record<PlayerRole, string> = {
  owner: 'Власник',
  moderator: 'Модератор',
  player: 'Гравець',
};

const BAN_TERMS: { label: string; hours: number | null }[] = [
  { label: '1 година', hours: 1 },
  { label: '1 день', hours: 24 },
  { label: '7 днів', hours: 24 * 7 },
  { label: '30 днів', hours: 24 * 30 },
  { label: 'Назавжди', hours: null },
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
  const [panel, setPanel] = useState<Panel>(null);
  const [reason, setReason] = useState('');
  const [term, setTerm] = useState(1);
  const [newRole, setNewRole] = useState<PlayerRole>(role);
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
      setError(errorMessage(err));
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
              Кік
            </Button>
            <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => act(muted ? 'unmute' : 'mute')}>
              {muted ? 'Увімкнути чат' : 'Вимкнути чат'}
            </Button>
          </>
        )}
        {banned ? (
          <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => act('unban')}>
            Розбанити
          </Button>
        ) : (
          <Button className="!px-2.5 !py-1" variant="danger" disabled={busy} onClick={() => open('ban')}>
            Бан
          </Button>
        )}
        <span className="flex items-center gap-1.5">
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as PlayerRole)}
            disabled={busy}
            aria-label="Роль гравця"
            className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm focus:border-accent-500 focus:outline-none"
          >
            {(Object.keys(ROLE_LABEL) as PlayerRole[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          {newRole !== role && (
            <Button className="!px-2.5 !py-1" variant="primary" disabled={busy} onClick={() => act('role', { role: newRole })}>
              Застосувати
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
            placeholder="Причина (необов’язково)"
            aria-label="Причина кіку"
            autoFocus
          />
          <Button type="submit" variant="danger" disabled={busy}>
            Кікнути
          </Button>
          <Button disabled={busy} onClick={() => setPanel(null)}>
            Скасувати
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
            placeholder="Причина (необов’язково)"
            aria-label="Причина бану"
            autoFocus
          />
          <select
            className={inputClass}
            value={term}
            onChange={(e) => setTerm(Number(e.target.value))}
            aria-label="Тривалість бану"
          >
            {BAN_TERMS.map((t, i) => (
              <option key={t.label} value={i}>
                {t.label}
              </option>
            ))}
          </select>
          <Button type="submit" variant="danger" disabled={busy}>
            Забанити
          </Button>
          <Button disabled={busy} onClick={() => setPanel(null)}>
            Скасувати
          </Button>
        </form>
      )}

      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </div>
  );
}
