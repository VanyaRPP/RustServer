'use client';

import { useEffect, useState } from 'react';
import type { DesktopBridge } from '@rust-panel/shared';

declare global {
  interface Window {
    /** Set by the Windows app (apps/desktop/src/preload.ts); absent in a plain browser. */
    rustPanelDesktop?: DesktopBridge;
  }
}

/** The Windows app's bridge, or null in a browser. Known only after mount: the pages are pre-rendered. */
export function useDesktop(): DesktopBridge | null {
  const [bridge, setBridge] = useState<DesktopBridge | null>(null);
  useEffect(() => setBridge(window.rustPanelDesktop ?? null), []);
  return bridge;
}
