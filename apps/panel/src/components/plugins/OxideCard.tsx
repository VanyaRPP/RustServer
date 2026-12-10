'use client';

import { useState } from 'react';
import type { OxideStatus, PanelStatus } from '@rust-panel/shared';
import { errorMessage, post } from '@/lib/api';
import { Button, Card, Dot } from '../ui';

export function OxideCard({ oxide, status }: { oxide: OxideStatus | null; status: PanelStatus | null }) {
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
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const blocker =
    state === 'not_installed'
      ? 'Спершу встанови сервер на сторінці «Огляд».'
      : state !== 'stopped' && !installing
        ? 'Зупини сервер, щоб встановити Oxide: він замінює файли, які сервер тримає відкритими.'
        : null;

  return (
    <Card title="Oxide (uMod)">
      {installing ? (
        <p className="flex items-center gap-2 text-lg font-medium">
          <Dot tone="busy" />
          Встановлення Oxide: {task.stage.toLowerCase()}…
        </p>
      ) : oxide?.installed ? (
        <p className="flex items-center gap-2 text-lg font-medium">
          <Dot tone="ok" />
          Встановлено{oxide.version ? ` · v${oxide.version}` : ''}
        </p>
      ) : (
        <p className="flex items-center gap-2 text-lg font-medium">
          <Dot tone="off" />
          Не встановлено
        </p>
      )}

      <p className="mt-1 text-sm text-zinc-400">
        Oxide — фреймворк, через який працюють плагіни з uMod. Оновлення Rust затирає його файли, тому після
        оновлення панель ставить Oxide знову сама. Сервер з Oxide показується в списку серверів як Modded.
      </p>

      {!installing && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant={oxide?.installed ? 'secondary' : 'primary'} disabled={busy || blocker !== null} onClick={install}>
            {oxide?.installed ? 'Перевстановити' : 'Встановити Oxide'}
          </Button>
          {blocker && <span className="text-sm text-zinc-400">{blocker}</span>}
        </div>
      )}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </Card>
  );
}
