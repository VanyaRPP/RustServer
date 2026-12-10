'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ConsoleLine, PanelStatus, UpdatesStatus } from '@rust-panel/shared';
import { get } from './api';

const MAX_LINES = 2000;
const UPDATES_IDLE_MS = 60_000;
const UPDATES_BUSY_MS = 2_000;

interface PanelState {
  /** The event stream is open. */
  connected: boolean;
  status: PanelStatus | null;
  lines: ConsoleLine[];
  clearLines: () => void;
  updates: UpdatesStatus | null;
  setUpdates: (updates: UpdatesStatus) => void;
  refreshUpdates: () => Promise<void>;
}

const PanelContext = createContext<PanelState | null>(null);

/** Keeps one event stream to the API and shares its status and console lines, plus update info. */
export function PanelProvider({ children }: { children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<PanelStatus | null>(null);
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [updates, setUpdates] = useState<UpdatesStatus | null>(null);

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

  const refreshUpdates = useCallback(async () => {
    try {
      setUpdates(await get<UpdatesStatus>('/api/updates'));
    } catch {
      // Shown as "not checked yet"; the next poll tries again.
    }
  }, []);

  // Often while a check or an update runs, rarely otherwise.
  const updatesBusy = Boolean(updates?.applying || updates?.checking || (updates && updates.panel.stage !== 'idle'));
  useEffect(() => {
    void refreshUpdates();
    const timer = setInterval(refreshUpdates, updatesBusy ? UPDATES_BUSY_MS : UPDATES_IDLE_MS);
    return () => clearInterval(timer);
  }, [updatesBusy, refreshUpdates]);

  const clearLines = useCallback(() => setLines([]), []);
  const value = useMemo(
    () => ({ connected, status, lines, clearLines, updates, setUpdates, refreshUpdates }),
    [connected, status, lines, clearLines, updates, refreshUpdates],
  );

  return <PanelContext.Provider value={value}>{children}</PanelContext.Provider>;
}

export function usePanel(): PanelState {
  const value = useContext(PanelContext);
  if (!value) throw new Error('usePanel() needs <PanelProvider>');
  return value;
}
