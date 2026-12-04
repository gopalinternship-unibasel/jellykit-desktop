// What the first page says, in every way the app can come to show it: loaded as a document,
// reloaded, drawn again by the site's code after a move inside the app, in a narrow window and
// in both themes; with a profile that starts from nothing, or (--offline) without a connection
// from a profile that holds a complete saved copy of the site. Fails when the page, a label of
// one of its elements, the window title or the app's toolbar still speaks of a website.
// Keeps screenshots and the texts it read in the shots folder.
//   node tests/e2e/probe-home.mjs <profile-dir> <shots-dir> [--exe <exe>] [--offline]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyProfile, launch, sitePage, sleep } from './harness.mjs';

const args = process.argv.slice(2);
const exeAt = args.indexOf('--exe');
const exe = exeAt >= 0 ? path.resolve(args[exeAt + 1]) : undefined;
if (exeAt >= 0) args.splice(exeAt, 2);
const offlineAt = args.indexOf('--offline');
const offline = offlineAt >= 0;
if (offline) args.splice(offlineAt, 1);
const profile = path.resolve(args[0] ?? '.e2e/profile-probe-home');
const shots = path.resolve(args[1] ?? '.e2e/shots-probe-home');
mkdirSync(shots, { recursive: true });
if (offline) {
  if (!existsSync(path.join(profile, 'offline-library', 'index.json'))) throw new Error('--offline needs a profile with a saved copy of the site: ' + profile);
} else {
  emptyProfile(profile);
  writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));
}

// Website wording that must not be shown; the tools' own subject ("Browser Mockup", "sent by
// browsers", "device frame") is not meant. The same test as in tests/e2e/features.mjs, and the
// headline's own words on top of it.
const WEBSITE =
  /\b(?:in|inside|from|by|via) (?:your|this|the) browser\b|\b(?:your|this) browser\b|first visit|\bthis tab\b|any modern browser|on Jellykit \(|\b(?:your|this) device\b(?! (?:frame|pixel))|right in your|free online tools/i;

const app = await launch({ profile, executablePath: exe, offline });
const report = { build: exe ?? 'development build', offline, states: [] };
let failed = 0;
try {
  const site = await sitePage(app, 45000);
  await site.waitForLoadState('load', { timeout: 45000 });
  const resize = async (width, height) => {
    await app.evaluate(({ BaseWindow }, [w, h]) => {
      for (const win of BaseWindow.getAllWindows()) win.setSize(w, h);
    }, [width, height]);
    await sleep(900);
  };
  // Everything a person can read on the page: its text, and the labels of the elements shown.
  const read = () =>
    site.evaluate(() => {
      const shown = (el) => el.getClientRects().length > 0;
      const labels = [];
      for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) {
        if (!shown(el)) continue;
        for (const name of ['aria-label', 'title', 'placeholder', 'alt']) {
          const value = el.getAttribute(name);
          if (value) labels.push(value);
        }
      }
      const h1 = document.querySelector('h1');
      return {
        path: location.pathname,
        headline: h1 ? h1.innerText.replace(/\s+/g, ' ').trim() : null,
        text: document.body.innerText,
        labels: [...new Set(labels)],
        pageTitle: document.title,
        width: innerWidth,
      };
    });
  const shellTexts = async () => {
    const out = [];
    for (const page of app.windows()) {
      let url = '';
      try {
        url = page.url();
        if (!url.startsWith('app://shell/')) continue;
        out.push(await page.evaluate(() => document.body.innerText));
      } catch {
        /* closed meanwhile */
      }
    }
    return out;
  };
  const state = async (name, shot) => {
    await sleep(1200);
    const page = await read();
    const windowTitles = await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().map((w) => w.getTitle()));
    const shell = await shellTexts();
    const lines = [...page.text.split('\n'), ...page.labels, ...windowTitles, ...shell.flatMap((t) => t.split('\n'))].map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    // The headline is two lines on the page; the test reads it as one sentence as well.
    const website = [...new Set([...lines, page.headline ?? '', page.text.replace(/\s+/g, ' ')].flatMap((l) => (WEBSITE.exec(l) ? [l.slice(Math.max(0, WEBSITE.exec(l).index - 60), WEBSITE.exec(l).index + 90)] : [])))];
    const browserLines = [...new Set(lines.filter((l) => /brows/i.test(l)))];
    const ok = page.path === '/' && website.length === 0 && /right on your desktop/i.test(page.headline ?? '');
    if (!ok) failed++;
    report.states.push({ name, ok, path: page.path, width: page.width, headline: page.headline, windowTitles, pageTitleOfTheSite: page.pageTitle, website, linesWithTheWordBrowser: browserLines });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: headline "${page.headline}"; window title ${JSON.stringify(windowTitles)}; website wording: ${website.length ? JSON.stringify(website) : 'none'}; lines with the word "browser": ${browserLines.length}`);
    if (shot) await site.screenshot({ path: path.join(shots, shot) });
    writeFileSync(path.join(shots, name.replace(/[^a-z0-9]+/gi, '-') + '.txt'), lines.join('\n') + '\n');
  };
  const setTheme = async (theme) => {
    await site.evaluate((t) => {
      localStorage.setItem('theme', t);
      document.documentElement.setAttribute('data-theme', t);
    }, theme);
    await sleep(500);
  };

  await resize(1500, 940);
  await site.goto('https://jellykit.site/', { waitUntil: 'load', timeout: 45000 });
  await site.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
  await state('first page as the app opens it', 'home-light.png');
  await setTheme('dark');
  await state('first page in the dark theme', 'home-dark.png');
  await setTheme('light');

  await site.reload({ waitUntil: 'load', timeout: 45000 });
  await state('first page after a reload');

  // A move inside the app and back: the site's code draws the page again from its own data.
  await site.click('aside a[href="/settings/"]');
  await site.waitForURL('**/settings/', { timeout: 20000 });
  await sleep(800);
  await site.click('aside a[href="/"]');
  await site.waitForURL('https://jellykit.site/', { timeout: 20000 });
  await state('first page drawn again after a move inside the app', 'home-after-move.png');

  await site.goBack({ waitUntil: 'commit' }).catch(() => undefined);
  await site.goForward({ waitUntil: 'commit' }).catch(() => undefined);
  await site.waitForURL('https://jellykit.site/', { timeout: 20000 });
  await state('first page after back and forward');

  await resize(620, 900);
  await site.reload({ waitUntil: 'load', timeout: 45000 });
  await state('first page in a narrow window', 'home-narrow.png');
  await resize(1500, 940);
} finally {
  await app.close().catch(() => undefined);
}
writeFileSync(path.join(shots, 'report.json'), JSON.stringify(report, null, 1) + '\n');
console.log(failed ? `FAILED  ${failed} of ${report.states.length} states` : `passed  all ${report.states.length} states`);
process.exit(failed ? 1 : 0);
