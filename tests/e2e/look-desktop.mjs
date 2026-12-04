// Screenshots of the parts adapted to the desktop app: the tools' Settings page, the end of the
// sidebar, and the app's Privacy, Contact and About pages.
//   node tests/e2e/look-desktop.mjs <profile-dir> <shots-dir> [--exe <exe>]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyProfile, launch, shellPage, sitePage, sleep } from './harness.mjs';

const profile = path.resolve(process.argv[2] ?? '.e2e/profile-look-desktop');
const shots = path.resolve(process.argv[3] ?? '.e2e/shots-desktop');
const exeAt = process.argv.indexOf('--exe');
const exe = exeAt > 0 ? path.resolve(process.argv[exeAt + 1]) : undefined;
emptyProfile(profile);
mkdirSync(shots, { recursive: true });
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));

const app = await launch({ profile, executablePath: exe });
try {
  const site = await sitePage(app, 45000);
  await site.waitForLoadState('load', { timeout: 45000 });
  const toolbar = await shellPage(app, 'toolbar');
  const invoke = (channel, ...args) => toolbar.evaluate(([c, a]) => window.shell.invoke(c, ...a), [channel, args]);
  const go = async (p) => {
    await invoke('nav:go', p);
    await site.waitForURL('https://jellykit.site' + p, { timeout: 30000 });
    await site.waitForLoadState('load');
    await sleep(1800);
  };
  const setTheme = async (theme) => {
    await site.evaluate((t) => {
      localStorage.setItem('theme', t);
      document.documentElement.setAttribute('data-theme', t);
    }, theme);
    await sleep(500);
  };

  await sleep(1500);
  const aside = site.locator('aside').first();
  const box = await aside.boundingBox();
  if (box) await site.screenshot({ path: path.join(shots, 'sidebar-end.png'), clip: { x: box.x, y: box.y + box.height - 190, width: box.width, height: 190 } });
  await go('/tools/image-rotate/');
  const related = site.getByRole('heading', { name: 'Related tools' });
  await related.scrollIntoViewIfNeeded().catch(() => undefined);
  await sleep(400);
  await site.screenshot({ path: path.join(shots, 'tool-page-end.png') });

  for (const theme of ['light', 'dark']) {
    await go('/settings/');
    await setTheme(theme);
    await site.waitForSelector('[data-desktop-app-settings]', { timeout: 10000 });
    await site.screenshot({ path: path.join(shots, `tool-settings-${theme}.png`) });
    await site.locator('main button', { hasText: 'Erase all local data' }).scrollIntoViewIfNeeded().catch(() => undefined);
    await sleep(300);
    await site.screenshot({ path: path.join(shots, `tool-settings-${theme}-end.png`) });
  }

  await invoke('app:openPanel', 'privacy');
  const panel = await shellPage(app, 'privacy');
  await sleep(900);
  await panel.screenshot({ path: path.join(shots, 'privacy-dark.png') });
  await setTheme('light');
  await sleep(600);
  await panel.screenshot({ path: path.join(shots, 'privacy-light.png') });
  await panel.locator('#erase-title').scrollIntoViewIfNeeded();
  await sleep(300);
  await panel.screenshot({ path: path.join(shots, 'privacy-light-end.png') });
  for (const name of ['contact', 'about']) {
    await invoke('app:openPanel', name);
    await panel.waitForFunction((n) => location.hash.includes(n), name, { timeout: 5000 });
    await sleep(600);
    await panel.screenshot({ path: path.join(shots, `${name}-light.png`) });
  }
  await app.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows()) w.setSize(400, 720);
  });
  await sleep(700);
  await invoke('app:openPanel', 'contact');
  await sleep(600);
  await panel.screenshot({ path: path.join(shots, 'contact-narrow.png') });
  const rail = await panel.evaluate(() => {
    const r = document.querySelector('.rail');
    return { scrolls: r.scrollWidth > r.clientWidth, width: r.clientWidth, needed: r.scrollWidth };
  });
  console.log('narrow section bar:', JSON.stringify(rail));
} finally {
  await app.close().catch(() => undefined);
}
