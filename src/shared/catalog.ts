import { SITE_ORIGIN } from './constants';
import type { Catalog, CatalogCategory, CatalogTool } from './types';

/** Display heading in llms.txt -> category page slug on the site. */
const HEADING_TO_SLUG: Array<[RegExp, string]> = [
  [/^image/i, 'images'],
  [/^pdf/i, 'pdf'],
  [/^data/i, 'data'],
  [/^developer/i, 'developer'],
  [/^text/i, 'text'],
  [/^design/i, 'design'],
  [/^file/i, 'files'],
  [/^utilit/i, 'utilities'],
  [/^business/i, 'business'],
  [/^social/i, 'social'],
  [/^(privacy|security)/i, 'security'],
  [/^media/i, 'media'],
];

function slugForHeading(heading: string): string {
  for (const [re, slug] of HEADING_TO_SLUG) if (re.test(heading)) return slug;
  return heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/**
 * Parses the site's llms.txt, which lists every tool as
 *   ### <Category heading> (<count>)
 *   - [<Tool name>](https://jellykit.site/tools/<id>/): <description>
 */
export function parseCatalog(text: string): Catalog {
  const categories: CatalogCategory[] = [];
  const tools: CatalogTool[] = [];
  const seen = new Set<string>();
  let current: CatalogCategory | null = null;
  let inTools = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('## ')) {
      inTools = /^##\s+tools\b/i.test(line);
      current = null;
      continue;
    }
    if (!inTools) continue;
    const h = /^###\s+(.+?)(?:\s+\((\d+)\))?$/.exec(line);
    if (h) {
      const heading = h[1]!.trim();
      current = { slug: slugForHeading(heading), name: heading, count: 0 };
      categories.push(current);
      continue;
    }
    const t = /^-\s+\[([^\]]+)\]\(([^)\s]+)\)\s*:?\s*(.*)$/.exec(line);
    if (t && current) {
      let url: URL;
      try {
        url = new URL(t[2]!);
      } catch {
        continue;
      }
      if (url.origin !== SITE_ORIGIN) continue;
      const m = /^\/tools\/([^/]+)\/?$/.exec(url.pathname);
      if (!m) continue;
      const id = m[1]!;
      if (seen.has(id)) continue;
      seen.add(id);
      tools.push({ id, name: t[1]!.trim(), description: t[3]!.trim(), category: current.slug, path: `/tools/${id}/` });
      current.count++;
    }
  }
  return { categories: categories.filter((c) => c.count > 0), tools };
}
