// Screenshots of the home page as the desktop app shows it (without the sponsors and without
// the Career category): wide in both themes, the category row, and a narrow window.
//   node tests/e2e/look-home.mjs <profile-dir> <shots-dir> [--exe <exe>]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyProfile, launch, sitePage, sleep } from './harness.mjs';

const profile = path.resolve(process.argv[2] ?? '.e2e/profile-look-home');
const shots = path.resolve(process.argv[3] ?? '.e2e/shots-home');
const exeAt = process.argv.indexOf('--exe');
const exe = exeAt > 0 ? path.resolve(process.argv[exeAt + 1]) : undefined;
emptyProfile(profile);
mkdirSync(shots, { recursive: true });
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));

const app = await launch({ profile, executablePath: exe });
try {
  const site = await sitePage(app, 45000);
  await site.waitForLoadState('load', { timeout: 45000 });
  const resize = async (width, height) => {
    await app.evaluate(({ BaseWindow }, [w, h]) => {
      for (const win of BaseWindow.getAllWindows()) win.setSize(w, h);
    }, [width, height]);
    await sleep(900);
  };
  const setTheme = async (theme) => {
    await site.evaluate((t) => {
      localStorage.setItem('theme', t);
      document.documentElement.setAttribute('data-theme', t);
    }, theme);
    await sleep(500);
  };

  await resize(1500, 940);
  await sleep(1500);
  for (const theme of ['light', 'dark']) {
    await setTheme(theme);
    await site.screenshot({ path: path.join(shots, `home-${theme}.png`) });
  }
  const layout = await site.evaluate(() => {
    const top = document.querySelector('main section[aria-label]');
    const first = top?.firstElementChild;
    return {
      window: innerWidth,
      section: top ? Math.round(top.getBoundingClientRect().width) : null,
      firstColumn: first ? Math.round(first.getBoundingClientRect().width) : null,
      columns: top ? getComputedStyle(top).gridTemplateColumns : null,
      chips: [...document.querySelectorAll('nav[aria-label="Categories"] a')].filter((a) => a.getClientRects().length > 0).map((a) => a.textContent.trim()),
      sidebar: [...document.querySelectorAll('aside li')].filter((li) => li.getClientRects().length > 0).map((li) => li.innerText.replace(/\s+/g, ' ').trim()),
    };
  });
  console.log(JSON.stringify(layout));
  await resize(620, 900);
  await site.screenshot({ path: path.join(shots, 'home-narrow.png') });
  // The narrow layout has its own category row and a Browse sheet in place of the sidebar.
  const shownText = (selector) =>
    site.evaluate((s) => [...document.querySelectorAll(s)].filter((el) => el.getClientRects().length > 0).map((el) => el.innerText.replace(/\s+/g, ' ').trim().slice(0, 28)), selector);
  console.log('narrow category row:', JSON.stringify(await shownText('nav[aria-label="Categories"] a')));
  await site.getByRole('button', { name: 'Browse' }).click();
  await sleep(900);
  console.log('Browse sheet:', JSON.stringify(await shownText('dialog[aria-label="Browse tools"] li')));
  console.log('links to the Career page still shown:', (await shownText('a[href="/career/"]')).length);
} finally {
  await app.close().catch(() => undefined);
}
