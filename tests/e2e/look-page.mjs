// Screenshots of any pages of the tools as the desktop app shows them: wide in both themes and
// in a narrow window, each as the whole page. Used to look at the wording of a page.
//   node tests/e2e/look-page.mjs <profile-dir> <shots-dir> [--exe <exe>] [route ...]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyProfile, launch, sitePage, sleep } from './harness.mjs';

const args = process.argv.slice(2);
const exeAt = args.indexOf('--exe');
const exe = exeAt >= 0 ? path.resolve(args[exeAt + 1]) : undefined;
if (exeAt >= 0) args.splice(exeAt, 2);
const profile = path.resolve(args[0] ?? '.e2e/profile-look-page');
const shots = path.resolve(args[1] ?? '.e2e/shots-page');
const routes = args.slice(2).filter((a) => a.startsWith('/'));
if (routes.length === 0) routes.push('/', '/tools/image-rotate/');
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
  for (const route of routes) {
    const name = route.replace(/^\/|\/$/g, '').replace(/\//g, '_') || 'home';
    await resize(1500, 940);
    await site.goto('https://jellykit.site' + route, { waitUntil: 'load' });
    await site.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
    await sleep(1500);
    for (const theme of ['light', 'dark']) {
      await setTheme(theme);
      await site.screenshot({ path: path.join(shots, `${name}-${theme}.png`) });
    }
    await site.screenshot({ path: path.join(shots, `${name}-dark-full.png`), fullPage: true });
    await setTheme('light');
    await site.screenshot({ path: path.join(shots, `${name}-light-full.png`), fullPage: true });
    await resize(620, 900);
    await site.screenshot({ path: path.join(shots, `${name}-narrow.png`) });
    const title = await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().map((w) => w.getTitle()));
    console.log(`${route}  window title: ${JSON.stringify(title)}`);
  }
} finally {
  await app.close().catch(() => undefined);
}
