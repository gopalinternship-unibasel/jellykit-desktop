// Takes pictures of the toolbar in the states that compete for its room (find bar, toasts) at
// three window widths and in both themes, and of the Settings page. For a visual check.
//   node tests/e2e/look-toolbar.mjs <profile-dir> <shots-dir> [--exe <packaged exe>]
// It also measures one thing: how far one notch of Ctrl+wheel zooms the Library window.
import path from 'node:path';
import { launch, shellPage, sitePage, sleep } from './harness.mjs';

const profile = path.resolve(process.argv[2] ?? '.e2e/profile-look');
const shots = path.resolve(process.argv[3] ?? '.e2e/shots-toolbar');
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
  await sleep(2500);

  const setWidth = async (width) => {
    await app.evaluate(({ BrowserWindow, BaseWindow }, w) => {
      for (const win of BaseWindow.getAllWindows()) if (!BrowserWindow.getAllWindows().some((b) => b.id === win.id)) win.setSize(w, 760);
    }, width);
    await sleep(700);
  };
  const toast = (t) =>
    app.evaluate(({ webContents }, payload) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('#/toolbar'));
      wc.send('toast', payload);
    }, t);
  const menuClick = (labels) =>
    app.evaluate(({ Menu }, path_) => {
      let items = Menu.getApplicationMenu().items;
      let item = null;
      for (const label of path_) {
        item = items.find((i) => i.label.replace('&', '') === label);
        if (!item) throw new Error('menu item not found: ' + label);
        items = item.submenu ? item.submenu.items : [];
      }
      item.click();
    }, labels);
  const dismiss = async () => {
    const b = await toolbar.$('button[aria-label="Dismiss"]');
    if (b) await b.click();
    await sleep(250);
  };
  /** What of the toolbar can be seen and used, so the pictures can be checked against numbers. */
  const facts = () =>
    toolbar.evaluate(() => {
      const visible = (el) => !!el && el.getClientRects().length > 0;
      const text = document.querySelector('.toast__text');
      const names = [...document.querySelectorAll('header button')].filter(visible).map((b) => b.getAttribute('aria-label') || b.textContent.trim());
      return {
        width: window.innerWidth,
        buttons: names,
        toastText: text ? { shown: Math.round(text.getBoundingClientRect().width), needed: text.scrollWidth, lines: Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)) } : null,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    });

  const report = {};
  for (const theme of ['light', 'dark']) {
    for (const width of [480, 760, 1200]) {
      await setWidth(width);
      const tag = `${theme}-${width}`;
      await toolbar.screenshot({ path: path.join(shots, `toolbar-${tag}-plain.png`) });
      report[`${tag} plain`] = await facts();

      await toast({ id: 'a' + tag, kind: 'download', text: 'Saved quarterly-report-final-version-2.pdf', action: { label: 'Show in folder', command: 'download:show', arg: 'none' } });
      await sleep(400);
      await toolbar.screenshot({ path: path.join(shots, `toolbar-${tag}-toast-download.png`) });
      report[`${tag} download toast`] = await facts();
      await dismiss();

      await toast({ id: 'b' + tag, kind: 'error', text: 'The files could not be handed to the page. Drop them onto the window instead.' });
      await sleep(400);
      await toolbar.screenshot({ path: path.join(shots, `toolbar-${tag}-toast-error.png`) });
      report[`${tag} error toast`] = await facts();
      await dismiss();

      await menuClick(['Edit', 'Find in Page…']);
      await toolbar.waitForSelector('.find__input', { timeout: 5000 });
      await toolbar.fill('.find__input', 'PDF');
      await sleep(600);
      await toolbar.screenshot({ path: path.join(shots, `toolbar-${tag}-find.png`) });
      report[`${tag} find`] = await facts();
      await toolbar.press('.find__input', 'Escape');
      await sleep(300);
    }
    // The other theme: press the site's own theme button, the shell follows.
    await site.evaluate(() => document.querySelector('button[aria-label^="Switch to "]')?.click());
    await sleep(1200);
  }
  console.log(JSON.stringify(report, null, 1));

  // Settings and Library pages, wide and narrow, in the theme the run started with.
  await setWidth(1200);
  await toolbar.evaluate(() => window.shell.invoke('app:openPanel', 'settings'));
  const panel = await shellPage(app, 'settings');
  panel.on('console', (m) => m.type() === 'error' && errors.push('panel: ' + m.text()));
  panel.on('pageerror', (e) => errors.push('panel: ' + e.message));
  await sleep(900);
  await panel.screenshot({ path: path.join(shots, 'settings-wide.png') });
  // The page scrolls inside the window, so the lower sections need their own pictures.
  await panel.getByText('Camera, microphone and clipboard', { exact: true }).scrollIntoViewIfNeeded();
  await sleep(300);
  await panel.screenshot({ path: path.join(shots, 'settings-wide-permissions.png') });
  await panel.getByText('Developer tools', { exact: false }).last().scrollIntoViewIfNeeded().catch(() => undefined);
  await sleep(300);
  await panel.screenshot({ path: path.join(shots, 'settings-wide-end.png') });
  await toolbar.evaluate(() => window.shell.invoke('app:openPanel', 'library'));
  await panel.waitForFunction(() => location.hash.includes('library'), null, { timeout: 5000 });
  await sleep(900);
  await panel.screenshot({ path: path.join(shots, 'library-wide.png') });

  // One notch of Ctrl+wheel in the Library window: 10% is one step, 20% would be two.
  const zoom = await app.evaluate(async ({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('#/library'));
    const before = wc.getZoomFactor();
    wc.sendInputEvent({ type: 'mouseWheel', x: 200, y: 200, deltaX: 0, deltaY: 120, wheelTicksY: 1, modifiers: ['control'] });
    await new Promise((r) => setTimeout(r, 700));
    const after = wc.getZoomFactor();
    wc.setZoomFactor(before);
    return { before, after };
  });
  console.log('Ctrl+wheel zoom in the Library window:', JSON.stringify(zoom));

  await app.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows()) w.setSize(400, 720);
  });
  await sleep(700);
  await toolbar.evaluate(() => window.shell.invoke('app:openPanel', 'settings'));
  await panel.waitForFunction(() => location.hash.includes('settings'), null, { timeout: 5000 });
  await sleep(700);
  await panel.screenshot({ path: path.join(shots, 'settings-narrow.png') });
  await panel.getByText('Camera, microphone and clipboard', { exact: true }).scrollIntoViewIfNeeded();
  await sleep(300);
  await panel.screenshot({ path: path.join(shots, 'settings-narrow-permissions.png') });
} finally {
  if (errors.length) console.log('console errors:\n' + errors.join('\n'));
  else console.log('no console errors in the shell views');
  await app.close().catch(() => undefined);
}
