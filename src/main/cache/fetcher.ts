import { SITE_ORIGIN } from '../../shared/constants';
import { documentBuildId, parseRouteTree } from '../../shared/refs';
import { classifyKey, isDocumentKey, upstreamUrlFor } from '../../shared/urlkey';
import type { CacheStore, Entry, PutInput } from './store';

export interface UpstreamResult {
  status: number;
  /** Lower-cased header names. */
  headers: Record<string, string>;
  body: Buffer;
  /** Absolute URL the server redirected to, when it answered with a redirect. */
  redirectTo: string | null;
}

export interface UpstreamOptions {
  headers?: Record<string, string>;
  timeoutMs: number;
}

/** Performs one GET against the real site without following redirects. */
export type UpstreamFetch = (url: string, opts: UpstreamOptions) => Promise<UpstreamResult>;

/**
 * `staged` says where the entry lives: false for the saved copy, true for the staging area
 * (a newer build's version that waits until that build is downloaded completely).
 */
export type FetchOutcome =
  /** A 200 or 404 answer that is now in the store. */
  | { kind: 'stored'; entry: Entry; body: Buffer; staged: boolean }
  /** The server confirmed that the newest version in the store is current; `body` is that version's body. */
  | { kind: 'not-modified'; entry: Entry; body: Buffer; staged: boolean }
  /** A redirect to another path of the site (`entry.loc`), now in the store. */
  | { kind: 'redirect'; entry: Entry; staged: boolean }
  /**
   * Any other status (5xx, 403 ...), or a redirect to another origin (status 3xx), which is
   * neither stored nor followed. Nothing was stored.
   */
  | { kind: 'upstream-error'; status: number; headers: Record<string, string>; body: Buffer };

/** Response headers that are stored and replayed besides content-type and etag. */
const REPLAY_HEADERS = [
  'content-security-policy',
  'cross-origin-opener-policy',
  'cross-origin-embedder-policy',
  'cross-origin-resource-policy',
  'permissions-policy',
  'referrer-policy',
  'x-content-type-options',
  'x-frame-options',
  'link',
];

/** The subset of response headers (lower-cased names) that the shell replays to the site. */
export function replayHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of REPLAY_HEADERS) if (headers[h]) out[h] = headers[h]!;
  return out;
}

export interface FetchKeyOptions {
  timeoutMs: number;
  /** Send If-None-Match when a stored copy with an ETag exists. */
  conditional: boolean;
  /** The request comes from the site window (not the library download); see onWindowStore. */
  fromWindow?: boolean;
}

export interface FetcherHooks {
  /** The site answered from a build the store had not seen as the live one. */
  onBuildChange?: (buildId: string) => void;
  /** A request of the site window stored or staged a file. */
  onWindowStore?: (key: string) => void;
}

function timeoutAfter<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * Fetches site files by cache key and records them in the store. Concurrent requests for the
 * same key share one network request, so the window and the offline downloader never
 * download a file twice at the same moment.
 */
export class SiteFetcher {
  private inflight = new Map<string, Promise<FetchOutcome>>();
  private buildObservers = new Set<(buildId: string) => void>();

  constructor(
    private readonly store: CacheStore,
    private readonly upstream: UpstreamFetch,
    private readonly hooks: FetcherHooks = {},
  ) {}

  /**
   * A request that joins one already in flight waits no longer than its own timeout: the
   * window must not wait 30 s behind the library's request. The shared request goes on and
   * is still stored.
   */
  fetchKey(key: string, opts: FetchKeyOptions): Promise<FetchOutcome> {
    const existing = this.inflight.get(key);
    if (existing) return timeoutAfter(existing, opts.timeoutMs);
    const p = this.doFetch(key, opts)
      .then((outcome) => {
        if (opts.fromWindow && (outcome.kind === 'stored' || outcome.kind === 'redirect')) {
          try {
            this.hooks.onWindowStore?.(key);
          } catch {
            /* a status update must not fail the request */
          }
        }
        return outcome;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  /**
   * Calls `fn` with the build id of every answer that names one (route documents and
   * __next._tree.txt files), whoever asked for it. Returns the function that stops it.
   */
  observeBuilds(fn: (buildId: string) => void): () => void {
    this.buildObservers.add(fn);
    return () => this.buildObservers.delete(fn);
  }

  /**
   * Asks the site which build it runs now, through a fresh answer for the root
   * __next._tree.txt, and treats that answer as authoritative: when it is the build of the
   * complete saved copy (the site was rolled back, or the servers stopped handing out a newer
   * build), "update pending" ends without a download. Returns the build id, or null when the
   * answer names none. Network failures are thrown.
   */
  async checkLiveBuild(timeoutMs: number): Promise<string | null> {
    const outcome = await this.fetchKey('/__next._tree.txt', { timeoutMs, conditional: false });
    let body: Buffer | null = null;
    if (outcome.kind === 'stored' && outcome.entry.s === 200) body = outcome.body;
    else if (outcome.kind === 'not-modified' && outcome.entry.s === 200) body = outcome.body;
    if (!body) return null;
    const buildId = parseRouteTree(body.toString('utf8')).buildId;
    const meta = this.store.meta;
    if (buildId && meta.complete && buildId === meta.buildId && meta.liveBuildId !== buildId) {
      this.store.setMeta({ liveBuildId: buildId, liveSince: null });
    }
    return buildId;
  }

  /**
   * Content-hashed build files can never clash with the saved copy. Everything else is
   * stored through the guard, so a newer build's version does not replace a saved one.
   */
  private async save(key: string, input: PutInput, body: Buffer, fromWindow: boolean): Promise<{ entry: Entry; staged: boolean }> {
    if (classifyKey(key) === 'immutable') return { entry: await this.store.put(key, input, body), staged: false };
    return this.store.putGuarded(key, input, body, { keepSaved200: fromWindow });
  }

  /**
   * Records the build an answer came from. A build other than the saved one puts the store
   * into "update pending". An answer from the saved build does not end that state: right
   * after a deployment the site's servers hand out both builds for a while, and only a
   * finished download (or checkLiveBuild) may declare the update over.
   */
  private noteBuild(buildId: string | null): void {
    if (!buildId) return;
    for (const fn of this.buildObservers) {
      try {
        fn(buildId);
      } catch {
        /* an observer must not fail the request */
      }
    }
    const meta = this.store.meta;
    if (buildId === meta.liveBuildId) return;
    if (meta.complete && buildId === meta.buildId) return;
    this.store.noteLiveBuild(buildId);
    this.hooks.onBuildChange?.(buildId);
  }

  /**
   * Stores an answer for a key that did not come from the site: one from the English pack the
   * app downloaded from GitHub. It is saved the way a fresh answer from the site would be
   * (staged while an update is pending), but it says nothing about the build the site runs
   * now, so the live build is left alone.
   */
  async storeAnswer(key: string, res: UpstreamResult): Promise<FetchOutcome> {
    return this.record(key, res, { fromWindow: false, noteBuilds: false });
  }

  private async doFetch(key: string, opts: FetchKeyOptions): Promise<FetchOutcome> {
    const stagedEntry = this.store.getStaged(key);
    // The newest version in the store is the one worth re-validating.
    const known = stagedEntry ?? this.store.get(key);
    const headers: Record<string, string> = { accept: '*/*' };
    const conditional = opts.conditional && known !== undefined && known.s === 200 && !!known.e;
    if (conditional) headers['if-none-match'] = known!.e!;
    const res = await this.upstream(upstreamUrlFor(key), { headers, timeoutMs: opts.timeoutMs });

    // A 304 only means something in answer to If-None-Match; that also bounds the retry below.
    if (!res.redirectTo && res.status === 304 && conditional) {
      const shelf = stagedEntry ? 'staged' : 'live';
      const hit = await this.store.read(key, shelf);
      if (!hit) {
        // The server confirmed a body the store no longer has (read() has dropped the
        // entry): ask again without a condition.
        return this.doFetch(key, { ...opts, conditional: false });
      }
      this.store.touch(key, shelf);
      return { kind: 'not-modified', entry: hit.entry, body: hit.body, staged: stagedEntry !== undefined };
    }
    return this.record(key, res, { fromWindow: !!opts.fromWindow, noteBuilds: true });
  }

  /** Stores an answer (a redirect within the site, a 200 or a 404) and says what became of it. */
  private async record(key: string, res: UpstreamResult, opts: { fromWindow: boolean; noteBuilds: boolean }): Promise<FetchOutcome> {
    if (res.redirectTo) {
      let target: URL | null = null;
      try {
        target = new URL(res.redirectTo, SITE_ORIGIN);
      } catch {
        /* unusable */
      }
      const status = res.status >= 300 && res.status < 400 ? res.status : 307;
      // A redirect off the site is never stored or replayed: the saved copy must not send the
      // site view to another origin, offline or later. It is passed on as an upstream error.
      // The same goes for a path that starts with "//", which reads as another host when it is
      // replayed as a location.
      if (!target || target.origin !== SITE_ORIGIN || target.pathname.startsWith('//')) {
        return { kind: 'upstream-error', status, headers: {}, body: Buffer.alloc(0) };
      }
      const loc = target.pathname + target.search;
      const { entry, staged } = await this.save(key, { status, contentType: 'text/plain', location: loc }, Buffer.alloc(0), opts.fromWindow);
      return { kind: 'redirect', entry, staged };
    }

    if (res.status === 200 || res.status === 404) {
      // Learn which build the answer belongs to before it is stored: that decides whether
      // it may replace the saved copy or has to wait in the staging area.
      if (res.status === 200 && opts.noteBuilds) {
        let buildId: string | null = null;
        if (key.endsWith('/__next._tree.txt')) buildId = parseRouteTree(res.body.toString('utf8')).buildId;
        else if (isDocumentKey(key)) buildId = documentBuildId(res.body.toString('utf8'));
        this.noteBuild(buildId);
      }
      const replay = replayHeaders(res.headers);
      const { entry, staged } = await this.save(
        key,
        {
          status: res.status,
          contentType: res.headers['content-type'] || 'application/octet-stream',
          etag: res.headers['etag'] ?? null,
          headers: replay,
        },
        res.body,
        opts.fromWindow,
      );
      return { kind: 'stored', entry, body: res.body, staged };
    }

    return { kind: 'upstream-error', status: res.status, headers: res.headers, body: res.body };
  }
}
