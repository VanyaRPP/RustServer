'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { PAGES, pageForPath } from '@/lib/pages';
import { usePanel } from '@/lib/panel';
import { Dot, STATE_LABEL } from './ui';
import { UpdatesBanner } from './updates/UpdatesBanner';

/** Sidebar, connection banner and page heading around every page. */
export function Shell({ children }: { children: ReactNode }) {
  const page = pageForPath(usePathname());
  const { connected, status } = usePanel();
  const state = status ? STATE_LABEL[status.server.state] : null;

  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <aside className="border-b border-zinc-800 bg-zinc-900 md:w-60 md:shrink-0 md:border-r md:border-b-0">
        <div className="flex items-center justify-between gap-2 px-4 py-4 md:block">
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm bg-accent-500" aria-hidden="true" />
            <span className="text-sm font-semibold tracking-wide">Rust Panel</span>
          </div>
          {state && (
            <p className="flex items-center gap-2 text-xs text-zinc-400 md:mt-3">
              <Dot tone={state.tone} />
              Сервер: {state.text.toLowerCase()}
            </p>
          )}
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:pb-4">
          {PAGES.map((p) => {
            const active = p.href === page?.href;
            return (
              <Link
                key={p.href}
                href={p.href}
                aria-current={active ? 'page' : undefined}
                className={
                  'rounded-md px-3 py-2 text-sm whitespace-nowrap transition-colors ' +
                  (active
                    ? 'bg-zinc-800 font-medium text-white'
                    : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100')
                }
              >
                {p.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        {!connected && status && (
          <p className="mb-4 rounded-md border border-amber-900 bg-amber-950/40 px-4 py-2 text-sm text-amber-200">
            Немає зв’язку з панеллю. Перепідключаюся…
          </p>
        )}
        <UpdatesBanner />
        {page && <h1 className="mb-6 text-xl font-semibold">{page.label}</h1>}
        {children}
      </main>
    </div>
  );
}
