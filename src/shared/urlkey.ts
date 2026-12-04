import { SITE_ORIGIN } from './constants';

/**
 * Cache key for a site URL: the decoded pathname. The query string is ignored because the
 * site is a static export (the router's `?_rsc=` value only busts browser caches).
 * Returns null for URLs that are not on the site or cannot be normalised safely.
 */
export function cacheKeyFor(input: string | URL): string | null {
  let url: URL;
  try {
    url = typeof input === 'string' ? new URL(input) : input;
  } catch {
    return null;
  }
  if (url.origin !== SITE_ORIGIN) return null;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (!path.startsWith('/') || path.includes('\0') || path.includes('\\')) return null;
  const segments = path.split('/');
  if (segments.some((s) => s === '..' || s === '.')) return null;
  return path.replace(/\/{2,}/g, '/');
}

/** Upstream URL for a cache key. Each segment is percent-encoded (the host redirects a raw `$`). */
export function upstreamUrlFor(key: string): string {
  return SITE_ORIGIN + key.split('/').map((s) => encodeURIComponent(s)).join('/');
}

export type KeyClass = 'immutable' | 'static' | 'fresh';

/**
 * How a key is served:
 * - immutable: content-hashed build output, cache-first for ever.
 * - static: unhashed assets that rarely change (pdf.js files, images), cache-first and
 *   refreshed in the background.
 * - fresh: documents and route payloads, network-first so a new deployment shows at once.
 */
export function classifyKey(key: string): KeyClass {
  if (key.startsWith('/_next/static/')) return 'immutable';
  if (key.startsWith('/vendor/') || key.startsWith('/sponsors/')) return 'static';
  if (/\.(png|jpe?g|svg|webp|avif|gif|ico|woff2?|ttf|otf|wasm|mp3|wav|ogg|mp4|webm)$/i.test(key)) return 'static';
  return 'fresh';
}

/** True for keys that are route documents (HTML pages). */
export function isDocumentKey(key: string): boolean {
  return key.endsWith('/');
}

const ROUTE_PAYLOAD = /\/(index\.txt|__next\.[^/]*\.txt)$/;

/** The route a key belongs to ("/tools/merge-pdf/"), or null for shared assets. */
export function routeOfKey(key: string): string | null {
  if (isDocumentKey(key)) return key;
  const m = ROUTE_PAYLOAD.exec(key);
  if (m) return key.slice(0, key.length - m[0].length + 1);
  return null;
}
