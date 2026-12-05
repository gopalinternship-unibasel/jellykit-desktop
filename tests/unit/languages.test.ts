import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SiteFetcher } from '../../src/main/cache/fetcher';
import { createSiteHandler } from '../../src/main/cache/handler';
import { LibrarySync } from '../../src/main/cache/library';
import { SitePack, encodePack, isValidKey, parseManifest, storeEntries, type PackEntry } from '../../src/main/cache/pack';
import { CacheStore } from '../../src/main/cache/store';
import { fakeSite, site, tempDir, tickingClock, type FakeFile } from './helpers';

let tmp: ReturnType<typeof tempDir>;
let n = 0;
beforeEach(() => {
  tmp = tempDir();
});
afterEach(() => tmp.cleanup());

/** Route tree of a page: root, then one node per name, then __PAGE__. */
const pageTree = (buildId: string, names: string[]) => {
  let node: object = { name: '__PAGE__', param: null, slots: null };
  for (const name of [...names].reverse()) node = { name, param: null, slots: { children: node } };
  return '0:' + JSON.stringify({ buildId, tree: { name: '', param: null, slots: { children: node } } }) + '\n';
};

/**
 * A miniature of the real site in three languages: English at the root, German under /de/ and
 * French under /fr/. Every page links to its German version (the site's language menu), and the
 * German pages need a chunk of their own.
 */
function multiSite(buildId: string, chunk: string): Record<string, FakeFile> {
  const page = (name: string, lang: string) => ({
    body:
      `<html lang="${lang}"><link rel="stylesheet" href="/_next/static/css/main.css"><script src="/_next/static/chunks/${chunk}.js"></script>` +
      (lang === 'de' ? `<script src="/_next/static/chunks/${chunk}-de.js"></script>` : '') +
      `<a href="/de/tools/a/">Deutsch</a><script>self.__next_f.push([1,"0:{\\"P\\":null,\\"b\\":\\"${buildId}\\"}"])</script>${name}</html>`,
    type: 'text/html',
  });
  const routes: Array<[string, string, string[]]> = [
    ['/', 'en', []],
    ['/tools/a/', 'en', ['tools', 'a']],
    ['/recent/', 'en', ['recent']],
    ['/favorites/', 'en', ['favorites']],
    ['/settings/', 'en', ['settings']],
    ['/de/', 'de', ['de']],
    ['/de/tools/a/', 'de', ['de', 'tools', 'a']],
    ['/fr/', 'fr', ['fr']],
    ['/fr/tools/a/', 'fr', ['fr', 'tools', 'a']],
  ];
  const files: Record<string, FakeFile> = {
    '/sitemap.xml': {
      body: '<urlset>' + ['/', '/tools/a/', '/de/', '/de/tools/a/', '/fr/', '/fr/tools/a/'].map((r) => `<url><loc>https://jellykit.site${r}</loc></url>`).join('') + '</urlset>',
      type: 'application/xml',
    },
    '/llms.txt': { body: '## Tools', type: 'text/plain' },
    '/_next/static/css/main.css': { body: 'body{}', type: 'text/css' },
    [`/_next/static/chunks/${chunk}.js`]: { body: 'app', type: 'application/javascript' },
    [`/_next/static/chunks/${chunk}-de.js`]: { body: 'de', type: 'application/javascript' },
  };
  for (const [route, lang, names] of routes) {
    files[route] = page(route, lang);
    files[route + 'index.txt'] = { body: `rsc ${route}`, type: 'text/plain' };
    files[route + '__next._full.txt'] = { body: `rsc ${route}`, type: 'text/plain' };
    files[route + '__next._tree.txt'] = { body: pageTree(buildId, names), type: 'text/plain' };
  }
  return files;
}

async function setup(files: Record<string, FakeFile>) {
  const now = tickingClock();
  const store = new CacheStore(path.join(tmp.dir, `store-${++n}`), now);
  await store.load();
  const web = fakeSite(files);
  const fetcher = new SiteFetcher(store, web.upstream);
  const library = new LibrarySync(store, fetcher, { pdfjsFiles: [], now, retryDelayMs: 1, timeoutMs: 1000, concurrency: 4 });
  return { store, web, fetcher, library };
}

/** An English pack made the way the workflow makes it: an English-only download, then every saved answer. */
async function englishPack(files: Record<string, FakeFile>, buildId: string): Promise<SitePack> {
  const maker = await setup(files);
  await maker.library.run({ languages: ['en'] });
  expect(maker.store.meta.complete).toBe(true);
  return SitePack.decode(await encodePack({ buildId, languages: ['en'], createdAt: '2026-12-04T10:00:00Z' }, await storeEntries(maker.store)));
}

const isLang = (lang: string) => (key: string) => key === `/${lang}/` || key.startsWith(`/${lang}/`);

describe('languages of the offline copy', () => {
  it('saves only the chosen languages and asks the site for nothing else', async () => {
    const { store, library, web } = await setup(multiSite('B1', 'app'));
    await library.run({ languages: ['en'] });
    expect(library.progress.phase).toBe('done');
    expect(store.meta.complete).toBe(true);
    expect(store.meta.languages).toEqual(['en']);
    expect(store.meta.siteLanguages).toEqual(['en', 'de', 'fr']);
    expect(store.meta.englishFrom).toBe('site');
    // The link to the German page in every English page is not followed.
    expect(web.keysRequested().filter((k) => isLang('de')(k) || isLang('fr')(k))).toEqual([]);
    expect(store.meta.routes.some((r) => r.startsWith('/de/'))).toBe(false);
    expect(store.get('/_next/static/chunks/app-de.js')).toBeUndefined();
  });

  it('takes the English pages from the pack, without a single request to the site', async () => {
    const pack = await englishPack(multiSite('B1', 'app'), 'B1');
    const { store, library, web, fetcher } = await setup(multiSite('B1', 'app'));
    await library.run({ languages: ['en'], pack });
    expect(library.progress.phase).toBe('done');
    expect(web.calls.length).toBe(0);
    expect(library.progress.fromSite).toBe(0);
    expect(library.progress.fromPack).toBe(pack.size);
    expect(store.meta).toMatchObject({ complete: true, buildId: 'B1', languages: ['en'], englishFrom: 'github', siteLanguages: ['en', 'de', 'fr'] });

    // Offline, the English pages open; a German page gets the app's page that says German is not saved.
    web.setDown(true);
    const handle = createSiteHandler({ store, fetcher, network: { isOnline: () => false, workOffline: () => false }, passThrough: () => Promise.reject(new Error('offline')) });
    const english = await handle(new Request(site('/tools/a/'), { headers: { accept: 'text/html' } }));
    expect(english.status).toBe(200);
    const german = await handle(new Request(site('/de/tools/a/'), { headers: { accept: 'text/html' } }));
    expect(german.status).toBe(503);
    expect(await german.text()).toContain('the German pages are not saved on this computer');
  });

  it('adds a language from the site and keeps the saved English pages as they are', async () => {
    const pack = await englishPack(multiSite('B1', 'app'), 'B1');
    const { store, library, web } = await setup(multiSite('B1', 'app'));
    await library.run({ languages: ['en'], pack });
    const english = store.get('/tools/a/');

    await library.run({ languages: ['en', 'de'], reuse: ['en'] });
    expect(library.progress.phase).toBe('done');
    expect(store.meta).toMatchObject({ complete: true, buildId: 'B1', languages: ['en', 'de'], englishFrom: 'github' });
    const asked = web.keysRequested();
    // Only German pages, the German chunk and the sitemap come from the site; the saved shared
    // files (llms.txt and the like) are of the same version and are kept as they are.
    expect(asked.filter((k) => !isLang('de')(k))).toEqual(['/sitemap.xml', '/_next/static/chunks/app-de.js']);
    expect(asked).toContain('/de/tools/a/');
    expect(asked.some(isLang('fr'))).toBe(false);
    expect(store.get('/tools/a/')).toBe(english);
    expect(store.get('/de/tools/a/')?.s).toBe(200);
    expect(store.get('/_next/static/chunks/app-de.js')?.s).toBe(200);
  });

  it('drops the pages of a language that a later run leaves out', async () => {
    const { store, library } = await setup(multiSite('B1', 'app'));
    await library.run({ languages: ['en', 'de'] });
    expect(store.get('/de/tools/a/')?.s).toBe(200);
    await library.run({ languages: ['en'], reuse: ['en'] });
    expect(store.meta.languages).toEqual(['en']);
    expect(store.get('/de/tools/a/')).toBeUndefined();
    expect(store.get('/de/tools/a/index.txt')).toBeUndefined();
    expect(store.get('/tools/a/')?.s).toBe(200);
  });

  it('updates English from a pack of the new version and German from the site, in one step', async () => {
    const { store, library, web } = await setup(multiSite('B1', 'app'));
    await library.run({ languages: ['en', 'de'] });
    // The site is deployed again, and the pack on GitHub has caught up with it.
    const next = multiSite('B2', 'app2');
    const pack = await englishPack(next, 'B2');
    for (const key of Object.keys(web.files)) delete web.files[key];
    Object.assign(web.files, next);
    store.noteLiveBuild('B2');
    expect(store.updatePending).toBe(true);
    const before = web.calls.length;

    await library.run({ languages: ['en', 'de'], pack });
    expect(library.progress.phase).toBe('done');
    expect(store.meta).toMatchObject({ complete: true, buildId: 'B2', liveBuildId: 'B2', languages: ['en', 'de'], englishFrom: 'github' });
    const asked = web.calls.slice(before).map((c) => c.key);
    expect(asked.some((k) => k === '/' || k.startsWith('/tools/'))).toBe(false);
    expect(asked).toContain('/de/tools/a/');
    expect((await store.read('/de/tools/a/'))?.body.toString()).toContain('app2-de.js');
    expect((await store.read('/tools/a/'))?.body.toString()).toContain('app2.js');
    // The old version's build files are gone.
    expect(store.get('/_next/static/chunks/app.js')).toBeUndefined();
    expect(store.get('/_next/static/chunks/app-de.js')).toBeUndefined();
  });

  it('does not mix a pack of one version with pages of another', async () => {
    const pack = await englishPack(multiSite('B1', 'app'), 'B1');
    const { store, library, web } = await setup(multiSite('B1', 'app'));
    await library.run({ languages: ['en'], pack });
    // The site moves on, but the pack is still of the old version.
    for (const key of Object.keys(web.files)) delete web.files[key];
    Object.assign(web.files, multiSite('B2', 'app2'));
    store.noteLiveBuild('B2');

    await library.run({ languages: ['en', 'de'], pack });
    expect(library.progress.phase).toBe('error');
    expect(library.progress.error).toMatch(/being updated/);
    // The saved copy is the one it was: English of the old version, no German.
    expect(store.meta).toMatchObject({ complete: true, buildId: 'B1', languages: ['en'] });
    expect(store.get('/de/tools/a/')).toBeUndefined();
    expect((await store.read('/tools/a/'))?.body.toString()).toContain('app.js');
  });

  it('installs a pack that is a version behind the site, and keeps the site’s version as the live one', async () => {
    const pack = await englishPack(multiSite('B1', 'app'), 'B1');
    const { store, library, fetcher } = await setup(multiSite('B2', 'app2'));
    // The window shows the site meanwhile, which is on the newer version.
    const running = library.run({ languages: ['en'], pack });
    await fetcher.fetchKey('/__next._tree.txt', { timeoutMs: 1000, conditional: false, fromWindow: true });
    await running;
    expect(library.progress.phase).toBe('done');
    expect(store.meta).toMatchObject({ complete: true, buildId: 'B1', liveBuildId: 'B2', englishFrom: 'github' });
    expect(store.meta.liveSince).not.toBeNull();
    expect(store.updatePending).toBe(true);
  });

  it('removes the keys of one language from the saved copy and the staging area', async () => {
    const { store, library } = await setup(multiSite('B1', 'app'));
    await library.run({ languages: ['en', 'de', 'fr'] });
    const removed = store.removeKeys((key) => key.startsWith('/fr/'));
    expect(removed).toBeGreaterThan(0);
    expect(store.keys().some((k) => k.startsWith('/fr/'))).toBe(false);
    expect(store.get('/de/')?.s).toBe(200);
  });

  it('reads the languages of an index written before languages were kept', async () => {
    const dir = path.join(tmp.dir, 'legacy');
    const legacy = new CacheStore(dir);
    await legacy.load();
    writeFileSync(
      path.join(dir, 'index.json'),
      JSON.stringify({ version: 1, meta: { buildId: 'B1', liveBuildId: 'B1', liveSince: null, syncedAt: 1, complete: true, routes: ['/', '/zh/', '/de/tools/a/'], missing: [] }, entries: {} }),
    );
    const store = new CacheStore(dir);
    await store.load();
    expect(store.meta.languages).toEqual(['en', 'de', 'zh']);
    expect(store.meta.englishFrom).toBe('site');
    expect(store.meta.siteLanguages).toEqual(['en', 'de', 'zh']);
  });

  it('counts three-letter language folders as languages, also in an older index', async () => {
    const write = (dir: string, meta: object) => {
      writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ version: 1, meta: { buildId: 'B1', liveBuildId: 'B1', liveSince: null, syncedAt: 1, complete: true, missing: [], ...meta }, entries: {} }));
    };
    const routes = ['/', '/pdf/', '/de/', '/bho/', '/mai/tools/a/'];
    // Before languages were kept: every language comes from the routes, /pdf/ stays English.
    const a = path.join(tmp.dir, 'before-languages');
    await new CacheStore(a).load();
    write(a, { routes });
    const first = new CacheStore(a);
    await first.load();
    expect(first.meta.languages).toEqual(['en', 'bho', 'de', 'mai']);
    // Kept by a version that counted /bho/ and /mai/ as English: they were saved with English.
    const b = path.join(tmp.dir, 'two-letter-rule');
    await new CacheStore(b).load();
    write(b, { routes, languages: ['en', 'de'], siteLanguages: ['en', 'de'], englishFrom: 'github' });
    const second = new CacheStore(b);
    await second.load();
    expect(second.meta.languages).toEqual(['en', 'bho', 'de', 'mai']);
    expect(second.meta.threeLetterLanguages).toBe(true);
    // Written by this version: its list is taken as it is (a language whose download did not
    // finish is not added because its routes are listed).
    write(b, { routes, languages: ['en', 'de'], siteLanguages: ['en', 'de'], englishFrom: 'github', threeLetterLanguages: true });
    const third = new CacheStore(b);
    await third.load();
    expect(third.meta.languages).toEqual(['en', 'de']);
  });
});

describe('the English pack', () => {
  const entry = (patch: Partial<PackEntry>): PackEntry => ({
    key: '/a/',
    status: 200,
    contentType: 'text/html',
    etag: null,
    location: null,
    headers: null,
    body: Buffer.from('a'),
    ...patch,
  });
  const info = { buildId: 'B1', languages: ['en'], createdAt: '2026-12-04T10:00:00Z' };

  it('keeps every answer, its headers and redirects, and stores equal bodies once', async () => {
    const file = await encodePack(info, [
      entry({ key: '/a/', etag: '"x"', headers: { 'x-frame-options': 'DENY', 'set-cookie': 'no' } }),
      entry({ key: '/a/index.txt', contentType: 'text/plain' }),
      entry({ key: '/old/', status: 308, location: '/new/?q=1', body: Buffer.alloc(0) }),
      entry({ key: '/missing.js', status: 404, body: Buffer.from('nf') }),
    ]);
    const pack = await SitePack.decode(file);
    expect(pack.buildId).toBe('B1');
    expect(pack.size).toBe(4);
    const a = pack.answer('/a/')!;
    expect(a).toMatchObject({ status: 200, redirectTo: null });
    expect(a.headers).toEqual({ 'content-type': 'text/html', etag: '"x"', 'x-frame-options': 'DENY' });
    expect(pack.answer('/a/index.txt')!.body.toString()).toBe('a');
    expect(pack.answer('/old/')).toMatchObject({ status: 308, redirectTo: 'https://jellykit.site/new/?q=1' });
    expect(pack.answer('/missing.js')!.status).toBe(404);
    expect(pack.answer('/nothing/')).toBeNull();
  });

  it('refuses a damaged or foreign file', async () => {
    await expect(SitePack.decode(Buffer.from('not gzip'))).rejects.toThrow(/damaged/);
    await expect(SitePack.decode(gzipSync(Buffer.from('JKPACK9\n0000')))).rejects.toThrow(/not a pack/);
    const good = await encodePack(info, [entry({})]);
    await expect(SitePack.decode(good.subarray(0, good.length - 20))).rejects.toThrow(/damaged/);
  });

  it('refuses entries the saved copy must never hold', async () => {
    for (const bad of [
      entry({ key: 'a/' }),
      entry({ key: '/a/../b/' }),
      entry({ key: '/a\\b' }),
      entry({ status: 307, location: '//evil.example/', body: Buffer.alloc(0) }),
      entry({ status: 307, location: 'https://evil.example/', body: Buffer.alloc(0) }),
      entry({ status: 500 }),
      entry({ contentType: 'text/html\r\nset-cookie: x' }),
    ]) {
      await expect(SitePack.decode(await encodePack(info, [bad])), JSON.stringify(bad.key + bad.location + bad.status)).rejects.toThrow();
    }
    expect(isValidKey('/tools/x/__next.tools.$d$tool.txt')).toBe(true);
    expect(isValidKey('/tools/a b/')).toBe(true);
    expect(isValidKey('/a/./b/')).toBe(false);
  });

  it('reads only a manifest it can trust', () => {
    const good = { format: 1, language: 'en', buildId: 'B1', createdAt: '2026-12-04T10:00:00Z', file: 'pack-en-B1.bin', size: 10, sha256: 'a'.repeat(64), entries: 1, routes: 1, bytes: 1 };
    expect(parseManifest(good)).toEqual(good);
    for (const patch of [{ format: 2 }, { language: 'de' }, { file: '../x.bin' }, { file: 'pack-en-B1.bin?x' }, { sha256: 'xyz' }, { size: -1 }, { buildId: 'a/b' }, { createdAt: 'soon' }]) {
      expect(() => parseManifest({ ...good, ...patch }), JSON.stringify(patch)).toThrow();
    }
  });
});
