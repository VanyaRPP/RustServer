import { useEffect, useState } from 'react';
import { Console } from './pages/Console';
import { Overview } from './pages/Overview';
import { Placeholder } from './pages/Placeholder';
import { usePanel } from './panel';
import { Dot, STATE_LABEL } from './ui';

const PAGES = [
  { id: 'overview', label: 'Огляд', todo: '' },
  { id: 'console', label: 'Консоль', todo: '' },
  { id: 'settings', label: 'Налаштування', todo: 'Назва сервера, карта, seed, кількість гравців.' },
  { id: 'plugins', label: 'Плагіни', todo: 'Пошук у каталозі uMod, встановлення й видалення в один клік.' },
  { id: 'players', label: 'Гравці', todo: 'Хто онлайн, кік, бан, права адміністратора.' },
  { id: 'transfer', label: 'Експорт / Імпорт', todo: 'Архів із налаштуваннями, плагінами та світом для передачі другові.' },
] as const;

type Page = (typeof PAGES)[number];

function pageFromHash(): Page {
  const id = window.location.hash.replace(/^#\/?/, '');
  return PAGES.find((p) => p.id === id) ?? PAGES[0];
}

/** Minimal hash router: the current page is whatever follows "#/". */
function useHashPage(): Page {
  const [page, setPage] = useState<Page>(pageFromHash);

  useEffect(() => {
    const onChange = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  return page;
}

function PageBody({ page }: { page: Page }) {
  switch (page.id) {
    case 'overview':
      return <Overview />;
    case 'console':
      return <Console />;
    default:
      return <Placeholder description={page.todo} />;
  }
}

export function App() {
  const page = useHashPage();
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
            const active = p.id === page.id;
            return (
              <a
                key={p.id}
                href={`#/${p.id}`}
                aria-current={active ? 'page' : undefined}
                className={
                  'rounded-md px-3 py-2 text-sm whitespace-nowrap transition-colors ' +
                  (active
                    ? 'bg-zinc-800 font-medium text-white'
                    : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100')
                }
              >
                {p.label}
              </a>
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
        <h1 className="mb-6 text-xl font-semibold">{page.label}</h1>
        <PageBody page={page} />
      </main>
    </div>
  );
}
