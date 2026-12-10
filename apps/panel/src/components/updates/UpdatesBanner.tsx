'use client';

import Link from 'next/link';
import type { UpdatesStatus } from '@rust-panel/shared';
import { lowerFirst, useI18n, type I18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import { Dot } from '../ui';

export function describeUpdates(u: UpdatesStatus, { t, plural }: I18n): string {
  const parts: string[] = [];
  if (u.rust?.updateAvailable) parts.push('Rust');
  if (u.oxide?.updateAvailable) parts.push(`Oxide ${u.oxide.latest}`);
  if (u.plugins.length === 1) parts.push(t('updates.banner.plugin', { title: u.plugins[0].title }));
  if (u.plugins.length > 1) parts.push(plural('updates.banner.plugins', u.plugins.length));
  return parts.join(', ');
}

/** Shown on every page when there is something to update, or while an update runs. */
export function UpdatesBanner() {
  const i18n = useI18n();
  const { t, msg } = i18n;
  const { updates } = usePanel();
  if (!updates) return null;

  const panel = updates.panel;
  if (panel.stage !== 'idle') {
    return (
      <p className="mb-4 flex items-center gap-2 rounded-md border border-sky-900 bg-sky-950/40 px-4 py-2 text-sm text-sky-200">
        <Dot tone="busy" />
        {panel.stage === 'downloading'
          ? t('updates.banner.panelDownloading', { version: String(panel.latest), percent: Math.round((panel.progress ?? 0) * 100) })
          : t('updates.banner.panelRestarting', { version: String(panel.latest) })}
      </p>
    );
  }
  // With "install by themselves" on, the Windows app is about to do it: nothing to ask.
  const panelNews =
    panel.available && !(panel.auto && panel.canInstall) ? (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-sky-900 bg-sky-950/40 px-4 py-2 text-sm text-sky-200">
        <span>{t('updates.banner.panelAvailable', { version: String(panel.latest) })}</span>
        <Link href="/#updates" className="rounded bg-sky-900/60 px-2.5 py-1 text-sky-100 hover:bg-sky-800/70">
          {t('updates.banner.link')}
        </Link>
      </div>
    ) : null;

  if (updates.applying) {
    return (
      <p className="mb-4 flex items-center gap-2 rounded-md border border-sky-900 bg-sky-950/40 px-4 py-2 text-sm text-sky-200">
        <Dot tone="busy" />
        {t('updates.banner.applying', {
          stage: lowerFirst(updates.stage ? msg(updates.stage) : t('updates.preparing')),
        })}
      </p>
    );
  }
  if (!updates.available) return panelNews;

  return (
    <>
      {panelNews}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-900 bg-amber-950/40 px-4 py-2 text-sm text-amber-200">
        <span>
          {t('updates.banner.available', { list: describeUpdates(updates, i18n) })}
          {updates.rust?.updateAvailable && ` ${t('updates.banner.rustWarning')}`}
        </span>
        <Link href="/#updates" className="rounded bg-amber-900/60 px-2.5 py-1 text-amber-100 hover:bg-amber-800/70">
          {t('updates.banner.link')}
        </Link>
      </div>
    </>
  );
}
