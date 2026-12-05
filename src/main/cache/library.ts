import { SITE_ORIGIN } from '../../shared/constants';
import { ROUTE_PAYLOAD_FILES, documentBuildId, extractPageLinks, extractRefs, parseRouteTree, parseSitemap } from '../../shared/refs';
import { ENGLISH, languageOfPath, sortLanguages } from '../../shared/site-pages';
import type { SyncProgress } from '../../shared/types';
import { cacheKeyFor, classifyKey, isDocumentKey, routeOfKey } from '../../shared/urlkey';
import type { FetchOutcome, SiteFetcher } from './fetcher';
import type { SitePack } from './pack';
import { languageOfKey, type CacheStore } from './store';

/**
 * Keys the saved copy cannot work without, so a non-200 or failed answer for one of them makes
 * the download incomplete: every hashed build file, and for every route except /404/ the page
 * itself and its index.txt, __next._tree.txt and __next._full.txt. Any other key may
 * legitimately answer 404 and is saved as such, so the copy answers it with 404 too. On the
 * real site that is the case for many per-route segment files (/tools/<id>/__next.tools.txt),
 * the payloads of /404/, and unhashed files the site does not have (/sw.js, /favicon.ico).
 */
export function isRequiredKey(key: string): boolean {
  if (key.startsWith('/_next/static/')) return true;
  const route = routeOfKey(key);
  if (route === null || route === '/404/') return false;
  return key === route || ROUTE_PAYLOAD_FILES.some((f) => key === route + f);
}

/** Cache key of a stored redirect's target (a path of the site), or null. */
function redirectTarget(loc: string | undefined): string | null {
  if (!loc || !loc.startsWith('/') || loc.startsWith('//')) return null;
  try {
    return cacheKeyFor(new URL(loc, SITE_ORIGIN));
  } catch {
    return null;
  }
}

/** Pages that exist on the site but are not listed in its sitemap. */
const EXTRA_ROUTES = ['/recent/', '/favorites/', '/settings/', '/404/'];
/** Files every visit needs that are not referenced by a scannable literal. */
const SEED_FILES = ['/llms.txt', '/manifest.webmanifest', '/icon.svg', '/logo.png', '/robots.txt'];

const TEXT_TYPE = /javascript|html|css|json|text\/plain|xml|manifest/i;

export interface LibraryOptions {
  /** File names below /vendor/pdfjs/ (cmaps, fonts, wasm) that pdf.js loads by computed name. */
  pdfjsFiles: string[];
  concurrency?: number;
  now?: () => number;
  /** Called whenever progress changes (already throttled by the caller if needed). */
  onProgress?: (progress: SyncProgress) => void;
  /** Network timeout per file. */
  timeoutMs?: number;
  /** Delay between retries of a failed file. */
  retryDelayMs?: number;
}

export interface RunOptions {
  /** Download every file again, without asking the site whether saved ones are still current. */
  force?: boolean;
  /**
   * The languages the saved copy is to hold after this run: 'en' for the pages at the root,
   * the two-letter folder of each other language. Pages of other languages are not downloaded,
   * and those already saved are removed when the run finishes. Leave it out for every
   * language the site offers.
   */
  languages?: readonly string[];
  /**
   * The English pack from GitHub. Files it holds are taken from it instead of the site; the
   * site is asked only for the files it does not hold.
   */
  pack?: SitePack | null;
  /**
   * Languages whose saved pages are taken as they are, without asking the site. Only for
   * languages saved from the build the site runs now, when another language is added.
   */
  reuse?: readonly string[];
}

const idleProgress = (): SyncProgress => ({
  running: false,
  phase: 'idle',
  done: 0,
  total: 0,
  bytes: 0,
  failed: 0,
  current: null,
  startedAt: null,
  finishedAt: null,
  error: null,
  fromPack: 0,
  fromSite: 0,
});

/**
 * Downloads the site, or the pages of some of its languages, into the store: every page from
 * the sitemap, each page's route payloads, and the transitive closure of files those reference.
 */
export class LibrarySync {
  private progressValue: SyncProgress = idleProgress();
  private cancelled = false;
  private running: Promise<void> | null = null;
  private readonly concurrency: number;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;

  constructor(
    private readonly store: CacheStore,
    private readonly fetcher: SiteFetcher,
    private readonly opts: LibraryOptions,
  ) {
    this.concurrency = opts.concurrency ?? 6;
    this.now = opts.now ?? Date.now;
    this.timeoutMs = opts.timeoutMs ?? 30000;
    this.retryDelayMs = opts.retryDelayMs ?? 1200;
  }

  get progress(): SyncProgress {
    return this.progressValue;
  }

  get isRunning(): boolean {
    return this.running !== null;
  }

  private update(patch: Partial<SyncProgress>): void {
    this.progressValue = { ...this.progressValue, ...patch };
    this.opts.onProgress?.(this.progressValue);
  }

  /**
   * Shows a step that comes before the download itself (fetching the English pack): the
   * progress runs from `done` to `total` bytes. Ignored while a download runs.
   */
  showPreparation(patch: Partial<SyncProgress> | null): void {
    if (this.running) return;
    this.update(patch ? { ...idleProgress(), running: true, phase: 'pack', ...patch } : { ...idleProgress() });
  }

  /** Records that a step before the download failed (for example the pack could not be fetched). */
  showFailure(error: string): void {
    if (this.running) return;
    this.update({ ...idleProgress(), phase: 'error', finishedAt: this.now(), error });
  }

  /** Asks a running download to stop. Safe to call at any time and more than once. */
  cancel(): void {
    if (this.running) this.cancelled = true;
  }

  /**
   * Cancels the running download and resolves once it has really stopped: the requests it had
   * in flight have finished and it writes nothing more to the store.
   */
  async cancelAndWait(): Promise<void> {
    const running = this.running;
    if (!running) return;
    this.cancel();
    await running.catch(() => {});
  }

  /** Starts a download, or returns the one already running. */
  run(opts: RunOptions = {}): Promise<void> {
    if (this.running) return this.running;
    this.cancelled = false;
    this.running = this.runOnce(opts, 0).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async fetchWithRetry(key: string, conditional: boolean) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.cancelled) throw new Error('cancelled');
      try {
        const outcome = await this.fetcher.fetchKey(key, { timeoutMs: this.timeoutMs, conditional });
        if (outcome.kind === 'upstream-error' && (outcome.status >= 500 || outcome.status === 429)) {
          lastError = new Error(`HTTP ${outcome.status}`);
        } else {
          return outcome;
        }
      } catch (e) {
        lastError = e;
      }
      if (attempt < 2) await new Promise((r) => setTimeout(r, this.retryDelayMs * (attempt + 1)));
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  /**
   * One pass of the download. While it runs, the build id of every answer the fetcher gets is
   * collected, including answers to the site window: a window request can store or stage a
   * file of another build after this pass has fetched that key.
   */
  private async runOnce(opts: RunOptions, rerun: number): Promise<void> {
    const observed = new Set<string>();
    // A run that installs the English pack does not watch the window: the pack may be a build
    // behind the site, and the window keeps showing the site meanwhile. The pages the window
    // stores during that run are of the site's build, each with the files it needs.
    const stopObserving = opts.pack ? () => undefined : this.fetcher.observeBuilds((b) => observed.add(b));
    try {
      return await this.runPass(opts, rerun, observed);
    } finally {
      stopObserving();
    }
  }

  private async runPass(opts: RunOptions, rerun: number, observed: Set<string>): Promise<void> {
    const force = opts.force === true;
    const pack = opts.pack ?? null;
    const languages = opts.languages ? new Set(opts.languages) : null;
    const reuse = new Set(opts.reuse ?? []);
    /** Whether a key belongs to the languages of this run (shared files always do). */
    const wanted = (key: string) => {
      const lang = languageOfKey(key);
      return lang === null || languages === null || languages.has(lang);
    };
    const startedAt = this.now();
    this.update({ ...idleProgress(), running: true, phase: 'listing', startedAt });
    // A complete saved copy stays untouched until this run has everything of the new build:
    // the store stages changed pages (see CacheStore) and they are committed at the end.
    const hadSnapshot = this.store.meta.complete && this.store.meta.buildId !== null;
    let fromPack = 0;
    let fromSite = 0;

    const seen = new Set<string>();
    const queue: string[] = [];
    /** The first 200 missing keys (for the report) and the count of all of them. */
    const missing: string[] = [];
    let missingCount = 0;
    const noteMissing = (key: string) => {
      missingCount++;
      if (missing.length < 200) missing.push(key);
    };
    /** Required keys that answered with a redirect, and the key of the target. */
    const redirects: Array<[string, string]> = [];
    /**
     * Pages found through a link in another page, not through the sitemap. One that exists is
     * saved and counted as a route; one that does not (a dead link) is not a missing file.
     */
    const linked = new Set<string>();
    const fromLink = (key: string) => {
      const route = routeOfKey(key);
      return route !== null && linked.has(route);
    };
    const buildIds = new Set<string>();
    let pdfjsQueued = false;
    let done = 0;
    let bytes = 0;
    let failed = 0;

    const enqueue = (key: string) => {
      if (seen.has(key) || !wanted(key)) return;
      seen.add(key);
      queue.push(key);
    };

    /** Gets a key from the pack when it holds it, otherwise from the site. */
    const fetchKey = async (key: string, conditional: boolean): Promise<FetchOutcome> => {
      const answer = pack?.answer(key);
      if (answer) {
        fromPack++;
        return this.fetcher.storeAnswer(key, answer);
      }
      fromSite++;
      return this.fetchWithRetry(key, conditional);
    };

    let routes: string[];
    let siteLanguages: string[];
    try {
      const outcome = await fetchKey('/sitemap.xml', false);
      if (outcome.kind !== 'stored' || outcome.entry.s !== 200) throw new Error('The site map could not be read');
      seen.add('/sitemap.xml');
      const listed = parseSitemap(outcome.body.toString('utf8'));
      if (listed.length === 0) throw new Error('The site map lists no pages');
      siteLanguages = sortLanguages(listed.map((r) => languageOfPath(r)));
      routes = listed.filter((r) => wanted(r));
      if (routes.length === 0) throw new Error('The site map lists no pages in the chosen languages');
    } catch (e) {
      this.update({
        running: false,
        phase: this.cancelled ? 'cancelled' : 'error',
        finishedAt: this.now(),
        error: this.cancelled ? null : e instanceof Error ? e.message : String(e),
      });
      return;
    }
    for (const r of EXTRA_ROUTES) if (wanted(r) && !routes.includes(r)) routes.push(r);
    for (const r of routes) enqueue(r);
    for (const f of SEED_FILES) enqueue(f);
    this.update({ phase: 'downloading', total: seen.size, done: 1, fromPack, fromSite });
    done = 1;

    const scan = (key: string, contentType: string, body: Buffer) => {
      if (!TEXT_TYPE.test(contentType)) return;
      const text = body.toString('utf8');
      for (const ref of extractRefs(text, key, contentType)) enqueue(ref);
      if (isDocumentKey(key)) {
        if (linked.has(key) && !routes.includes(key)) routes.push(key);
        // The sitemap can leave pages out (seen on 2 Dec 2026: a new /career/ page).
        for (const link of extractPageLinks(text)) {
          if (seen.has(link) || !wanted(link)) continue;
          linked.add(link);
          enqueue(link);
        }
        for (const f of ROUTE_PAYLOAD_FILES) enqueue(key + f);
        // Pages confirmed by a 304 come from the store, possibly from a version the window
        // stored; their own build id tells whether they belong to this build.
        const pageBuild = documentBuildId(text);
        if (pageBuild) buildIds.add(pageBuild);
      }
      if (key.endsWith('/__next._tree.txt')) {
        const route = key.slice(0, -'__next._tree.txt'.length);
        const tree = parseRouteTree(text);
        if (tree.buildId) buildIds.add(tree.buildId);
        for (const f of tree.segmentFiles) enqueue(route + f);
      }
      if (!pdfjsQueued && text.includes('/vendor/pdfjs/')) {
        pdfjsQueued = true;
        for (const f of this.opts.pdfjsFiles) enqueue('/vendor/pdfjs/' + f);
      }
    };

    const processKey = async (key: string): Promise<void> => {
      const cached = this.store.get(key);
      if (!force && cached && cached.s === 200 && classifyKey(key) === 'immutable') {
        // Content-hashed and already stored: read it only to follow its references.
        const hit = await this.store.read(key);
        if (hit) {
          this.store.touch(key);
          scan(key, hit.entry.t, hit.body);
          return;
        }
      }
      const lang = languageOfKey(key);
      if (cached && (lang === null ? reuse.size > 0 : reuse.has(lang))) {
        // A page of a language that is saved from the site's current build, or a shared file
        // saved with it: taken as it is.
        const hit = await this.store.read(key);
        if (hit) {
          if (hit.entry.s >= 300 && hit.entry.s < 400) {
            const target = redirectTarget(hit.entry.loc);
            if (target) enqueue(target);
            if (isRequiredKey(key) && !fromLink(key)) {
              if (target) redirects.push([key, target]);
              else noteMissing(key);
            }
          } else if (hit.entry.s === 200) scan(key, hit.entry.t, hit.body);
          else if (isRequiredKey(key) && !fromLink(key)) noteMissing(key);
          return;
        }
      }
      const outcome = await fetchKey(key, !force);
      if (outcome.kind === 'stored') {
        bytes += outcome.body.length;
        if (outcome.entry.s === 200) scan(key, outcome.entry.t, outcome.body);
        else if (isRequiredKey(key) && !fromLink(key)) noteMissing(key);
      } else if (outcome.kind === 'not-modified') {
        scan(key, outcome.entry.t, outcome.body);
      } else if (outcome.kind === 'redirect') {
        // A redirect within the site: save its target too. A required key counts as saved
        // only if the target is (checked once everything has been fetched).
        const target = redirectTarget(outcome.entry.loc);
        if (target) enqueue(target);
        if (isRequiredKey(key) && !fromLink(key)) {
          if (target) redirects.push([key, target]);
          else noteMissing(key);
        }
      } else if (outcome.kind === 'upstream-error') {
        // Includes a redirect to another origin, which is neither stored nor followed.
        if (isRequiredKey(key) && !fromLink(key)) noteMissing(key);
      }
    };

    let lastEmit = 0;
    const worker = async () => {
      while (queue.length && !this.cancelled) {
        const key = queue.shift()!;
        try {
          await processKey(key);
        } catch {
          if (this.cancelled) break;
          failed++;
          noteMissing(key);
        }
        done++;
        const t = this.now();
        if (t - lastEmit > 120) {
          lastEmit = t;
          this.update({ done, total: seen.size, bytes, failed, current: key, fromPack, fromSite });
        }
      }
    };

    // Workers finish when the queue drains; a worker that found the queue empty while another
    // was still producing references is restarted by the outer loop.
    while (queue.length && !this.cancelled) {
      await Promise.all(Array.from({ length: Math.min(this.concurrency, queue.length) }, worker));
    }

    if (this.cancelled) {
      this.update({ running: false, phase: 'cancelled', done, total: seen.size, bytes, failed, current: null, finishedAt: this.now(), fromPack, fromSite });
      // Bodies of replaced files are otherwise only removed at the end of a finished run.
      if (await this.store.flush()) await this.store.gc();
      return;
    }

    this.update({ phase: 'finishing', done, total: seen.size, bytes, failed, current: null, fromPack, fromSite });

    // A required key that redirected is only saved if its target is.
    for (const [from, to] of redirects) {
      const target = this.store.getStaged(to) ?? this.store.get(to);
      if (target?.s !== 200) noteMissing(from);
    }

    // Pages from two different builds (the site was deployed twice, or its servers still
    // hand out both) do not make one working copy; such a run must not be committed. That
    // includes answers to the window during the run, which may have stored or staged a file
    // of another build after this run fetched it.
    const mixedBuilds = new Set([...buildIds, ...observed]).size > 1;

    if (mixedBuilds && rerun < 1) {
      // The site was redeployed while we were downloading; go round once more.
      return this.runOnce(opts, rerun + 1);
    }

    const complete = failed === 0 && missingCount === 0 && !mixedBuilds;
    // buildId is null only if no tree file named a build (that would take a change in the
    // site's format). Such a copy is still saved and served, but without a build id the
    // store cannot tell a newer build from the saved one, so updates are no longer staged:
    // changed files then replace saved ones directly instead of waiting for a whole build.
    const buildId = buildIds.size === 1 ? [...buildIds][0]! : this.store.meta.liveBuildId;
    if (complete) {
      // Everything of this build is on disk: switch the saved copy over in one step.
      this.store.commitStaged((key) => seen.has(key));
      // Files of a replaced build are dead weight. Within one build nothing is removed: a
      // chunk the window fetched that the scan did not find is exactly what must be kept.
      // Of an old build's files, those the window fetched since the site was first seen on
      // another build are kept as well: they may be runtime-only chunks of the new build.
      const newBuild = this.store.meta.buildId !== null && buildId !== null && buildId !== this.store.meta.buildId;
      const keepStaticSince = Math.min(startedAt, this.store.meta.liveSince ?? startedAt);
      const routeSet = new Set(routes);
      for (const key of this.store.keys()) {
        const entry = this.store.get(key);
        if (!entry || seen.has(key)) continue;
        const route = routeOfKey(key);
        if (newBuild && key.startsWith('/_next/static/') && entry.at < keepStaticSince) this.store.delete(key);
        else if (route !== null && !routeSet.has(route) && entry.at < startedAt) this.store.delete(key);
      }
      const saved = sortLanguages(routes.map((r) => languageOfPath(r)));
      const previous = this.store.meta;
      // English came from the pack, was kept as it was, or came from the site.
      const englishFrom = !saved.includes(ENGLISH)
        ? null
        : pack && pack.has('/')
          ? 'github'
          : reuse.has(ENGLISH) && previous.languages.includes(ENGLISH)
            ? previous.englishFrom
            : 'site';
      // The site's own build is the live one; a pack a build behind it does not change that.
      const live = pack && previous.liveBuildId !== null && previous.liveBuildId !== buildId ? previous.liveBuildId : (buildId ?? previous.liveBuildId);
      this.store.setMeta({
        buildId,
        liveBuildId: live,
        liveSince: live !== buildId ? (previous.liveSince ?? this.now()) : null,
        syncedAt: this.now(),
        complete: true,
        routes,
        missing: [],
        languages: saved,
        siteLanguages,
        englishFrom,
      });
    } else if (hadSnapshot) {
      // The update did not finish. The saved copy was not touched and is still complete, so
      // its description stays as it is; only the failure is recorded.
      this.store.setMeta({ missing: missing.slice(0, 50), siteLanguages });
    } else {
      this.store.setMeta({ liveBuildId: buildId ?? this.store.meta.liveBuildId, syncedAt: this.now(), complete: false, routes, missing: missing.slice(0, 50), siteLanguages });
    }
    // Write the index before unreferenced bodies are deleted, so a crash in between cannot
    // leave an index on disk that points at files which are gone. If the write failed, the
    // bodies stay until a later run.
    if (await this.store.flush()) await this.store.gc();
    const problem = mixedBuilds && missingCount === 0
      ? 'the site was being updated while it was saved'
      : `${missingCount} file${missingCount === 1 ? '' : 's'} could not be downloaded`;
    this.update({
      running: false,
      phase: complete ? 'done' : 'error',
      done,
      total: seen.size,
      bytes,
      failed: complete ? failed : missingCount,
      current: null,
      finishedAt: this.now(),
      error: complete ? null : problem,
      fromPack,
      fromSite,
    });
  }

  /** Number of routes of the last download that are present in the store (a redirect counts if its target is). */
  routesCached(): number {
    let n = 0;
    for (const r of this.store.meta.routes) {
      let entry = this.store.get(r);
      if (entry && entry.s >= 300 && entry.s < 400) {
        const target = redirectTarget(entry.loc);
        entry = target ? this.store.get(target) : undefined;
      }
      if (entry?.s === 200) n++;
    }
    return n;
  }
}
