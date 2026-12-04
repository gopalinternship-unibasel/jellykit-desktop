import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SiteFetcher } from '../../src/main/cache/fetcher';
import { createSiteHandler } from '../../src/main/cache/handler';
import { LibrarySync } from '../../src/main/cache/library';
import { CacheStore } from '../../src/main/cache/store';
import { fakeSite, site, tempDir, tickingClock, type FakeFile } from './helpers';

let tmp: ReturnType<typeof tempDir>;
beforeEach(() => {
  tmp = tempDir();
});
afterEach(() => tmp.cleanup());

const tree = (buildId: string, tool: string) =>
  '0:' +
  JSON.stringify({
    buildId,
    tree: {
      name: '',
      param: null,
      slots: { children: { name: 'tools', param: null, slots: { children: { name: 'tool', param: { type: 'd', key: tool }, slots: { children: { name: '__PAGE__', param: null, slots: null } } } } } },
    },
  }) +
  '\n';

/** Route tree of a page without parameters: root, then one node per name, then __PAGE__. */
const pageTree = (buildId: string, names: string[]) => {
  let node: object = { name: '__PAGE__', param: null, slots: null };
  for (const name of [...names].reverse()) node = { name, param: null, slots: { children: node } };
  return '0:' + JSON.stringify({ buildId, tree: { name: '', param: null, slots: { children: node } } }) + '\n';
};

/** A miniature of the real site: a sitemap, pages, route payloads, chunks, a stylesheet with a font. */
function miniSite(buildId: string, chunk: string): Record<string, FakeFile> {
  // Like the real pages, each one names its build in its inline data: \"b\":\"<id>\".
  const page = (name: string) => ({
    body: `<html><link rel="stylesheet" href="/_next/static/css/main.css"><script src="/_next/static/chunks/${chunk}.js"></script><script>self.__next_f.push([1,"0:{\\"P\\":null,\\"b\\":\\"${buildId}\\"}"])</script>${name}</html>`,
    type: 'text/html',
    etag: `"${buildId}-${name}"`,
  });
  const files: Record<string, FakeFile> = {
    '/sitemap.xml': {
      body: '<urlset><url><loc>https://jellykit.site/</loc></url><url><loc>https://jellykit.site/tools/a/</loc></url><url><loc>https://jellykit.site/tools/b/</loc></url></urlset>',
      type: 'application/xml',
    },
    '/': page('home'),
    '/recent/': page('recent'),
    '/favorites/': page('favorites'),
    '/settings/': page('settings'),
    '/llms.txt': { body: '## Tools\n### Images (1)\n- [A](https://jellykit.site/tools/a/): a', type: 'text/plain' },
    '/_next/static/css/main.css': { body: '@font-face{src:url(../media/inter.woff2)}', type: 'text/css' },
    '/_next/static/media/inter.woff2': { body: 'FONT', type: 'font/woff2' },
    [`/_next/static/chunks/${chunk}.js`]: { body: `import("static/chunks/${chunk}-lazy.js");const w="/vendor/pdfjs/pdf.worker.min.mjs"`, type: 'application/javascript' },
    [`/_next/static/chunks/${chunk}-lazy.js`]: { body: 'lazy', type: 'application/javascript' },
    '/vendor/pdfjs/pdf.worker.min.mjs': { body: 'worker', type: 'text/javascript' },
    '/vendor/pdfjs/cmaps/78-H.bcmap': { body: 'CMAP', type: 'application/octet-stream' },
  };
  // Like the real site, every route other than /404/ has its three payload files, while some
  // of its segment files do not exist (they answer 404, which is not a failure).
  for (const [route, names] of [
    ['/', []],
    ['/recent/', ['recent']],
    ['/favorites/', ['favorites']],
    ['/settings/', ['settings']],
  ] as const) {
    files[route + 'index.txt'] = { body: `rsc ${route}`, type: 'text/plain' };
    files[route + '__next._full.txt'] = { body: `rsc ${route}`, type: 'text/plain' };
    files[route + '__next._tree.txt'] = { body: pageTree(buildId, [...names]), type: 'text/plain' };
    files[route + `__next.${[...names, '__PAGE__'].join('.')}.txt`] = { body: `page ${route}`, type: 'text/plain' };
  }
  for (const tool of ['a', 'b']) {
    const route = `/tools/${tool}/`;
    files[route] = page(tool);
    files[route + 'index.txt'] = { body: `rsc ${tool}`, type: 'text/plain' };
    files[route + '__next._full.txt'] = { body: `rsc ${tool}`, type: 'text/plain' };
    files[route + '__next._tree.txt'] = { body: tree(buildId, tool), type: 'text/plain' };
    files[route + '__next.tools.txt'] = { body: 'seg', type: 'text/plain' };
    files[route + '__next.tools.$d$tool.txt'] = { body: 'seg', type: 'text/plain' };
    files[route + '__next.tools.$d$tool.__PAGE__.txt'] = { body: `page ${tool}`, type: 'text/plain' };
  }
  return files;
}

async function setup(files: Record<string, FakeFile>) {
  const now = tickingClock();
  const store = new CacheStore(tmp.dir, now);
  await store.load();
  const web = fakeSite(files);
  /** Called with the key of every request before it is answered. */
  const watch: { onRequest: ((key: string) => void) | null } = { onRequest: null };
  const fetcher = new SiteFetcher(store, (url, opts) => {
    watch.onRequest?.(decodeURIComponent(new URL(url).pathname));
    return web.upstream(url, opts);
  });
  const library = new LibrarySync(store, fetcher, { pdfjsFiles: ['cmaps/78-H.bcmap', 'wasm/absent.wasm'], now, retryDelayMs: 1, timeoutMs: 1000, concurrency: 4 });
  return { store, web, fetcher, library, watch };
}

/** Replaces the fake site's files, as a new deployment does. */
function deploy(web: ReturnType<typeof fakeSite>, files: Record<string, FakeFile>) {
  for (const key of Object.keys(web.files)) delete web.files[key];
  Object.assign(web.files, files);
}

const OLD = 'build-000001';
const NEW = 'build-000002';

function handlerFor(ctx: Awaited<ReturnType<typeof setup>>, online: () => boolean) {
  return createSiteHandler({
    store: ctx.store,
    fetcher: ctx.fetcher,
    network: { isOnline: online, workOffline: () => false },
    passThrough: () => Promise.reject(new Error('offline')),
    timeouts: { failureWindow: 0 },
  });
}

const get = async (handle: (r: Request) => Promise<Response>, key: string) => {
  const res = await handle(new Request(site(key), { headers: { accept: key.endsWith('/') ? 'text/html' : '*/*' } }));
  return { status: res.status, text: await res.text() };
};

describe('offline library download', () => {
  it('saves every page and everything the pages need', async () => {
    const { store, library } = await setup(miniSite('B1', 'app'));
    await library.run({ force: false });

    expect(library.progress.phase).toBe('done');
    expect(library.progress.failed).toBe(0);
    expect(store.meta.complete).toBe(true);
    expect(store.meta.buildId).toBe('B1');
    expect(store.meta.routes).toEqual(['/', '/tools/a/', '/tools/b/', '/recent/', '/favorites/', '/settings/', '/404/']);
    expect(library.routesCached()).toBe(6); // every route except /404/, which this site does not have

    for (const key of [
      '/tools/a/',
      '/tools/a/index.txt',
      '/tools/a/__next._tree.txt',
      '/tools/a/__next._full.txt',
      '/tools/a/__next.tools.$d$tool.__PAGE__.txt',
      '/tools/b/__next.tools.txt',
      '/_next/static/chunks/app.js',
      '/_next/static/chunks/app-lazy.js', // found inside a chunk, by its relative name
      '/_next/static/css/main.css',
      '/_next/static/media/inter.woff2', // found through url() in the stylesheet
      '/vendor/pdfjs/pdf.worker.min.mjs',
      '/vendor/pdfjs/cmaps/78-H.bcmap', // pdf.js files are loaded by computed name
      '/llms.txt',
    ]) {
      expect(store.get(key)?.s, key).toBe(200);
    }
    // A file that does not exist upstream is remembered as such, not treated as a failure.
    expect(store.get('/vendor/pdfjs/wasm/absent.wasm')?.s).toBe(404);
  });

  it('makes the whole site usable with the network gone', async () => {
    const { store, library, fetcher, web } = await setup(miniSite('B1', 'app'));
    await library.run({ force: false });
    web.setDown(true);
    const before = web.calls.length;
    const handle = createSiteHandler({
      store,
      fetcher,
      network: { isOnline: () => false, workOffline: () => false },
      passThrough: () => Promise.reject(new Error('offline')),
    });
    for (const key of ['/', '/tools/a/', '/tools/b/index.txt', '/_next/static/chunks/app-lazy.js', '/_next/static/media/inter.woff2', '/vendor/pdfjs/cmaps/78-H.bcmap']) {
      const res = await handle(new Request(site(key), { headers: { accept: key.endsWith('/') ? 'text/html' : '*/*' } }));
      expect(res.status, key).toBe(200);
    }
    const head = await handle(new Request(site('/tools/b/'), { method: 'HEAD' }));
    expect(head.status).toBe(200);
    expect(web.calls.length).toBe(before);
  });

  it('downloads almost nothing the second time', async () => {
    const { library, web } = await setup(miniSite('B1', 'app'));
    await library.run({ force: false });
    const first = web.calls.length;
    await library.run({ force: false });
    const second = web.calls.slice(first);
    expect(library.progress.phase).toBe('done');
    // Build files are not requested again at all.
    expect(second.some((c) => c.key.startsWith('/_next/static/'))).toBe(false);
    // Pages are re-checked with a conditional request.
    expect(second.find((c) => c.key === '/tools/a/')?.headers['if-none-match']).toBe('"B1-a"');
  });

  it('reports an incomplete library when a page cannot be fetched', async () => {
    const files = miniSite('B1', 'app');
    files['/tools/b/'] = { body: 'boom', type: 'text/html', status: 500 };
    const { store, library } = await setup(files);
    await library.run({ force: false });
    expect(library.progress.phase).toBe('error');
    expect(library.progress.error).toMatch(/could not be downloaded/);
    expect(store.meta.complete).toBe(false);
    expect(store.meta.missing).toContain('/tools/b/');
    expect(store.meta.buildId).toBeNull();
    expect(store.get('/tools/a/')?.s).toBe(200);
  });

  it('reports a clear error when the site map cannot be read', async () => {
    const { library, web } = await setup({});
    web.setDown(true);
    await library.run({ force: false });
    expect(library.progress.phase).toBe('error');
    expect(library.progress.running).toBe(false);
  });

  it('drops the files of a replaced build and keeps the new ones', async () => {
    const { store, library, web } = await setup(miniSite('B1', 'app'));
    await library.run({ force: false });
    expect(store.has('/_next/static/chunks/app.js')).toBe(true);

    const next = miniSite('B2', 'next');
    for (const key of Object.keys(web.files)) delete web.files[key];
    Object.assign(web.files, next);
    await library.run({ force: false });

    expect(library.progress.phase).toBe('done');
    expect(store.meta.buildId).toBe('B2');
    expect(store.has('/_next/static/chunks/app.js')).toBe(false);
    expect(store.has('/_next/static/chunks/app-lazy.js')).toBe(false);
    expect(store.get('/_next/static/chunks/next.js')?.s).toBe(200);
    expect(store.get('/_next/static/chunks/next-lazy.js')?.s).toBe(200);
    expect((await store.read('/tools/a/'))?.body.toString()).toContain('next.js');
  });

  it('keeps a file the window fetched that the scan did not find', async () => {
    const { store, library, fetcher, web } = await setup(miniSite('B1', 'app'));
    web.files['/_next/static/chunks/runtime-only.js'] = { body: 'x', type: 'application/javascript' };
    await library.run({ force: false });
    await fetcher.fetchKey('/_next/static/chunks/runtime-only.js', { timeoutMs: 1000, conditional: false });
    await library.run({ force: false });
    expect(store.get('/_next/static/chunks/runtime-only.js')?.s).toBe(200);
  });

  it('can be cancelled and run again', async () => {
    const { store, library, web } = await setup(miniSite('B1', 'app'));
    web.setDelay(15);
    const running = library.run({ force: false });
    await new Promise((r) => setTimeout(r, 40));
    library.cancel();
    await running;
    expect(library.progress.phase).toBe('cancelled');
    expect(store.meta.complete).toBe(false);

    web.setDelay(0);
    await library.run({ force: false });
    expect(library.progress.phase).toBe('done');
    expect(store.meta.complete).toBe(true);
  });

  it('runs once when started twice', async () => {
    const { library, web } = await setup(miniSite('B1', 'app'));
    await Promise.all([library.run({ force: false }), library.run({ force: false })]);
    expect(web.calls.filter((c) => c.key === '/sitemap.xml').length).toBe(1);
  });
});

describe('updating a saved copy when the site is redeployed', () => {
  it('leaves the saved copy untouched when the update is interrupted, and switches over once it finishes', async () => {
    const ctx = await setup(miniSite(OLD, 'app'));
    const { store, library, web, watch } = ctx;
    await library.run({ force: false });
    expect(store.meta.buildId).toBe(OLD);

    deploy(web, miniSite(NEW, 'next'));
    // Stop the update part-way: pages of the new build have arrived, its files have not all.
    watch.onRequest = (key) => {
      if (key === '/tools/b/index.txt') library.cancel();
    };
    await library.run({ force: false });
    watch.onRequest = null;

    expect(library.progress.phase).toBe('cancelled');
    expect(store.meta.complete).toBe(true);
    expect(store.meta.buildId).toBe(OLD);
    expect(store.updatePending).toBe(true);
    expect(store.stagedSize).toBeGreaterThan(0);

    // Without a connection every page is still the old build, with the old build's files.
    web.setDown(true);
    const offline = handlerFor(ctx, () => false);
    for (const route of ['/', '/tools/a/', '/tools/b/', '/recent/']) {
      const page = await get(offline, route);
      expect(page.status, route).toBe(200);
      expect(page.text, route).toContain('chunks/app.js');
      expect(page.text, route).toContain(OLD);
    }
    expect((await get(offline, '/_next/static/chunks/app.js')).status).toBe(200);
    expect((await get(offline, '/_next/static/chunks/app-lazy.js')).status).toBe(200);
    expect((await get(offline, '/tools/a/__next._tree.txt')).text).toContain(OLD);

    // Back online the update runs to the end and the saved copy becomes the new build.
    web.setDown(false);
    await library.run({ force: false });
    expect(library.progress.phase).toBe('done');
    expect(store.meta.buildId).toBe(NEW);
    expect(store.updatePending).toBe(false);
    expect(store.stagedSize).toBe(0);
    web.setDown(true);
    for (const route of ['/', '/tools/a/', '/tools/b/']) {
      const page = await get(offline, route);
      expect(page.text, route).toContain('chunks/next.js');
      expect(page.text, route).toContain(NEW);
    }
    expect((await get(offline, '/_next/static/chunks/next-lazy.js')).status).toBe(200);
    expect(store.has('/_next/static/chunks/app.js')).toBe(false);
  });

  it('shows the new build while online without changing what is saved', async () => {
    const ctx = await setup(miniSite(OLD, 'app'));
    const { store, library, web } = ctx;
    await library.run({ force: false });
    const next = miniSite(NEW, 'next');
    next['/vendor/pdfjs/pdf.worker.min.mjs'] = { body: 'worker of the new build', type: 'text/javascript', etag: '"w2"' };
    deploy(web, next);

    let connected = true;
    const handle = handlerFor(ctx, () => connected);
    const first = await get(handle, '/tools/a/');
    expect(first.text).toContain('chunks/next.js');
    expect(store.updatePending).toBe(true);
    // Unhashed files follow the build the network delivers ...
    expect((await get(handle, '/vendor/pdfjs/pdf.worker.min.mjs')).text).toBe('worker of the new build');
    // ... and a repeat visit re-validates the staged version, not the saved one.
    const again = await get(handle, '/tools/a/');
    expect(again.text).toContain('chunks/next.js');
    expect(web.calls.filter((c) => c.key === '/tools/a/').at(-1)?.headers['if-none-match']).toBe(`"${NEW}-a"`);

    connected = false;
    web.setDown(true);
    const saved = await get(handle, '/tools/a/');
    expect(saved.text).toContain('chunks/app.js');
    expect((await get(handle, '/vendor/pdfjs/pdf.worker.min.mjs')).text).toBe('worker');
    expect((await get(handle, '/_next/static/chunks/app.js')).status).toBe(200);
    expect(store.meta.buildId).toBe(OLD);
  });

  it('keeps the saved copy complete when an update fails', async () => {
    const { store, library, web } = await setup(miniSite(OLD, 'app'));
    await library.run({ force: false });
    const routes = [...store.meta.routes];
    const next = miniSite(NEW, 'next');
    next['/tools/b/'] = { body: 'boom', type: 'text/html', status: 500 };
    deploy(web, next);

    await library.run({ force: false });
    expect(library.progress.phase).toBe('error');
    expect(store.meta.complete).toBe(true);
    expect(store.meta.buildId).toBe(OLD);
    expect(store.meta.routes).toEqual(routes);
    expect(store.meta.missing).toContain('/tools/b/');
    expect(store.updatePending).toBe(true);
    expect((await store.read('/tools/a/'))?.body.toString()).toContain('chunks/app.js');
    expect(library.routesCached()).toBe(6);
  });

  it('does not accept a download that mixes two builds', async () => {
    const { store, library, web } = await setup(miniSite(OLD, 'app'));
    await library.run({ force: false });
    const next = miniSite(NEW, 'next');
    next['/tools/b/__next._tree.txt'] = { body: tree('build-000003', 'b'), type: 'text/plain' };
    deploy(web, next);

    await library.run({ force: false });
    expect(library.progress.phase).toBe('error');
    expect(library.progress.error).toMatch(/being updated/);
    expect(store.meta.buildId).toBe(OLD);
    expect(store.meta.complete).toBe(true);
    expect((await store.read('/tools/b/'))?.body.toString()).toContain('chunks/app.js');
  });

  it('remembers staged files across a restart and does not delete their bodies', async () => {
    const ctx = await setup(miniSite(OLD, 'app'));
    await ctx.library.run({ force: false });
    deploy(ctx.web, miniSite(NEW, 'next'));
    await get(handlerFor(ctx, () => true), '/tools/a/');
    expect(ctx.store.getStaged('/tools/a/')).toBeDefined();
    await ctx.store.flush();

    const reopened = new CacheStore(tmp.dir);
    await reopened.load();
    expect(reopened.updatePending).toBe(true);
    await reopened.gc();
    expect((await reopened.read('/tools/a/', 'staged'))?.body.toString()).toContain('chunks/next.js');
    expect((await reopened.read('/tools/a/'))?.body.toString()).toContain('chunks/app.js');
  });

  it('writes straight to the saved copy while no complete copy exists yet', async () => {
    const ctx = await setup(miniSite(OLD, 'app'));
    const handle = handlerFor(ctx, () => true);
    await get(handle, '/tools/a/');
    deploy(ctx.web, miniSite(NEW, 'next'));
    await get(handle, '/tools/a/');
    expect(ctx.store.stagedSize).toBe(0);
    expect((await ctx.store.read('/tools/a/'))?.body.toString()).toContain('chunks/next.js');
  });

  it('keeps a new-build chunk the window fetched before the update download started', async () => {
    const ctx = await setup(miniSite(OLD, 'app'));
    await ctx.library.run({ force: false });
    const next = miniSite(NEW, 'next');
    // Loaded by computed name at run time, so the scan cannot find it.
    next['/_next/static/chunks/next-runtime.js'] = { body: 'runtime', type: 'application/javascript' };
    deploy(ctx.web, next);
    const online = handlerFor(ctx, () => true);
    await get(online, '/tools/a/');
    expect(ctx.store.updatePending).toBe(true);
    expect((await get(online, '/_next/static/chunks/next-runtime.js')).status).toBe(200);

    await ctx.library.run({ force: false });
    expect(ctx.library.progress.phase).toBe('done');
    expect(ctx.store.meta.buildId).toBe(NEW);
    expect(ctx.store.meta.liveSince).toBeNull();
    expect(ctx.store.get('/_next/static/chunks/next-runtime.js')?.s).toBe(200);
    expect(ctx.store.has('/_next/static/chunks/app.js')).toBe(false);
  });

  it('does not commit a download while the window stores a page of a third build', async () => {
    const ctx = await setup(miniSite(OLD, 'app'));
    await ctx.library.run({ force: false });
    deploy(ctx.web, miniSite(NEW, 'next'));
    const NEWER = 'build-000003';
    const online = handlerFor(ctx, () => true);
    let windowVisit: Promise<unknown> | null = null;
    ctx.watch.onRequest = (key) => {
      if (key === '/tools/b/index.txt' && !windowVisit) {
        // Another deployment lands after the download fetched /tools/a/, and the window loads it.
        const newer = miniSite(NEWER, 'newer');
        for (const key of ['/tools/a/', '/_next/static/chunks/newer.js', '/_next/static/chunks/newer-lazy.js']) ctx.web.files[key] = newer[key]!;
        windowVisit = get(online, '/tools/a/');
      }
    };
    await ctx.library.run({ force: false });
    ctx.watch.onRequest = null;
    await windowVisit;

    expect(ctx.library.progress.phase).toBe('error');
    expect(ctx.library.progress.error).toBe('the site was being updated while it was saved');
    expect(ctx.store.meta.buildId).toBe(OLD);
    expect(ctx.store.meta.complete).toBe(true);
    expect((await ctx.store.read('/tools/a/'))?.body.toString()).toContain(OLD);
    expect((await ctx.store.read('/tools/b/'))?.body.toString()).toContain(OLD);
  });

  it('ends "update pending" without a download when the site goes back to the saved build', async () => {
    const ctx = await setup(miniSite(OLD, 'app'));
    await ctx.library.run({ force: false });
    deploy(ctx.web, miniSite(NEW, 'next'));
    await get(handlerFor(ctx, () => true), '/tools/a/');
    expect(ctx.store.updatePending).toBe(true);

    deploy(ctx.web, miniSite(OLD, 'app'));
    const before = ctx.web.calls.length;
    expect(await ctx.fetcher.checkLiveBuild(1000)).toBe(OLD);
    expect(ctx.web.calls.slice(before).map((c) => c.key)).toEqual(['/__next._tree.txt']);
    expect(ctx.store.updatePending).toBe(false);
    expect(ctx.store.meta.liveBuildId).toBe(OLD);
    expect(ctx.store.meta.buildId).toBe(OLD);

    // A fresh answer from another build keeps (or puts) the update pending.
    deploy(ctx.web, miniSite(NEW, 'next'));
    expect(await ctx.fetcher.checkLiveBuild(1000)).toBe(NEW);
    expect(ctx.store.updatePending).toBe(true);
  });

  it('stages a file the saved copy does not have while an update is pending', async () => {
    const ctx = await setup(miniSite(OLD, 'app'));
    await ctx.library.run({ force: false });
    const next = miniSite(NEW, 'next');
    next['/tools/c/'] = { ...next['/tools/a/']!, etag: '"c"' };
    deploy(ctx.web, next);
    const diskBefore = ctx.store.stats().diskBytes;
    const online = handlerFor(ctx, () => true);
    await get(online, '/tools/a/');
    expect((await get(online, '/tools/c/')).status).toBe(200);
    expect(ctx.store.has('/tools/c/')).toBe(false);
    expect(ctx.store.getStaged('/tools/c/')).toBeDefined();
    // Staged bodies take disk space too.
    expect(ctx.store.stats().diskBytes).toBeGreaterThan(diskBefore);
  });

  it('keeps a forced download forced when it goes round again', async () => {
    const ctx = await setup(miniSite(OLD, 'app'));
    await ctx.library.run({ force: false });
    const next = miniSite(NEW, 'next');
    next['/tools/b/__next._tree.txt'] = { body: tree('build-000003', 'b'), type: 'text/plain' };
    deploy(ctx.web, next);
    const before = ctx.web.calls.length;
    await ctx.library.run({ force: true });
    const calls = ctx.web.calls.slice(before);
    // Both passes download the build file again and send no conditional requests.
    expect(calls.filter((c) => c.key === '/_next/static/chunks/next.js').length).toBe(2);
    expect(calls.some((c) => c.headers['if-none-match'])).toBe(false);
  });
});

describe('what a complete download needs', () => {
  it('tolerates files the site does not have, like the real site', async () => {
    const { store, library } = await setup(miniSite('B1', 'app'));
    await library.run({ force: false });
    expect(library.progress.phase).toBe('done');
    expect(store.meta.complete).toBe(true);
    // A segment file of a route and an unhashed asset that answer 404 are saved as such.
    expect(store.get('/recent/__next.recent.txt')?.s).toBe(404);
    expect(store.get('/vendor/pdfjs/wasm/absent.wasm')?.s).toBe(404);
    expect(store.get('/404/')?.s).toBe(404);
  });

  it('counts a hashed build file that does not answer 200 as missing', async () => {
    const files = miniSite('B1', 'app');
    delete files['/_next/static/chunks/app-lazy.js'];
    const ctx = await setup(files);
    await ctx.library.run({ force: false });
    expect(ctx.library.progress.phase).toBe('error');
    expect(ctx.store.meta.complete).toBe(false);
    expect(ctx.store.meta.missing).toEqual(['/_next/static/chunks/app-lazy.js']);

    // Once the file is there, the window gets it although a 404 was saved for it.
    ctx.web.files['/_next/static/chunks/app-lazy.js'] = { body: 'lazy', type: 'application/javascript' };
    const page = await get(handlerFor(ctx, () => true), '/_next/static/chunks/app-lazy.js');
    expect(page.status).toBe(200);
    expect(page.text).toBe('lazy');
  });

  it('counts a missing route payload as missing', async () => {
    const files = miniSite('B1', 'app');
    delete files['/tools/a/__next._full.txt'];
    delete files['/recent/index.txt'];
    const { store, library } = await setup(files);
    await library.run({ force: false });
    expect(library.progress.phase).toBe('error');
    expect(store.meta.missing.sort()).toEqual(['/recent/index.txt', '/tools/a/__next._full.txt']);
  });

  it('reports every failure, not only the first 200', async () => {
    const files = miniSite('B1', 'app');
    const gone = Array.from({ length: 210 }, (_, i) => `<url><loc>https://jellykit.site/gone-${i}/</loc></url>`).join('');
    files['/sitemap.xml'] = { body: files['/sitemap.xml']!.body.replace('</urlset>', gone + '</urlset>'), type: 'application/xml' };
    const { library } = await setup(files);
    await library.run({ force: false });
    expect(library.progress.failed).toBe(210);
    expect(library.progress.error).toBe('210 files could not be downloaded');
  });

  it('follows a redirect within the site and refuses one to another origin', async () => {
    const files = miniSite('B1', 'app');
    files['/sitemap.xml'] = {
      body: files['/sitemap.xml']!.body.replace('</urlset>', '<url><loc>https://jellykit.site/old/</loc></url></urlset>'),
      type: 'application/xml',
    };
    files['/old/'] = { body: '', redirectTo: 'https://jellykit.site/tools/new/' };
    files['/tools/new/'] = files['/tools/a/']!;
    for (const f of ['index.txt', '__next._full.txt', '__next._tree.txt']) files['/tools/new/' + f] = files['/tools/a/' + f]!;
    const ctx = await setup(files);
    await ctx.library.run({ force: false });
    expect(ctx.library.progress.phase).toBe('done');
    expect(ctx.store.get('/old/')?.loc).toBe('/tools/new/');
    expect(ctx.store.get('/tools/new/')?.s).toBe(200);
    expect(ctx.library.routesCached()).toBe(7);

    // A redirect off the site is neither stored nor replayed, and the route is missing.
    ctx.web.files['/old/'] = { body: '', redirectTo: 'https://elsewhere.example/' };
    await ctx.store.clear();
    await ctx.library.run({ force: false });
    expect(ctx.library.progress.phase).toBe('error');
    expect(ctx.store.meta.missing).toEqual(['/old/']);
    expect(ctx.store.has('/old/')).toBe(false);
    const res = await handlerFor(ctx, () => true)(new Request(site('/old/'), { headers: { accept: 'text/html' } }));
    expect(res.status).toBe(502);
    expect(res.headers.get('location')).toBeNull();
  });

  it('fetches a page again when the server confirms a body the store has lost', async () => {
    const ctx = await setup(miniSite('B1', 'app'));
    await ctx.library.run({ force: false });
    const entry = ctx.store.get('/tools/a/')!;
    rmSync(path.join(tmp.dir, 'blobs', entry.h.slice(0, 2), entry.h + (entry.z ? '.gz' : '')));
    const before = ctx.web.calls.length;
    await ctx.library.run({ force: false });
    expect(ctx.library.progress.phase).toBe('done');
    const pageCalls = ctx.web.calls.slice(before).filter((c) => c.key === '/tools/a/');
    expect(pageCalls.map((c) => c.headers['if-none-match'] ?? null)).toEqual(['"B1-a"', null]);
    expect((await ctx.store.read('/tools/a/'))?.body.toString()).toContain('chunks/app.js');
  });
});

describe('stopping a download', () => {
  it('leaves the library empty when it is removed during a download', async () => {
    const { store, library, web } = await setup(miniSite('B1', 'app'));
    web.setDelay(10);
    const running = library.run({ force: false });
    await new Promise((r) => setTimeout(r, 40));
    await library.cancelAndWait();
    expect(library.isRunning).toBe(false);
    await store.clear();
    await running;
    await new Promise((r) => setTimeout(r, 50));
    expect(store.size).toBe(0);
    expect(store.stagedSize).toBe(0);
    expect(store.meta.complete).toBe(false);
    // Safe to call when nothing runs.
    await library.cancelAndWait();
    library.cancel();
  });

  it('removes unreferenced bodies when a download is cancelled', async () => {
    const { store, library, web } = await setup(miniSite('B1', 'app'));
    const orphan = await store.put('/orphan.txt', { status: 200, contentType: 'text/plain' }, Buffer.from('nobody needs me'));
    store.delete('/orphan.txt');
    const file = path.join(tmp.dir, 'blobs', orphan.h.slice(0, 2), orphan.h);
    expect(existsSync(file)).toBe(true);
    web.setDelay(10);
    const running = library.run({ force: false });
    await new Promise((r) => setTimeout(r, 40));
    library.cancel();
    await running;
    expect(library.progress.phase).toBe('cancelled');
    expect(existsSync(file)).toBe(false);
  });
});
