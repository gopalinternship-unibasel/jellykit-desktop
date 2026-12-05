import { EventEmitter } from 'node:events';
import path from 'node:path';
import type { Session } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { netRequest } = vi.hoisted(() => ({ netRequest: vi.fn() }));
vi.mock('electron', () => ({ app: {}, dialog: {}, net: { request: netRequest }, shell: {}, BrowserWindow: {} }));

import { Actions, type AppWindows } from '../../src/main/actions';
import { SiteFetcher } from '../../src/main/cache/fetcher';
import { LibrarySync } from '../../src/main/cache/library';
import { SitePack, encodePack, packFileName, storeEntries, type PackManifest } from '../../src/main/cache/pack';
import { CacheStore } from '../../src/main/cache/store';
import type { AppContext } from '../../src/main/context';
import { createPackSource, type PackSource } from '../../src/main/github-pack';
import { fakeSite, tempDir, tickingClock, type FakeFile } from './helpers';

let tmp: ReturnType<typeof tempDir>;
let n = 0;
beforeEach(() => {
  tmp = tempDir();
  netRequest.mockReset();
});
afterEach(() => tmp.cleanup());

const pageTree = (buildId: string, names: string[]) => {
  let node: object = { name: '__PAGE__', param: null, slots: null };
  for (const name of [...names].reverse()) node = { name, param: null, slots: { children: node } };
  return '0:' + JSON.stringify({ buildId, tree: { name: '', param: null, slots: { children: node } } }) + '\n';
};

function miniSite(buildId: string): Record<string, FakeFile> {
  const routes: Array<[string, string, string[]]> = [
    ['/', 'en', []],
    ['/recent/', 'en', ['recent']],
    ['/favorites/', 'en', ['favorites']],
    ['/settings/', 'en', ['settings']],
    ['/de/', 'de', ['de']],
    ['/fr/', 'fr', ['fr']],
  ];
  const files: Record<string, FakeFile> = {
    '/sitemap.xml': {
      body: '<urlset>' + ['/', '/de/', '/fr/'].map((r) => `<url><loc>https://jellykit.site${r}</loc></url>`).join('') + '</urlset>',
      type: 'application/xml',
    },
    '/llms.txt': { body: '## Tools', type: 'text/plain' },
  };
  for (const [route, lang, names] of routes) {
    files[route] = {
      body: `<html lang="${lang}"><script>self.__next_f.push([1,"0:{\\"P\\":null,\\"b\\":\\"${buildId}\\"}"])</script>${route}</html>`,
      type: 'text/html',
    };
    files[route + 'index.txt'] = { body: `rsc ${route}`, type: 'text/plain' };
    files[route + '__next._full.txt'] = { body: `rsc ${route}`, type: 'text/plain' };
    files[route + '__next._tree.txt'] = { body: pageTree(buildId, names), type: 'text/plain' };
  }
  return files;
}

async function makePack(files: Record<string, FakeFile>, buildId: string): Promise<{ manifest: PackManifest; pack: SitePack }> {
  const now = tickingClock();
  const store = new CacheStore(path.join(tmp.dir, `pack-${++n}`), now);
  await store.load();
  const web = fakeSite(files);
  const fetcher = new SiteFetcher(store, web.upstream);
  const library = new LibrarySync(store, fetcher, { pdfjsFiles: [], now, retryDelayMs: 1, timeoutMs: 1000, concurrency: 4 });
  await library.run({ languages: ['en'] });
  const raw = await encodePack({ buildId, languages: ['en'], createdAt: '2026-12-05T12:00:00Z' }, await storeEntries(store));
  const pack = await SitePack.decode(raw);
  const manifest: PackManifest = {
    format: 1,
    language: 'en',
    buildId,
    createdAt: '2026-12-05T12:00:00Z',
    file: packFileName(buildId),
    size: raw.length,
    sha256: 'a'.repeat(64),
    entries: pack.size,
    routes: store.meta.routes.length,
    bytes: raw.length,
  };
  return { manifest, pack };
}

async function setupActions(files: Record<string, FakeFile>, packs: PackSource, autoSync = true) {
  const store = new CacheStore(path.join(tmp.dir, `store-${++n}`));
  await store.load();
  const web = fakeSite(files);
  const fetcher = new SiteFetcher(store, web.upstream);
  const library = new LibrarySync(store, fetcher, { pdfjsFiles: [], retryDelayMs: 1, timeoutMs: 1000, concurrency: 4 });
  const ctx = {
    store,
    fetcher,
    library,
    settings: { value: { offline: { autoSync, workOffline: false } } },
    libraryTask: null,
    waitingForPack: false,
    isOnline: () => true,
    workOffline: () => false,
    broadcast: vi.fn(),
    libraryStatus: vi.fn(() => ({})),
  } as unknown as AppContext;
  const windows = {
    main: () => null,
    ensureMain: () => {
      throw new Error('unused');
    },
    panel: { open: vi.fn(), window: null },
    picker: {},
  } as unknown as AppWindows;
  const actions = new Actions(ctx, windows, packs);
  return { store, web, fetcher, library, ctx, actions };
}

async function waitUntil(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('Actions language queue and pack cancellation', () => {
  it('saves every language queued while another download runs', async () => {
    const files = miniSite('B1');
    const { manifest, pack } = await makePack(files, 'B1');
    let releaseManifest!: () => void;
    const manifestGate = new Promise<void>((resolve) => {
      releaseManifest = resolve;
    });
    const packs: PackSource = {
      manifest: async () => {
        await manifestGate;
        return manifest;
      },
      download: async () => pack,
    };
    const { store, library, actions } = await setupActions(files, packs);

    actions.startSync(false);
    await waitUntil(() => library.progress.running && library.progress.phase === 'pack');
    actions.noteSitePath('/de/');
    actions.noteSitePath('/fr/');
    releaseManifest();

    await waitUntil(() => store.meta.complete && store.meta.languages.length === 3 && !library.progress.running);
    expect(store.meta.languages).toEqual(['en', 'de', 'fr']);
  });

  it('aborts a stalled GitHub manifest check immediately when cancelled', async () => {
    const files = miniSite('B1');
    let seenSignal: AbortSignal | undefined;
    const packs: PackSource = {
      manifest: (signal) =>
        new Promise((_resolve, reject) => {
          seenSignal = signal;
          signal?.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
        }),
      download: async () => {
        throw new Error('unexpected');
      },
    };
    const { library, actions } = await setupActions(files, packs);

    actions.startSync(false);
    await waitUntil(() => seenSignal !== undefined);
    expect(library.progress.running).toBe(true);
    expect(library.progress.phase).toBe('pack');

    actions.cancelSync();
    await waitUntil(() => !library.progress.running);
    expect(seenSignal?.aborted).toBe(true);
    expect(library.progress.phase).toBe('cancelled');
  });

  it('clears preparation progress when waiting for the English pack to catch up', async () => {
    const { manifest: oldManifest, pack: oldPack } = await makePack(miniSite('B1'), 'B1');
    const packs: PackSource = {
      manifest: async () => oldManifest,
      download: async () => oldPack,
    };
    const { store, web, library, ctx, actions } = await setupActions(miniSite('B1'), packs, false);
    await library.run({ languages: ['en'], pack: oldPack });
    expect(store.meta.buildId).toBe('B1');

    for (const k of Object.keys(web.files)) delete web.files[k];
    Object.assign(web.files, miniSite('B2'));

    actions.startSync(false);
    await waitUntil(() => ctx.waitingForPack);
    await waitUntil(() => !library.progress.running);
    expect(library.progress.phase).toBe('idle');
  });

  it('aborts the underlying Electron net.request immediately on signal abort', async () => {
    const fakeReq = Object.assign(new EventEmitter(), { abort: vi.fn(), end: vi.fn() });
    netRequest.mockReturnValue(fakeReq);
    const source = createPackSource({} as Session, 'https://example.invalid/pack');
    const controller = new AbortController();
    const pending = source.manifest(controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow(/cancelled/);
    expect(fakeReq.abort).toHaveBeenCalledTimes(1);
  });

  it('toggles the site theme button by icon as well as English aria-label', async () => {
    const runInPage = vi.fn().mockResolvedValue(true);
    const { store, fetcher, library } = await setupActions(miniSite('B1'), {
      manifest: async () => {
        throw new Error('unused');
      },
      download: async () => {
        throw new Error('unused');
      },
    });
    const ctx = { store, fetcher, library } as unknown as AppContext;
    const windows = {
      main: () => ({ runInPage }),
      ensureMain: () => {
        throw new Error('unused');
      },
      panel: { open: vi.fn(), window: null },
      picker: {},
    } as unknown as AppWindows;
    const actions = new Actions(ctx, windows, {
      manifest: async () => {
        throw new Error('unused');
      },
      download: async () => {
        throw new Error('unused');
      },
    });
    actions.toggleSiteTheme();
    expect(runInPage).toHaveBeenCalledTimes(1);
    const [script, userGesture] = runInPage.mock.calls[0] as [string, boolean];
    expect(userGesture).toBe(true);
    expect(script).toContain('svg.lucide-moon');
    expect(script).toContain('svg.lucide-sun');
  });
});
