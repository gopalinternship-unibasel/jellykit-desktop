// Checks, in the real app, that a newer version of the site never damages the saved copy.
// It takes a profile whose library is complete, copies it, and makes the copy look as if it
// had been saved from an older build with a different home page (a marker page). Then:
//   1. online, without automatic updates: the window shows the real site, the saved copy stays;
//   2. offline: the window shows the marker page, i.e. the untouched saved copy;
//   3. online, with automatic updates: the update runs to the end and replaces the saved copy;
//   4. offline: the window shows the real home page from the updated copy.
//   node tests/e2e/update.mjs <profile-with-complete-library> <work-dir> [--exe <packaged exe>] [--pack-url <url>]
// The app takes the English pages of an update from the English pack, and waits while the pack
// is older than the site. So step 3 needs a pack of the site's current version: the one on
// GitHub, or one made with node scripts/site-pack.mjs and served locally, given with --pack-url
// (the address of the folder that holds pack-en.json).
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, shellPage, sitePage, sleep } from './harness.mjs';

const source = path.resolve(process.argv[2] ?? '.e2e/profile-offline');
const work = path.resolve(process.argv[3] ?? '.e2e/update');
const exeAt = process.argv.indexOf('--exe');
const executablePath = exeAt > 0 ? path.resolve(process.argv[exeAt + 1]) : undefined;
const packAt = process.argv.indexOf('--pack-url');
const env = packAt > 0 ? { JELLYKIT_PACK_URL: process.argv[packAt + 1] } : {};

const profile = path.join(work, 'profile');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
cpSync(source, profile, { recursive: true });
rmSync(path.join(profile, 'errors.log'), { force: true });

const indexPath = path.join(profile, 'offline-library', 'index.json');
const readIndex = () => JSON.parse(readFileSync(indexPath, 'utf8'));
const setSettings = (patch) => {
  const file = path.join(profile, 'settings.json');
  const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  writeFileSync(file, JSON.stringify({ ...current, offline: { ...(current.offline ?? {}), ...patch } }));
};

const results = [];
const expect = (cond, message) => {
  if (!cond) throw new Error(message);
};
async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}${detail ? '  (' + detail + ')' : ''}`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`FAIL  ${name}: ${String(e?.message ?? e).split('\n')[0].slice(0, 400)}`);
  }
}

// ---- make the copy look like an older build with a recognisable home page ---------------

const MARKER = 'Saved copy marker page';
const OLD_BUILD = 'saved-build-marker';
const before = readIndex();
expect(before.meta.complete === true, 'the source profile has no complete library');
const realBuild = before.meta.buildId;
{
  const body = Buffer.from(`<!doctype html><html><head><meta charset="utf-8"><title>${MARKER}</title></head><body><h1>${MARKER}</h1></body></html>`);
  const hash = createHash('sha256').update(body).digest('hex');
  const blob = path.join(profile, 'offline-library', 'blobs', hash.slice(0, 2), hash);
  mkdirSync(path.dirname(blob), { recursive: true });
  writeFileSync(blob, body);
  before.entries['/'] = { s: 200, h: hash, t: 'text/html; charset=utf-8', n: body.length, d: body.length, z: 0, at: before.entries['/'].at, e: '"marker"' };
  before.meta.buildId = OLD_BUILD;
  before.meta.liveBuildId = realBuild;
  delete before.staged;
  writeFileSync(indexPath, JSON.stringify(before));
}
console.log(`saved copy: ${Object.keys(before.entries).length} files (really build ${realBuild}), pretending to be build "${OLD_BUILD}"`);
let liveBuild = null;

async function withApp(opts, fn) {
  const app = await launch({ profile, executablePath, env, ...opts });
  try {
    const site = await sitePage(app, 45000);
    await site.waitForLoadState('load', { timeout: 45000 });
    const toolbar = await shellPage(app, 'toolbar');
    const status = () => toolbar.evaluate(() => window.shell.invoke('library:status'));
    return await fn({ app, site, toolbar, status });
  } finally {
    await app.close().catch(() => undefined);
    await sleep(500);
  }
}

setSettings({ autoSync: false, workOffline: false });
await check('online with an update pending: the window shows the real site', () =>
  withApp({}, async ({ site, toolbar, status }) => {
    const h1 = (await site.textContent('h1'))?.trim() ?? '';
    await sleep(7000); // let the start-up check for a new build run
    const s = await status();
    const chip = await toolbar.textContent('.status__text');
    expect(h1 !== MARKER && h1.length > 0, `the window shows "${h1}"`);
    // The site may have been redeployed since the source profile was saved, so the live build
    // is whatever the app sees now; it only has to differ from the saved one.
    expect(s.complete && s.buildId === OLD_BUILD && !!s.liveBuildId && s.liveBuildId !== OLD_BUILD, JSON.stringify({ complete: s.complete, buildId: s.buildId, live: s.liveBuildId }));
    liveBuild = s.liveBuildId;
    expect(!s.progress.running, 'an update started although automatic updates are off');
    return `heading "${h1.slice(0, 40)}", toolbar says "${chip}", live build ${liveBuild}`;
  }),
);

await check('the saved copy on disk was not changed by that visit', async () => {
  const now = readIndex();
  expect(now.entries['/'].e === '"marker"', 'the saved home page was replaced');
  expect(now.staged && now.staged['/'], 'the new home page was not kept for the update');
  expect(now.meta.buildId === OLD_BUILD && now.meta.complete === true, JSON.stringify(now.meta).slice(0, 200));
  return `${Object.keys(now.staged).length} newer files are waiting in the staging area`;
});

await check('offline: the window shows the untouched saved copy', () =>
  withApp({ offline: true }, async ({ site }) => {
    const h1 = (await site.textContent('h1'))?.trim() ?? '';
    expect(h1 === MARKER, `the window shows "${h1}"`);
    return `heading "${h1}"`;
  }),
);

setSettings({ autoSync: true });
await check('online with automatic updates: the update finishes and replaces the saved copy', () =>
  withApp({}, async ({ status }) => {
    const started = Date.now();
    let s = await status();
    while (s.buildId === OLD_BUILD || s.progress.running) {
      if (Date.now() - started > 10 * 60 * 1000) throw new Error('the update did not finish in 10 minutes: ' + JSON.stringify(s.progress));
      if (!s.progress.running && s.progress.phase === 'error') throw new Error('the update failed: ' + s.progress.error);
      await sleep(2000);
      s = await status();
    }
    expect(s.complete && s.routesCached === s.routesTotal, `routes ${s.routesCached}/${s.routesTotal}`);
    expect(s.buildId === s.liveBuildId, `saved build ${s.buildId}, live build ${s.liveBuildId}`);
    expect(s.englishFrom === 'github', `the English pages came from "${s.englishFrom}", not from the pack`);
    return `build ${s.buildId}, ${s.routesCached}/${s.routesTotal} pages, ${s.files} files, ${s.progress.fromPack} from the pack and ${s.progress.fromSite} from the site, ${Math.round((Date.now() - started) / 1000)} s`;
  }),
);

await check('offline after the update: the window shows the real home page from the saved copy', () =>
  withApp({ offline: true }, async ({ site }) => {
    await site.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
    const seen = await site.evaluate(() => ({ h1: document.querySelector('h1')?.textContent?.trim() ?? '', text: document.body.innerText.length, links: document.querySelectorAll('a[href^="/tools/"]').length }));
    expect(seen.h1 !== MARKER && seen.text > 500 && seen.links > 20, JSON.stringify(seen));
    const now = readIndex();
    expect(!now.staged || Object.keys(now.staged).length === 0, 'the staging area was not emptied');
    return `heading "${seen.h1.slice(0, 40)}", ${seen.links} tool links`;
  }),
);

await check('the main process logged no fault', async () => {
  const log = path.join(profile, 'errors.log');
  expect(!existsSync(log), existsSync(log) ? readFileSync(log, 'utf8').slice(0, 800) : '');
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exitCode = failed.length ? 1 : 0;
