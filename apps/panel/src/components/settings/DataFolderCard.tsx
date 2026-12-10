'use client';

import { useEffect, useRef, useState } from 'react';
import type { DataFolderInfo, DataFolderProgress, DesktopDataFolder } from '@rust-panel/shared';
import { useDesktop } from '@/lib/desktop';
import { useI18n, type I18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import { Button, Card } from '../ui';

function size(bytes: number, t: I18n['t']): string {
  const gb = bytes / 1024 ** 3;
  return gb >= 1
    ? t('settings.dataFolder.gb', { size: gb.toFixed(gb >= 10 ? 0 : 1) })
    : t('settings.dataFolder.mb', { size: Math.max(1, Math.round(bytes / 1024 ** 2)) });
}

/** Where the server and the panel's data are; in the Windows app, a button to move them elsewhere. */
export function DataFolderCard({ info }: { info: DataFolderInfo }) {
  const { t, lang } = useI18n();
  const { status } = usePanel();
  const desktop = useDesktop();
  const [folder, setFolder] = useState<DesktopDataFolder | null>(null);
  const [progress, setProgress] = useState<DataFolderProgress | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!desktop) return;
    void desktop.dataFolder().then(setFolder, () => setFolder(null));
    return desktop.onDataFolderProgress(setProgress);
  }, [desktop]);

  // The tray's "Change the data folder…" opens this page at #data-folder.
  useEffect(() => {
    if (window.location.hash === '#data-folder') cardRef.current?.scrollIntoView({ block: 'center' });
  }, []);

  const state = status?.server.state;
  const serverActive = Boolean(status?.task) || (state !== undefined && state !== 'stopped' && state !== 'not_installed');

  const change = async () => {
    if (!desktop) return;
    setBusy(true);
    setError(null);
    try {
      const result = await desktop.changeDataFolder(lang);
      if (result.status === 'restarting') setRestarting(true);
      if (result.status === 'error') {
        const detail = result.detail ? ` (${result.detail})` : '';
        setError(t(`settings.dataFolder.error.${result.error}`) + detail);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div id="data-folder" ref={cardRef} className="scroll-mt-6">
      <Card title={t('settings.dataFolder.title')}>
        <p className="font-mono text-sm break-all text-zinc-100">{info.path}</p>
        {info.freeBytes !== null && (
          <p className="mt-0.5 text-xs text-zinc-500">{t('settings.dataFolder.free', { size: size(info.freeBytes, t) })}</p>
        )}
        <p className="mt-2 text-sm text-zinc-400">{t('settings.dataFolder.contents')}</p>

        {desktop ? (
          folder?.changeable ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Button disabled={busy || restarting || serverActive} onClick={() => void change()}>
                {t('settings.dataFolder.change')}
              </Button>
              {serverActive && !busy && <span className="text-sm text-zinc-400">{t('settings.dataFolder.stopFirst')}</span>}
            </div>
          ) : (
            folder?.reason && <p className="mt-3 text-sm text-zinc-400">{t(`settings.dataFolder.fixed.${folder.reason}`)}</p>
          )
        ) : (
          <p className="mt-3 text-sm text-zinc-400">{t('settings.dataFolder.webHint')}</p>
        )}

        {progress && progress.total > 0 && (
          <div className="mt-3">
            <p className="text-sm text-zinc-300">
              {t('settings.dataFolder.moving', { done: size(progress.done, t), total: size(progress.total, t) })}
            </p>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-sky-500 transition-[width] duration-300"
                style={{ width: `${Math.min(100, (progress.done / progress.total) * 100)}%` }}
              />
            </div>
          </div>
        )}
        {restarting && <p className="mt-3 text-sm text-zinc-300">{t('settings.dataFolder.restarting')}</p>}
        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      </Card>
    </div>
  );
}
