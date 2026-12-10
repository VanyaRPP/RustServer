import { BadGatewayException } from '@nestjs/common';
import type { CatalogPage, CatalogPlugin } from '@rust-panel/shared';
import { USER_AGENT } from '../config';

// The uMod catalog (umod.org): the JSON behind its search page and plugin pages.

const UMOD = 'https://umod.org';
const CACHE_MS = 5 * 60_000;

/** uMod plugin slug, such as "gather-manager". */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;
/** The only place plugin sources are downloaded from. */
const DOWNLOAD_RE = /^https:\/\/umod\.org\/plugins\/([A-Za-z0-9_]+)\.cs$/;

interface UmodPlugin {
  slug: string;
  name: string;
  title: string;
  description?: string;
  author?: string;
  latest_release_version?: string;
  downloads_shortened?: string;
  url?: string;
  icon_url?: string;
  download_url?: string;
  distribution?: string;
  games_detail?: { slug: string }[];
}

interface UmodSearch {
  data: UmodPlugin[];
  current_page: number;
  last_page: number;
  total: number;
}

async function fetchUmod(url: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
  } catch (err) {
    throw new BadGatewayException(`uMod не відповідає: ${(err as Error).message}`);
  }
  if (!res.ok) throw new BadGatewayException(`uMod відповів помилкою ${res.status}.`);
  return res;
}

const cache = new Map<string, { at: number; page: CatalogPage }>();

/** One page of Rust plugins, most downloaded first. */
export async function searchCatalog(query: string, page: number): Promise<CatalogPage> {
  const params = new URLSearchParams({ query, page: String(page), sort: 'downloads', sortdir: 'desc' });
  params.append('categories[]', 'rust');
  const url = `${UMOD}/plugins/search.json?${params}`;

  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.page;

  const json = (await (await fetchUmod(url)).json()) as UmodSearch;
  const result: CatalogPage = {
    items: json.data.map(
      (p): CatalogPlugin => ({
        slug: p.slug,
        name: p.name,
        title: p.title,
        description: p.description ?? '',
        author: p.author ?? '',
        version: p.latest_release_version ?? '',
        downloads: p.downloads_shortened ?? '',
        url: p.url ?? `${UMOD}/plugins/${p.slug}`,
        iconUrl: p.icon_url ?? null,
      }),
    ),
    page: json.current_page,
    lastPage: json.last_page,
    total: json.total,
  };
  cache.set(url, { at: Date.now(), page: result });
  return result;
}

/** Finds a Rust plugin by its class name ("GatherManager"); null when uMod has none. */
export async function findPluginByName(name: string): Promise<{ slug: string; title: string; version: string } | null> {
  const params = new URLSearchParams({ query: name, page: '1' });
  params.append('categories[]', 'rust');
  const json = (await (await fetchUmod(`${UMOD}/plugins/search.json?${params}`)).json()) as UmodSearch;
  const hit = json.data.find((p) => p.name === name);
  return hit ? { slug: hit.slug, title: hit.title, version: hit.latest_release_version ?? '' } : null;
}

export interface PluginDownload {
  /** Class and file name, such as "GatherManager". */
  name: string;
  title: string;
  version: string;
  source: string;
}

/**
 * Downloads a Rust plugin's source from uMod. Refuses anything that is not a
 * Rust plugin served as a .cs file from umod.org.
 */
export async function downloadPlugin(slug: string): Promise<PluginDownload> {
  const info = (await (await fetchUmod(`${UMOD}/plugins/${slug}.json`)).json()) as UmodPlugin;
  if (!info.games_detail?.some((g) => g.slug === 'rust')) {
    throw new BadGatewayException('Цей плагін не для Rust.');
  }
  const match = DOWNLOAD_RE.exec(info.download_url ?? '');
  if (!match || (info.distribution && info.distribution !== 'download')) {
    throw new BadGatewayException('Цей плагін не можна встановити автоматично — завантаж його з uMod вручну.');
  }

  const source = await (await fetchUmod(info.download_url!)).text();
  return { name: match[1], title: info.title, version: info.latest_release_version ?? '', source };
}
