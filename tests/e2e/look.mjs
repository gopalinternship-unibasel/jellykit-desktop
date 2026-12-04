// Takes pictures of the interface for a visual check: the window with its toolbar, and the
// Library window's pages in light, dark and at a narrow width.
//   node tests/e2e/look.mjs <profile-dir> <shots-dir> [--wait-sync] [--exe <packaged exe>]
import path from 'node:path';
import { launch, shellPage, sitePage, sleep, windowShot } from './harness.mjs';

const profile = path.resolve(process.argv[2] ?? '.e2e/profile-look');
const shots = path.resolve(process.argv[3] ?? '.e2e/shots');
const waitSync = process.argv.includes('--wait-sync');

const exeAt = process.argv.indexOf('--exe');
const executablePath = exeAt > 0 ? path.resolve(process.argv[exeAt + 1]) : undefined;

const app = await launch({ profile, executablePath });
const errors = [];
try {
  const site = await sitePage(app, 45000);
  await site.waitForLoadState('load', { timeout: 45000 });
  const toolbar = await shellPage(app, 'toolbar');
  toolbar.on('console', (m) => m.type() === 'error' && errors.push('toolbar: ' + m.text()));
  toolbar.on('pageerror', (e) => errors.push('toolbar: ' + e.message));
  await sleep(1500);
  // Strict: a picture of the window that cannot be taken ends the run, as it always did here.
  await windowShot(app, path.join(shots, 'main-light.png'), { strict: true });

  await toolbar.evaluate(() => window.shell.invoke('app:openPanel', 'library'));
  const panel = await shellPage(app, 'library');
  panel.on('console', (m) => m.type() === 'error' && errors.push('panel: ' + m.text()));
  panel.on('pageerror', (e) => errors.push('panel: ' + e.message));
  await panel.waitForSelector('.hero__title', { timeout: 15000 });
  await sleep(1200);
  await panel.screenshot({ path: path.join(shots, 'library-first.png') });
  console.log('library headline:', await panel.textContent('.hero__title'));

  if (waitSync) {
    const started = Date.now();
    await panel.evaluate(() => window.shell.invoke('library:sync', { force: false }));
    await sleep(4000);
    await panel.screenshot({ path: path.join(shots, 'library-downloading.png') });
    for (;;) {
      const s = await panel.evaluate(() => window.shell.invoke('library:status'));
      if (!s.progress.running) {
        console.log('sync finished:', JSON.stringify({ phase: s.progress.phase, done: s.progress.done, total: s.progress.total, failed: s.progress.failed, error: s.progress.error, routes: `${s.routesCached}/${s.routesTotal}`, files: s.files, bytes: s.bytes, diskBytes: s.diskBytes, missing: s.missing, seconds: Math.round((Date.now() - started) / 1000) }));
        if (s.progress.phase !== 'done' || s.progress.failed > 0 || !s.complete) process.exitCode = 1;
        break;
      }
      if (Date.now() - started > 15 * 60 * 1000) throw new Error('sync did not finish in 15 minutes');
      await sleep(3000);
    }
    await sleep(1500);
  }
  await panel.screenshot({ path: path.join(shots, 'library-light.png') });
  await panel.screenshot({ path: path.join(shots, 'library-light-full.png'), fullPage: true });

  for (const route of ['downloads', 'settings', 'about']) {
    await toolbar.evaluate((r) => window.shell.invoke('app:openPanel', r), route);
    await panel.waitForFunction((r) => location.hash.includes(r), route, { timeout: 5000 });
    await sleep(500);
    await panel.screenshot({ path: path.join(shots, `${route}-light.png`), fullPage: true });
  }

  // Dark: press the site's own theme button, the shell follows.
  await site.evaluate(() => document.querySelector('button[aria-label^="Switch to "]')?.click());
  await sleep(1200);
  await windowShot(app, path.join(shots, 'main-dark.png'), { strict: true });
  for (const route of ['library', 'downloads', 'settings', 'about']) {
    await toolbar.evaluate((r) => window.shell.invoke('app:openPanel', r), route);
    await panel.waitForFunction((r) => location.hash.includes(r), route, { timeout: 5000 });
    await sleep(500);
    await panel.screenshot({ path: path.join(shots, `${route}-dark.png`) });
  }

  // Narrow: shrink both windows to their minimum widths.
  await app.evaluate(({ BrowserWindow, BaseWindow }) => {
    for (const w of BrowserWindow.getAllWindows()) w.setSize(400, 720);
    for (const w of BaseWindow.getAllWindows()) if (!BrowserWindow.getAllWindows().some((b) => b.id === w.id)) w.setSize(480, 760);
  });
  await sleep(900);
  for (const route of ['library', 'settings']) {
    await toolbar.evaluate((r) => window.shell.invoke('app:openPanel', r), route);
    await panel.waitForFunction((r) => location.hash.includes(r), route, { timeout: 5000 });
    await sleep(500);
    await panel.screenshot({ path: path.join(shots, `${route}-narrow-dark.png`) });
  }
  await windowShot(app, path.join(shots, 'main-narrow-dark.png'), { strict: true });

  // Find bar and a toast in the toolbar.
  await app.evaluate(({ BrowserWindow, BaseWindow }) => {
    for (const w of BaseWindow.getAllWindows()) if (!BrowserWindow.getAllWindows().some((b) => b.id === w.id)) w.setSize(1200, 800);
  });
  await toolbar.setViewportSize?.({ width: 1200, height: 44 }).catch(() => undefined);
  await sleep(600);
  await toolbar.screenshot({ path: path.join(shots, 'toolbar-dark.png') });

  // Back to light so the profile is left as it started.
  await site.evaluate(() => document.querySelector('button[aria-label^="Switch to "]')?.click());
  await sleep(800);
  await toolbar.screenshot({ path: path.join(shots, 'toolbar-light.png') });
} finally {
  if (errors.length) console.log('console errors:\n' + errors.join('\n'));
  else console.log('no console errors in the shell views');
  await app.close().catch(() => undefined);
}
