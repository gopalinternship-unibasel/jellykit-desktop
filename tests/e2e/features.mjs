// Exercises the desktop features against the real app and the real site (needs a connection).
//   node tests/e2e/features.mjs <profile-dir> <work-dir> [--exe <path to packaged exe>]
// Runs on Windows, macOS and Linux (under xvfb-run where there is no display). Where a system
// behaves differently by design, the check says so and expects that system's behaviour; a
// check that cannot run on a system is listed as skipped with the reason.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { launch, resolveExecutable, root, shellPage, sitePage, sleep } from './harness.mjs';

const require = createRequire(import.meta.url);
const profile = path.resolve(process.argv[2] ?? '.e2e/profile-features');
const work = path.resolve(process.argv[3] ?? '.e2e/features');
const exeAt = process.argv.indexOf('--exe');
// On macOS the path may name the .app bundle; the program inside it is what gets started.
const exe = exeAt > 0 ? resolveExecutable(path.resolve(process.argv[exeAt + 1])) : undefined;
// The app runs on the same system as this script.
const isMac = process.platform === 'darwin';
const isWindows = process.platform === 'win32';

rmSync(profile, { recursive: true, force: true });
rmSync(work, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
mkdirSync(path.join(work, 'downloads'), { recursive: true });
// Keep this run from downloading the whole site: it only checks features.
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));

const results = [];
async function check(name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: detail ?? '', ms: Date.now() - t0 });
    console.log(`PASS  ${name}${detail ? '  (' + detail + ')' : ''}`);
  } catch (e) {
    results.push({ name, ok: false, detail: String(e?.message ?? e).split('\n')[0].slice(0, 400), ms: Date.now() - t0 });
    console.log(`FAIL  ${name}: ${String(e?.message ?? e).split('\n')[0].slice(0, 400)}`);
  }
}
/** A check that cannot run on this system: listed, with the reason, and not counted as failed. */
function skip(name, reason) {
  results.push({ name, ok: true, skipped: true, detail: reason, ms: 0 });
  console.log(`SKIP  ${name}  (${reason})`);
}
const expect = (cond, message) => {
  if (!cond) throw new Error(message);
};
async function until(fn, message, timeoutMs = 12000, stepMs = 150) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last) return last;
    await sleep(stepMs);
  }
  throw new Error(message + (last === undefined ? '' : ` (last: ${JSON.stringify(last)})`));
}

// A synthetic camera and microphone, so the test never switches on the real ones.
const FAKE_MEDIA = ['--use-fake-device-for-media-stream'];
let app = await launch({ profile, executablePath: exe, args: FAKE_MEDIA });
let site = await sitePage(app, 45000);
await site.waitForLoadState('load', { timeout: 45000 });
let toolbar = await shellPage(app, 'toolbar');
const invoke = (channel, ...args) => toolbar.evaluate(([c, a]) => window.shell.invoke(c, ...a), [channel, args]);
const menuClick = (path_) =>
  app.evaluate(({ Menu }, labels) => {
    const same = (i, label) => i.label.replace('&', '') === label;
    const pick = (list, label) => list.find((i) => same(i, label) && i.visible !== false) ?? list.find((i) => same(i, label));
    let items = Menu.getApplicationMenu().items;
    let item = null;
    for (const label of labels) {
      item = pick(items, label);
      if (!item) break;
      items = item.submenu ? item.submenu.items : [];
    }
    if (!item && process.platform !== 'darwin') throw new Error('menu item not found: ' + labels.join(' > '));
    if (!item) {
      // The macOS menu bar has an application menu first, and an item may sit in another menu
      // there than on Windows and Linux (Settings, for example). On a Mac only, the item is then
      // looked for by its own label anywhere in the menu, and must be the only one of that name.
      const last = labels[labels.length - 1];
      const found = [];
      const walk = (list) => {
        for (const i of list) {
          if (same(i, last) && i.visible !== false) found.push(i);
          if (i.submenu) walk(i.submenu.items);
        }
      };
      walk(Menu.getApplicationMenu().items);
      if (found.length !== 1) throw new Error(`menu item not found: ${labels.join(' > ')} (${found.length} items named "${last}")`);
      item = found[0];
    }
    item.click();
  }, path_);
const goTool = async (p) => {
  await invoke('nav:go', p);
  await site.waitForURL('https://jellykit.site' + p, { timeout: 30000 });
  await site.waitForLoadState('load');
  await site.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
};

// The site view's history, as the main process sees it.
const siteHistory = () =>
  app.evaluate(({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://jellykit.site'));
    const h = wc.navigationHistory;
    const paths = [];
    for (let i = 0; i < h.length(); i++) paths.push(new URL(h.getEntryAtIndex(i).url).pathname);
    return { paths, forward: h.canGoForward() };
  });
const isHiddenPath = (p) => p === '/contact/' || p === '/privacy/' || /^\/(?:(?:zh|ja|es|fr|de|hi|ar)\/)?career\//.test(p);
const mainWindowSize = () =>
  app.evaluate(({ BaseWindow, BrowserWindow }) => BaseWindow.getAllWindows().find((w) => !BrowserWindow.getAllWindows().some((b) => b.id === w.id)).getSize());
const resizeMainWindow = async (width, height) => {
  await app.evaluate(({ BaseWindow, BrowserWindow }, [w, h]) => {
    const win = BaseWindow.getAllWindows().find((x) => !BrowserWindow.getAllWindows().some((b) => b.id === x.id));
    if (win.isMaximized()) win.unmaximize();
    win.setSize(w, h);
  }, [width, height]);
  await sleep(800);
};

// Test files, made by the app's own image code so they are valid.
const png = path.join(work, 'e2e-picture.png');
const png2 = path.join(work, 'e2e-second.png');
await app.evaluate(({ nativeImage }, files) => {
  const fs = process.mainModule.require('node:fs');
  files.forEach((file, n) => {
    const w = 320, h = 200;
    const buf = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      buf[i] = (x * 255) / w; buf[i + 1] = (y * 255) / h; buf[i + 2] = n ? 40 : 200; buf[i + 3] = 255;
    }
    fs.writeFileSync(file, nativeImage.createFromBitmap(buf, { width: w, height: h }).toPNG());
  });
}, [png, png2]);

await check('the site runs at its real origin with no shell API exposed to it', async () => {
  const info = await site.evaluate(() => ({ origin: location.origin, shell: 'shell' in window, req: typeof window.require, proc: typeof window.process }));
  expect(info.origin === 'https://jellykit.site' && !info.shell && info.req === 'undefined' && info.proc === 'undefined', JSON.stringify(info));
  return info.origin;
});

await check('the shell follows the site theme', async () => {
  const before = await toolbar.evaluate(() => document.documentElement.dataset.theme);
  await site.click('button[aria-label^="Switch to "]');
  const after = await until(async () => {
    const t = await toolbar.evaluate(() => document.documentElement.dataset.theme);
    return t !== before ? t : null;
  }, 'toolbar theme did not change');
  const siteTheme = await site.evaluate(() => document.documentElement.getAttribute('data-theme'));
  expect(after === siteTheme, `toolbar ${after}, site ${siteTheme}`);
  await site.click('button[aria-label^="Switch to "]');
  await until(async () => (await toolbar.evaluate(() => document.documentElement.dataset.theme)) === before, 'theme did not switch back');
  return `${before} -> ${after} -> ${before}`;
});

await check('toolbar navigation: go, back, forward, home', async () => {
  await goTool('/tools/pdf-merge/');
  expect((await invoke('nav:state')).path === '/tools/pdf-merge/', 'did not reach the tool');
  await toolbar.click('button[aria-label="Back"]');
  await until(async () => (await invoke('nav:state')).path === '/', 'back did not return home');
  await toolbar.click('button[aria-label="Forward"]');
  await until(async () => (await invoke('nav:state')).path === '/tools/pdf-merge/', 'forward did not return to the tool');
  await toolbar.click('button[aria-label="Home"]');
  await until(async () => (await invoke('nav:state')).path === '/', 'home did not work');
});

await check('find in page from the menu', async () => {
  await menuClick(['Edit', 'Find in Page…']);
  await toolbar.waitForSelector('.find__input', { timeout: 5000 });
  await toolbar.fill('.find__input', 'PDF');
  const count = await until(async () => {
    const t = await toolbar.textContent('.find__count');
    return /\d+ of \d+/.test(t ?? '') ? t : null;
  }, 'no match count shown');
  await toolbar.press('.find__input', 'Enter');
  await sleep(300);
  const next = await toolbar.textContent('.find__count');
  await toolbar.press('.find__input', 'Escape');
  await until(async () => !(await toolbar.$('.find__input')), 'find bar did not close');
  expect(count !== next, `Enter did not move to the next match (${count} then ${next})`);
  return `${count} then ${next}`;
});

await check('zoom from the menu', async () => {
  const before = await site.evaluate(() => window.devicePixelRatio);
  await menuClick(['View', 'Zoom In']);
  const z = await until(async () => {
    const s = await invoke('nav:state');
    return s.zoom > 1.05 ? s.zoom : null;
  }, 'zoom did not increase');
  const during = await site.evaluate(() => window.devicePixelRatio);
  await menuClick(['View', 'Actual Size']);
  await until(async () => Math.abs((await invoke('nav:state')).zoom - 1) < 0.001, 'zoom did not reset');
  expect(during > before, `devicePixelRatio ${before} -> ${during}`);
  return `zoom ${z}, devicePixelRatio ${before} -> ${during}`;
});

await check('a page in full screen gets the whole window, and the toolbar comes back afterwards', async () => {
  const layout = () =>
    app.evaluate(({ BaseWindow, BrowserWindow }) => {
      const win = BaseWindow.getAllWindows().find((w) => !BrowserWindow.getAllWindows().some((b) => b.id === w.id));
      const [, height] = win.getContentSize();
      const views = win.contentView.children.map((v) => ({ url: v.webContents ? v.webContents.getURL() : '', ...v.getBounds() }));
      const siteView = views.find((v) => v.url.startsWith('https://jellykit.site'));
      return { height, siteTop: siteView.y, siteHeight: siteView.height, windowFullScreen: win.isFullScreen() };
    });
  const before = await layout();
  expect(before.siteTop > 0, 'the site view did not start below the toolbar: ' + JSON.stringify(before));
  // Full screen needs a real key press or click; a key the page does not use stands in for it.
  await site.evaluate(() => {
    window.__fullScreenError = null;
    document.addEventListener('keydown', () => document.documentElement.requestFullscreen().catch((e) => (window.__fullScreenError = e.name)), { once: true, capture: true });
  });
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://jellykit.site')).focus());
  await site.keyboard.press('F9');
  const during = await until(async () => {
    const l = await layout();
    return l.siteTop === 0 ? l : null;
  }, 'the site view did not move up to the top of the window; page error: ' + (await site.evaluate(() => window.__fullScreenError)));
  // The window changes first; the page learns of it a moment later.
  await until(() => site.evaluate(() => !!document.fullscreenElement), 'the page does not report full screen', 5000);
  expect(during.siteHeight === during.height, `the site view does not fill the window: ${JSON.stringify(during)}`);
  await site.evaluate(() => document.exitFullscreen());
  const after = await until(async () => {
    const l = await layout();
    return l.siteTop === before.siteTop && !l.windowFullScreen ? l : null;
  }, 'the toolbar did not come back');
  expect(after.siteHeight === after.height - after.siteTop, `the site view has the wrong height afterwards: ${JSON.stringify(after)}`);
  return `site view at y=${before.siteTop} -> y=0, ${during.siteHeight} of ${during.height} px (window full screen: ${during.windowFullScreen}) -> y=${after.siteTop}`;
});

await check('external links open in the default browser, not in the app', async () => {
  await app.evaluate(({ shell }) => {
    globalThis.__opened = [];
    shell.openExternal = async (url) => {
      globalThis.__opened.push(url);
    };
  });
  const before = site.url();
  // A link of the test's own, so that the check does not depend on what the page links to.
  await site.evaluate(() => {
    const a = document.createElement('a');
    a.id = 'e2e-external';
    a.href = 'https://example.com/e2e';
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'external';
    a.style.cssText = 'position:fixed;left:8px;top:8px;z-index:2147483647;padding:8px;background:#fff;color:#000';
    document.body.append(a);
  });
  await site.click('#e2e-external');
  const opened = await until(async () => {
    const list = await app.evaluate(() => globalThis.__opened);
    return list.length ? list : null;
  }, 'shell.openExternal was not called');
  expect(site.url() === before, 'the site view navigated away');
  expect(opened[0] === 'https://example.com/e2e', opened[0]);
  await site.evaluate(() => document.getElementById('e2e-external')?.remove());
  return opened[0];
});

await check('the site’s donation link and feedback notes are not shown', async () => {
  const seen = () =>
    site.evaluate(() => {
      const links = [...document.querySelectorAll('a[href*="buymeacoffee.com"], a[href^="mailto:"][href*="subject=Jellykit"]')];
      const text = document.body.innerText;
      return { links: links.length, shown: links.filter((a) => a.getClientRects().length > 0).length, text: (/buy me a coffee|tell me on|find the tool you need/i.exec(text) ?? [null])[0] };
    });
  const out = {};
  for (const p of ['/', '/tools/image-rotate/', '/images/', '/settings/']) {
    await goTool(p);
    // The page may still be loading when it is asked; ask until it answers.
    const s = await until(() => seen().catch(() => null), 'the page did not settle: ' + p);
    expect(s.shown === 0 && s.text === null, `still shown on ${p}: ${JSON.stringify(s)}`);
    out[p] = s.links;
  }
  expect(out['/'] > 0 && out['/tools/image-rotate/'] > 1, 'the pages no longer carry the links this check looks for: ' + JSON.stringify(out));
  return 'links hidden per page: ' + JSON.stringify(out);
});

await check('the site’s donation pop-up never opens, and stays hidden when the site is made to draw it', async () => {
  await goTool('/');
  // The site's own code writes the same entry once its pop-up has opened, and the entry stays
  // from page to page. So it is taken away and the page loaded again: what is there afterwards,
  // only the app can have written.
  await site.evaluate(() => sessionStorage.removeItem('jellykit-support-popup'));
  await site.reload({ waitUntil: 'load' });
  const flag = await until(() => site.evaluate(() => sessionStorage.getItem('jellykit-support-popup')).catch(() => null), 'the pop-up is not marked as closed');
  expect(flag === '{"state":"closed"}', 'the pop-up is not marked as closed before the page runs: ' + flag);
  // The site's own switch draws the pop-up at once, whatever the storage says.
  await site.goto('https://jellykit.site/?support=1', { waitUntil: 'load', timeout: 30000 });
  try {
    const popup = await until(
      () =>
        site
          .evaluate(() => {
            const aside = document.querySelector('aside[role="dialog"]');
            if (!aside) return null;
            // The sidebar is an "aside" with the donation link inside it as well: it has to stay.
            const sidebar = document.querySelector('aside[aria-label="Main navigation"]');
            return {
              title: aside.querySelector('h2')?.textContent ?? '',
              display: getComputedStyle(aside).display,
              rects: aside.getClientRects().length,
              text: (/love jellykit|support me on|buy me a coffee|maybe later/i.exec(document.body.innerText) ?? [null])[0],
              width: innerWidth,
              sidebar: sidebar ? getComputedStyle(sidebar).display : 'missing',
              sidebarLinks: sidebar ? [...sidebar.querySelectorAll('a[href="/settings/"], a[href="/privacy/"]')].filter((a) => a.getClientRects().length > 0).length : 0,
              coffeeLinks: [...document.querySelectorAll('a[href*="buymeacoffee.com"]')].filter((a) => a.getClientRects().length > 0).length,
            };
          })
          .catch(() => null),
      'the site did not draw its pop-up, so this check would show nothing',
      20000,
    );
    expect(/love jellykit/i.test(popup.title), 'another dialog was found: ' + JSON.stringify(popup));
    expect(popup.display === 'none' && popup.rects === 0 && popup.text === null, 'the donation pop-up is shown: ' + JSON.stringify(popup));
    expect(popup.coffeeLinks === 0, 'a donation link is shown: ' + JSON.stringify(popup));
    expect(popup.width >= 768, 'the window is too narrow for the sidebar, so this check would show nothing about it: ' + popup.width);
    expect(popup.sidebar !== 'none' && popup.sidebar !== 'missing' && popup.sidebarLinks === 2, 'the sidebar went with the pop-up: ' + JSON.stringify(popup));
    return `drawn by the site's own switch ("${popup.title}") and not shown; the sidebar stays (${popup.sidebarLinks} of its links seen); marked closed on a normal start`;
  } finally {
    await goTool('/');
  }
});

await check('Contact and Privacy open pages of the app, not of the site', async () => {
  await goTool('/');
  const before = site.url();
  await site.click('aside a[href="/privacy/"]');
  const panel = await shellPage(app, 'privacy');
  const title = async () => ((await panel.textContent('h1').catch(() => '')) ?? '').trim();
  await until(async () => (await title()) === 'Privacy', 'the Privacy page of the app did not open');
  expect(/stay on this computer/i.test(await panel.evaluate(() => document.body.innerText)), 'the Privacy page does not say where files stay');
  await site.click('aside a[href="/contact/"]');
  await until(async () => (await title()) === 'Contact', 'the Contact page of the app did not open');
  expect(site.url() === before, 'the site view left its page: ' + site.url());
  // Asked for by address, as the menu does.
  await invoke('nav:go', '/privacy/');
  await until(async () => (await title()) === 'Privacy', 'asking for /privacy/ did not open the page of the app');
  // Reached without a link, as the site's own search could do.
  await site.evaluate(() => history.pushState({}, '', '/contact/'));
  await until(async () => (await title()) === 'Contact' && site.url() === before, 'a replaced page reached without a link was not handed to the app');
  // The site's code reports such a page twice; the view must step back once, not twice.
  await sleep(1500);
  expect(site.url() === before, 'the site view did not stay on the page it stepped back to: ' + site.url());
  const after = await siteHistory();
  expect(!after.forward && !after.paths.some(isHiddenPath), 'a replaced page stayed in the Back and Forward history: ' + JSON.stringify(after));
  const names = await panel.evaluate(() => [...document.querySelectorAll('.rail__link')].map((a) => a.textContent.trim()).join(', '));
  return `sections of the app window: ${names}`;
});

await check('the home page shows no sponsors and the Career category is not offered', async () => {
  const original = await mainWindowSize();
  const shownCareerLinks = () => site.evaluate(() => [...document.querySelectorAll('a[href^="/career/"]')].filter((a) => a.getClientRects().length > 0).length);
  let summary = '';
  try {
    // Wide enough for the two-column top section and the full sidebar.
    await resizeMainWindow(1440, 900);
    await goTool('/');
    const seen = () =>
      site.evaluate(() => {
        const shown = (list) => list.filter((el) => el.getClientRects().length > 0);
        const sponsors = [...document.querySelectorAll('a[data-sponsor-link], a[rel~="sponsored"], a[href^="mailto:"][href*="Sponsoring"], section[aria-label="Sponsor slots"] a')];
        const career = [...document.querySelectorAll('a[href^="/career/"]')];
        const top = document.querySelector('main section[aria-label]');
        const columns = top ? shown([...top.children]) : [];
        return {
          width: innerWidth,
          sponsors: sponsors.length,
          sponsorsShown: shown(sponsors).length,
          career: career.length,
          careerShown: shown(career).length,
          text: (/sponsored by|sponsor slots|powered by|your brand here|want one of these slots/i.exec(document.body.innerText) ?? [null])[0],
          tracks: top ? getComputedStyle(top).gridTemplateColumns.split(' ').length : 0,
          columnsShown: columns.length,
          unusedWidth: top && columns[0] ? Math.round(top.getBoundingClientRect().width - columns[0].getBoundingClientRect().width) : -1,
          emptyRows: shown([...document.querySelectorAll('aside li')]).filter((li) => li.innerText.trim() === '').length,
        };
      });
    const s = await until(() => seen().catch(() => null), 'the home page could not be read');
    expect(s.width >= 1024, 'the site view is narrower than the layout this check is about: ' + JSON.stringify(s));
    expect(s.sponsors > 0 && s.career > 0, 'the home page no longer carries what this check looks for: ' + JSON.stringify(s));
    expect(s.sponsorsShown === 0 && s.careerShown === 0 && s.text === null, 'still shown on the home page: ' + JSON.stringify(s));
    expect(s.tracks === 1 && s.columnsShown === 1 && s.unusedWidth === 0 && s.emptyRows === 0, 'the hidden parts left a gap: ' + JSON.stringify(s));

    // The collapsed sidebar draws its own entries.
    await site.locator('aside button[aria-label*="sidebar" i]').first().click();
    const collapsed = await until(
      () =>
        site.evaluate(() => {
          const aside = document.querySelector('aside');
          if (!aside || aside.getBoundingClientRect().width > 120) return null;
          const links = [...aside.querySelectorAll('a')].filter((a) => a.getClientRects().length > 0);
          const tops = links.map((a) => Math.round(a.getBoundingClientRect().top));
          const at = links.findIndex((a) => a.getAttribute('href') === '/design/');
          return {
            inDocument: aside.querySelectorAll('a[href^="/career/"]').length,
            shown: links.filter((a) => (a.getAttribute('href') ?? '').startsWith('/career/')).length,
            stepBefore: at > 0 ? tops[at] - tops[at - 1] : null,
            stepAfter: at >= 0 && at + 1 < links.length ? tops[at + 1] - tops[at] : null,
          };
        }),
      'the sidebar did not collapse',
    );
    expect(collapsed.inDocument > 0, 'the collapsed sidebar no longer carries a Career entry to hide: ' + JSON.stringify(collapsed));
    expect(collapsed.shown === 0 && collapsed.stepBefore !== null && collapsed.stepBefore === collapsed.stepAfter, 'the collapsed sidebar shows the Career entry or a gap in its place: ' + JSON.stringify(collapsed));
    await site.locator('aside button[aria-label*="sidebar" i]').first().click();
    await until(() => site.evaluate(() => document.querySelector('aside').getBoundingClientRect().width > 120), 'the sidebar did not open again');

    // The narrow layout has a category row and a Browse sheet in place of the sidebar.
    await resizeMainWindow(620, 900);
    const row = await until(
      () =>
        site.evaluate(() => {
          const all = [...document.querySelectorAll('nav[aria-label="Categories"] a')];
          const shown = all.filter((a) => a.getClientRects().length > 0);
          const career = all.filter((a) => (a.getAttribute('href') ?? '').startsWith('/career/'));
          return shown.length ? { all: all.length, shown: shown.length, career: career.length } : null;
        }),
      'the narrow category row did not appear',
    );
    expect(row.career > 0 && row.shown === row.all - row.career, 'the narrow category row is not the categories without Career: ' + JSON.stringify(row));
    expect((await shownCareerLinks()) === 0, 'a link to the Career page is shown in the narrow layout');
    await site.getByRole('button', { name: 'Browse' }).click();
    const sheet = await until(
      () =>
        site.evaluate(() => {
          const dialog = document.querySelector('dialog[aria-label="Browse tools"]');
          const items = [...(dialog?.querySelectorAll('li') ?? [])];
          const shown = items.filter((li) => li.getClientRects().length > 0);
          if (!shown.length) return null;
          return {
            all: items.length,
            shown: shown.length,
            empty: shown.filter((li) => li.innerText.trim() === '').length,
            career: items.filter((li) => li.querySelector('a[href^="/career/"]')).length,
          };
        }),
      'the Browse sheet did not open',
    );
    expect(sheet.career > 0 && sheet.shown === sheet.all - sheet.career && sheet.empty === 0, 'the Browse sheet is not the categories without Career: ' + JSON.stringify(sheet));
    expect((await shownCareerLinks()) === 0, 'a link to the Career page is shown in the Browse sheet');
    await site.keyboard.press('Escape');
    summary = `sponsor links hidden: ${s.sponsors}; Career links hidden: ${s.career} wide, ${row.career + sheet.career} narrow, ${collapsed.inDocument} in the collapsed sidebar`;
  } finally {
    await resizeMainWindow(original[0], original[1]);
  }

  // Asked for by address, the Career page is answered with the home page.
  await goTool('/images/');
  await invoke('nav:go', '/career/');
  await until(() => new URL(site.url()).pathname === '/', 'asking for /career/ did not lead to the home page: ' + site.url());
  // Reached without a link, it is left again: once, and without staying in the history.
  await goTool('/images/');
  const here = site.url();
  await site.evaluate(() => history.pushState({}, '', '/career/'));
  await until(() => site.url() === here, 'the Career page reached without a link was not left again');
  await sleep(1500);
  expect(site.url() === here, 'the site view did not stay on the page it stepped back to: ' + site.url());
  const after = await siteHistory();
  expect(!after.forward && !after.paths.some(isHiddenPath), 'the Career page stayed in the Back and Forward history: ' + JSON.stringify(after));
  // A navigation the page starts itself is refused before anything of the Career page loads.
  let loads = 0;
  const onNavigated = (frame) => {
    if (frame === site.mainFrame() && new URL(frame.url()).pathname.startsWith('/career/')) loads += 1;
  };
  site.on('framenavigated', onNavigated);
  await site.evaluate(() => void (location.href = '/career/')).catch(() => undefined);
  await sleep(1500);
  site.off('framenavigated', onNavigated);
  expect(loads === 0 && site.url() === here, `a navigation to the Career page went through (${loads} time(s)); now at ${site.url()}`);
  return summary;
});

await check('the tools’ Settings page is worded for the desktop and leads to the app settings', async () => {
  await goTool('/settings/');
  const row = await until(() => site.evaluate(() => document.querySelector('[data-desktop-app-settings]')?.innerText ?? null), 'the App settings row did not appear', 10000);
  const text = await site.evaluate(() => document.querySelector('main').innerText);
  expect(!/in this browser/i.test(text) && /on this computer/i.test(text), 'the browser wording is still there');
  expect(/theme/i.test(text) && /erase all local data/i.test(text), 'the settings of the tools are gone');
  await site.click('[data-desktop-app-settings] button');
  const panel = await shellPage(app, 'settings');
  await until(async () => /Changes apply straight away/.test(await panel.evaluate(() => document.body.innerText)), 'the app settings did not open');
  return row.replace(/\s+/g, ' ').slice(0, 90);
});

await check('the pages speak of a desktop app, not of a website', async () => {
  // Website wording that must not be shown; the tools' own subject ("Browser Mockup", "sent by
  // browsers", "device frame") is not meant.
  const WEBSITE =
    /\b(?:in|inside|from|by|via) (?:your|this|the) browser\b|\b(?:your|this) browser\b|first visit|\bthis tab\b|any modern browser|on Jellykit \(|\b(?:your|this) device\b(?! (?:frame|pixel))/i;
  const shown = () => site.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const windowTitle = () =>
    app.evaluate(({ BaseWindow, BrowserWindow }) => BaseWindow.getAllWindows().find((w) => !BrowserWindow.getAllWindows().some((b) => b.id === w.id)).getTitle());
  const problems = [];
  const onPageError = (e) => problems.push('page error: ' + String(e.message).slice(0, 200));
  const onConsole = (m) => {
    if (m.type() !== 'error') return;
    const from = m.location()?.url ?? '';
    // The site's page-view counter is a server of its own. When that server answers with an
    // error, the page says so here; it says nothing about the pages (the counter has its own check).
    if (/^https:\/\/analytics\.jellykit\.site\//.test(from) && /Failed to load resource/.test(m.text())) return;
    problems.push('console: ' + m.text().slice(0, 200) + (from ? ' [' + from.slice(0, 160) + ']' : ''));
  };
  site.on('pageerror', onPageError);
  site.on('console', onConsole);
  try {
    // The home page, loaded as a document: markup, embedded data and scripts must agree, or the
    // site's code would report the difference and put its own words back.
    await goTool('/');
    await sleep(1500);
    const home = await shown();
    const headline = await site.evaluate(() => document.querySelector('h1')?.innerText.replace(/\s+/g, ' ').trim());
    expect(/Right on your desktop\./i.test(headline ?? ''), 'the headline reads: ' + headline);
    expect(/runs on your computer/i.test(home) && /All processed directly on your computer/i.test(home), 'the home page does not say where the tools run');
    expect(/stored on this computer/i.test(home) && /Click the star/.test(home), 'the favorites note is not worded for the desktop');
    expect(!WEBSITE.test(home), 'website wording on the home page: ' + (WEBSITE.exec(home) ?? [''])[0]);
    expect(/and your files never leave it\./.test(home) && /Once the offline library is downloaded, the tools work without a connection\./.test(home), 'the home page’s sentences on files and on working offline are not reworded');
    // The website's count of its users is in the page and not shown.
    const badge = await site.evaluate(() => {
      const icon = document.querySelector('svg.lucide-users');
      return { there: !!icon, shown: icon ? icon.parentElement.getClientRects().length > 0 : false, text: /2,000,000/.test(document.body.innerText) };
    });
    expect(badge.there, 'the home page no longer carries the users badge this check looks for');
    expect(!badge.shown && !badge.text, 'the website’s count of its users is shown: ' + JSON.stringify(badge));
    // Keys are named as on the keyboard of the system from the first moment: in the page as it
    // is delivered (before the page's code runs) and on screen. On Windows and Linux that is
    // Ctrl; on macOS the site's own Command symbol is right and is kept.
    const delivered = await site.evaluate(async () => (await (await fetch(location.href)).text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''));
    if (isMac) {
      expect(delivered.includes('aria-label="⌘ K"') && !delivered.includes('aria-label="Ctrl K"'), 'the delivered page does not keep the Command key symbol');
      expect(home.includes('⌘') && !/Ctrl\s*K/.test(home), 'the home page does not name the Command key');
    } else {
      expect(delivered.includes('aria-label="Ctrl K"') && !delivered.includes('⌘'), 'the delivered page still draws the Mac key symbol');
      expect(!home.includes('⌘') && /Ctrl\s*K/.test(home), 'the home page does not name the Ctrl key');
    }
    expect((await windowTitle()) === 'Jellykit Desktop', 'the window title on the home page is: ' + (await windowTitle()));

    // A tool page, loaded as a document.
    await goTool('/tools/image-rotate/');
    await sleep(1500);
    const tool = await shown();
    for (const phrase of [
      'Runs on this computer · nothing uploaded',
      'is free and runs in this app:',
      'Open Image Rotator in Jellykit Desktop.',
      'runs entirely on your own computer',
      'onto the window, or click to choose',
      'Works offline once the library is downloaded',
      'Do I need to install anything else?',
      'No. It runs inside Jellykit Desktop on this computer, with nothing else to install.',
      'Files never leave your computer',
      'The common formats the app can read',
    ]) {
      expect(tool.includes(phrase), 'the tool page does not say: ' + phrase);
    }
    expect(!WEBSITE.test(tool) && !/jellykit\.site\/tools/.test(tool), 'website wording on the tool page: ' + (WEBSITE.exec(tool) ?? ['a web address'])[0]);
    expect((await windowTitle()) === 'Image Rotator - Jellykit Desktop', 'the window title on the tool page is: ' + (await windowTitle()));
    const nav = await invoke('nav:state');
    expect(nav.title === 'Image Rotator', 'the toolbar gets the title: ' + nav.title);

    // Moving on inside the app takes the next page from its data file, not from a document.
    await goTool('/images/');
    await site.evaluate(() => void (window.__e2eStay = true));
    await site.locator('main a[href="/tools/image-crop/"]').first().click();
    await site.waitForFunction(() => location.pathname === '/tools/image-crop/', null, { timeout: 20000 });
    await until(async () => (await shown()).includes('Runs on this computer · nothing uploaded'), 'the page reached inside the app is not worded for the desktop');
    const moved = await shown();
    expect(await site.evaluate(() => window.__e2eStay === true), 'the page was loaded as a new document');
    expect(moved.includes('Do I need to install anything else?') && !WEBSITE.test(moved), 'website wording after moving inside the app: ' + (WEBSITE.exec(moved) ?? [''])[0]);

    // The app's own search lists the tools in the same words.
    const rows = await invoke('library:tools');
    const client = rows.find((t) => t.id === 'http-client');
    expect(client && /from your computer\.?$/.test(client.description), 'the tool list says: ' + client?.description);
    expect(!rows.some((t) => WEBSITE.test(t.description)), 'website wording in the tool list');

    await sleep(500);
    // The site asks for a service worker file it does not have, on every page; that is not ours.
    const real = [...new Set(problems)].filter((line) => !/when fetching the script/.test(line));
    expect(real.length === 0, 'the pages reported problems: ' + real.slice(0, 4).join(' | '));
    return `headline "${headline}"; ${rows.length} tools listed`;
  } finally {
    site.off('pageerror', onPageError);
    site.off('console', onConsole);
  }
});

await invoke('settings:set', { downloads: { directory: path.join(work, 'downloads'), askEachTime: false } });

// The image tools export through an "Export" panel with a "Download" button.
async function exportFromTool() {
  const download = site.getByRole('button', { name: 'Download', exact: true });
  if (!(await download.isVisible().catch(() => false))) await site.getByRole('button', { name: 'Export', exact: true }).click();
  await download.click({ timeout: 8000 });
}
// The file chooser is answered by the test from here on. It is replaced before the first check
// that needs it, so that a check failing early can never leave a real dialog on the screen.
await app.evaluate(({ dialog }, files) => {
  globalThis.__realOpenDialog = dialog.showOpenDialog;
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files });
}, [png]);
await check('File > Open hands a real file to the tool on screen', async () => {
  await goTool('/tools/image-rotate/');
  // 30 s: right after the site is redeployed a tool's own code can take a while to arrive.
  await site.waitForSelector('.dropzone > input[type=file]', { state: 'attached', timeout: 30000 });
  const before = await site.evaluate(() => ({ canvases: document.querySelectorAll('canvas').length, imgs: document.querySelectorAll('img[src^="blob:"]').length, text: document.body.innerText.length, dropzone: !!document.querySelector('.dropzone') }));
  await invoke('app:openFiles');
  const after = await until(async () => {
    const s = await site.evaluate(() => ({ canvases: document.querySelectorAll('canvas').length, imgs: document.querySelectorAll('img[src^="blob:"]').length, text: document.body.innerText.length, dropzone: !!document.querySelector('.dropzone'), named: document.body.innerText.includes('e2e-picture') }));
    return s.canvases > before.canvases || s.imgs > before.imgs || s.named || (before.dropzone && !s.dropzone) ? s : null;
  }, 'the tool did not react to the file');
  // The size appears a moment after the picture; if it never does, say what the page shows.
  await until(() => site.evaluate(() => /320\s*[x×]\s*200/.test(document.body.innerText)), 'the tool does not report the picture as 320 x 200', 6000).catch(async (err) => {
    const numbers = await site.evaluate(() => (document.body.innerText.match(/\d{2,4}\s*\S?\s*\d{2,4}/g) ?? []).slice(0, 8).join(' | '));
    throw new Error(`${err.message}; numbers on the page: ${numbers}`);
  });
  return `the tool shows the picture (${after.canvases} canvas) and reports it as 320 x 200`;
});

await check('a file exported by a tool is saved to the downloads folder and listed', async () => {
  await exportFromTool();
  const record = await until(async () => {
    const list = await invoke('downloads:list');
    return list.find((r) => r.state === 'completed') ?? null;
  }, 'no completed download');
  expect(existsSync(record.path), 'file is not on disk: ' + record.path);
  expect(path.dirname(record.path) === path.join(work, 'downloads'), 'saved to the wrong folder: ' + record.path);
  expect(statSync(record.path).size > 100, 'file is empty');
  expect(record.sourcePath === '/tools/image-rotate/', 'wrong source: ' + record.sourcePath);
  const toast = await until(async () => await toolbar.textContent('.toast__text').catch(() => null), 'no toast in the toolbar', 5000);
  return `${record.filename}, ${statSync(record.path).size} bytes; toast: "${toast}"`;
});

await check('a second export with the same name does not overwrite the first', async () => {
  await exportFromTool();
  const list = await until(async () => {
    const l = (await invoke('downloads:list')).filter((r) => r.state === 'completed');
    return l.length >= 2 ? l : null;
  }, 'second download did not complete');
  const names = readdirSync(path.join(work, 'downloads'));
  expect(new Set(list.map((r) => r.path)).size === list.length && names.length >= 2, 'paths collide: ' + names.join(', '));
  return names.join(', ');
});

await check('Downloads page lists the files and can remove an entry', async () => {
  await invoke('app:openPanel', 'downloads');
  const panel = await shellPage(app, 'downloads');
  await panel.waitForSelector('.table--downloads tbody tr', { timeout: 8000 });
  const rows = await panel.locator('.table--downloads tbody tr').count();
  await panel.locator('.table--downloads tbody tr').first().getByRole('button', { name: /^Remove/ }).click();
  await until(async () => (await panel.locator('.table--downloads tbody tr').count()) === rows - 1, 'row was not removed');
  expect(readdirSync(path.join(work, 'downloads')).length >= 2, 'removing a list entry deleted a file');
  return `${rows} rows, then ${rows - 1}; files kept on disk`;
});

await check('file opening still works when the debugger is busy (fallback path)', async () => {
  await goTool('/tools/image-crop/');
  await site.waitForSelector('.dropzone > input[type=file]', { state: 'attached', timeout: 15000 });
  await app.evaluate(({ webContents }) => {
    for (const wc of webContents.getAllWebContents()) {
      if (wc.getURL().startsWith('https://jellykit.site')) {
        globalThis.__realAttach = wc.debugger.attach.bind(wc.debugger);
        wc.debugger.attach = () => {
          throw new Error('busy');
        };
      }
    }
  });
  const before = await site.evaluate(() => ({ canvases: document.querySelectorAll('canvas').length, imgs: document.querySelectorAll('img[src^="blob:"]').length, dropzone: !!document.querySelector('.dropzone') }));
  await invoke('app:openFiles');
  const after = await until(async () => {
    const s = await site.evaluate(() => ({ canvases: document.querySelectorAll('canvas').length, imgs: document.querySelectorAll('img[src^="blob:"]').length, dropzone: !!document.querySelector('.dropzone'), named: document.body.innerText.includes('e2e-picture') }));
    return s.canvases > before.canvases || s.imgs > before.imgs || s.named || (before.dropzone && !s.dropzone) ? s : null;
  }, 'the tool did not react to the file');
  await app.evaluate(({ webContents }) => {
    for (const wc of webContents.getAllWebContents()) if (wc.getURL().startsWith('https://jellykit.site')) wc.debugger.attach = globalThis.__realAttach;
  });
  return JSON.stringify(after);
});

await check('opening a file with the app (second launch) offers the matching tools', async () => {
  // Leave the tool first so no unsaved-changes prompt is involved.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0;
  });
  await invoke('nav:home');
  await until(async () => (await invoke('nav:state')).path === '/', 'did not reach home');
  await goTool('/tools/pdf-merge/');
  const child = spawn(exe ?? require('electron'), exe ? [png2] : [root, png2], { env: { ...process.env, JELLYKIT_USER_DATA: profile }, stdio: 'ignore' });
  const code = await new Promise((resolve) => child.on('exit', resolve));
  await until(async () => (await invoke('nav:state')).path === '/', 'the app did not go to the home page');
  const offers = await until(async () => {
    const n = await site.evaluate(() => [...document.querySelectorAll('button[data-action]')].map((b) => b.textContent.trim().slice(0, 40)));
    return n.length ? n : null;
  }, 'no tool suggestions appeared for the file', 20000);
  return `second process exited with ${code}; ${offers.length} suggestions, first: ${offers[0]}`;
});

await check('choosing a suggestion opens that tool with the file', async () => {
  await site.locator('button[data-action]').first().click();
  await until(async () => (await invoke('nav:state')).path?.startsWith('/tools/'), 'did not open a tool');
  const state = await until(async () => {
    const s = await site.evaluate(() => ({ path: location.pathname, canvases: document.querySelectorAll('canvas').length, imgs: document.querySelectorAll('img[src^="blob:"]').length, named: document.body.innerText.includes('e2e-second') }));
    return s.canvases || s.imgs || s.named ? s : null;
  }, 'the tool did not show the file', 15000);
  return JSON.stringify(state);
});

// On a Mac, "Always allow" goes on to ask macOS itself, whose prompt would wait for a person.
const macCamera = process.platform === 'darwin' ? await app.evaluate(({ systemPreferences }) => systemPreferences.getMediaAccessStatus('camera')) : 'granted';
if (macCamera !== 'granted') {
  skip('camera permission: Never allow blocks, Always allow lets the request through', `macOS has not given the app the Camera permission (${macCamera})`);
} else await check('camera permission: Never allow blocks, Always allow lets the request through', async () => {
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0;
  });
  await invoke('nav:home');
  await until(async () => (await invoke('nav:state')).path === '/', 'did not reach home');
  const ask = () => site.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); return 'stream'; }, (e) => e.name));
  await invoke('settings:set', { permissions: { camera: 'deny' } });
  const denied = await ask();
  await invoke('settings:set', { permissions: { camera: 'allow' } });
  const allowed = await ask();
  expect(denied === 'NotAllowedError', 'deny gave ' + denied);
  expect(allowed !== 'NotAllowedError', 'allow gave ' + allowed);
  return `deny -> ${denied}; allow -> ${allowed}`;
});

await check('camera permission: Ask shows a prompt and respects the answer', async () => {
  await invoke('settings:set', { permissions: { camera: 'ask' } });
  await app.evaluate(({ dialog }) => {
    globalThis.__prompts = [];
    dialog.showMessageBox = async (...args) => {
      const options = args[args.length - 1];
      globalThis.__prompts.push({ message: options.message, buttons: options.buttons });
      return { response: options.buttons.findIndex((b) => /block|deny|don/i.test(b)), checkboxChecked: false };
    };
  });
  const answer = await site.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'stream', (e) => e.name));
  const prompts = await app.evaluate(() => globalThis.__prompts);
  expect(prompts.length === 1, `expected one prompt, saw ${prompts.length}`);
  expect(answer === 'NotAllowedError', 'blocked prompt still gave ' + answer);
  return `"${prompts[0].message}" [${prompts[0].buttons.join(' | ')}] -> ${answer}`;
});

await check('clipboard permission: reading asks first; Always allow and Never allow are respected', async () => {
  // The prompt stub of the previous check answers "Don't allow". Reading the clipboard
  // needs the page to have keyboard focus.
  await app.evaluate(({ BaseWindow, BrowserWindow, webContents }) => {
    globalThis.__prompts = [];
    const main = BaseWindow.getAllWindows().find((w) => !BrowserWindow.getAllWindows().some((b) => b.id === w.id));
    main.focus();
    webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://jellykit.site'))?.focus();
  });
  // The text itself is never looked at or printed.
  const read = () => site.evaluate(() => navigator.clipboard.readText().then(() => 'text read', (e) => `${e.name}: ${e.message}`));
  const asked = await read();
  const prompts = await app.evaluate(() => globalThis.__prompts);
  await invoke('settings:set', { permissions: { clipboard: 'allow' } });
  const allowed = await read();
  await invoke('settings:set', { permissions: { clipboard: 'deny' } });
  const denied = await read();
  const promptsAfter = await app.evaluate(() => globalThis.__prompts.length);
  await invoke('settings:set', { permissions: { clipboard: 'ask' } });
  expect(prompts.length === 1 && /clipboard/i.test(prompts[0].message), `expected one clipboard prompt, saw ${JSON.stringify(prompts)}`);
  expect(asked.startsWith('NotAllowedError'), 'a refused prompt still gave: ' + asked);
  expect(allowed === 'text read', 'Always allow gave: ' + allowed);
  expect(denied.startsWith('NotAllowedError'), 'Never allow gave: ' + denied);
  expect(promptsAfter === 1, 'a prompt appeared although the choice was fixed');
  return `"${prompts[0].message}" -> refused; Always allow -> ${allowed}; Never allow -> refused without a prompt`;
});

await check('other device permissions are refused without a prompt', async () => {
  const out = await site.evaluate(async () => {
    const geo = await new Promise((resolve) => navigator.geolocation.getCurrentPosition(() => resolve('position'), (e) => resolve('error ' + e.code), { timeout: 4000 }));
    const notif = await Notification.requestPermission().catch((e) => e.name);
    let usb = 'n/a';
    try { usb = (await navigator.usb.getDevices()).length + ' devices'; } catch (e) { usb = e.name; }
    return { geo, notif, usb };
  });
  expect(out.geo === 'error 1', 'geolocation: ' + out.geo);
  expect(out.notif === 'denied', 'notifications: ' + out.notif);
  return JSON.stringify(out);
});

// Why the screen recording checks cannot run here, or null when they can. On macOS the system
// lists screens and windows only for an app that has the Screen Recording permission, which a
// test machine does not give without a person; under Wayland the system's own portal dialog
// asks for the screen, and no test can answer it.
const screenCaptureBlocked = await app.evaluate(({ systemPreferences }) => {
  if (process.platform === 'darwin') {
    const status = systemPreferences.getMediaAccessStatus('screen');
    return status === 'granted' ? null : `macOS has not given the app the Screen Recording permission (${status})`;
  }
  // The same test as the app's own isWaylandSession (site-session.ts), which is WebRTC's.
  if (process.platform === 'linux' && (process.env.XDG_SESSION_TYPE ?? '').startsWith('wayland') && process.env.WAYLAND_DISPLAY !== undefined) {
    return 'a Wayland session asks for the screen in a dialog of its own';
  }
  return null;
});

if (screenCaptureBlocked) skip('screen recording shows the chooser and returns the chosen screen', screenCaptureBlocked);
else await check('screen recording shows the chooser and returns the chosen screen', async () => {
  const cdp = await site.context().newCDPSession(site);
  const pending = cdp.send('Runtime.evaluate', {
    expression: `navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }).then((s) => { const out = { video: s.getVideoTracks().length, audio: s.getAudioTracks().length, label: s.getVideoTracks()[0]?.label }; s.getTracks().forEach((t) => t.stop()); return JSON.stringify(out); }, (e) => 'ERR ' + e.name)`,
    userGesture: true,
    awaitPromise: true,
    returnByValue: true,
  });
  const picker = await shellPage(app, 'picker', 20000);
  await picker.waitForSelector('.source', { timeout: 15000 });
  const count = await picker.locator('.source').count();
  await picker.screenshot({ path: path.join(work, 'picker.png') });
  await picker.locator('.source').first().click();
  await picker.getByRole('button', { name: 'Record this' }).click();
  const value = (await pending).result.value;
  expect(typeof value === 'string' && !value.startsWith('ERR'), 'getDisplayMedia gave ' + value);
  const got = JSON.parse(value);
  expect(got.video === 1, 'no video track');
  // Electron records the system's sound ("loopback") on Windows only, so elsewhere the
  // stream has a picture and the number of sound tracks is just reported.
  if (isWindows) expect(got.audio === 1, 'no system audio track');
  return `${count} sources offered; stream: ${value}`;
});

if (screenCaptureBlocked) skip('cancelling the chooser refuses the recording', screenCaptureBlocked);
else await check('cancelling the chooser refuses the recording', async () => {
  const cdp = await site.context().newCDPSession(site);
  const pending = cdp.send('Runtime.evaluate', {
    expression: `navigator.mediaDevices.getDisplayMedia({ video: true }).then(() => 'stream', (e) => 'ERR ' + e.name)`,
    userGesture: true,
    awaitPromise: true,
    returnByValue: true,
  });
  const picker = await shellPage(app, 'picker', 20000);
  await picker.waitForSelector('.picker__foot', { timeout: 15000 });
  await picker.getByRole('button', { name: 'Cancel' }).click();
  const value = (await pending).result.value;
  expect(value.startsWith('ERR'), 'cancel still gave ' + value);
  return value;
});

await check('requests to other hosts keep the browser’s cross-origin rules', async () => {
  // example.com allows no other site to read it; api.github.com allows every site.
  const out = await site.evaluate(async () => {
    const read = (url, init) => fetch(url, init).then((r) => r.text()).then((t) => `read ${t.length} bytes`, (e) => `refused (${e.name})`);
    const picture = (url) =>
      new Promise((resolve) => {
        const i = new Image();
        i.onload = () => resolve(`loaded ${i.naturalWidth}px`);
        i.onerror = () => resolve('failed');
        i.src = url;
      });
    return {
      closedDocument: await read('https://example.com/'),
      closedWithHeader: await read('https://example.com/', { headers: { 'x-probe': '1' } }),
      closedPost: await read('https://example.com/', { method: 'POST', body: 'x' }),
      openData: await read('https://api.github.com/zen'),
      picture: await picture('https://www.google.com/favicon.ico'),
    };
  });
  expect(out.closedDocument.startsWith('refused'), 'a page of another site could be read: ' + out.closedDocument);
  expect(out.closedWithHeader.startsWith('refused'), 'a request with a custom header was answered: ' + out.closedWithHeader);
  expect(out.closedPost.startsWith('refused'), 'a POST to another site was answered: ' + out.closedPost);
  expect(out.openData.startsWith('read'), 'a server that allows every site could not be read: ' + out.openData);
  expect(out.picture.startsWith('loaded'), 'a picture from another host did not load: ' + out.picture);
  return JSON.stringify(out);
});

await check('a request with a body reaches a server that allows it (what the HTTP-client tools do)', async () => {
  // Two public echo services; one that answers correctly is enough, since either can be down.
  const out = await site.evaluate(async () => {
    const token = 'ping-' + Math.random().toString(36).slice(2, 10);
    const post = async (url) => {
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-probe': '1' }, body: JSON.stringify({ token }) });
        const text = await r.text();
        return { status: r.status, echoed: text.includes(token) };
      } catch (e) {
        return { error: e.name };
      }
    };
    return { httpbin: await post('https://httpbin.org/post'), postmanEcho: await post('https://postman-echo.com/post') };
  });
  const ok = Object.values(out).some((r) => r.status === 200 && r.echoed);
  expect(ok, 'no echo service returned the posted body: ' + JSON.stringify(out));
  return JSON.stringify(out);
});

await check('turning off the page-view counter blocks it', async () => {
  const seen = [];
  const onResponse = (res) => {
    if (res.url().includes('analytics.jellykit.site')) seen.push(`${res.status()} ${res.request().method()} ${new URL(res.url()).pathname}`);
  };
  site.on('response', onResponse);
  await site.reload({ waitUntil: 'load' });
  await sleep(2500);
  const on = [...seen];
  seen.length = 0;
  await invoke('settings:set', { privacy: { siteAnalytics: false } });
  await site.reload({ waitUntil: 'load' });
  await sleep(2500);
  const off = [...seen];
  site.off('response', onResponse);
  await invoke('settings:set', { privacy: { siteAnalytics: true } });
  expect(on.some((l) => l.startsWith('200')), 'counter did not load when allowed: ' + on.join(', '));
  expect(off.length > 0 && off.every((l) => l.startsWith('204')), 'counter was not blocked: ' + off.join(', '));
  return `allowed: ${on.join(', ')}; blocked: ${off.join(', ')}`;
});

await check('Settings page: a change in the form reaches the app and the toolbar', async () => {
  await invoke('app:openPanel', 'settings');
  const panel = await shellPage(app, 'settings');
  const box = panel.getByLabel(/^Work offline/);
  await box.check();
  await until(async () => (await invoke('settings:get')).offline.workOffline === true, 'setting was not saved');
  const text = await until(async () => {
    const t = await toolbar.textContent('.status__text');
    return /offline/i.test(t ?? '') ? t : null;
  }, 'toolbar did not show offline');
  // Change it from the other side (the menu) and watch the form follow.
  await menuClick(['Library', 'Work Offline']);
  await until(async () => !(await box.isChecked()), 'the form did not follow the menu');
  expect((await invoke('settings:get')).offline.workOffline === false, 'menu did not switch it back');
  await panel.getByLabel(/Shortcut that shows or hides/).fill('nonsense');
  await sleep(500);
  const help = await panel.textContent('#global-toggle-help');
  expect((await invoke('settings:get')).shortcuts.globalToggle === null, 'an invalid shortcut was saved');
  await panel.getByLabel(/Shortcut that shows or hides/).fill('');
  return `toolbar said "${text}"; invalid shortcut message: "${help}"`;
});

await check('Library page lists every tool and opens one', async () => {
  await invoke('app:openPanel', 'library');
  const panel = await shellPage(app, 'library');
  await panel.waitForSelector('.cell--map', { timeout: 15000 });
  const cells = await panel.locator('.cell--map').count();
  const rows = await panel.locator('.table--tools tbody tr').count();
  await panel.fill('input[type=search]', 'pdf');
  await sleep(300);
  const filtered = await panel.locator('.table--tools tbody tr').count();
  await panel.fill('input[type=search]', 'qr');
  await sleep(300);
  const first = await panel.locator('.table--tools tbody tr .tool__name').first().textContent();
  await panel.locator('.table--tools tbody tr').first().getByRole('button', { name: /^Open/ }).click();
  await until(async () => (await invoke('nav:state')).path?.startsWith('/tools/'), 'the tool did not open in the main window');
  expect(cells === rows && cells > 500, `map has ${cells} squares, table has ${rows} rows`);
  expect(filtered > 0 && filtered < rows, `search did not narrow the list (${filtered})`);
  return `${cells} squares, ${rows} rows; "pdf" -> ${filtered}; opened "${first}" at ${(await invoke('nav:state')).path}`;
});

await check('unsaved changes: closing asks first, Stay keeps the window', async () => {
  await site.evaluate(() => localStorage.setItem('e2e-marker', 'kept'));
  await invoke('nav:home');
  await until(async () => (await invoke('nav:state')).path === '/', 'did not reach home');
  await site.evaluate(() => window.addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = ''; }));
  await site.click('h1'); // the browser only honours beforeunload after a real interaction
  await app.evaluate(({ dialog, BaseWindow, BrowserWindow }) => {
    globalThis.__leaveAsked = 0;
    dialog.showMessageBoxSync = () => {
      globalThis.__leaveAsked++;
      return 1; // Stay
    };
    const main = BaseWindow.getAllWindows().find((w) => !BrowserWindow.getAllWindows().some((b) => b.id === w.id));
    main.close();
  });
  await sleep(1500);
  const state = await app.evaluate(({ BaseWindow }) => ({ asked: globalThis.__leaveAsked, windows: BaseWindow.getAllWindows().length }));
  expect(state.asked === 1, `asked ${state.asked} times`);
  expect(state.windows >= 1, 'the window closed anyway');
  expect((await invoke('nav:state')).path === '/', 'the page is gone');
  return `asked once, ${state.windows} window(s) still open`;
});

// On macOS an app stays running in the Dock when its last window closes (src/main/index.ts,
// window-all-closed), so Leave must close the window there and leave the process running.
if (isMac) await check('unsaved changes: Leave closes the window, and the app stays running as on macOS', async () => {
  const exited = new Promise((resolve) => app.process().once('exit', resolve));
  await app.evaluate(({ dialog, BaseWindow, BrowserWindow }) => {
    dialog.showMessageBoxSync = () => 0; // Leave
    const main = BaseWindow.getAllWindows().find((w) => !BrowserWindow.getAllWindows().some((b) => b.id === w.id));
    main.close();
  });
  await until(
    () => app.evaluate(({ BaseWindow, BrowserWindow }) => !BaseWindow.getAllWindows().some((w) => !BrowserWindow.getAllWindows().some((b) => b.id === w.id))),
    'the window did not close',
    15000,
    300,
  );
  // Long enough for a quit that follows the closed window to show.
  const code = await Promise.race([exited, sleep(3000).then(() => 'running')]);
  expect(code === 'running', `the app quit with ${code}, although a macOS app stays open without windows`);
  return 'the window closed; the app is still running';
});
else await check('unsaved changes: Leave closes the window and quits', async () => {
  const exited = new Promise((resolve) => app.process().once('exit', resolve));
  await app.evaluate(({ dialog, BaseWindow, BrowserWindow }) => {
    dialog.showMessageBoxSync = () => 0; // Leave
    const main = BaseWindow.getAllWindows().find((w) => !BrowserWindow.getAllWindows().some((b) => b.id === w.id));
    main.close();
  }).catch(() => undefined);
  const code = await Promise.race([exited, sleep(15000).then(() => 'timeout')]);
  expect(code !== 'timeout', 'the app did not quit');
  return `process exited with ${code}`;
});

await check('after a restart: settings, site storage and window state are still there', async () => {
  await sleep(800);
  await app.close().catch(() => undefined);
  const settings = JSON.parse(readFileSync(path.join(profile, 'settings.json'), 'utf8'));
  app = await launch({ profile, executablePath: exe, args: FAKE_MEDIA });
  site = await sitePage(app, 45000);
  await site.waitForLoadState('load', { timeout: 45000 });
  toolbar = await shellPage(app, 'toolbar');
  const live = await toolbar.evaluate(() => window.shell.invoke('settings:get'));
  const stored = await site.evaluate(() => ({ marker: localStorage.getItem('e2e-marker'), keys: Object.keys(localStorage) }));
  const downloads = await toolbar.evaluate(() => window.shell.invoke('downloads:list'));
  expect(live.downloads.directory === path.join(work, 'downloads'), 'downloads folder setting lost');
  expect(settings.offline.autoSync === false, 'autoSync setting lost');
  expect(stored.marker === 'kept', 'site storage lost: ' + JSON.stringify(stored));
  expect(downloads.length >= 1, 'download history lost');
  expect(existsSync(path.join(profile, 'window-state.json')), 'window state was not saved');
  return `site storage kept (${stored.keys.length} keys), ${downloads.length} downloads remembered, last page ${live.startup.lastPath}`;
});

// Last, because it ends the page's process: the old way to capture the screen, which never
// reaches the chooser, must not leave the page with a picture. On Windows the page is ended
// before the capture can start. On macOS and Linux the app first waits LATE_CHOOSER_MS (500 ms)
// for a chooser that may come late, until it has seen in this run that the chooser comes at once
// (site-session.ts); the app was started again just before this check. There the capture may
// start, and the page must then be ended within about 1.5 s.
await check('a page cannot record the screen without the chooser', async () => {
  await app.evaluate(({ dialog, webContents }) => {
    globalThis.__crashDialogs = 0;
    dialog.showMessageBoxSync = () => {
      globalThis.__crashDialogs++;
      return 0;
    };
    // The safeguard ends the page by ending its process (stopForCapture in site-session.ts).
    // When that happens is noted here.
    globalThis.__pageEndedAt = null;
    webContents
      .getAllWebContents()
      .find((w) => w.getURL().startsWith('https://jellykit.site'))
      ?.once('render-process-gone', () => (globalThis.__pageEndedAt = Date.now()));
  });
  const cdp = await site.context().newCDPSession(site);
  const outcome = await cdp
    .send('Runtime.evaluate', {
      expression: `navigator.mediaDevices.getUserMedia({ video: { mandatory: { chromeMediaSource: 'desktop' } } }).then((s) => 'STREAM ' + s.getVideoTracks()[0].label, (e) => 'ERR ' + e.name)`,
      awaitPromise: true,
      returnByValue: true,
    })
    .then(
      (r) => String(r.result?.value ?? 'no value'),
      (e) => 'page stopped (' + String(e.message).split('\n')[0].slice(0, 80) + ')',
    );
  const answeredAt = Date.now();
  // What happened, for the report. On Windows it is the outcome alone, as before.
  let how = outcome;
  if (isWindows || !outcome.startsWith('STREAM')) {
    expect(!outcome.startsWith('STREAM'), 'the page got a screen stream: ' + outcome);
    if (!isWindows) {
      how = `no stream (${outcome})`;
      // On macOS and Linux the system can refuse the request before the app's safeguard sees
      // it (a Mac without the Screen Recording permission, for one). Then the page is not ended,
      // nothing comes back and no message is shown, and that is a pass as well.
      await sleep(1500);
      const ended = await app.evaluate(() => globalThis.__pageEndedAt);
      if (!ended) return `${how}; the page was not ended, as it got nothing`;
    }
  } else {
    // The test process and the app run on the same computer, so their clocks agree.
    const endedAt = await until(
      () => app.evaluate(() => globalThis.__pageEndedAt),
      'the page got a screen stream and was not ended within 1.5 s: ' + outcome,
      2000,
      50,
    );
    const kept = endedAt - answeredAt;
    expect(kept <= 1500, `the page got a screen stream and was ended only ${kept} ms later: ${outcome}`);
    how = `${outcome}; the page was ended ${Math.max(0, kept)} ms after the stream arrived`;
  }
  // The app loads the start page again and says what happened.
  const back = await until(
    () =>
      app.evaluate(async ({ webContents }) => {
        const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://jellykit.site'));
        if (!wc || wc.isCrashed() || wc.isLoading()) return null;
        return wc.executeJavaScript('document.readyState + " " + location.pathname').catch(() => null);
      }),
    'the page did not come back',
    30000,
    400,
  );
  // The toolbar shows one message at a time; one held back from start-up may come first.
  let toast = null;
  await until(
    async () => {
      toast = await toolbar.textContent('.toast__text').catch(() => null);
      return /screen/i.test(toast ?? '');
    },
    'no explanation was shown',
    15000,
    300,
  ).catch((e) => {
    throw new Error(`${e.message}; the toolbar says: ${toast}`);
  });
  const dialogs = await app.evaluate(() => globalThis.__crashDialogs);
  expect(dialogs === 0, 'the "page stopped working" dialog appeared as well');
  return `${how}; page back (${back}); toolbar says "${toast}"`;
});

await app.close().catch(() => undefined);

await check('the main process logged no fault during the whole run', async () => {
  const log = path.join(profile, 'errors.log');
  expect(!existsSync(log), existsSync(log) ? readFileSync(log, 'utf8').slice(0, 800) : '');
});

const failed = results.filter((r) => !r.ok);
writeFileSync(path.join(work, 'features.json'), JSON.stringify(results, null, 1));
const skippedCount = results.filter((r) => r.skipped).length;
console.log(`\n${results.length - failed.length - skippedCount} of ${results.length} checks passed${skippedCount ? `, ${skippedCount} skipped on this system` : ''}`);
process.exitCode = failed.length ? 1 : 0;
