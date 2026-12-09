import { useEffect, useState } from 'react';
import type { PanelStatus } from '../../shared/api';

export type StatusState =
  | { state: 'loading' }
  | { state: 'ok'; data: PanelStatus }
  | { state: 'error'; message: string };

const REFRESH_MS = 5000;

/** Polls the panel backend for its status. */
export function useStatus(): StatusState {
  const [status, setStatus] = useState<StatusState>({ state: 'loading' });

  useEffect(() => {
    let alive = true;

    const load = async () => {
      try {
        const res = await fetch('/api/status');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as PanelStatus;
        if (alive) setStatus({ state: 'ok', data });
      } catch (err) {
        if (alive) setStatus({ state: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    };

    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  return status;
}
