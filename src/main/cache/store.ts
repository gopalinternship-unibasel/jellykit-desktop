import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzip, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { ENGLISH, languageOfPath, sortLanguages } from '../../shared/site-pages';
import { routeOfKey } from '../../shared/urlkey';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

/** One cached response. Short property names keep the index file small. */
export interface Entry {
  /** HTTP status: 200, 404 or a redirect code. */
  s: number;
  /** sha256 of the uncompressed body ("" for redirects). */
  h: string;
  /** Content type. */
  t: string;
  /** Uncompressed size in bytes. */
  n: number;
  /** Size on disk in bytes. */
  d: number;
  /** 1 when the blob is stored gzip-compressed. */
  z: 0 | 1;
  /** Time the entry was fetched or last confirmed fresh. */
  at: number;
  /** ETag from the server. */
  e?: string;
  /** Redirect target (absolute path) for redirect entries. */
  loc?: string;
  /** Other response headers worth replaying. */
  hd?: Record<string, string>;
}

export interface LibraryMeta {
  /** Build id captured by the last completed download. */
  buildId: string | null;
  /** Latest build id seen on the network. */
  liveBuildId: string | null;
  /**
   * When the site was first seen on a build other than the saved one (null while they agree).
   * Build files the window fetched since then may belong to the new build and are kept when
   * the old build's files are pruned.
   */
  liveSince: number | null;
  syncedAt: number | null;
  complete: boolean;
  /** Route list of the last completed download. */
  routes: string[];
  missing: string[];
  /**
   * Languages the saved copy holds: 'en' for the pages at the root, and the folder of each other
   * language (two letters, or three: bho, mai). Empty while nothing is saved.
   */
  languages: string[];
  /**
   * Set by versions that count three-letter folders (/bho/, /mai/) as languages. Earlier
   * versions counted their pages as English.
   */
  threeLetterLanguages: boolean;
  /** Every language the site offered at the last download (from its sitemap). */
  siteLanguages: string[];
  /**
   * Where the English pages of the saved copy came from: the English pack on the app's GitHub
   * releases page, or the site itself.
   */
  englishFrom: 'github' | 'site' | null;
}

interface IndexFile {
  version: 1;
  meta: LibraryMeta;
  entries: Record<string, Entry>;
  /** Files of a newer build that wait until that build has been downloaded completely. */
  staged?: Record<string, Entry>;
}

/** Which copy of a key to use: the saved library, or the version waiting in the staging area. */
export type Shelf = 'live' | 'staged';

export interface PutInput {
  status: number;
  contentType: string;
  etag?: string | null;
  location?: string | null;
  headers?: Record<string, string>;
}

const COMPRESSIBLE = /^(text\/|application\/(javascript|json|xml|manifest\+json|x-javascript)|image\/svg\+xml)/i;

/** File name of an entry's blob inside its shard folder. */
const blobName = (entry: Pick<Entry, 'h' | 'z'>): string => entry.h + (entry.z ? '.gz' : '');

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

const emptyMeta = (): LibraryMeta => ({
  buildId: null,
  liveBuildId: null,
  liveSince: null,
  syncedAt: null,
  complete: false,
  routes: [],
  missing: [],
  languages: [],
  threeLetterLanguages: true,
  siteLanguages: [],
  englishFrom: null,
});

/** The language of a key that belongs to a page (the page and its payload files), or null for shared files. */
export function languageOfKey(key: string): string | null {
  const route = routeOfKey(key);
  return route === null ? null : languageOfPath(route);
}

/**
 * Content-addressed store for the site's files. The index (key -> entry) lives in memory and
 * is written to index.json; bodies are files named after their sha256, so identical bodies
 * (for example a route's index.txt and __next._full.txt) are stored once.
 *
 * Once a complete copy of the site is saved, it is never changed piecemeal: pages and other
 * unhashed files of a newer build are kept in a staging area and replace the saved copy in
 * one step (commitStaged) when the whole new build is on disk. An update that is interrupted
 * therefore leaves the saved copy exactly as it was.
 */
export class CacheStore {
  private entries = new Map<string, Entry>();
  private staged = new Map<string, Entry>();
  private metaValue: LibraryMeta = emptyMeta();
  private flushTimer: NodeJS.Timeout | null = null;
  private dirty = false;
  private flushing: Promise<boolean> | null = null;
  /** Counts synchronous flushes; an asynchronous flush that started before one must not rename. */
  private syncFlushes = 0;
  /** Counts changes to the maps, so gc notices entries added while it walks the folders. */
  private mutations = 0;
  /** Blob names a write is using right now (name -> number of writers); gc leaves them alone. */
  private writing = new Map<string, number>();
  /** Blob names gc is deleting right now; a write of the same content waits for the delete. */
  private deleting = new Map<string, Promise<void>>();
  /** Counts the times a blob was written in this run (name -> count); see read(). */
  private blobWrites = new Map<string, number>();
  private loaded = false;
  /** The clear() in progress, if any. */
  private clearingNow: Promise<void> | null = null;
  private readonly indexPath: string;
  private readonly blobDir: string;

  constructor(
    private readonly dir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.indexPath = path.join(dir, 'index.json');
    this.blobDir = path.join(dir, 'blobs');
  }

  async load(): Promise<void> {
    await mkdir(this.blobDir, { recursive: true });
    try {
      const raw = await readFile(this.indexPath, 'utf8');
      const parsed = JSON.parse(raw) as IndexFile;
      if (parsed && parsed.version === 1 && parsed.entries && typeof parsed.entries === 'object') {
        this.entries = new Map(Object.entries(parsed.entries));
        this.staged = new Map(Object.entries(parsed.staged && typeof parsed.staged === 'object' ? parsed.staged : {}));
        const stored: Partial<LibraryMeta> = parsed.meta ?? {};
        this.metaValue = { ...emptyMeta(), ...stored };
        // An index written before the copy was kept per language held whatever the download of
        // the time took in: its languages are those of its pages. Its English pages came from
        // the site.
        if (!Array.isArray(stored.languages)) {
          this.metaValue.languages = sortLanguages(this.metaValue.routes.map((r) => languageOfPath(r)));
          this.metaValue.englishFrom = this.metaValue.languages.includes('en') ? 'site' : null;
        } else if (stored.threeLetterLanguages !== true && this.metaValue.languages.includes(ENGLISH)) {
          // Written by a version that counted /bho/, /mai/ ... as English: those pages were saved
          // with the English ones, so their languages are saved too.
          const threeLetter = this.metaValue.routes.map((r) => languageOfPath(r)).filter((l) => l.length === 3);
          this.metaValue.languages = sortLanguages([...this.metaValue.languages, ...threeLetter]);
        }
        this.metaValue.threeLetterLanguages = true;
        if (!Array.isArray(stored.siteLanguages)) this.metaValue.siteLanguages = [...this.metaValue.languages];
        // An index written before liveSince existed, while an update was pending: the build
        // files the window fetched since the last finished download may belong to the new build.
        if (this.updatePending && this.metaValue.liveSince === null) {
          this.metaValue.liveSince = this.metaValue.syncedAt ?? this.now();
        }
      }
    } catch {
      // Missing or unreadable index: start empty. Orphaned blobs are removed by gc().
      this.entries = new Map();
      this.staged = new Map();
      this.metaValue = emptyMeta();
    }
    this.loaded = true;
  }

  get meta(): LibraryMeta {
    return this.metaValue;
  }

  setMeta(patch: Partial<LibraryMeta>): void {
    this.metaValue = { ...this.metaValue, ...patch };
    this.markDirty();
  }

  /**
   * Records the build the site answered from as the live one. The first moment the live build
   * differs from the saved one is kept in liveSince until a finished download ends the update.
   */
  noteLiveBuild(buildId: string): void {
    const m = this.metaValue;
    const liveSince = buildId !== m.buildId ? (m.liveSince ?? this.now()) : m.liveSince;
    this.setMeta({ liveBuildId: buildId, liveSince });
  }

  get(key: string): Entry | undefined {
    return this.entries.get(key);
  }

  /** The version of a key that waits in the staging area, if there is one. */
  getStaged(key: string): Entry | undefined {
    return this.staged.get(key);
  }

  get stagedSize(): number {
    return this.staged.size;
  }

  /**
   * True while the saved copy is complete and the site is known to have moved to another
   * build. In that state changed files are staged instead of replacing saved ones.
   */
  get updatePending(): boolean {
    const m = this.metaValue;
    return m.complete && m.buildId !== null && m.liveBuildId !== null && m.liveBuildId !== m.buildId;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  keys(): string[] {
    return [...this.entries.keys()];
  }

  get size(): number {
    return this.entries.size;
  }

  private blobPath(entry: Pick<Entry, 'h' | 'z'>): string {
    return path.join(this.blobDir, entry.h.slice(0, 2), blobName(entry));
  }

  private hold(name: string): void {
    this.writing.set(name, (this.writing.get(name) ?? 0) + 1);
  }

  private release(entry: Entry): void {
    if (!entry.h) return;
    const name = blobName(entry);
    const n = (this.writing.get(name) ?? 1) - 1;
    if (n > 0) this.writing.set(name, n);
    else this.writing.delete(name);
  }

  /**
   * Reads an entry and its body. A missing or damaged blob removes the entry and reads as a
   * miss. A damaged blob (it does not unpack, or has the wrong length) is deleted as well, so
   * the next write of the same content stores it afresh instead of reusing the broken file.
   */
  async read(key: string, shelf: Shelf = 'live'): Promise<{ entry: Entry; body: Buffer } | null> {
    const map = shelf === 'staged' ? this.staged : this.entries;
    const entry = map.get(key);
    if (!entry) return null;
    if (!entry.h) return { entry, body: Buffer.alloc(0) };
    const file = this.blobPath(entry);
    const name = blobName(entry);
    const writesBefore = this.blobWrites.get(name) ?? 0;
    let raw: Buffer;
    try {
      raw = await readFile(file);
    } catch {
      // Only drop the entry if a write did not replace it in the meantime.
      if (map.get(key) === entry) {
        map.delete(key);
        this.markDirty();
      }
      return null;
    }
    let body: Buffer | null = null;
    try {
      body = entry.z ? await gunzipAsync(raw) : raw;
    } catch {
      /* damaged */
    }
    if (body === null || body.length !== entry.n) {
      if (map.get(key) === entry) {
        map.delete(key);
        this.markDirty();
      }
      // A write that is about to reuse this file is left alone, and so is a file that was
      // written again after the damaged one was read: that is a good copy now.
      if (!this.writing.has(name) && (this.blobWrites.get(name) ?? 0) === writesBefore) await unlink(file).catch(() => {});
      return null;
    }
    return { entry, body };
  }

  /**
   * True when the key is stored and its body is on disk. A missing blob removes the entry,
   * like read() does. Used for HEAD, which answers from the index without reading the body.
   */
  async hasBody(key: string, shelf: Shelf = 'live'): Promise<boolean> {
    const map = shelf === 'staged' ? this.staged : this.entries;
    const entry = map.get(key);
    if (!entry) return false;
    if (!entry.h) return true;
    try {
      if ((await stat(this.blobPath(entry))).isFile()) return true;
    } catch {
      /* gone */
    }
    if (map.get(key) === entry) {
      map.delete(key);
      this.markDirty();
    }
    return false;
  }

  /** Stores a response as the saved copy of the key. */
  async put(key: string, input: PutInput, body: Buffer): Promise<Entry> {
    const entry = await this.writeBody(input, body);
    try {
      this.entries.set(key, entry);
      this.staged.delete(key);
      this.markDirty();
    } finally {
      this.release(entry);
    }
    return entry;
  }

  /**
   * Stores a response without disturbing a complete saved copy: while an update is pending,
   * a key the saved copy does not have, or holds with different content, goes to the staging
   * area. The saved copy only ever changes as a whole, in commitStaged.
   */
  async putGuarded(key: string, input: PutInput, body: Buffer, opts: { keepSaved200?: boolean } = {}): Promise<{ entry: Entry; staged: boolean }> {
    const entry = await this.writeBody(input, body);
    try {
      const live = this.entries.get(key);
      // keepSaved200: a saved 200 is not given up for a 404 or a redirect that one request of
      // the window happened to get (a server hiccup, a deployment in progress). The answer is
      // passed on, but the saved copy keeps its file; the next library run decides about it.
      if (opts.keepSaved200 && live !== undefined && live.s === 200 && entry.s !== 200) {
        return { entry, staged: false };
      }
      const changed = live === undefined || live.s !== entry.s || live.h !== entry.h || (live.loc ?? '') !== (entry.loc ?? '');
      if (changed && this.updatePending) {
        this.staged.set(key, entry);
        this.markDirty();
        return { entry, staged: true };
      }
      this.entries.set(key, entry);
      this.staged.delete(key);
      this.markDirty();
      return { entry, staged: false };
    } finally {
      this.release(entry);
    }
  }

  /**
   * Writes the body to disk (once per content) and returns the entry describing it. The blob
   * stays reserved against gc until the caller has recorded the entry and calls release().
   */
  private async writeBody(input: PutInput, body: Buffer): Promise<Entry> {
    // Nothing is written while the store is being emptied.
    if (this.clearingNow) await this.clearingNow.catch(() => {});
    const isRedirect = input.status >= 300 && input.status < 400;
    const entry: Entry = {
      s: input.status,
      h: '',
      t: input.contentType || 'application/octet-stream',
      n: 0,
      d: 0,
      z: 0,
      at: this.now(),
    };
    if (input.etag) entry.e = input.etag;
    if (input.location) entry.loc = input.location;
    if (input.headers && Object.keys(input.headers).length) entry.hd = input.headers;
    if (!isRedirect) {
      entry.h = createHash('sha256').update(body).digest('hex');
      entry.n = body.length;
      const compress = COMPRESSIBLE.test(entry.t) && body.length > 256;
      entry.z = compress ? 1 : 0;
      const file = this.blobPath(entry);
      const name = blobName(entry);
      // Reserve the name before looking at the disk, so gc cannot delete the file between the
      // check below and the moment the caller records the entry.
      this.hold(name);
      try {
        const deleting = this.deleting.get(name);
        if (deleting) await deleting;
        let onDisk = -1;
        try {
          const st = await stat(file);
          if (st.isFile()) onDisk = st.size;
        } catch {
          /* not stored yet */
        }
        // A blob already on disk is reused only if it is whole: an uncompressed one must have
        // exactly the body's length, a compressed one must unpack to it. Anything else is a
        // damaged leftover (for example from a crash) and is written again.
        const whole = onDisk >= 0 && (compress ? onDisk > 0 && (await this.unpacksTo(file, body.length)) : onDisk === body.length);
        if (!whole) {
          const data = compress ? await gzipAsync(body, { level: 6 }) : body;
          await mkdir(path.dirname(file), { recursive: true });
          await this.writeBlob(file, data);
          this.blobWrites.set(name, (this.blobWrites.get(name) ?? 0) + 1);
          onDisk = data.length;
        }
        entry.d = onDisk;
      } catch (e) {
        this.release(entry);
        throw e;
      }
    }
    return entry;
  }

  /** True when the file is a gzip stream that unpacks to exactly `length` bytes. */
  private async unpacksTo(file: string, length: number): Promise<boolean> {
    try {
      return (await gunzipAsync(await readFile(file))).length === length;
    } catch {
      return false;
    }
  }

  /**
   * Writes a blob through a temporary file. A failed rename is only accepted when the target
   * file exists (another writer stored the same content first); otherwise it is retried a few
   * times, because on Windows a virus scanner or the indexer can hold the new file briefly,
   * and then reported, so the fetch fails instead of recording an entry without a body.
   */
  private async writeBlob(file: string, data: Buffer): Promise<void> {
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, data);
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(tmp, file);
        return;
      } catch (e) {
        let exists = false;
        try {
          const st = await stat(file);
          exists = st.isFile() && st.size === data.length;
        } catch {
          /* not there */
        }
        if (exists) {
          await unlink(tmp).catch(() => {});
          return;
        }
        if (attempt >= 3) {
          await unlink(tmp).catch(() => {});
          throw e;
        }
        await delay(50 * (attempt + 1));
      }
    }
  }

  /** Marks an entry as confirmed fresh (after a 304). */
  touch(key: string, shelf: Shelf = 'live'): void {
    const entry = (shelf === 'staged' ? this.staged : this.entries).get(key);
    if (entry) {
      entry.at = this.now();
      this.markDirty();
    }
  }

  /**
   * Switches the saved copy over to the staged versions in one step. Only keys accepted by
   * `keep` are taken (the ones the finished download has just confirmed); the rest of the
   * staging area is left over from an earlier, abandoned update and is dropped.
   */
  commitStaged(keep: (key: string) => boolean): number {
    let taken = 0;
    for (const [key, entry] of this.staged) {
      if (keep(key)) {
        this.entries.set(key, entry);
        taken++;
      }
    }
    if (this.staged.size > 0) this.markDirty();
    this.staged.clear();
    return taken;
  }

  delete(key: string): void {
    if (this.entries.delete(key)) this.markDirty();
  }

  /**
   * Removes every key `drop` accepts, from the saved copy and from the staging area. Their
   * bodies go with the next gc(). Returns the number of keys removed.
   */
  removeKeys(drop: (key: string) => boolean): number {
    let removed = 0;
    for (const map of [this.entries, this.staged]) {
      for (const key of [...map.keys()]) {
        if (drop(key)) {
          map.delete(key);
          removed++;
        }
      }
    }
    if (removed > 0) this.markDirty();
    return removed;
  }

  /** Files and bytes of the saved copy; diskBytes also counts the bodies waiting in the staging area. */
  stats(): { files: number; bytes: number; diskBytes: number } {
    let bytes = 0;
    let diskBytes = 0;
    const seen = new Set<string>();
    const countDisk = (e: Entry) => {
      const name = e.h ? blobName(e) : '';
      if (name && !seen.has(name)) {
        seen.add(name);
        diskBytes += e.d;
      }
    };
    for (const e of this.entries.values()) {
      bytes += e.n;
      countDisk(e);
    }
    for (const e of this.staged.values()) countDisk(e);
    return { files: this.entries.size, bytes, diskBytes };
  }

  private markDirty(): void {
    this.mutations++;
    this.dirty = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, 1500);
    this.flushTimer.unref?.();
  }

  private serialise(): string {
    const file: IndexFile = { version: 1, meta: this.metaValue, entries: Object.fromEntries(this.entries) };
    if (this.staged.size > 0) file.staged = Object.fromEntries(this.staged);
    return JSON.stringify(file);
  }

  /**
   * Writes the index to disk. Resolves to false when the write failed; the index is then still
   * dirty and another attempt is scheduled.
   */
  async flush(): Promise<boolean> {
    if (!this.loaded) return true;
    // Wait for every flush in progress, not just the first one, so this call cannot return
    // while a later flush is still writing.
    while (this.flushing) await this.flushing;
    if (!this.dirty) return true;
    this.dirty = false;
    const data = this.serialise();
    const tmp = this.indexPath + '.tmp';
    const syncFlushes = this.syncFlushes;
    const p = (async () => {
      try {
        await mkdir(this.dir, { recursive: true });
        await writeFile(tmp, data);
        // A synchronous flush that ran meanwhile wrote a newer index; this one is older.
        if (this.syncFlushes !== syncFlushes) {
          await unlink(tmp).catch(() => {});
          return true;
        }
        await rename(tmp, this.indexPath);
        return true;
      } catch {
        this.markDirty();
        return false;
      }
    })();
    this.flushing = p;
    const ok = await p;
    if (this.flushing === p) this.flushing = null;
    return ok;
  }

  /**
   * Synchronous flush for the end of the session and process exit. It uses its own temporary
   * file, and an asynchronous flush still in progress skips its rename, so the two never write
   * into one file. Safe to call at any time and more than once.
   */
  flushSync(): void {
    if (!this.loaded || (!this.dirty && !this.flushing)) return;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    try {
      mkdirSync(this.dir, { recursive: true });
      const tmp = this.indexPath + '.sync.tmp';
      writeFileSync(tmp, this.serialise());
      renameSync(tmp, this.indexPath);
      // Only now is the asynchronous flush in progress the older one, which must not rename.
      this.syncFlushes++;
      this.dirty = false;
    } catch {
      // Nothing more can be done at exit. An asynchronous flush in progress carries on.
      return;
    }
    try {
      // A rename the asynchronous flush has already queued would put its older index back;
      // without its temporary file that rename fails, and the flush is scheduled again.
      unlinkSync(this.indexPath + '.tmp');
    } catch {
      /* no asynchronous flush was that far */
    }
  }

  private liveBlobNames(): Set<string> {
    const live = new Set<string>();
    for (const e of this.entries.values()) if (e.h) live.add(blobName(e));
    for (const e of this.staged.values()) if (e.h) live.add(blobName(e));
    return live;
  }

  /**
   * Deletes blobs that no entry refers to. Returns the number of files removed. Writes may go
   * on meanwhile: each file is checked against the index as it is at that moment, blobs a
   * write is using are skipped, and temporary files are left to their writer (only ones older
   * than an hour, left behind by a crash, are removed).
   */
  async gc(): Promise<number> {
    let live = this.liveBlobNames();
    let seenMutations = this.mutations;
    const inUse = (name: string) => {
      if (seenMutations !== this.mutations) {
        live = this.liveBlobNames();
        seenMutations = this.mutations;
      }
      return live.has(name) || this.writing.has(name);
    };
    let removed = 0;
    let shards: string[] = [];
    try {
      shards = await readdir(this.blobDir);
    } catch {
      return 0;
    }
    for (const shard of shards) {
      const shardDir = path.join(this.blobDir, shard);
      let files: string[] = [];
      try {
        files = await readdir(shardDir);
      } catch {
        continue;
      }
      for (const f of files) {
        const file = path.join(shardDir, f);
        if (f.endsWith('.tmp')) {
          try {
            if (Date.now() - (await stat(file)).mtimeMs < 60 * 60 * 1000) continue;
          } catch {
            continue;
          }
          await unlink(file).catch(() => {});
          removed++;
          continue;
        }
        if (inUse(f)) continue;
        // Checked and marked in one step: a write of this content from now on waits for it.
        const p = unlink(file).catch(() => {});
        this.deleting.set(f, p);
        await p;
        if (this.deleting.get(f) === p) this.deleting.delete(f);
        removed++;
      }
    }
    return removed;
  }

  /**
   * Empties the store. Writes that arrive meanwhile wait until it is done, so they land in the
   * emptied store; one that was already under way may record an entry whose file has just been
   * deleted, which read() treats as a miss.
   */
  clear(): Promise<void> {
    if (this.clearingNow) return this.clearingNow;
    const run = (async () => {
      this.entries.clear();
      this.staged.clear();
      this.metaValue = emptyMeta();
      this.mutations++;
      this.dirty = true;
      await rm(this.blobDir, { recursive: true, force: true });
      await mkdir(this.blobDir, { recursive: true });
      // A request that was in flight may have recorded an entry while the files went.
      this.entries.clear();
      this.staged.clear();
      this.blobWrites.clear();
      this.mutations++;
      this.dirty = true;
      await this.flush();
    })().finally(() => {
      if (this.clearingNow === run) this.clearingNow = null;
    });
    this.clearingNow = run;
    return run;
  }
}
