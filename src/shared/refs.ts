import { SITE_ORIGIN } from './constants';

/**
 * Finds same-origin files referenced by a text file of the site, so the offline library can
 * download the whole closure. Works on HTML, JavaScript chunks, CSS and RSC payloads.
 */

const ASSET_EXT =
  'js|mjs|css|wasm|json|png|jpe?g|svg|webp|avif|gif|ico|woff2?|ttf|otf|bin|data|onnx|traineddata|gz|txt|mp3|wav|ogg|mp4|webm|webmanifest|xml|pdf|icc|bcmap|pfb';

const RE_NEXT_ABS = /\/_next\/static\/[A-Za-z0-9_\-.~/%@+]+/g;
const RE_NEXT_REL = /(?<![A-Za-z0-9_/])static\/(?:chunks|media|css|wasm)\/[A-Za-z0-9_\-.~/%@+]+/g;
const RE_ROOT_ASSET = new RegExp(
  '["\'`(]((?:/[A-Za-z0-9_\\-.~%@+]+)+\\.(?:' + ASSET_EXT + '))(?=["\'`)?#])',
  'g',
);
const RE_ABS_SELF = new RegExp(SITE_ORIGIN.replace(/[.]/g, '\\.') + '(/[^\\s"\'`<>\\\\)]*)', 'g');
const RE_CSS_URL = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;

/** Source files referenced by build tooling but never served (they answer 404 on the site). */
const NEVER_SERVED = /\.(ts|tsx)$/;

function clean(path: string): string | null {
  let p = path.split('#')[0]!.split('?')[0]!;
  p = p.replace(/[.,;:]+$/, '');
  if (!p.startsWith('/') || p.startsWith('//')) return null;
  if (NEVER_SERVED.test(p)) return null;
  try {
    p = decodeURIComponent(p);
  } catch {
    return null;
  }
  if (p.split('/').some((s) => s === '..' || s === '.')) return null;
  return p;
}

/**
 * @param text file contents
 * @param selfKey cache key of the file (used to resolve relative `url(...)` in CSS)
 * @param contentType response content type
 */
export function extractRefs(text: string, selfKey: string, contentType: string): string[] {
  const out = new Set<string>();
  const add = (p: string | null) => {
    if (p && p !== selfKey) out.add(p);
  };
  for (const m of text.matchAll(RE_NEXT_ABS)) add(clean(m[0]));
  for (const m of text.matchAll(RE_NEXT_REL)) add(clean('/_next/' + m[0]));
  for (const m of text.matchAll(RE_ROOT_ASSET)) add(clean(m[1]!));
  for (const m of text.matchAll(RE_ABS_SELF)) {
    const p = clean(m[1]!);
    // Only follow absolute self links that point at files, not at other pages.
    if (p && /\.[a-z0-9]{2,12}$/i.test(p)) add(p);
  }
  if (/css/i.test(contentType) || selfKey.endsWith('.css')) {
    const base = new URL(selfKey, SITE_ORIGIN);
    for (const m of text.matchAll(RE_CSS_URL)) {
      const raw = m[2]!.trim();
      if (/^(data:|blob:|#|about:)/i.test(raw)) continue;
      try {
        const u = new URL(raw, base);
        if (u.origin === SITE_ORIGIN) add(clean(u.pathname));
      } catch {
        /* not a URL */
      }
    }
  }
  return [...out];
}

/**
 * Pages of the site that a document links to (`<a href="/career/">`), as route keys with a
 * trailing slash. The sitemap is the main list of pages; this finds the ones it leaves out.
 */
export function extractPageLinks(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*?\shref\s*=\s*["']([^"'#?\s]+)/gi)) {
    let p = m[1]!;
    if (p.startsWith(SITE_ORIGIN + '/')) p = p.slice(SITE_ORIGIN.length);
    if (!p.startsWith('/') || p.startsWith('//') || p.startsWith('/_next/')) continue;
    // A file (it has an extension) is found by extractRefs; odd characters are not a route.
    if (/\.[a-z0-9]{1,12}$/i.test(p) || p.length > 200 || /[^\w\-./~%]/.test(p)) continue;
    out.add(p.endsWith('/') ? p : p + '/');
  }
  return [...out];
}

/**
 * Route payload files that sit next to every route document in the export.
 * The per-segment files are derived from the route's `__next._tree.txt`.
 */
export const ROUTE_PAYLOAD_FILES = ['index.txt', '__next._tree.txt', '__next._full.txt'] as const;

interface TreeNode {
  name: string;
  param: { type: string; key: string } | null;
  slots: { children?: TreeNode } | null;
}

/** Parses a `__next._tree.txt` payload. Returns the build id and the per-segment file names. */
export function parseRouteTree(text: string): { buildId: string | null; segmentFiles: string[] } {
  const line = text.split('\n').find((l) => l.startsWith('0:'));
  if (!line) return { buildId: null, segmentFiles: [] };
  let parsed: { tree?: TreeNode; buildId?: string };
  try {
    parsed = JSON.parse(line.slice(2));
  } catch {
    return { buildId: null, segmentFiles: [] };
  }
  const files: string[] = [];
  const parts: string[] = [];
  let node: TreeNode | undefined = parsed.tree;
  let guard = 0;
  while (node && guard++ < 32) {
    if (node.name !== '') {
      const seg = node.param && node.name !== '__PAGE__' ? `$${node.param.type}$${node.name}` : node.name;
      parts.push(seg);
      files.push(`__next.${parts.join('.')}.txt`);
    }
    node = node.slots?.children;
  }
  return { buildId: typeof parsed.buildId === 'string' ? parsed.buildId : null, segmentFiles: files };
}

const RE_DOCUMENT_BUILD = /\\"b\\":\\"([A-Za-z0-9_-]{6,64})\\"/g;

/**
 * The build id a route document belongs to. The page's inline data carries it as `"b":"<id>"`
 * (with escaped quotes). Returns null when the page has none or the matches disagree.
 */
export function documentBuildId(html: string): string | null {
  let found: string | null = null;
  for (const m of html.matchAll(RE_DOCUMENT_BUILD)) {
    if (found !== null && found !== m[1]) return null;
    found = m[1]!;
  }
  return found;
}

/** Extracts the route list from sitemap.xml. */
export function parseSitemap(xml: string): string[] {
  const routes = new Set<string>();
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    try {
      const u = new URL(m[1]!);
      if (u.origin === SITE_ORIGIN) routes.add(u.pathname.endsWith('/') ? u.pathname : u.pathname + '/');
    } catch {
      /* skip */
    }
  }
  return [...routes];
}
