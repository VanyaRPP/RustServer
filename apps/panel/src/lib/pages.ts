import type { UiKey } from '@/locales';

export interface PageInfo {
  href: string;
  /** The page's name, in the sidebar and as its heading. */
  label: UiKey;
}

/** Sidebar order. */
export const PAGES: readonly PageInfo[] = [
  { href: '/', label: 'nav.overview' },
  { href: '/console', label: 'nav.console' },
  { href: '/settings', label: 'nav.settings' },
  { href: '/plugins', label: 'nav.plugins' },
  { href: '/players', label: 'nav.players' },
  { href: '/permissions', label: 'nav.permissions' },
  { href: '/maintenance', label: 'nav.maintenance' },
  { href: '/monitoring', label: 'nav.monitoring' },
  { href: '/transfer', label: 'nav.transfer' },
];

/** The page for a pathname; the static export adds a trailing slash ("/console/"). */
export function pageForPath(pathname: string | null): PageInfo | undefined {
  const normalized = (pathname ?? '/').replace(/\/+$/, '') || '/';
  return PAGES.find((page) => page.href === normalized);
}
