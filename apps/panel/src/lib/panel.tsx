'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ConsoleLine, PanelStatus } from '@rust-panel/shared';

const MAX_LINES = 2000;

interface PanelState {
  /** The event stream is open. */
  connected: boolean;
  status: PanelStatus | null;
  lines: ConsoleLine[];
  clearLines: () => void;
}

const PanelContext = createContext<PanelState | null>(null);

/** Keeps one event stream to the API and shares its status and console lines. */
export function PanelProvider({ children }: { children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<PanelStatus | null>(null);
  const [lines, setLines] = useState<ConsoleLine[]>([]);

  useEffect(() => {
    const source = new EventSource('/api/events');
    let bootId: string | null = null;

    source.addEventListener('hello', (event) => {
      const data = JSON.parse((event as MessageEvent<string>).data) as { bootId: string };
      // The panel restarted: its line numbers started over, so drop what we have.
      if (bootId !== null && bootId !== data.bootId) setLines([]);
      bootId = data.bootId;
      setConnected(true);
    });
    source.addEventListener('status', (event) => {
      setStatus(JSON.parse((event as MessageEvent<string>).data) as PanelStatus);
    });
    source.addEventListener('lines', (event) => {
      const batch = JSON.parse((event as MessageEvent<string>).data) as ConsoleLine[];
      setLines((prev) => {
        const next = prev.concat(batch);
        return next.length > MAX_LINES ? next.slice(-MAX_LINES) : next;
      });
    });
    // EventSource reconnects by itself.
    source.addEventListener('error', () => setConnected(false));

    return () => source.close();
  }, []);

  const clearLines = useCallback(() => setLines([]), []);
  const value = useMemo(() => ({ connected, status, lines, clearLines }), [connected, status, lines, clearLines]);

  return <PanelContext.Provider value={value}>{children}</PanelContext.Provider>;
}

export function usePanel(): PanelState {
  const value = useContext(PanelContext);
  if (!value) throw new Error('usePanel() needs <PanelProvider>');
  return value;
}
