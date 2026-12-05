import { SITE_HOST } from '../../shared/constants';
import { languageOfPath } from '../../shared/site-pages';
import { cacheKeyFor, classifyKey } from '../../shared/urlkey';
import { replayHeaders, type SiteFetcher } from './fetcher';
import type { CacheStore, Entry, Shelf } from './store';
import { offlinePageHtml } from './offline-page';

export interface NetworkState {
  /** The operating system reports a network connection. */
  isOnline(): boolean;
  /** The user switched the app to "Work offline". */
  workOffline(): boolean;
}

export interface HandlerOptions {
  store: CacheStore;
  fetcher: SiteFetcher;
  network: NetworkState;
  /** Forwards a request to the network untouched (other hosts, non-GET methods). */
  passThrough: (request: Request) => Promise<Response>;
  now?: () => number;
  /** Timeouts in milliseconds; overridable in tests. */
  timeouts?: Partial<Timeouts>;
  /**
   * Changes a stored file on its way to the window (the desktop wording). Gets the address,
   * the stored type and hash, and the stored bytes; the store itself is never changed.
   */
  adapt?: (key: string, entry: Entry, body: Buffer) => Buffer;
}

interface Timeouts {
  /** Waiting for a fresh page while a stored copy exists. */
  freshWithCache: number;
  /** Waiting for a file that is not stored yet. */
  uncached: number;
  /** After a network failure, stored copies are served directly for this long. */
  failureWindow: number;
}

const DEFAULT_TIMEOUTS: Timeouts = { freshWithCache: 4000, uncached: 30000, failureWindow: 8000 };

export type CacheTag = 'hit' | 'network' | 'revalidated' | 'stale' | 'offline';

function headersFor(entry: Entry, key: string, tag: CacheTag): Headers {
  const h = new Headers();
  h.set('content-type', entry.t);
  // Only a real build file is immutable; a 404 for a hashed name must be asked for again.
  h.set('cache-control', classifyKey(key) === 'immutable' && entry.s === 200 ? 'public, max-age=31536000, immutable' : 'no-cache');
  h.set('x-shell-cache', tag);
  if (entry.e) h.set('etag', entry.e);
  if (entry.hd) for (const [k, v] of Object.entries(entry.hd)) h.set(k, v);
  return h;
}

/**
 * True for a stored redirect that may be replayed: one to a path of the site. Entries written
 * before redirects off the site were refused may still name another origin; those are treated
 * as not stored.
 */
function isSafeRedirect(entry: Entry): boolean {
  return entry.s >= 300 && entry.s < 400 && !!entry.loc && entry.loc.startsWith('/') && !entry.loc.startsWith('//');
}

const isRedirect = (entry: Entry) => entry.s >= 300 && entry.s < 400;

type Adapt = NonNullable<HandlerOptions['adapt']>;

/** A response for a stored entry and its body. */
function fromEntry(entry: Entry, stored: Buffer, key: string, tag: CacheTag, adapt?: Adapt): Response | null {
  if (isRedirect(entry)) {
    if (!isSafeRedirect(entry)) return null;
    return new Response(null, { status: entry.s, headers: { location: entry.loc!, 'x-shell-cache': tag } });
  }
  // A file the site delivered as itself is adapted, and so is the site's "not found" page where
  // it answers for a page. Under the name of a script or a data file that page is handed on as
  // it is: nothing reads it as a page there.
  let body = stored;
  if (adapt && (entry.s === 200 || (entry.s === 404 && key.endsWith('/')))) {
    try {
      body = adapt(key, entry, stored);
    } catch {
      // A file that cannot be adapted is delivered as the site sent it.
      body = stored;
    }
  }
  const headers = headersFor(entry, key, tag);
  // The validator names the site's bytes, not the adapted ones.
  if (body !== stored) headers.delete('etag');
  headers.set('content-length', String(body.length));
  return new Response(new Uint8Array(body), { status: entry.s, headers });
}

function wantsDocument(request: Request): boolean {
  return (request.headers.get('accept') || '').toLowerCase().startsWith('text/html');
}

/**
 * Builds the handler for every https request of the site session.
 *
 * Requests to other hosts and non-GET requests go straight to the network. Site files are
 * answered from the store or the network depending on their class:
 *   immutable  stored copy first; fetched once when missing.
 *   static     stored copy first, refreshed in the background once per run.
 *   fresh      network first; the stored copy is the fallback when the network fails.
 */
export function createSiteHandler(opts: HandlerOptions): (request: Request) => Promise<Response> {
  const { store, fetcher, network, passThrough, adapt } = opts;
  const now = opts.now ?? Date.now;
  const timeouts = { ...DEFAULT_TIMEOUTS, ...opts.timeouts };
  let lastFailureAt = -Infinity;
  const revalidated = new Set<string>();

  const likelyOffline = () => !network.isOnline() || now() - lastFailureAt < timeouts.failureWindow;

  /**
   * Answers from the store. Without a connection that is always the saved copy ("live"),
   * which is one complete build; the staging area is only read right after the server has
   * confirmed that the staged version is the current one.
   */
  async function serveStored(key: string, tag: CacheTag, shelf: Shelf = 'live'): Promise<Response | null> {
    const hit = await store.read(key, shelf);
    if (!hit) return null;
    return fromEntry(hit.entry, hit.body, key, tag, adapt);
  }

  function unavailable(request: Request, key: string): Response {
    if (wantsDocument(request)) {
      const code = languageOfPath(key);
      const saved = store.meta.complete && store.meta.languages.includes(code);
      return new Response(offlinePageHtml(key, network.workOffline(), process.platform, { code, saved }), {
        status: 503,
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-shell-cache': 'offline' },
      });
    }
    return new Response(null, { status: 504, statusText: 'Offline', headers: { 'x-shell-cache': 'offline' } });
  }

  async function fromNetwork(request: Request, key: string, timeoutMs: number, conditional: boolean): Promise<Response | null> {
    try {
      const outcome = await fetcher.fetchKey(key, { timeoutMs, conditional, fromWindow: true });
      lastFailureAt = -Infinity;
      switch (outcome.kind) {
        case 'stored':
          return fromEntry(outcome.entry, outcome.body, key, 'network', adapt);
        case 'not-modified':
          return fromEntry(outcome.entry, outcome.body, key, 'revalidated', adapt);
        case 'redirect':
          return fromEntry(outcome.entry, Buffer.alloc(0), key, 'network');
        case 'upstream-error': {
          // Server trouble: prefer a stored copy; otherwise show what the server said, with
          // the same security headers a stored answer gets. A redirect off the site (3xx) is
          // not followed; it shows as a bad gateway.
          const stored = await serveStored(key, 'stale');
          if (stored) return stored;
          const h = new Headers(replayHeaders(outcome.headers));
          if (outcome.headers['content-type']) h.set('content-type', outcome.headers['content-type']);
          h.set('x-shell-cache', 'network');
          const status = outcome.status >= 300 && outcome.status < 400 ? 502 : outcome.status;
          return new Response(new Uint8Array(outcome.body), { status, headers: h });
        }
      }
    } catch {
      lastFailureAt = now();
      return null;
    }
    return null;
  }

  return async function handle(request: Request): Promise<Response> {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return passThrough(request);
    }
    if (url.host !== SITE_HOST || (request.method !== 'GET' && request.method !== 'HEAD')) return passThrough(request);
    const key = cacheKeyFor(url);
    if (!key) return passThrough(request);

    const cls = classifyKey(key);
    const cached = store.get(key);
    const forcedOffline = network.workOffline();

    if (request.method === 'HEAD') {
      // The site's router sends HEAD <route> before it prefetches a page and gives up on
      // anything that is not a 2xx, so stored pages must answer HEAD too. The body must be on
      // disk as well, or the GET that follows would fail.
      const askAgain = cls === 'immutable' && !!cached && cached.s !== 200 && !forcedOffline && !likelyOffline();
      if (cached && !askAgain && (isRedirect(cached) ? isSafeRedirect(cached) : await store.hasBody(key))) {
        if (isRedirect(cached)) {
          return new Response(null, { status: cached.s, headers: { location: cached.loc!, 'x-shell-cache': 'hit' } });
        }
        // The validator in these headers names the site's bytes; the GET of a reworded file sends none.
        return new Response(null, { status: cached.s, headers: headersFor(cached, key, 'hit') });
      }
      if (forcedOffline || likelyOffline()) return new Response(null, { status: 504, headers: { 'x-shell-cache': 'offline' } });
      try {
        return await passThrough(request);
      } catch {
        lastFailureAt = now();
        return new Response(null, { status: 504, headers: { 'x-shell-cache': 'offline' } });
      }
    }

    // While the site runs a newer build than the saved copy and there is a connection, the
    // unhashed assets (pdf.js files, images) must match the pages the network delivers, so
    // they are asked for like pages: network first, the saved copy as the fallback.
    const staticFromNetwork = cls === 'static' && store.updatePending && !forcedOffline && !likelyOffline();

    // A build file is served from the store first only when it was saved with a 200: a saved
    // 404 or other answer for a hashed name is asked for again while there is a connection.
    if (cached && ((cls === 'immutable' && cached.s === 200) || (cls === 'static' && !staticFromNetwork))) {
      const stored = await serveStored(key, 'hit');
      if (stored) {
        if (cls === 'static' && !forcedOffline && !likelyOffline() && !revalidated.has(key)) {
          revalidated.add(key);
          void fetcher.fetchKey(key, { timeoutMs: timeouts.uncached, conditional: true, fromWindow: true }).catch(() => {});
        }
        return stored;
      }
    }

    if (forcedOffline) {
      return (await serveStored(key, 'offline')) ?? unavailable(request, key);
    }

    if (cached && likelyOffline()) {
      const stored = await serveStored(key, 'stale');
      if (stored) return stored;
    }

    const stillCached = store.has(key);
    const fresh = await fromNetwork(request, key, stillCached ? timeouts.freshWithCache : timeouts.uncached, stillCached);
    if (fresh) return fresh;

    return (await serveStored(key, 'stale')) ?? unavailable(request, key);
  };
}
