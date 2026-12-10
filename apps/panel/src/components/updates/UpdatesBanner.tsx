'use client';

import Link from 'next/link';
import type { UpdatesStatus } from '@rust-panel/shared';
import { usePanel } from '@/lib/panel';
import { Dot } from '../ui';

export function describeUpdates(u: UpdatesStatus): string {
  const parts: string[] = [];
  if (u.rust?.updateAvailable) parts.push('Rust');
  if (u.oxide?.updateAvailable) parts.push(`Oxide ${u.oxide.latest}`);
  if (u.plugins.length === 1) parts.push(`плагін ${u.plugins[0].title}`);
  if (u.plugins.length > 1) parts.push(`${u.plugins.length} плагіни`);
  return parts.join(', ');
}

/** Shown on every page when there is something to update, or while an update runs. */
export function UpdatesBanner() {
  const { updates } = usePanel();
  if (!updates) return null;

  if (updates.applying) {
    return (
      <p className="mb-4 flex items-center gap-2 rounded-md border border-sky-900 bg-sky-950/40 px-4 py-2 text-sm text-sky-200">
        <Dot tone="busy" />
        Оновлення: {(updates.stage ?? 'підготовка').toLowerCase()}…
      </p>
    );
  }
  if (!updates.available) return null;

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-900 bg-amber-950/40 px-4 py-2 text-sm text-amber-200">
      <span>
        Доступні оновлення: {describeUpdates(updates)}.
        {updates.rust?.updateAvailable && ' Поки сервер не оновлено, гравці з новою версією гри не зможуть зайти.'}
      </span>
      <Link href="/#updates" className="rounded bg-amber-900/60 px-2.5 py-1 text-amber-100 hover:bg-amber-800/70">
        До оновлень
      </Link>
    </div>
  );
}
