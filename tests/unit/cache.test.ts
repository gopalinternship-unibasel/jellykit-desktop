import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SiteFetcher } from '../../src/main/cache/fetcher';
import { RewordedFiles } from '../../src/main/cache/desktop-pages';
import { createSiteHandler, type HandlerOptions } from '../../src/main/cache/handler';
import { CacheStore } from '../../src/main/cache/store';
import { fakeSite, site, tempDir, tickingClock, type FakeFile } from './helpers';

let tmp: ReturnType<typeof tempDir>;
beforeEach(() => {
  tmp = tempDir();
});
afterEach(() => tmp.cleanup());

async function newStore(now = tickingClock()): Promise<CacheStore> {
  const store = new CacheStore(tmp.dir, now);
  await store.load();
  return store;
}

const blobCount = (dir: string): number => {
  const blobs = path.join(dir, 'blobs');
  if (!existsSync(blobs)) return 0;
  return readdirSync(blobs).reduce((n, shard) => n + readdirSync(path.join(blobs, shard)).length, 0);
};

describe('CacheStore', () => {
  it('stores a body once per content and gives it back unchanged', async () => {
    const store = await newStore();
    const body = Buffer.from('console.log("hello");'.repeat(50));
    await store.put('/a.js', { status: 200, contentType: 'application/javascript', etag: '"1"' }, body);
    await store.put('/b.js', { status: 200, contentType: 'application/javascript' }, body);
    const hit = await store.read('/a.js');
    expect(hit?.body.equals(body)).toBe(true);
    expect(hit?.entry.e).toBe('"1"');
    expect(hit?.entry.z).toBe(1);
    expect(blobCount(tmp.dir)).toBe(1);
    const stats = store.stats();
    expect(stats.files).toBe(2);
    expect(stats.bytes).toBe(body.length * 2);
    expect(stats.diskBytes).toBeLessThan(body.length);
  });

  it('keeps binary data uncompressed and byte-exact', async () => {
    const store = await newStore();
    const body = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 256));
    await store.put('/x.wasm', { status: 200, contentType: 'application/wasm' }, body);
    const hit = await store.read('/x.wasm');
    expect(hit?.entry.z).toBe(0);
    expect(hit?.body.equals(body)).toBe(true);
  });

  it('survives a restart: index and meta are read back from disk', async () => {
    const store = await newStore();
    await store.put('/tools/a/', { status: 200, contentType: 'text/html' }, Buffer.from('<p>a</p>'));
    await store.put('/old', { status: 307, contentType: 'text/plain', location: '/new/' }, Buffer.alloc(0));
    store.setMeta({ buildId: 'B1', complete: true, routes: ['/tools/a/'] });
    await store.flush();

    const again = await newStore();
    expect(again.keys().sort()).toEqual(['/old', '/tools/a/']);
    expect(again.meta.buildId).toBe('B1');
    expect(again.meta.complete).toBe(true);
    expect(again.get('/old')?.loc).toBe('/new/');
    expect((await again.read('/tools/a/'))?.body.toString()).toBe('<p>a</p>');
  });

  it('removes unreferenced bodies on gc and everything on clear', async () => {
    const store = await newStore();
    await store.put('/a.js', { status: 200, contentType: 'text/plain' }, Buffer.from('one'));
    await store.put('/b.js', { status: 200, contentType: 'text/plain' }, Buffer.from('two'));
    store.delete('/a.js');
    expect(await store.gc()).toBe(1);
    expect(blobCount(tmp.dir)).toBe(1);
    expect(await store.read('/a.js')).toBeNull();
    await store.clear();
    expect(store.size).toBe(0);
    expect(blobCount(tmp.dir)).toBe(0);
    expect(store.meta.complete).toBe(false);
  });

  it('treats a missing body as a miss instead of failing', async () => {
    const store = await newStore();
    await store.put('/a.js', { status: 200, contentType: 'text/plain' }, Buffer.from('one'));
    await store.clear();
    expect(await store.read('/a.js')).toBeNull();
  });

  it('deletes a damaged body and writes it again on the next store', async () => {
    const store = await newStore();
    const body = Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 256));
    const entry = await store.put('/x.wasm', { status: 200, contentType: 'application/wasm' }, body);
    const file = blobFile(entry);
    writeFileSync(file, body.subarray(0, 100)); // truncated, as after a crash
    expect(await store.read('/x.wasm')).toBeNull();
    expect(existsSync(file)).toBe(false);
    await store.put('/x.wasm', { status: 200, contentType: 'application/wasm' }, body);
    expect((await store.read('/x.wasm'))?.body.equals(body)).toBe(true);

    // A compressed body that does not unpack is deleted as well.
    const text = Buffer.from('let a = 1;\n'.repeat(100));
    const gz = await store.put('/y.js', { status: 200, contentType: 'application/javascript' }, text);
    expect(gz.z).toBe(1);
    writeFileSync(blobFile(gz), 'not gzip');
    expect(await store.read('/y.js')).toBeNull();
    expect(existsSync(blobFile(gz))).toBe(false);
  });

  it('reports a failed index write and tries again', async () => {
    const store = await newStore();
    await store.put('/a.js', { status: 200, contentType: 'text/plain' }, Buffer.from('one'));
    // A folder in the index file's place makes the rename fail.
    mkdirSync(path.join(tmp.dir, 'index.json', 'blocker'), { recursive: true });
    expect(await store.flush()).toBe(false);
    rmSync(path.join(tmp.dir, 'index.json'), { recursive: true, force: true });
    expect(await store.flush()).toBe(true);
    expect(JSON.parse(readFileSync(path.join(tmp.dir, 'index.json'), 'utf8')).entries['/a.js']).toBeDefined();
  });

  it('writes a consistent index when a synchronous flush interrupts an asynchronous one', async () => {
    const store = await newStore();
    await store.put('/a.js', { status: 200, contentType: 'text/plain' }, Buffer.from('one'));
    // The asynchronous flush takes its snapshot now and writes it over the next few ticks.
    const pending = store.flush();
    store.setMeta({ routes: ['/later/'] });
    store.flushSync();
    store.flushSync();
    expect(await pending).toBe(true);
    // The older asynchronous snapshot did not replace the newer synchronous one.
    const index = JSON.parse(readFileSync(path.join(tmp.dir, 'index.json'), 'utf8'));
    expect(index.meta.routes).toEqual(['/later/']);
    expect(Object.keys(index.entries)).toEqual(['/a.js']);
    expect(readdirSync(tmp.dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('does not reuse a compressed body that no longer unpacks', async () => {
    const store = await newStore();
    const text = Buffer.from('let a = 1;\n'.repeat(100));
    const first = await store.put('/y.js', { status: 200, contentType: 'application/javascript' }, text);
    writeFileSync(blobFile(first), 'not gzip'); // damaged, and not read since
    // The same content under another name must not be recorded against the broken file.
    await store.put('/z.js', { status: 200, contentType: 'application/javascript' }, text);
    expect((await store.read('/z.js'))?.body.equals(text)).toBe(true);
    expect((await store.read('/y.js'))?.body.equals(text)).toBe(true);
  });

  it('keeps an empty body without writing its file again', async () => {
    const store = await newStore();
    const entry = await store.put('/empty.txt', { status: 200, contentType: 'text/plain' }, Buffer.alloc(0));
    const file = blobFile(entry);
    const before = statSync(file).mtimeMs;
    await new Promise((r) => setTimeout(r, 30));
    await store.put('/empty2.txt', { status: 404, contentType: 'text/plain' }, Buffer.alloc(0));
    expect(statSync(file).mtimeMs).toBe(before);
    expect((await store.read('/empty2.txt'))?.body.length).toBe(0);
  });

  it('keeps the asynchronous flush when a synchronous one fails', async () => {
    const store = await newStore();
    await store.put('/a.js', { status: 200, contentType: 'text/plain' }, Buffer.from('one'));
    const pending = store.flush();
    // A folder in the place of the synchronous flush's temporary file makes it fail.
    mkdirSync(path.join(tmp.dir, 'index.json.sync.tmp'));
    store.flushSync();
    expect(await pending).toBe(true);
    expect(JSON.parse(readFileSync(path.join(tmp.dir, 'index.json'), 'utf8')).entries['/a.js']).toBeDefined();
  });

  it('gives an index saved by an earlier version, mid-update, a start time for the update', async () => {
    const meta = { buildId: 'B1', liveBuildId: 'B2', syncedAt: 777, complete: true, routes: [], missing: [] };
    writeFileSync(path.join(tmp.dir, 'index.json'), JSON.stringify({ version: 1, meta, entries: {} }));
    const store = await newStore();
    expect(store.updatePending).toBe(true);
    expect(store.meta.liveSince).toBe(777);
    // Without an update pending it stays empty.
    writeFileSync(path.join(tmp.dir, 'index.json'), JSON.stringify({ version: 1, meta: { ...meta, liveBuildId: 'B1' }, entries: {} }));
    expect((await newStore()).meta.liveSince).toBeNull();
  });

  it('stores nothing while it is being emptied; a write that arrives then lands afterwards', async () => {
    const store = await newStore();
    await store.put('/old.txt', { status: 200, contentType: 'text/plain' }, Buffer.from('old'));
    const clearing = store.clear();
    const writing = store.put('/new.txt', { status: 200, contentType: 'text/plain' }, Buffer.from('new'));
    await Promise.all([clearing, writing]);
    expect(store.keys()).toEqual(['/new.txt']);
    expect((await store.read('/new.txt'))?.body.toString()).toBe('new');
  });

  it('gc leaves temporary files and bodies stored meanwhile alone', async () => {
    const store = await newStore();
    const shard = path.join(tmp.dir, 'blobs', 'ab');
    mkdirSync(shard, { recursive: true });
    writeFileSync(path.join(shard, 'abcdef.123.xyz.tmp'), 'being written');
    const bodies = Array.from({ length: 20 }, (_, i) => Buffer.from(`body ${i}`));
    const [removed] = await Promise.all([
      store.gc(),
      ...bodies.map((b, i) => store.put(`/f${i}.txt`, { status: 200, contentType: 'text/plain' }, b)),
    ]);
    expect(removed).toBe(0);
    expect(existsSync(path.join(shard, 'abcdef.123.xyz.tmp'))).toBe(true);
    for (let i = 0; i < bodies.length; i++) expect((await store.read(`/f${i}.txt`))?.body.equals(bodies[i]!)).toBe(true);
  });
});

const blobFile = (entry: { h: string; z: 0 | 1 }) => path.join(tmp.dir, 'blobs', entry.h.slice(0, 2), entry.h + (entry.z ? '.gz' : ''));

interface Rig {
  handle: (request: Request) => Promise<Response>;
  store: CacheStore;
  web: ReturnType<typeof fakeSite>;
  passed: string[];
  state: { online: boolean; workOffline: boolean };
  now: { value: number };
}

async function rig(files: Record<string, FakeFile>, adapt?: HandlerOptions['adapt']): Promise<Rig> {
  const store = await newStore();
  const web = fakeSite(files);
  const fetcher = new SiteFetcher(store, web.upstream);
  const passed: string[] = [];
  const state = { online: true, workOffline: false };
  const now = { value: 5_000_000 };
  const handle = createSiteHandler({
    store,
    fetcher,
    network: { isOnline: () => state.online, workOffline: () => state.workOffline },
    passThrough: async (request) => {
      passed.push(`${request.method} ${request.url}`);
      return new Response('passed', { status: 200 });
    },
    now: () => now.value,
    timeouts: { freshWithCache: 200, uncached: 500, failureWindow: 8000 },
    adapt,
  });
  return { handle, store, web, passed, state, now };
}

const get = (p: string, headers: Record<string, string> = {}) => new Request(site(p), { headers });
const html = { accept: 'text/html,application/xhtml+xml' };

describe('site request handler', () => {
  it('fetches a build file once and then serves it from the store', async () => {
    const r = await rig({ '/_next/static/chunks/a.js': { body: 'A', type: 'application/javascript' } });
    const first = await r.handle(get('/_next/static/chunks/a.js'));
    expect(first.status).toBe(200);
    expect(first.headers.get('x-shell-cache')).toBe('network');
    const second = await r.handle(get('/_next/static/chunks/a.js?v=2'));
    expect(await second.text()).toBe('A');
    expect(second.headers.get('x-shell-cache')).toBe('hit');
    expect(second.headers.get('cache-control')).toContain('immutable');
    expect(r.web.calls.length).toBe(1);
  });

  it('asks the network first for pages and falls back to the stored page when it fails', async () => {
    const r = await rig({ '/tools/a/': { body: '<p>v1</p>', type: 'text/html', etag: '"v1"' } });
    expect((await r.handle(get('/tools/a/', html))).headers.get('x-shell-cache')).toBe('network');

    // Unchanged on the server: a conditional request, answered from the store.
    const same = await r.handle(get('/tools/a/', html));
    expect(same.headers.get('x-shell-cache')).toBe('revalidated');
    expect(r.web.calls[1]?.headers['if-none-match']).toBe('"v1"');

    // A new deployment shows at once.
    r.web.files['/tools/a/'] = { body: '<p>v2</p>', type: 'text/html', etag: '"v2"' };
    expect(await (await r.handle(get('/tools/a/', html))).text()).toBe('<p>v2</p>');

    r.web.setDown(true);
    const stale = await r.handle(get('/tools/a/', html));
    expect(stale.status).toBe(200);
    expect(stale.headers.get('x-shell-cache')).toBe('stale');
    expect(await stale.text()).toBe('<p>v2</p>');
  });

  it('stops asking a dead network for a while, then tries again', async () => {
    const r = await rig({ '/tools/a/': { body: 'a', type: 'text/html' }, '/tools/b/': { body: 'b', type: 'text/html' } });
    await r.handle(get('/tools/a/', html));
    await r.handle(get('/tools/b/', html));
    r.web.setDown(true);
    await r.handle(get('/tools/a/', html));
    const callsAfterFailure = r.web.calls.length;
    const quick = await r.handle(get('/tools/b/', html));
    expect(quick.headers.get('x-shell-cache')).toBe('stale');
    expect(r.web.calls.length).toBe(callsAfterFailure);

    r.web.setDown(false);
    r.now.value += 9000;
    const back = await r.handle(get('/tools/b/', html));
    expect(back.headers.get('x-shell-cache')).toBe('network');
  });

  it('hands files to the window in desktop wording and keeps the saved copy as the site sent it', async () => {
    const reworded = new RewordedFiles(undefined, undefined, 'win32');
    const page = '<html><body><p>Runs in this browser · nothing uploaded</p></body></html>';
    const script = 'toast("Clipboard access was blocked by the browser")';
    const r = await rig(
      {
        '/tools/a/': { body: page, type: 'text/html', etag: '"p1"' },
        '/_next/static/chunks/a.js': { body: script, type: 'text/javascript', etag: '"s1"' },
        '/_next/static/chunks/plain.js': { body: 'export const one = 1;', type: 'text/javascript', etag: '"s2"' },
        '/llms.txt': { body: '- [A](https://jellykit.site/tools/a/): Works in your browser', type: 'text/plain' },
      },
      (key, entry, body) => reworded.get(key, entry.t, entry.h, body),
    );
    const expected = '<html><body><p>Runs on this computer · nothing uploaded</p></body></html>';

    // From the network, revalidated, and from the saved copy without a connection: the same words.
    const fresh = await r.handle(get('/tools/a/', html));
    expect(await fresh.text()).toBe(expected);
    expect(fresh.headers.get('content-length')).toBe(String(Buffer.byteLength(expected)));
    expect(fresh.headers.get('etag')).toBeNull();
    const revalidated = await r.handle(get('/tools/a/', html));
    expect(revalidated.headers.get('x-shell-cache')).toBe('revalidated');
    expect(await revalidated.text()).toBe(expected);
    r.state.workOffline = true;
    expect(await (await r.handle(get('/tools/a/', html))).text()).toBe(expected);
    r.state.workOffline = false;

    expect(await (await r.handle(get('/_next/static/chunks/a.js'))).text()).toBe('toast("Could not copy to the clipboard")');
    expect(await (await r.handle(get('/_next/static/chunks/a.js'))).text()).toBe('toast("Could not copy to the clipboard")');

    // A file that needs no other word keeps its validator, however often it is asked for;
    // other kinds of files are not looked into.
    for (let time = 0; time < 3; time++) {
      const plain = await r.handle(get('/_next/static/chunks/plain.js'));
      expect(await plain.text()).toBe('export const one = 1;');
      expect(plain.headers.get('etag'), `request ${time + 1}`).toBe('"s2"');
    }
    expect(await (await r.handle(get('/llms.txt'))).text()).toContain('Works in your browser');

    // The saved copy still holds what the site delivered.
    expect((await r.store.read('/tools/a/'))?.body.toString()).toBe(page);
    expect((await r.store.read('/_next/static/chunks/a.js'))?.body.toString()).toBe(script);

    // The conditional request still names the site's own version.
    expect(r.web.calls.filter((c) => c.key === '/tools/a/')[1]?.headers['if-none-match']).toBe('"p1"');
  });

  it('delivers a file as the site sent it when it cannot be adapted', async () => {
    const r = await rig({ '/_next/static/chunks/a.js': { body: 'export const one = 1;', type: 'text/javascript', etag: '"s1"' } }, () => {
      throw new Error('cannot adapt');
    });
    const res = await r.handle(get('/_next/static/chunks/a.js'));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('export const one = 1;');
    expect(res.headers.get('etag')).toBe('"s1"');
  });

  it('rewords the "not found" page where it answers for a page, and not under the name of another file', async () => {
    const reworded = new RewordedFiles(undefined, undefined, 'win32');
    const asked: string[] = [];
    const notFound = '<p>Not found. Search with ⌘K, in your browser</p>';
    const r = await rig(
      {
        '/tools/gone/': { body: notFound, type: 'text/html', status: 404 },
        '/_next/static/chunks/gone.js': { body: notFound, type: 'text/html', status: 404 },
        '/tools/gone/index.txt': { body: notFound, type: 'text/html', status: 404 },
      },
      (key, entry, body) => {
        asked.push(key);
        return reworded.get(key, entry.t, entry.h, body);
      },
    );
    const res = await r.handle(get('/tools/gone/', html));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('<p>Not found. Search with Ctrl+K, on your computer</p>');
    for (const key of ['/_next/static/chunks/gone.js', '/tools/gone/index.txt']) {
      const other = await r.handle(get(key));
      expect(other.status, key).toBe(404);
      expect(await other.text(), key).toBe(notFound);
    }
    // The answers for the script and the data file never came near the rewording at all.
    expect(asked).toEqual(['/tools/gone/']);
  });

  it('shows the offline page for a page that was never saved, and 504 for other files', async () => {
    const r = await rig({});
    r.web.setDown(true);
    const page = await r.handle(get('/tools/never/', html));
    expect(page.status).toBe(503);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toContain('/tools/never/');
    const file = await r.handle(get('/_next/static/chunks/never.js'));
    expect(file.status).toBe(504);
  });

  it('never touches the network in "Work offline"', async () => {
    const r = await rig({ '/tools/a/': { body: 'a', type: 'text/html' }, '/tools/b/': { body: 'b', type: 'text/html' } });
    await r.handle(get('/tools/a/', html));
    const before = r.web.calls.length;
    r.state.workOffline = true;
    expect((await r.handle(get('/tools/a/', html))).status).toBe(200);
    expect((await r.handle(get('/tools/b/', html))).status).toBe(503);
    expect((await r.handle(new Request(site('/tools/b/'), { method: 'HEAD' }))).status).toBe(504);
    expect(r.web.calls.length).toBe(before);
    expect(r.passed).toEqual([]);
  });

  it('answers HEAD for a stored page without the network', async () => {
    const r = await rig({ '/tools/a/': { body: 'a', type: 'text/html' } });
    await r.handle(get('/tools/a/', html));
    const before = r.web.calls.length;
    const head = await r.handle(new Request(site('/tools/a/'), { method: 'HEAD' }));
    expect(head.status).toBe(200);
    expect(head.headers.get('x-shell-cache')).toBe('hit');
    expect(await head.text()).toBe('');
    expect(r.web.calls.length).toBe(before);
    expect(r.passed).toEqual([]);
  });

  it('stores and replays redirects and 404s', async () => {
    const r = await rig({ '/old': { body: '', redirectTo: 'https://jellykit.site/new/' } });
    const first = await r.handle(get('/old'));
    expect(first.status).toBe(307);
    expect(first.headers.get('location')).toBe('/new/');
    await r.handle(get('/missing.js'));
    r.state.workOffline = true;
    const again = await r.handle(get('/old'));
    expect(again.status).toBe(307);
    expect(again.headers.get('location')).toBe('/new/');
    expect((await r.handle(get('/missing.js'))).status).toBe(404);
  });

  it('serves a stored copy when the server has trouble, and passes the error on when there is none', async () => {
    const r = await rig({ '/tools/a/': { body: 'good', type: 'text/html' } });
    await r.handle(get('/tools/a/', html));
    r.web.files['/tools/a/'] = { body: 'boom', type: 'text/html', status: 502 };
    r.web.files['/tools/b/'] = { body: 'boom', type: 'text/html', status: 502 };
    const a = await r.handle(get('/tools/a/', html));
    expect(a.status).toBe(200);
    expect(await a.text()).toBe('good');
    expect((await r.handle(get('/tools/b/', html))).status).toBe(502);
    expect(r.store.has('/tools/b/')).toBe(false);
  });

  it('leaves other hosts and other methods alone', async () => {
    const r = await rig({});
    await r.handle(new Request('https://api.example.com/data'));
    await r.handle(new Request(site('/api'), { method: 'POST', body: 'x' }));
    expect(r.passed).toEqual(['GET https://api.example.com/data', 'POST https://jellykit.site/api']);
    expect(r.web.calls.length).toBe(0);
  });

  it('shares one download between simultaneous requests for the same file', async () => {
    const r = await rig({ '/_next/static/chunks/a.js': { body: 'A', type: 'application/javascript' } });
    r.web.setDelay(30);
    const all = await Promise.all([1, 2, 3].map(() => r.handle(get('/_next/static/chunks/a.js'))));
    expect(all.map((x) => x.status)).toEqual([200, 200, 200]);
    expect(r.web.calls.length).toBe(1);
  });

  it('does not answer HEAD with 200 when the stored body is gone', async () => {
    const r = await rig({ '/tools/a/': { body: 'a', type: 'text/html' } });
    await r.handle(get('/tools/a/', html));
    rmSync(blobFile(r.store.get('/tools/a/')!));
    r.state.workOffline = true;
    const head = await r.handle(new Request(site('/tools/a/'), { method: 'HEAD' }));
    expect(head.status).toBe(504);
    expect(r.store.has('/tools/a/')).toBe(false);
  });

  it('fetches a page again when the server confirms a body the store has lost', async () => {
    const r = await rig({ '/tools/a/': { body: '<p>a</p>', type: 'text/html', etag: '"a"' } });
    await r.handle(get('/tools/a/', html));
    rmSync(blobFile(r.store.get('/tools/a/')!));
    const res = await r.handle(get('/tools/a/', html));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('<p>a</p>');
    expect(r.web.calls.map((c) => c.headers['if-none-match'] ?? null)).toEqual([null, '"a"', null]);
    expect((await r.store.read('/tools/a/'))?.body.toString()).toBe('<p>a</p>');
  });

  it('asks again for a build file that was saved as 404', async () => {
    const r = await rig({});
    const missing = await r.handle(get('/_next/static/chunks/late.js'));
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).not.toContain('immutable');
    r.web.files['/_next/static/chunks/late.js'] = { body: 'late', type: 'application/javascript' };
    const found = await r.handle(get('/_next/static/chunks/late.js'));
    expect(found.status).toBe(200);
    expect(await found.text()).toBe('late');
    expect(r.store.get('/_next/static/chunks/late.js')?.s).toBe(200);
  });

  it('asks again on HEAD too for a build file that was saved as 404', async () => {
    const r = await rig({});
    expect((await r.handle(get('/_next/static/chunks/late.js'))).status).toBe(404);
    const head = await r.handle(new Request(site('/_next/static/chunks/late.js'), { method: 'HEAD' }));
    expect(r.passed).toEqual(['HEAD https://jellykit.site/_next/static/chunks/late.js']);
    expect(head.status).toBe(200);
    // Without a connection the saved answer is all there is.
    r.state.workOffline = true;
    expect((await r.handle(new Request(site('/_next/static/chunks/late.js'), { method: 'HEAD' }))).status).toBe(404);
  });

  it('keeps a saved page when one request of the window gets a 404 for it', async () => {
    const r = await rig({ '/tools/a/': { body: 'saved page', type: 'text/html' }, '/moved/': { body: 'here', type: 'text/html' } });
    await r.handle(get('/tools/a/', html));
    await r.handle(get('/moved/', html));
    delete r.web.files['/tools/a/'];
    r.web.files['/moved/'] = { body: '', redirectTo: 'https://jellykit.site/tools/a/' };
    // The window is told what the server said ...
    expect((await r.handle(get('/tools/a/', html))).status).toBe(404);
    expect((await r.handle(get('/moved/', html))).status).toBe(307);
    // ... but the saved copy still has both pages.
    expect(r.store.get('/tools/a/')?.s).toBe(200);
    r.state.workOffline = true;
    expect(await (await r.handle(get('/tools/a/', html))).text()).toBe('saved page');
    expect(await (await r.handle(get('/moved/', html))).text()).toBe('here');
  });

  it('lets the library replace a saved page with what the server says now', async () => {
    const r = await rig({ '/tools/a/': { body: 'saved page', type: 'text/html' } });
    await r.handle(get('/tools/a/', html));
    delete r.web.files['/tools/a/'];
    const fetcher = new SiteFetcher(r.store, r.web.upstream);
    await fetcher.fetchKey('/tools/a/', { timeoutMs: 500, conditional: false });
    expect(r.store.get('/tools/a/')?.s).toBe(404);
  });

  it('treats a redirect to a path that starts with two slashes as one to another host', async () => {
    const r = await rig({ '/odd/': { body: '', redirectTo: 'https://jellykit.site//elsewhere.example/' } });
    const res = await r.handle(get('/odd/', html));
    expect(res.status).toBe(502);
    expect(r.store.has('/odd/')).toBe(false);
  });

  it('neither stores nor replays a redirect to another origin', async () => {
    const r = await rig({ '/away/': { body: '', redirectTo: 'https://elsewhere.example/landing' } });
    const res = await r.handle(get('/away/', html));
    expect(res.status).toBe(502);
    expect(res.headers.get('location')).toBeNull();
    expect(r.store.has('/away/')).toBe(false);
    // An entry written by an older version is not replayed either.
    await r.store.put('/old-away/', { status: 302, contentType: 'text/plain', location: 'https://elsewhere.example/' }, Buffer.alloc(0));
    r.state.workOffline = true;
    expect((await r.handle(get('/old-away/', html))).status).toBe(503);
    expect((await r.handle(new Request(site('/old-away/'), { method: 'HEAD' }))).status).toBe(504);
  });

  it('replays X-Frame-Options, and the security headers on error answers too', async () => {
    const security = { 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'", 'x-content-type-options': 'nosniff' };
    const r = await rig({
      '/tools/a/': { body: 'a', type: 'text/html', headers: security },
      '/tools/b/': { body: 'denied', type: 'text/html', status: 403, headers: security },
    });
    await r.handle(get('/tools/a/', html));
    r.state.workOffline = true;
    const saved = await r.handle(get('/tools/a/', html));
    expect(saved.headers.get('x-frame-options')).toBe('DENY');
    r.state.workOffline = false;
    const denied = await r.handle(get('/tools/b/', html));
    expect(denied.status).toBe(403);
    for (const [k, v] of Object.entries(security)) expect(denied.headers.get(k), k).toBe(v);
  });
});

describe('SiteFetcher', () => {
  it('lets a request that joins one in flight give up after its own timeout', async () => {
    const store = await newStore();
    const web = fakeSite({ '/tools/a/': { body: 'a', type: 'text/html' } });
    const fetcher = new SiteFetcher(store, web.upstream);
    // The slow request takes 1.5 s and the joiner gives up after 30 ms. The bound sits far from
    // both, so a busy test machine (timers late by 150 ms and more on CI) does not fail the test.
    web.setDelay(1500);
    const slow = fetcher.fetchKey('/tools/a/', { timeoutMs: 5000, conditional: false });
    const started = Date.now();
    await expect(fetcher.fetchKey('/tools/a/', { timeoutMs: 30, conditional: false })).rejects.toThrow(/Timed out/);
    expect(Date.now() - started).toBeLessThan(1000);
    expect((await slow).kind).toBe('stored');
    expect(web.calls.length).toBe(1);
  });

  it('tells about files the window stored, and not about others', async () => {
    const store = await newStore();
    const web = fakeSite({ '/a.txt': { body: 'a' }, '/b.txt': { body: 'b' }, '/c.txt': { body: 'c', status: 500 } });
    const stored: string[] = [];
    const fetcher = new SiteFetcher(store, web.upstream, { onWindowStore: (key) => stored.push(key) });
    await fetcher.fetchKey('/a.txt', { timeoutMs: 1000, conditional: false, fromWindow: true });
    await fetcher.fetchKey('/b.txt', { timeoutMs: 1000, conditional: false });
    await fetcher.fetchKey('/c.txt', { timeoutMs: 1000, conditional: false, fromWindow: true });
    expect(stored).toEqual(['/a.txt']);
  });
});
