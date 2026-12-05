// Opens every page of the saved site with the network cut and counts what works: the page
// loads from the saved copy alone, reports no error while the site's code takes it over (a
// page whose markup and data disagree would), and shows no website wording.
// Needs a profile whose offline library is complete (run look.mjs --wait-sync or the app first).
//   node tests/e2e/offline-routes.mjs <profile-dir> <result.json> [--limit N] [--only /tools/x/] [--exe <packaged exe>]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, shellPage, sitePage, sleep } from './harness.mjs';
import { languageFolderOf } from './languages.mjs';

const profile = path.resolve(process.argv[2] ?? '.e2e/profile-look');
const resultFile = path.resolve(process.argv[3] ?? '.e2e/offline-routes.json');
const limitAt = process.argv.indexOf('--limit');
const limit = limitAt > 0 ? Number(process.argv[limitAt + 1]) : Infinity;
const onlyAt = process.argv.indexOf('--only');
const only = onlyAt > 0 ? process.argv[onlyAt + 1] : null;

const index = JSON.parse(readFileSync(path.join(profile, 'offline-library', 'index.json'), 'utf8'));
// Contact and Privacy are answered by pages of the app, and the Career page with anything
// below it is left out, in English and in the site's other languages (src/shared/site-pages.ts);
// none of them is shown.
const notShown = (route) => {
  const folder = languageFolderOf(route);
  const rest = folder ? route.slice(folder.length + 1) : route;
  return rest === '/contact/' || rest === '/privacy/' || rest.startsWith('/career/');
};
let routes = index.meta.routes.filter((r) => !notShown(r));
if (only) routes = routes.filter((r) => r === only);
routes = routes.slice(0, limit);
console.log(`library: build ${index.meta.buildId}, complete ${index.meta.complete}, ${index.meta.routes.length} routes, ${Object.keys(index.entries).length} files; testing ${routes.length}`);

const exeAt = process.argv.indexOf('--exe');
const executablePath = exeAt > 0 ? path.resolve(process.argv[exeAt + 1]) : undefined;

// Website wording that the app rewords (src/shared/desktop-wording.ts) and that must not be
// shown. The tools' own subject ("Browser Mockup", "sent by browsers") is not meant.
const WEBSITE = String.raw`\b(?:in|inside|from|by|via) (?:your|this|the) browser\b|\b(?:your|this) browser\b|first visit|\bthis tab\b|any modern browser|on Jellykit \(|\b(?:your|this) device\b(?! (?:frame|pixel))`;
const websiteWording = () =>
  page_.evaluate((source) => {
    const text = document.body.innerText.replace(/\s+/g, ' ');
    return [...text.matchAll(new RegExp(`.{0,40}(?:${source}).{0,30}`, 'gi'))].map((m) => m[0].trim()).slice(0, 3);
  }, WEBSITE);
let page_;
let navOk = () => false;

const app = await launch({ profile, offline: true, executablePath });
const results = [];
const clientNav = [];
try {
  const page = await sitePage(app, 45000);
  page_ = page;
  await page.waitForLoadState('load', { timeout: 45000 });

  // The toolbar must say the app is offline and usable.
  const toolbar = await shellPage(app, 'toolbar');
  await sleep(800);
  const status = await toolbar.evaluate(() => window.shell.invoke('library:status'));
  console.log('status when offline:', JSON.stringify({ online: status.online, complete: status.complete, routes: `${status.routesCached}/${status.routesTotal}` }), '| toolbar says:', await toolbar.textContent('.status__text').catch(() => null));

  let current = null;
  // An in-app navigation worked: no reload, nothing missing, no error, desktop wording.
  navOk = (r) => r.clientSide && r.misses.length === 0 && r.textLength > 200 && r.pageErrors.length === 0 && r.website.length === 0;
  page.on('response', (res) => {
    if (!current) return;
    const url = res.url();
    const tag = res.headers()['x-shell-cache'];
    if (url.startsWith('https://jellykit.site')) {
      current.siteRequests++;
      // 503 and 504 are the shell's "not saved and no network" answers.
      if (res.status() >= 500) current.misses.push(`${res.status()} ${res.request().method()} ${url} (${tag})`);
      else if (res.status() === 404) current.notFound.push(url);
    }
  });
  page.on('requestfailed', (req) => {
    if (!current) return;
    const url = req.url();
    if (url.startsWith('blob:') || url.startsWith('data:')) return;
    // The debugger reports every HEAD answered by the request handler as "aborted" after the
    // status line has been delivered; the page's fetch() has its answer by then. A HEAD that
    // really fails shows up as a 504 response above.
    if (req.method() === 'HEAD' && req.failure()?.errorText === 'net::ERR_ABORTED') return;
    // Requests cut short because the test moved on to the next page.
    if (req.failure()?.errorText === 'net::ERR_ABORTED' && !url.startsWith('https://jellykit.site/_next/')) return;
    const line = `${req.failure()?.errorText ?? 'failed'} ${url}`;
    if (url.startsWith('https://jellykit.site')) current.misses.push(line);
    else current.external.push(line);
  });
  page.on('pageerror', (e) => current && current.pageErrors.push(String(e.message).slice(0, 300)));
  page.on('console', (m) => {
    if (current && m.type() === 'error') current.consoleErrors.push(m.text().slice(0, 300));
  });

  const started = Date.now();
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i];
    current = { route, status: 0, siteRequests: 0, misses: [], notFound: [], external: [], pageErrors: [], consoleErrors: [], website: [], h1: null, textLength: 0, ms: 0 };
    const t0 = Date.now();
    try {
      const res = await page.goto('https://jellykit.site' + route, { waitUntil: 'load', timeout: 30000 });
      current.status = res ? res.status() : 0;
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
      const seen = await page.evaluate(() => ({
        h1: document.querySelector('h1')?.textContent?.trim().slice(0, 80) ?? null,
        textLength: document.body.innerText.length,
        // React marks hydrated roots with internal keys on the container's children.
        hydrated: !!document.querySelector('main, [data-nextjs-scroll-focus-boundary], #__next, body > div'),
      }));
      current.h1 = seen.h1;
      current.textLength = seen.textLength;
      current.website = await websiteWording();
    } catch (e) {
      current.pageErrors.push('navigation: ' + String(e.message).slice(0, 200));
    }
    current.ms = Date.now() - t0;
    results.push(current);
    if ((i + 1) % 25 === 0 || i === routes.length - 1) {
      // The site's own /404/ page is saved with whatever status the server gave it (200 today).
      const bad = results.filter((r) => !(r.status === 200 || (r.route === '/404/' && r.status === 404)) || r.misses.length || r.pageErrors.length || r.website.length).length;
      console.log(`${i + 1}/${routes.length} opened, ${bad} with problems, ${Math.round((Date.now() - started) / 1000)} s`);
    }
  }
  current = null;

  // In-app navigation: click real links, as a person would, and make sure the site's router
  // gets its page data from the store (no full reload, no missing file).
  if (!only && limit === Infinity) {
    const categories = routes.filter((r) => /^\/[a-z]+\/$/.test(r) && !['/recent/', '/favorites/', '/settings/', '/contact/', '/privacy/'].includes(r) && r !== '/404/');
    for (const category of categories) {
      await page.goto('https://jellykit.site' + category, { waitUntil: 'load', timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
      const hrefs = await page.evaluate(() => [...new Set([...document.querySelectorAll('main a[href^="/tools/"]')].map((a) => a.getAttribute('href')))]);
      const picks = [hrefs[0], hrefs[Math.floor(hrefs.length / 3)], hrefs[Math.floor((2 * hrefs.length) / 3)], hrefs[hrefs.length - 1]].filter((h, i, all) => h && all.indexOf(h) === i);
      for (const href of picks) {
        current = { route: `${category} -> ${href}`, status: 200, siteRequests: 0, misses: [], notFound: [], external: [], pageErrors: [], consoleErrors: [], website: [], h1: null, textLength: 0, ms: 0, clientSide: false };
        const t0 = Date.now();
        try {
          await page.evaluate(() => { window.__e2eStay = true; });
          await page.locator(`main a[href="${href}"]`).first().click({ timeout: 8000 });
          await page.waitForFunction((h) => location.pathname === h, href, { timeout: 15000 });
          await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
          const seen = await page.evaluate(() => ({ stay: window.__e2eStay === true, h1: document.querySelector('h1')?.textContent?.trim().slice(0, 80) ?? null, textLength: document.body.innerText.length }));
          current.clientSide = seen.stay;
          current.h1 = seen.h1;
          current.textLength = seen.textLength;
          current.website = await websiteWording();
          await page.goBack({ waitUntil: 'load', timeout: 15000 });
          await page.waitForFunction((c) => location.pathname === c, category, { timeout: 15000 });
          await sleep(300);
        } catch (e) {
          current.pageErrors.push('navigation: ' + String(e.message).slice(0, 200));
          await page.goto('https://jellykit.site' + category, { waitUntil: 'load', timeout: 30000 }).catch(() => undefined);
        }
        current.ms = Date.now() - t0;
        clientNav.push(current);
      }
    }
    current = null;
    console.log(`in-app navigations: ${clientNav.length} tried, ${clientNav.filter(navOk).length} worked without a reload and in desktop wording`);
  }
} finally {
  await app.close().catch(() => undefined);
}

const faultLog = path.join(profile, 'errors.log');
const faults = existsSync(faultLog) ? readFileSync(faultLog, 'utf8').trim().split(/\r?\n/) : [];

const expected = (r) => (r.route === '/404/' ? [200, 404] : [200]);
const ok = results.filter((r) => expected(r).includes(r.status) && r.misses.length === 0 && r.textLength > 200 && r.pageErrors.length === 0 && r.website.length === 0);
const failed = results.filter((r) => !ok.includes(r));
const withExternal = results.filter((r) => r.external.length);
const withPageErrors = results.filter((r) => r.pageErrors.length);
const summary = {
  build: index.meta.buildId,
  routesTested: results.length,
  ok: ok.length,
  failed: failed.map((r) => ({ route: r.route, status: r.status, misses: r.misses.slice(0, 5), textLength: r.textLength, pageErrors: r.pageErrors.slice(0, 3), website: r.website })),
  routesWithWebsiteWording: results.filter((r) => r.website.length).length,
  routesWithExternalRequests: withExternal.length,
  externalHosts: [...new Set(withExternal.flatMap((r) => r.external.map((l) => { try { return new URL(l.split(' ').pop()).host; } catch { return l; } })))],
  routesWithPageErrors: withPageErrors.map((r) => ({ route: r.route, errors: r.pageErrors.slice(0, 2) })),
  notFoundUrls: [...new Set(results.flatMap((r) => r.notFound))].slice(0, 20),
  mainProcessFaults: faults.slice(0, 5),
  medianMs: results.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(results.length / 2)],
  inAppNavigations: {
    tried: clientNav.length,
    worked: clientNav.filter(navOk).length,
    problems: clientNav.filter((r) => !navOk(r)).map((r) => ({ route: r.route, clientSide: r.clientSide, misses: r.misses.slice(0, 4), errors: r.pageErrors.slice(0, 2), website: r.website })),
  },
};
writeFileSync(resultFile, JSON.stringify({ summary, results, clientNav }, null, 1));
console.log(JSON.stringify(summary, null, 1));
process.exitCode = failed.length === 0 && summary.inAppNavigations.problems.length === 0 && faults.length === 0 ? 0 : 1;
