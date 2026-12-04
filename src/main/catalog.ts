import { parseCatalog } from '../shared/catalog';
import { CATEGORY_SLUGS } from '../shared/constants';
import { rewordText } from '../shared/desktop-wording';
import type { Catalog, ToolRow } from '../shared/types';
import type { SiteFetcher } from './cache/fetcher';
import type { CacheStore } from './cache/store';

const CATALOG_KEY = '/llms.txt';

/** Reads the tool catalog from the site's llms.txt (stored copy first, then the network). */
export class CatalogService {
  private cached: Catalog | null = null;
  private cachedHash: string | null = null;

  constructor(
    private readonly store: CacheStore,
    private readonly fetcher: SiteFetcher,
    private readonly canUseNetwork: () => boolean,
  ) {}

  async get(): Promise<Catalog> {
    let hit = await this.store.read(CATALOG_KEY);
    if ((!hit || hit.entry.s !== 200) && this.canUseNetwork()) {
      try {
        await this.fetcher.fetchKey(CATALOG_KEY, { timeoutMs: 15000, conditional: false });
        hit = await this.store.read(CATALOG_KEY);
      } catch {
        /* offline: fall through to the fallback */
      }
    }
    if (hit && hit.entry.s === 200) {
      if (this.cached && this.cachedHash === hit.entry.h) return this.cached;
      // The descriptions are shown in the app's search, in the same words as on the pages:
      // those of the system the app runs on, which stays the same for as long as this is kept.
      const parsed = parseCatalog(rewordText(hit.body.toString('utf8'), undefined, process.platform));
      if (parsed.tools.length > 0) {
        this.cached = parsed;
        this.cachedHash = hit.entry.h;
        return parsed;
      }
    }
    return this.cached ?? { categories: CATEGORY_SLUGS.map(([slug, name]) => ({ slug, name, count: 0 })), tools: [] };
  }

  async toolRows(): Promise<ToolRow[]> {
    const catalog = await this.get();
    const names = new Map(catalog.categories.map((c) => [c.slug, c.name]));
    return catalog.tools.map((t) => ({
      ...t,
      categoryName: names.get(t.category) ?? t.category,
      offline: this.store.get(t.path)?.s === 200,
    }));
  }
}
