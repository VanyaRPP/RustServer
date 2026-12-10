'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { PAGES, pageForPath } from '@/lib/pages';
import { usePanel } from '@/lib/panel';
import { LANGS, type Lang } from '@/locales';
import { Dot, STATE_TONE } from './ui';
import { UpdatesBanner } from './updates/UpdatesBanner';

function LanguageSelect() {
  const { lang, setLang, t } = useI18n();
  return (
    <select
      value={lang}
      onChange={(event) => setLang(event.target.value as Lang)}
      aria-label={t('shell.language')}
      className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-300 focus:border-accent-500 focus:outline-none"
    >
      {LANGS.map((l) => (
        <option key={l.code} value={l.code}>
          {l.name}
        </option>
      ))}
    </select>
  );
}

/** Sidebar, connection banner and page heading around every page. */
export function Shell({ children }: { children: ReactNode }) {
  const page = pageForPath(usePathname());
  const { connected, status } = usePanel();
  const { t } = useI18n();
  const state = status?.server.state;
  const title = page ? t(page.label) : null;

  return (
    <div className="flex min-h-full flex-col md:flex-row">
      {/* React moves <title> into <head>; it follows the page and the chosen language. */}
      <title>{title ? `${title} · Rust Panel` : 'Rust Panel'}</title>
      <aside className="flex flex-col border-b border-zinc-800 bg-zinc-900 md:w-60 md:shrink-0 md:border-r md:border-b-0">
        <div className="flex items-center justify-between gap-2 px-4 py-4 md:block">
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm bg-accent-500" aria-hidden="true" />
            <span className="text-sm font-semibold tracking-wide">Rust Panel</span>
          </div>
          {state && (
            <p className="flex items-center gap-2 text-xs text-zinc-400 md:mt-3">
              <Dot tone={STATE_TONE[state]} />
              {t('shell.serverState', { state: t(`state.${state}`).toLowerCase() })}
            </p>
          )}
          <div className="md:hidden">
            <LanguageSelect />
          </div>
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
                {t(p.label)}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto hidden px-4 pb-4 md:block">
          <LanguageSelect />
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        {!connected && status && (
          <p className="mb-4 rounded-md border border-amber-900 bg-amber-950/40 px-4 py-2 text-sm text-amber-200">
            {t('shell.disconnected')}
          </p>
        )}
        <UpdatesBanner />
        {title && <h1 className="mb-6 text-xl font-semibold">{title}</h1>}
        {children}
      </main>
    </div>
  );
}
