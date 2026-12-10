export interface PageInfo {
  href: string;
  label: string;
}

/** Sidebar order. */
export const PAGES: readonly PageInfo[] = [
  { href: '/', label: 'Огляд' },
  { href: '/console', label: 'Консоль' },
  { href: '/settings', label: 'Налаштування' },
  { href: '/plugins', label: 'Плагіни' },
  { href: '/players', label: 'Гравці' },
  { href: '/transfer', label: 'Експорт / Імпорт' },
];

/** The page for a pathname; the static export adds a trailing slash ("/console/"). */
export function pageForPath(pathname: string | null): PageInfo | undefined {
  const normalized = (pathname ?? '/').replace(/\/+$/, '') || '/';
  return PAGES.find((page) => page.href === normalized);
}
