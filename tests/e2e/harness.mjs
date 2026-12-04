// Shared helpers for the end-to-end runs: start the real app with a throw-away profile,
// find its views, take screenshots of its windows and views.
// The helpers work on Windows, macOS and Linux (under Xvfb on a machine without a display).
import { _electron as electron } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * An empty profile folder for a check that starts from nothing. A folder that holds a complete
 * saved copy of the site is another check's work (the download takes minutes) and is not
 * deleted: the check stops and asks for another folder.
 */
export function emptyProfile(dir) {
  const index = path.join(dir, 'offline-library', 'index.json');
  let complete = false;
  if (existsSync(index)) {
    try {
      complete = JSON.parse(readFileSync(index, 'utf8')).meta?.complete === true;
    } catch {
      /* not readable: nothing worth keeping */
    }
  }
  if (complete) throw new Error(`${dir} holds a complete saved copy of the site and would be emptied by this check; name another folder`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}

/**
 * The program to start for a packaged build. On macOS a path to the ".app" bundle is accepted
 * as well and turned into the program inside it (Contents/MacOS/<name>), because that is the
 * file Playwright has to start; any other path is returned unchanged.
 */
export function resolveExecutable(file) {
  if (!file || !/\.app[\\/]?$/i.test(file)) return file;
  const resolved = path.resolve(file);
  try {
    if (!statSync(resolved).isDirectory()) return file;
    const macos = path.join(resolved, 'Contents', 'MacOS');
    // The program is named after the bundle; a bundle renamed by hand still has one program.
    const named = path.join(macos, path.basename(resolved).replace(/\.app$/i, ''));
    if (existsSync(named)) return named;
    const programs = readdirSync(macos).filter((f) => !f.startsWith('.'));
    return programs.length === 1 ? path.join(macos, programs[0]) : resolved;
  } catch {
    return resolved;
  }
}

/**
 * @param {{ profile: string, offline?: boolean, args?: string[], env?: Record<string,string>, executablePath?: string, timeoutMs?: number }} opts
 */
export async function launch(opts) {
  mkdirSync(opts.profile, { recursive: true });
  const env = { ...process.env, JELLYKIT_USER_DATA: opts.profile, ...(opts.env ?? {}) };
  if (opts.offline) env.JELLYKIT_FORCE_OFFLINE = '1';
  else delete env.JELLYKIT_FORCE_OFFLINE;
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = resolveExecutable(opts.executablePath);
  const app = await electron.launch({
    executablePath: executablePath ?? require('electron'),
    args: executablePath ? (opts.args ?? []) : [root, ...(opts.args ?? [])],
    cwd: root,
    env,
    timeout: opts.timeoutMs ?? 60000,
    // On Linux Playwright adds --no-sandbox to the app's arguments unless this is set. A
    // packaged program is started as a user starts it, so that a run shows whether Chromium's
    // sandbox works with the package (a check that needs it off passes --no-sandbox itself).
    // The development run (the electron binary in node_modules) keeps the switch, as before:
    // nothing has set up a sandbox for that binary (no AppArmor profile, no setuid helper).
    // JELLYKIT_E2E_NO_SANDBOX=1 gives the switch to a packaged program too, for the unpacked
    // Linux app (release/linux-unpacked), which has no AppArmor profile either.
    chromiumSandbox: Boolean(executablePath) && process.env.JELLYKIT_E2E_NO_SANDBOX !== '1',
  });
  return app;
}

/**
 * Ends a process started by launch() together with every process it started, at once. On
 * Windows Playwright starts the app through cmd.exe, and an AppImage starts the app as a child
 * of its own runtime, so ending only the first process would leave the app running. Windows ends
 * the process tree (taskkill /T); elsewhere Playwright starts the app as the leader of a process
 * group of its own, which is ended as a whole. Ending the first process alone is the last resort.
 * Only processes of this run are touched, never another copy of the app started by hand.
 *
 * @param {import('node:child_process').ChildProcess} child
 */
export function endProcessTree(child) {
  const pid = child?.pid;
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      const r = spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      if (r.status === 0) return;
    } else {
      process.kill(-pid, 'SIGKILL');
      return;
    }
  } catch {
    /* the tree could not be ended: the first process at least */
  }
  try {
    child.kill('SIGKILL');
  } catch {
    /* already gone */
  }
}

/**
 * Closes the app and waits for it to end, at most timeoutMs. A process that is still there
 * afterwards is ended together with the processes it started (see endProcessTree), which are the
 * processes this run started and no other copy of the app (another copy, started by hand, may be
 * running at the same time). Resolves to true when the app closed by itself.
 */
export async function closeApp(app, timeoutMs = 20000) {
  const child = app.process();
  const closed = await Promise.race([app.close().then(() => true, () => false), sleep(timeoutMs).then(() => false)]);
  if (!closed && child.exitCode === null && child.signalCode === null) endProcessTree(child);
  return closed;
}

/** Waits for the view whose URL matches, among all the app's web contents. */
export async function findPage(app, test, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    for (const page of app.windows()) {
      try {
        if (test(page.url())) return page;
      } catch {
        /* page closed meanwhile */
      }
    }
    await sleep(200);
  }
  throw new Error('View not found; open views: ' + app.windows().map((p) => p.url()).join(', '));
}

export const sitePage = (app, timeoutMs) => findPage(app, (u) => u.startsWith('https://jellykit.site'), timeoutMs);
export const shellPage = (app, hash, timeoutMs) =>
  findPage(app, (u) => u.startsWith('app://shell/') && u.includes('#/' + hash), timeoutMs);

/** A short file-name part for a view: "site", "toolbar", "library", "picker" and so on. */
export function viewName(url) {
  if (url.startsWith('https://jellykit.site')) return 'site';
  const hash = /^app:\/\/shell\/.*#\/([\w-]+)/.exec(url);
  if (hash) return hash[1];
  return (url.replace(/^[a-z]+:\/*/i, '').replace(/[^\w.-]+/g, '-').slice(0, 40) || 'view').replace(/^-+|-+$/g, '') || 'view';
}

const skipped = (reason, strict) => {
  if (strict) throw new Error('screenshot failed: ' + reason);
  console.log('screenshot skipped: ' + reason);
  return null;
};

/**
 * Picture of one window of the app: its views (the toolbar and the site, or a page of the
 * Library window) put together at their places in the window, without the system's title bar.
 *
 * It is taken inside the app with webContents.capturePage() and not through the system's
 * screen capture (desktopCapturer), for three reasons: that needs a window manager under Xvfb
 * and the Screen Recording permission on macOS, and it finds windows by title, so on a machine
 * where another copy of the app runs it could photograph that copy instead.
 *
 * Signature kept from the earlier version: windowShot(app, file, titlePart). The window is the
 * one titled exactly titlePart, else the main window if its title contains it, else any window
 * whose title contains it. A fourth argument (or an object in place of the third) can carry
 * { title, strict }. Best effort unless strict: a picture that cannot be taken is reported as
 * "screenshot skipped: <reason>" and null is returned. When the views cannot be put together
 * (a view drawn at another scale), each view is saved on its own next to the file, as
 * <file>-<view>.png, and the first of those is returned.
 *
 * @param {import('playwright-core').ElectronApplication} app
 * @param {string} file
 * @param {string | { title?: string, strict?: boolean }} [titlePart]
 * @param {{ strict?: boolean }} [options]
 */
export async function windowShot(app, file, titlePart = 'Jellykit Desktop', options = {}) {
  const opts = typeof titlePart === 'object' && titlePart !== null ? { ...titlePart } : { ...options, title: titlePart };
  const title = opts.title ?? 'Jellykit Desktop';
  const strict = opts.strict === true;
  let result;
  try {
    result = await app.evaluate(async ({ BaseWindow, BrowserWindow, nativeImage }, part) => {
      const browserIds = new Set(BrowserWindow.getAllWindows().map((w) => w.id));
      const all = BaseWindow.getAllWindows().filter((w) => !w.isDestroyed());
      // The main window is a BaseWindow with views; the Library window and the chooser are
      // BrowserWindows.
      const main = all.find((w) => !browserIds.has(w.id));
      const win =
        all.find((w) => w.getTitle() === part) ??
        (main && main.getTitle().includes(part) ? main : undefined) ??
        all.find((w) => w.getTitle().includes(part));
      if (!win) return { error: `no window of this app is titled "${part}" (open: ${all.map((w) => JSON.stringify(w.getTitle())).join(', ') || 'none'})` };
      if (win.isMinimized()) return { error: 'the window is minimised' };

      // The views in drawing order: a BrowserWindow's own page first, then the views added to
      // the window, children after their parents (later ones are drawn on top).
      const layers = [];
      const seen = new Set();
      const [contentWidth, contentHeight] = win.getContentSize();
      const own = browserIds.has(win.id) ? BrowserWindow.fromId(win.id)?.webContents : null;
      if (own && !own.isDestroyed()) {
        seen.add(own.id);
        layers.push({ wc: own, x: 0, y: 0, width: contentWidth, height: contentHeight });
      }
      const walk = (view, dx, dy) => {
        for (const child of view.children ?? []) {
          if (typeof child.getVisible === 'function' && !child.getVisible()) continue;
          const b = child.getBounds();
          const wc = child.webContents;
          if (wc && !wc.isDestroyed() && !seen.has(wc.id) && b.width > 0 && b.height > 0) {
            seen.add(wc.id);
            layers.push({ wc, x: dx + b.x, y: dy + b.y, width: b.width, height: b.height });
          }
          walk(child, dx + b.x, dy + b.y);
        }
      };
      walk(win.contentView, 0, 0);
      if (!layers.length) return { error: 'the window shows no page' };

      const shots = [];
      for (const layer of layers) {
        try {
          const image = await layer.wc.capturePage();
          if (!image.isEmpty()) shots.push({ ...layer, image, name: layer.wc.getURL() });
        } catch {
          /* a view that cannot be drawn right now is left out */
        }
      }
      if (!shots.length) return { error: 'no view of the window could be drawn (hidden or not painted yet)' };
      const parts = () => shots.map((s) => ({ url: s.name, png: s.image.toPNG().toString('base64') }));

      // The views are put together pixel by pixel at the scale the first one was drawn at.
      // capturePage() hands back the view's pixels as a 1x image whatever the display's scale
      // (measured with Electron 45 at 200 %: scale factors [1], size in pixels), so the scale is
      // read from the picture itself. toBitmap() gives each picture in the system's own pixel
      // order, and createFromBitmap() reads the same order, so the bytes are copied as they are.
      const scale = Math.max(shots[0].image.getSize().width / shots[0].width, 1);
      const width = Math.round(contentWidth * scale);
      const height = Math.round(contentHeight * scale);
      const canvas = Buffer.alloc(width * height * 4, 0xff);
      for (const s of shots) {
        const bitmap = s.image.toBitmap({ scaleFactor: scale });
        // getSize() may count in pixels or in points of the representation; the length of the
        // bitmap (4 bytes a pixel) settles which, and a view drawn at another scale fits neither.
        const size = s.image.getSize(scale);
        const fitsRows = (w) => w > 0 && bitmap.length % (w * 4) === 0 && Math.abs(bitmap.length / (w * 4) - s.height * scale) <= 2;
        const pixelWidth = [size.width, Math.round(size.width * scale)].find(fitsRows);
        if (!pixelWidth || Math.abs(pixelWidth - s.width * scale) > 2) {
          return { parts: parts(), composeError: `the view ${s.name} was drawn at another scale` };
        }
        const pixelHeight = bitmap.length / (pixelWidth * 4);
        const left = Math.round(s.x * scale);
        const top = Math.round(s.y * scale);
        const columns = Math.min(pixelWidth, width - left);
        if (columns <= 0 || left < 0) continue;
        for (let row = 0; row < pixelHeight; row++) {
          const y = top + row;
          if (y < 0 || y >= height) continue;
          bitmap.copy(canvas, (y * width + left) * 4, row * pixelWidth * 4, (row * pixelWidth + columns) * 4);
        }
      }
      // Encoded here, in the main process, because Node has no image encoder of its own.
      try {
        return { png: nativeImage.createFromBitmap(canvas, { width, height }).toPNG().toString('base64') };
      } catch (error) {
        return { parts: parts(), composeError: String(error?.message ?? error).split('\n')[0] };
      }
    }, title);
  } catch (error) {
    return skipped(String(error?.message ?? error).split('\n')[0], strict);
  }
  if (result.error) return skipped(result.error, strict);
  mkdirSync(path.dirname(file), { recursive: true });
  if (result.png) {
    writeFileSync(file, Buffer.from(result.png, 'base64'));
    return file;
  }
  // The views could not be put together: each is saved on its own.
  const base = file.replace(/\.png$/i, '');
  const written = [];
  for (const part of result.parts ?? []) {
    let target = `${base}-${viewName(part.url)}.png`;
    for (let n = 2; written.includes(target); n++) target = `${base}-${viewName(part.url)}-${n}.png`;
    writeFileSync(target, Buffer.from(part.png, 'base64'));
    written.push(target);
  }
  console.log(`screenshot of the whole window not put together (${result.composeError}); saved ${written.length} view(s) separately`);
  if (!written.length || strict) return skipped(result.composeError ?? 'nothing to save', strict);
  return written[0];
}

/**
 * Pictures of the app's views, each on its own, through Playwright (page.screenshot()), saved
 * as <prefix>-<view>.png. Needs no screen capture by the system either. `only` limits them to
 * the views whose names (see viewName) are listed. Best effort unless strict: a view that
 * cannot be photographed is reported and left out. Resolves to the files written.
 *
 * @param {import('playwright-core').ElectronApplication} app
 * @param {string} prefix
 * @param {{ only?: string[], strict?: boolean, timeoutMs?: number }} [options]
 */
export async function viewShots(app, prefix, options = {}) {
  const written = [];
  mkdirSync(path.dirname(prefix), { recursive: true });
  let pages = [];
  try {
    pages = app.windows();
  } catch (error) {
    skipped(String(error?.message ?? error).split('\n')[0], options.strict);
    return written;
  }
  for (const page of pages) {
    let name;
    try {
      name = viewName(page.url());
    } catch {
      continue;
    }
    if (options.only && !options.only.includes(name)) continue;
    let target = `${prefix}-${name}.png`;
    for (let n = 2; written.includes(target); n++) target = `${prefix}-${name}-${n}.png`;
    try {
      await page.screenshot({ path: target, timeout: options.timeoutMs ?? 10000 });
      written.push(target);
    } catch (error) {
      skipped(`${name}: ${String(error?.message ?? error).split('\n')[0]}`, options.strict);
    }
  }
  return written;
}

/** Runs a function in the main process with access to the app's own objects. */
export const inMain = (app, fn, arg) => app.evaluate(fn, arg);
