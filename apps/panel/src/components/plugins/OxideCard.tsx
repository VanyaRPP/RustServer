'use client';

import { useState } from 'react';
import type { OxideStatus, PanelStatus } from '@rust-panel/shared';
import { post } from '@/lib/api';
import { lowerFirst, useI18n } from '@/lib/i18n';
import { Button, Card, Dot } from '../ui';

export function OxideCard({ oxide, status }: { oxide: OxideStatus | null; status: PanelStatus | null }) {
  const { t, msg, error: errorText } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = status?.server.state;
  const task = status?.task;
  const installing = task?.kind === 'oxide';

  const install = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/api/plugins/oxide/install');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const blocker =
    state === 'not_installed'
      ? t('plugins.oxide.needServer')
      : state !== 'stopped' && !installing
        ? t('plugins.oxide.needStopped')
        : null;

  return (
    <Card title="Oxide (uMod)">
      {installing ? (
        <p className="flex items-center gap-2 text-lg font-medium">
          <Dot tone="busy" />
          {t('plugins.oxide.installing', { stage: lowerFirst(msg(task.stage)) })}
        </p>
      ) : oxide?.installed ? (
        <p className="flex items-center gap-2 text-lg font-medium">
          <Dot tone="ok" />
          {t('plugins.oxide.installed')}{oxide.version ? ` · v${oxide.version}` : ''}
        </p>
      ) : (
        <p className="flex items-center gap-2 text-lg font-medium">
          <Dot tone="off" />
          {t('plugins.oxide.notInstalled')}
        </p>
      )}

      <p className="mt-1 text-sm text-zinc-400">{t('plugins.oxide.about')}</p>

      {!installing && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant={oxide?.installed ? 'secondary' : 'primary'} disabled={busy || blocker !== null} onClick={install}>
            {oxide?.installed ? t('plugins.oxide.reinstall') : t('plugins.oxide.install')}
          </Button>
          {blocker && <span className="text-sm text-zinc-400">{blocker}</span>}
        </div>
      )}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </Card>
  );
}
