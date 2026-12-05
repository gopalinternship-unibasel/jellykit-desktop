import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { REPO_URL, SITE_ORIGIN } from '../shared/constants';
import { parseRouteTree } from '../shared/refs';
import { SiteFetcher, type UpstreamFetch } from '../main/cache/fetcher';
import { LibrarySync } from '../main/cache/library';
import { PACK_FORMAT, PACK_MANIFEST_FILE, SitePack, encodePack, packFileName, storeEntries, type PackManifest } from '../main/cache/pack';
import { CacheStore } from '../main/cache/store';

/**
 * Makes the English pack (see src/main/cache/pack.ts) with the app's own download code, run in
 * plain Node instead of Electron: every English page of the site and everything those pages
 * need, as the app would save them. Run by scripts/site-pack.mjs.
 */

const USER_AGENT = `jellykit-desktop-pack (+${REPO_URL})`;

/** GET without following redirects, through Node's fetch. */
const nodeUpstream: UpstreamFetch = async (url, opts) => {
  const res = await fetch(url, {
    redirect: 'manual',
    headers: { 'user-agent': USER_AGENT, ...opts.headers },
    signal: AbortSignal.timeout(opts.timeoutMs),
  });
  const headers: Record<string, string> = {};
  res.headers.forEach((value, name) => {
    headers[name.toLowerCase()] = value;
  });
  const body = Buffer.from(await res.arrayBuffer());
  const location = res.headers.get('location');
  const redirectTo = res.status >= 300 && res.status < 400 && location ? new URL(location, url).href : null;
  return { status: res.status, headers, body, redirectTo };
};

/** The build the site runs now, from its root route tree. */
export async function liveBuildId(): Promise<string | null> {
  const res = await nodeUpstream(`${SITE_ORIGIN}/__next._tree.txt`, { timeoutMs: 30_000, headers: { accept: '*/*' } });
  if (res.status !== 200) throw new Error(`The site answered HTTP ${res.status} for its route tree`);
  return parseRouteTree(res.body.toString('utf8')).buildId;
}

export interface MakeOptions {
  /** Folder the pack and its manifest are written to. */
  out: string;
  /** pdf.js files the app saves by name (scripts/pdfjs-files.mjs). */
  pdfjsFiles: string[];
  log?: (line: string) => void;
}

export async function makePack(opts: MakeOptions): Promise<PackManifest> {
  const log = opts.log ?? ((line: string) => console.log(line));
  const work = mkdtempSync(path.join(tmpdir(), 'jellykit-pack-'));
  try {
    const store = new CacheStore(work);
    await store.load();
    const fetcher = new SiteFetcher(store, nodeUpstream);
    let lastLog = 0;
    const library = new LibrarySync(store, fetcher, {
      pdfjsFiles: opts.pdfjsFiles,
      concurrency: 8,
      onProgress: (p) => {
        if (Date.now() - lastLog < 5000 && p.running) return;
        lastLog = Date.now();
        log(`  ${p.phase}: ${p.done} of ${p.total} files, ${(p.bytes / 1e6).toFixed(1)} MB`);
      },
    });
    const started = Date.now();
    log('Saving the English pages of the site...');
    await library.run({ languages: ['en'] });
    const meta = store.meta;
    if (library.progress.phase !== 'done' || !meta.complete || !meta.buildId) {
      throw new Error(`The English pages could not all be saved: ${library.progress.error ?? 'unknown reason'}; first missing: ${meta.missing.slice(0, 10).join(', ')}`);
    }
    await store.flush();
    log(`Saved build ${meta.buildId}: ${meta.routes.length} pages, ${store.size} files in ${Math.round((Date.now() - started) / 1000)} s.`);

    const entries = await storeEntries(store);
    const createdAt = new Date().toISOString();
    const file = await encodePack({ buildId: meta.buildId, languages: ['en'], createdAt }, entries);

    // Read the pack back the way the app does, and compare every answer with the saved one.
    const check = await SitePack.decode(file);
    if (check.size !== entries.length || check.buildId !== meta.buildId) throw new Error('The pack does not read back as written');
    for (const e of entries) {
      const answer = check.answer(e.key);
      if (!answer || answer.status !== e.status || !answer.body.equals(e.body)) throw new Error(`The pack reads back wrong for ${e.key}`);
    }

    const manifest: PackManifest = {
      format: PACK_FORMAT,
      language: 'en',
      buildId: meta.buildId,
      createdAt,
      file: packFileName(meta.buildId),
      size: file.length,
      sha256: createHash('sha256').update(file).digest('hex'),
      entries: entries.length,
      routes: meta.routes.length,
      bytes: entries.reduce((sum, e) => sum + e.body.length, 0),
    };
    mkdirSync(opts.out, { recursive: true });
    writeFileSync(path.join(opts.out, manifest.file), file);
    writeFileSync(path.join(opts.out, PACK_MANIFEST_FILE), JSON.stringify(manifest, null, 2) + '\n');
    log(`Wrote ${manifest.file}: ${(manifest.size / 1e6).toFixed(1)} MB (${(manifest.bytes / 1e6).toFixed(1)} MB unpacked), ${manifest.entries} files, sha256 ${manifest.sha256}.`);
    return manifest;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
