// Release smoke test: starts a PACKAGED build of the app, as the release build produces it, and
// checks that it works on the system it runs on (Windows, macOS or Linux).
//
//   node tests/e2e/release-smoke.mjs --exe <packaged program> --out <dir> [--no-sync] [--timeout-min N]
//                                    [--pack-url <url>] [--language <code>]
//                                    [--expect-sandbox] [--appimage-fuse] [--app-arg <arg>]...
//
//   --exe             The packaged program:
//                       Windows  release/win-unpacked/Jellykit Desktop.exe (or the installed copy)
//                       macOS    release/mac-arm64/Jellykit Desktop.app/Contents/MacOS/Jellykit Desktop
//                                (Intel builds are in release/mac/; the path of the .app works too)
//                       Linux    release/linux-unpacked/jellykit-desktop, the installed
//                                /opt/Jellykit Desktop/jellykit-desktop, or an .AppImage
//   --out             Folder for the results: profile/ (the app's fresh profile), shots/ (pictures
//                     of each step), app-*.log (what the app wrote to its error output),
//                     errors.log (a copy of the app's own fault log, when it wrote one) and
//                     summary.json. A profile there that holds a complete offline library is not
//                     deleted; the run stops and asks for another folder.
//   --no-sync         Leave out the offline library: no download, and no second start offline.
//   --timeout-min     How long each download may take, in minutes (15 by default).
//   --pack-url        Where the app gets the English pack: the address of a folder that holds
//                     pack-en.json (it sets JELLYKIT_PACK_URL). Without it, the app uses the
//                     "offline-pack" release on GitHub, as it does for users.
//   --language        A second language to save from the site after English, as a two-letter
//                     code (de, for example). Without it, no other language is saved.
//   --expect-sandbox  Fail when the app runs with the --no-sandbox switch, that is without
//                     Chromium's sandbox. Without it, whether the switch is there is only recorded.
//   --appimage-fuse   For an .AppImage: start it the normal way, mounted through FUSE, instead of
//                     letting it unpack itself first (see below).
//   --app-arg         An extra argument for the app; may be given more than once.
//
// On Linux without a display, run it under a virtual one: xvfb-run -a node tests/e2e/release-smoke.mjs ...
// On Linux Playwright would add --no-sandbox to every app it starts; the harness asks it not to
// for a packaged program (chromiumSandbox), so the app starts with the arguments a user's start
// gives it, and summary.json records whether it runs with --no-sandbox.
// On Ubuntu 23.10 and later, AppArmor blocks the user namespaces Chromium's sandbox needs. The
// .deb and .rpm install a profile that allows them, and the AppImage's launcher adds
// --no-sandbox by itself when they are blocked. The unpacked folder (release/linux-unpacked)
// has neither: run it with --app-arg --no-sandbox there, or allow the namespaces first with
// sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0.
//
// The steps, each recorded as named checks that pass or fail with a detail:
//   1. The app starts with a fresh profile (never the user's own: the app reads
//      JELLYKIT_USER_DATA), the site view reaches https://jellykit.site/ and loads, the toolbar
//      view is there, and the app's name, version, system and processor are read and printed
//      (the system and the processor must be the ones this script runs on: Node runs natively on
//      the release machines). With --expect-sandbox, the app must run without --no-sandbox.
//   2. The home page is worded for the desktop ("Right on your desktop", not "Right in your browser").
//   3. A tool page opens and shows the tool, not an error page.
//   4. Unless --no-sync: the English pages are saved for offline use, as on a first start: from
//      the English pack on GitHub (or at --pack-url), with no file from the site itself, until
//      the library index (<profile>/offline-library/index.json) says meta.complete. With
//      --language, that language is then saved from the site. Then the app is closed.
//   5. Unless --no-sync: the app starts again with the network cut (JELLYKIT_FORCE_OFFLINE=1),
//      and the home page and two tool pages load from the saved copy. A page in another
//      language loads too when it was saved with --language; without --language, a German page
//      shows the app's own page that says the German pages are not saved.
// Pictures of every step are saved where the system allows (best effort). The run ends with a
// readable summary; it exits with 1 when any check failed or was not run. The last check, that
// the main process logged no fault, reads the fresh profile's errors.log, so it is not run when
// the profile could not be emptied.
//
// The site is a free service of someone else: the run loads a few pages, takes English from
// GitHub, and downloads at most one other language from the site. The app's own automatic
// download is switched off in the fresh profile so that it does not start a second one.
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeApp, emptyProfile, endProcessTree, launch, resolveExecutable, root, shellPage, sitePage, sleep, viewShots, windowShot } from './harness.mjs';
import { isLanguageFolder, languageFolderOf } from './languages.mjs';

const SITE = 'https://jellykit.site';

// ---- arguments -------------------------------------------------------------------------

const usage =
  'usage: node tests/e2e/release-smoke.mjs --exe <packaged program> --out <dir> [--no-sync] [--timeout-min N] [--pack-url <url>] [--language <code>] [--expect-sandbox] [--appimage-fuse] [--app-arg <arg>]...';
// One pass, so that a value (of --app-arg, say) is never read as a flag of its own.
const opts = { exe: undefined, out: undefined, sync: true, timeoutMin: '15', packUrl: undefined, language: undefined, expectSandbox: false, appimageFuse: false, appArgs: [] };
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) {
        console.error(`${a} needs a value\n${usage}`);
        process.exit(2);
      }
      return argv[++i];
    };
    if (a === '--exe') opts.exe = value();
    else if (a === '--out') opts.out = value();
    else if (a === '--timeout-min') opts.timeoutMin = value();
    else if (a === '--pack-url') opts.packUrl = value();
    else if (a === '--language') opts.language = value();
    else if (a === '--app-arg') opts.appArgs.push(value());
    else if (a === '--no-sync') opts.sync = false;
    else if (a === '--expect-sandbox') opts.expectSandbox = true;
    else if (a === '--appimage-fuse') opts.appimageFuse = true;
    else {
      console.error(`unknown argument: ${a}\n${usage}`);
      process.exit(2);
    }
  }
}
if (!opts.exe || !opts.out) {
  console.error(usage);
  process.exit(2);
}
const exe = resolveExecutable(path.resolve(opts.exe));
const out = path.resolve(opts.out);
const sync = opts.sync;
const timeoutMin = Number(opts.timeoutMin);
if (!Number.isFinite(timeoutMin) || timeoutMin <= 0) {
  console.error('--timeout-min needs a number of minutes above 0\n' + usage);
  process.exit(2);
}
const appArgs = opts.appArgs;
const packUrl = opts.packUrl ?? null;
if (packUrl !== null && !/^https?:\/\/\S+$/i.test(packUrl)) {
  console.error('--pack-url needs an http or https address\n' + usage);
  process.exit(2);
}
const language = opts.language ?? null;
if (language !== null && (!isLanguageFolder(language) || language === 'en')) {
  console.error('--language needs a language code other than en, such as de or bho\n' + usage);
  process.exit(2);
}
if (!sync && (packUrl || language)) {
  console.error('--pack-url and --language need the offline library; leave out --no-sync\n' + usage);
  process.exit(2);
}
/** The language whose pages the offline run opens besides English. */
const otherLanguage = language ?? 'de';
const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
const otherName = languageNames.of(otherLanguage) ?? otherLanguage;
const expectSandbox = opts.expectSandbox;
if (!existsSync(exe)) {
  console.error(`The packaged program was not found: ${exe}\n${usage}`);
  process.exit(2);
}
const isAppImage = /\.AppImage$/i.test(exe);
if (opts.appimageFuse && !isAppImage) {
  console.error(`--appimage-fuse is for an .AppImage, not for ${exe}\n${usage}`);
  process.exit(2);
}

const profile = path.join(out, 'profile');
const shots = path.join(out, 'shots');
mkdirSync(shots, { recursive: true });

// An AppImage normally mounts itself through FUSE. The static runtime that electron-builder puts
// in front of it with toolset 1.0.3 (package.json, build.toolsets.appimage) needs no libfuse2,
// but mounting still needs /dev/fuse and a fusermount3 or fusermount program, which a container
// or a fresh CI machine may lack. So the run lets it unpack itself to a temporary folder first
// (APPIMAGE_EXTRACT_AND_RUN=1), which needs neither; --appimage-fuse starts it the normal way.
const appEnv = {};
if (isAppImage && opts.appimageFuse) delete process.env.APPIMAGE_EXTRACT_AND_RUN;
else if (isAppImage && !process.env.APPIMAGE_EXTRACT_AND_RUN) appEnv.APPIMAGE_EXTRACT_AND_RUN = '1';
if (packUrl) appEnv.JELLYKIT_PACK_URL = packUrl;

// ---- recording -------------------------------------------------------------------------

const runStarted = Date.now();
const checks = [];
const warnings = [];
const shotFiles = [];
const timings = {};
let step = 'start';
let appInfo = null;
let sandboxInfo = null;
let syncInfo = null;
let packageVersion = null;
// Set once the profile has been emptied for this run: only then is its errors.log this run's.
let profileEmptied = false;
try {
  packageVersion = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version ?? null;
} catch {
  /* only used for a note */
}

async function check(name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    checks.push({ step, name, ok: true, detail: detail ?? '', ms: Date.now() - t0 });
    console.log(`PASS  ${name}${detail ? '  (' + detail + ')' : ''}`);
    return true;
  } catch (e) {
    const detail = String(e?.message ?? e).split('\n').slice(0, 6).join(' | ').slice(0, 1200);
    checks.push({ step, name, ok: false, detail, ms: Date.now() - t0 });
    console.log(`FAIL  ${name}: ${detail}`);
    return false;
  }
}
/** A check that was not run because an earlier one failed: listed, not counted as passed. */
function notRun(name, reason) {
  checks.push({ step, name, ok: false, skipped: true, detail: reason, ms: 0 });
  console.log(`SKIP  ${name}  (${reason})`);
}
const expect = (cond, message) => {
  if (!cond) throw new Error(message);
};
async function until(fn, message, timeoutMs = 15000, stepMs = 250) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last) return last;
    await sleep(stepMs);
  }
  throw new Error(message + (last === undefined || last === null ? '' : ` (last: ${JSON.stringify(last)})`));
}
/**
 * Watches the home page's text for watchMs once it shows the headline, and fails if it says
 * "Right in your browser" at any moment or does not end on "Right on your desktop". The site's
 * code takes the page over about a second after it has loaded and puts back any text its own
 * data disagrees with (React error #418), so one early look can miss the old wording.
 */
async function desktopWording(site, watchMs = 6000) {
  const read = () => site.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')).catch(() => '');
  await until(async () => {
    const t = await read();
    return /Right on your desktop|Right in your browser/i.test(t) ? t : null;
  }, 'the home page shows neither "Right on your desktop" nor "Right in your browser"');
  const end = Date.now() + watchMs;
  let text = '';
  while (Date.now() < end) {
    text = await read();
    expect(!/Right in your browser/i.test(text), 'the home page says "Right in your browser"');
    await sleep(250);
  }
  expect(/Right on your desktop/i.test(text), 'the home page does not say "Right on your desktop"');
  return 'says "Right on your desktop" and keeps saying it';
}
async function timed(name, fn) {
  step = name;
  const t0 = Date.now();
  console.log(`\n--- ${name} ---`);
  try {
    return await fn();
  } finally {
    // A step that runs inside the block of another sets its own time.
    timings[name] ??= Date.now() - t0;
  }
}

/** Pictures of the window and of the site and toolbar views, each best effort. */
async function shoot(app, label) {
  if (!app) return;
  try {
    const whole = await windowShot(app, path.join(shots, `${label}-window.png`));
    if (whole) shotFiles.push(path.relative(out, whole));
    for (const file of await viewShots(app, path.join(shots, label), { only: ['site', 'toolbar'] })) shotFiles.push(path.relative(out, file));
  } catch (error) {
    console.log('screenshot skipped: ' + String(error?.message ?? error).split('\n')[0]);
  }
}

/** Starts the app; its error output is kept in <out>/<logName>. */
async function start(logName, offline) {
  const log = path.join(out, logName);
  let app;
  try {
    app = await launch({ profile, executablePath: exe, args: appArgs, env: appEnv, offline, timeoutMs: 120000 });
  } catch (error) {
    // A failed start leaves no app output otherwise; Playwright's message holds the app's own
    // last lines (a sandbox abort on Linux, for example), so it is kept in full.
    writeFileSync(log, `The app did not start:\n${error?.stack ?? error}\n`);
    throw error;
  }
  writeFileSync(log, '');
  const keep = (d) => {
    try {
      writeFileSync(log, String(d), { flag: 'a' });
    } catch {
      /* the log is a help, not a check */
    }
  };
  app.process().stdout?.on('data', keep);
  app.process().stderr?.on('data', keep);
  return app;
}

const readIndexMeta = () => {
  try {
    return JSON.parse(readFileSync(path.join(profile, 'offline-library', 'index.json'), 'utf8')).meta ?? null;
  } catch {
    return null;
  }
};

/**
 * Starts a download with `begin` and waits until the app runs no download task any more and
 * the library index says complete and `isDone(meta)`. Fails when the download ends with an
 * error, does not start within 30 s, or takes longer than --timeout-min.
 */
async function waitForLibrary(invoke, begin, isDone) {
  await begin();
  const t0 = Date.now();
  const limit = timeoutMin * 60 * 1000;
  let lastPrint = t0;
  let status = null;
  let started = false;
  let endedAt = null;
  for (;;) {
    await sleep(2000);
    status = (await invoke('library:status').catch(() => null)) ?? status;
    const meta = readIndexMeta();
    const elapsed = Date.now() - t0;
    const p = status?.progress;
    const busy = Boolean(p?.running || status?.task);
    if (busy) {
      started = true;
      endedAt = null;
    }
    if (status && !busy && meta?.complete === true && isDone(meta)) break;
    if (p && !busy) {
      if (p.phase === 'error' || p.phase === 'cancelled') {
        throw new Error(`the download ended with "${p.phase}": ${p.error ?? 'no reason given'}; ${p.failed} files failed; missing: ${(status.missing ?? []).slice(0, 5).join(', ')}`);
      }
      if (!started && elapsed > 30000) throw new Error(`the download did not start (online: ${status.online}, work offline: ${status.workOffline})`);
      // The index is written a moment after the download ends.
      if (started) endedAt ??= Date.now();
      if (endedAt && Date.now() - endedAt > 30000) throw new Error(`the download ended, but the library index does not say complete (${status.routesCached}/${status.routesTotal} pages, languages ${JSON.stringify(meta?.languages)}; missing: ${(status.missing ?? []).slice(0, 5).join(', ')})`);
    }
    if (elapsed > limit) {
      await invoke('library:cancel').catch(() => undefined);
      throw new Error(`not complete after ${timeoutMin} min: ${p ? `${p.phase}, ${p.done}/${p.total}` : 'no status'}`);
    }
    if (Date.now() - lastPrint >= 30000) {
      lastPrint = Date.now();
      console.log(`  download: ${p?.phase ?? '?'}, ${p?.done ?? 0}/${p?.total ?? 0}, ${((p?.bytes ?? 0) / 1e6).toFixed(1)} MB, ${status?.routesCached ?? 0}/${status?.routesTotal ?? 0} pages saved, ${Math.round(elapsed / 1000)} s`);
    }
  }
  return { status, seconds: Math.round((Date.now() - t0) / 1000) };
}

/** What a page of the site shows, read in the page. */
const readPage = (page) =>
  page.evaluate(() => {
    const text = document.body?.innerText ?? '';
    const h1 = document.querySelector('h1')?.innerText.replace(/\s+/g, ' ').trim() ?? '';
    const main = document.querySelector('main');
    return {
      url: location.href,
      path: location.pathname,
      title: document.title.trim(),
      h1,
      textLength: text.length,
      toolLinks: document.querySelectorAll('a[href^="/tools/"]').length,
      // Inputs, buttons and drawing surfaces in the page's main part: a tool shows some.
      controls: main ? main.querySelectorAll('input, textarea, select, button, canvas, [role="button"], [contenteditable="true"]').length : 0,
      // The app's own page for a page that is neither saved nor reachable (src/main/cache/offline-page.ts).
      offlinePage: /not available offline/i.test(`${document.title} ${h1}`),
      // The framework's error pages and the site's own "not found" page.
      errorPage:
        /application error: a client-side exception|this page could not be found|internal server error/i.test(text.slice(0, 2000)) ||
        /\b404\b|\bnot found\b/i.test(`${document.title} ${h1}`),
    };
  });

/** Opens a tool page in the site view and checks that the tool is shown. */
async function openTool(page, toolPath) {
  const pageErrors = [];
  const onError = (e) => pageErrors.push(String(e.message).split('\n')[0].slice(0, 200));
  page.on('pageerror', onError);
  try {
    const res = await page.goto(SITE + toolPath, { waitUntil: 'load', timeout: 60000 });
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
    let last = null;
    const seen = await until(
      () => readPage(page).then((s) => ((last = s), s.offlinePage || s.errorPage || (s.h1 && s.controls > 0 && s.textLength > 200) ? s : null)).catch(() => null),
      `the tool page ${toolPath} did not show a tool`,
      30000,
    ).catch((e) => {
      throw new Error(`${e.message}; the page shows ${JSON.stringify(last)}`);
    });
    const status = res ? res.status() : 0;
    expect(!seen.offlinePage, `the app's "not available offline" page is shown for ${toolPath}`);
    expect(!seen.errorPage, `an error page is shown for ${toolPath}: "${seen.title}" / "${seen.h1}"`);
    expect(status === 200, `${toolPath} was answered with HTTP ${status}`);
    expect(seen.path === toolPath, `asked for ${toolPath}, the view is at ${seen.path}`);
    expect(seen.title !== '', `${toolPath} has no title`);
    if (pageErrors.length) warnings.push(`${step}: errors reported by ${toolPath}: ${[...new Set(pageErrors)].slice(0, 3).join(' | ')}`);
    return `"${seen.h1}", ${seen.controls} controls, title "${seen.title}"`;
  } finally {
    page.off('pageerror', onError);
  }
}

/** True when two paths name the same folder (case and links aside, as the system sees it). */
const sameFolder = (a, b) => {
  const real = (p) => {
    try {
      return realpathSync.native(p);
    } catch {
      return path.resolve(p);
    }
  };
  const [x, y] = [real(a), real(b)];
  return process.platform === 'win32' || process.platform === 'darwin' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

// ---- the run ---------------------------------------------------------------------------

const running = new Set();
let finished = false;

// The steps have time limits of their own; this one ends a run that hangs anyway (a page that
// never answers, say), with what was found so far.
const watchdogMs = ((sync ? timeoutMin : 0) + 20) * 60 * 1000;
const watchdog = setTimeout(async () => {
  checks.push({ step, name: 'the run finishes in time', ok: false, detail: `still running after ${Math.round(watchdogMs / 60000)} min, in step "${step}"`, ms: 0 });
  console.log(`FAIL  the run finishes in time: stopped in step "${step}"`);
  for (const app of running) {
    try {
      endProcessTree(app.process());
    } catch {
      /* already gone */
    }
  }
  report();
  await flushOutput();
  process.exit(1);
}, watchdogMs);
watchdog.unref();

/**
 * Waits until everything printed so far has been handed to the system (at most 5 s), so that
 * process.exit() does not cut the end of the report off: output to a pipe can be written
 * asynchronously. summary.json and errors.log are written synchronously before.
 */
function flushOutput() {
  const drained = (stream) => new Promise((resolve) => stream.write('', () => resolve()));
  return Promise.race([Promise.all([drained(process.stdout), drained(process.stderr)]), sleep(5000)]);
}

console.log(`release smoke test of ${exe}`);
console.log(`system: ${process.platform} ${process.arch} (${os.release()}), node ${process.versions.node}; results in ${out}`);

let toolPaths = [];
let downloaded = false;
try {
  await timed('1 start', async () => {
    const freshProfile = await check('a fresh profile for the app', async () => {
      emptyProfile(profile);
      profileEmptied = true;
      // The run starts the one download itself (step 4); the app is not to start another.
      writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));
      return profile;
    });
    if (!freshProfile) return;

    let app = null;
    const started = await check('the packaged app starts', async () => {
      app = await start('app-online.log', false);
      running.add(app);
      return `process ${app.process().pid}`;
    });
    if (!started) return;
    try {
      let site = null;
      let toolbar = null;

      // Nothing else runs unless the app keeps its data in the fresh profile: otherwise the
      // download below could land in the profile of a person's own copy of the app.
      const ownProfile = await check('the app keeps its data in the fresh profile', async () => {
        const userData = await app.evaluate(({ app: a }) => a.getPath('userData'));
        expect(sameFolder(userData, profile), `the app keeps its data in ${userData}, not in the fresh profile ${profile}`);
        return userData;
      });
      if (!ownProfile) return;

      await check('the app reports its name, version, system and processor', async () => {
        appInfo = await app.evaluate(({ app: a }) => ({
          name: a.getName(),
          version: a.getVersion(),
          packaged: a.isPackaged,
          platform: process.platform,
          arch: process.arch,
          electron: process.versions.electron,
          chrome: process.versions.chrome,
          userData: a.getPath('userData'),
          // Where the program runs from: for an AppImage, its FUSE mount or the folder it
          // unpacked itself to.
          execPath: process.execPath,
        }));
        console.log('app:', JSON.stringify(appInfo));
        expect(appInfo.name.trim() !== '', 'the app has no name');
        expect(/^\d+\.\d+\.\d+/.test(appInfo.version), 'the version is not a version number: ' + appInfo.version);
        expect(appInfo.packaged === true, 'this is not a packaged build (app.isPackaged is false)');
        expect(appInfo.platform === process.platform, `the app runs as ${appInfo.platform} on a ${process.platform} system`);
        // Node runs natively on the release machines, so its processor is the machine's: an x64
        // app running under Rosetta on an Apple silicon Mac, for example, is the wrong package.
        expect(appInfo.arch === process.arch, `the app runs as ${appInfo.arch} on a ${process.arch} system`);
        if (packageVersion && packageVersion !== appInfo.version) warnings.push(`the app reports version ${appInfo.version}, package.json in this folder says ${packageVersion}`);
        return `${appInfo.name} ${appInfo.version}, ${appInfo.platform} ${appInfo.arch} on a ${process.platform} ${process.arch} system, Electron ${appInfo.electron}`;
      });

      // Whether the app runs with the --no-sandbox switch, which turns Chromium's sandbox off.
      // Playwright does not add it for a packaged program (harness.mjs), so it comes from the
      // package's own launcher (the AppImage's adds it where user namespaces are blocked) or
      // from --app-arg.
      const readNoSandbox = () => app.evaluate(({ app: a }) => a.commandLine.hasSwitch('no-sandbox'));
      if (expectSandbox) {
        sandboxInfo = { noSandboxSwitch: null, expected: true };
        await check("the app runs with Chromium's sandbox (no --no-sandbox switch)", async () => {
          const noSandbox = await readNoSandbox();
          sandboxInfo = { noSandboxSwitch: noSandbox, expected: true };
          expect(noSandbox === false, 'the app runs with --no-sandbox, so without the sandbox');
          return 'started without --no-sandbox';
        });
      } else {
        const noSandbox = await readNoSandbox().catch(() => null);
        sandboxInfo = { noSandboxSwitch: noSandbox, expected: false };
      }
      console.log(
        `sandbox: ${sandboxInfo?.noSandboxSwitch === true ? 'the app runs with --no-sandbox' : sandboxInfo?.noSandboxSwitch === false ? 'the app runs without --no-sandbox' : 'not known (the app could not be asked)'}`,
      );

      await check('the site view loads https://jellykit.site/', async () => {
        site = await sitePage(app, 60000);
        await site.waitForLoadState('load', { timeout: 60000 });
        let last = null;
        const seen = await until(
          () => readPage(site).then((s) => ((last = s), s.title && s.toolLinks > 0 ? s : null)).catch(() => null),
          'the home page has no title or no links to tools',
          45000,
        ).catch((e) => {
          throw new Error(`${e.message}; the page shows ${JSON.stringify(last)}`);
        });
        const url = new URL(seen.url);
        expect(url.origin === SITE && url.pathname === '/', 'the site view is at ' + seen.url);
        expect(!seen.offlinePage && !seen.errorPage, `an error page is shown: "${seen.title}" / "${seen.h1}"`);
        return `"${seen.title}", ${seen.toolLinks} links to tools`;
      });

      await check('the toolbar view (app://shell) is there', async () => {
        toolbar = await shellPage(app, 'toolbar', 30000);
        await toolbar.waitForLoadState('load', { timeout: 30000 });
        expect(await toolbar.evaluate(() => typeof window.shell?.invoke === 'function'), 'the toolbar has no connection to the app');
        return toolbar.url();
      });
      await shoot(app, '1-start');
      timings['1 start'] = Date.now() - runStarted;

      step = '2 wording';
      console.log('\n--- 2 wording ---');
      const t2 = Date.now();
      await check('the home page is worded for the desktop', async () => {
        expect(site, 'the site view is not there');
        return desktopWording(site);
      });
      timings['2 wording'] = Date.now() - t2;

      step = '3 tool page';
      console.log('\n--- 3 tool page ---');
      const t3 = Date.now();
      await check('a tool page opens and shows the tool', async () => {
        expect(site, 'the site view is not there');
        const links = await site.evaluate(() => [...new Set([...document.querySelectorAll('a[href^="/tools/"]')].map((a) => a.getAttribute('href')))]);
        const tools = links.filter((l) => /^\/tools\/[\w-]+\/$/.test(l));
        expect(tools.length > 0, 'the home page links to no tool');
        const first = tools.includes('/tools/pdf-merge/') ? '/tools/pdf-merge/' : tools[0];
        // A second tool for the offline run, from the middle of the list.
        const second = tools.filter((t) => t !== first)[Math.floor((tools.length - 1) / 2)];
        toolPaths = [first, second].filter(Boolean);
        return `${first}: ${await openTool(site, first)}`;
      });
      await shoot(app, '3-tool');
      timings['3 tool page'] = Date.now() - t3;

      if (sync) {
        step = '4 offline library';
        console.log('\n--- 4 offline library ---');
        const t4 = Date.now();
        const invoke = (channel, ...args) => toolbar.evaluate(([c, a]) => window.shell.invoke(c, ...a), [channel, args]);
        const source = packUrl ? `the pack at ${packUrl}` : 'the English pack on GitHub';
        downloaded = await check(`the English pages are saved from ${source}, not from the site`, async () => {
          expect(toolbar, 'the toolbar view is not there');
          const { status, seconds } = await waitForLibrary(invoke, () => invoke('library:sync', { force: false }), (meta) => meta.languages?.includes('en'));
          const meta = readIndexMeta();
          const p = status.progress;
          expect(meta.englishFrom === 'github', `the index says the English pages came from "${meta.englishFrom}", not from GitHub`);
          expect(JSON.stringify(meta.languages) === '["en"]', `the saved languages are ${JSON.stringify(meta.languages)}, not English alone`);
          expect(p.fromPack > 0, 'no file came from the pack');
          expect(p.fromSite === 0, `${p.fromSite} files came from the site instead of the pack`);
          expect(meta.routes.every((r) => languageFolderOf(r) === null), 'the saved pages include pages of another language');
          syncInfo = {
            seconds,
            buildId: status.buildId,
            pages: `${status.routesCached}/${status.routesTotal}`,
            files: status.files,
            bytes: status.bytes,
            diskBytes: status.diskBytes,
            failed: p.failed,
            fromPack: p.fromPack,
            fromSite: p.fromSite,
            languages: meta.languages,
            englishFrom: meta.englishFrom,
          };
          return `${syncInfo.pages} pages, ${syncInfo.files} files, ${(syncInfo.bytes / 1e6).toFixed(1)} MB in ${seconds} s; ${p.fromPack} files from the pack, ${p.fromSite} from the site`;
        });
        await shoot(app, '4-library');
        if (downloaded && language) {
          downloaded = await check(`the ${otherName} pages are saved from the site when asked`, async () => {
            const before = readIndexMeta();
            const englishPages = before.routes.length;
            const { status, seconds } = await waitForLibrary(invoke, () => invoke('library:addLanguage', language), (meta) => meta.languages?.includes(language));
            const meta = readIndexMeta();
            const p = status.progress;
            const pages = meta.routes.filter((r) => r.startsWith(`/${language}/`)).length;
            expect(pages > 0, `no ${otherName} page is in the saved copy`);
            expect(meta.languages.includes('en'), 'English is no longer saved');
            expect(meta.routes.length - pages === englishPages, `the English pages went from ${englishPages} to ${meta.routes.length - pages}`);
            expect(p.fromSite > 0, 'no file came from the site');
            syncInfo.language = { code: language, pages, seconds, fromSite: p.fromSite, fromPack: p.fromPack, englishFrom: meta.englishFrom, buildId: meta.buildId };
            return `${pages} ${otherName} pages in ${seconds} s, ${p.fromSite} files from the site; English from ${meta.englishFrom}`;
          });
          await shoot(app, '4-library-language');
        }
        timings['4 offline library'] = Date.now() - t4;
      }
    } finally {
      const closed = await closeApp(app, 30000);
      running.delete(app);
      if (!closed) warnings.push(`${step}: the app did not close within 30 s and was ended`);
    }
  });

  if (sync) {
    await timed('5 offline', async () => {
      if (!downloaded) {
        notRun('the app starts again with the network cut', 'the offline library was not downloaded');
        return;
      }
      const saved = await check('the saved copy is recorded as complete after the app closed', async () => {
        const meta = readIndexMeta();
        expect(meta?.complete === true, 'offline-library/index.json does not say complete: ' + JSON.stringify(meta && { complete: meta.complete, routes: meta.routes?.length, missing: meta.missing?.slice(0, 5) }));
        // Tool pages for the offline run that are certainly in the saved copy.
        const routes = new Set(meta.routes ?? []);
        const savedTools = [...routes].filter((r) => /^\/tools\/[\w-]+\/$/.test(r));
        toolPaths = toolPaths.filter((t) => routes.has(t));
        for (const t of savedTools) {
          if (toolPaths.length >= 2) break;
          if (!toolPaths.includes(t)) toolPaths.push(t);
        }
        expect(toolPaths.length === 2, 'the saved copy holds fewer than two tool pages');
        return `build ${meta.buildId}, ${routes.size} pages`;
      });
      if (!saved) return;

      let app = null;
      const started = await check('the app starts again with the network cut', async () => {
        app = await start('app-offline.log', true);
        running.add(app);
        return `process ${app.process().pid}`;
      });
      if (!started) return;
      try {
        let site = null;
        await check('the home page loads from the saved copy', async () => {
          site = await sitePage(app, 60000);
          await site.waitForLoadState('load', { timeout: 60000 });
          let last = null;
          const seen = await until(
            () => readPage(site).then((s) => ((last = s), s.offlinePage || s.errorPage || (s.title && s.toolLinks > 0) ? s : null)).catch(() => null),
            'the home page has no title or no links to tools',
            45000,
          ).catch((e) => {
            throw new Error(`${e.message}; the page shows ${JSON.stringify(last)}`);
          });
          expect(!seen.offlinePage, 'the app\'s "not available offline" page is shown for the home page');
          expect(!seen.errorPage, `an error page is shown: "${seen.title}" / "${seen.h1}"`);
          await desktopWording(site);
          const toolbar = await shellPage(app, 'toolbar', 30000);
          const status = await toolbar.evaluate(() => window.shell.invoke('library:status'));
          expect(status.online === false, 'the app does not see the network as cut, so this run would prove nothing');
          expect(status.complete === true, 'the app does not report the library as complete');
          return `"${seen.title}", ${seen.toolLinks} links to tools; the app reports offline, library complete`;
        });
        await shoot(app, '5-offline-home');
        for (const [n, toolPath] of toolPaths.entries()) {
          await check(`the tool page ${toolPath} loads from the saved copy`, async () => {
            expect(site, 'the site view is not there');
            return openTool(site, toolPath);
          });
          await shoot(app, `5-offline-tool-${n + 1}`);
        }
        if (language) {
          const meta = readIndexMeta();
          const routes = new Set(meta?.routes ?? []);
          // The same tool in the saved language, or else any saved tool page of that language.
          const target = toolPaths.map((t) => `/${language}${t}`).find((t) => routes.has(t)) ?? [...routes].find((r) => r.startsWith(`/${language}/tools/`));
          await check(`a ${otherName} tool page loads from the saved copy`, async () => {
            expect(site, 'the site view is not there');
            expect(target, `the saved copy holds no ${otherName} tool page`);
            return `${target}: ${await openTool(site, target)}`;
          });
          await shoot(app, '5-offline-language');
        } else {
          const target = `/${otherLanguage}${toolPaths[0] ?? '/'}`;
          await check(`a ${otherName} page says that the ${otherName} pages are not saved`, async () => {
            expect(site, 'the site view is not there');
            await site.goto(SITE + target, { waitUntil: 'load', timeout: 60000 });
            let last = null;
            const seen = await until(
              () => readPage(site).then((p) => ((last = p), p.offlinePage || p.errorPage || p.controls > 0 ? p : null)).catch(() => null),
              `${target} shows nothing`,
              30000,
            ).catch((e) => {
              throw new Error(`${e.message}; the page shows ${JSON.stringify(last)}`);
            });
            expect(seen.offlinePage, `${target} does not show the app's "not available offline" page: "${seen.title}" / "${seen.h1}"`);
            const text = await site.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
            const said = `the ${otherName} pages are not saved on this computer`;
            expect(text.includes(said), `the page does not say "${said}": ${text.slice(0, 300)}`);
            return `${target}: "${seen.h1}", says "${said}"`;
          });
          await shoot(app, '5-offline-other-language');
        }
      } finally {
        const closed = await closeApp(app, 30000);
        running.delete(app);
        if (!closed) warnings.push(`${step}: the app did not close within 30 s and was ended`);
      }
    });
  }

  step = 'end';
  if (!profileEmptied) {
    // An errors.log in a profile this run did not empty belongs to an earlier run.
    notRun('the main process logged no fault', 'the profile was not emptied');
  } else {
    await check('the main process logged no fault', async () => {
      const log = path.join(profile, 'errors.log');
      expect(!existsSync(log), existsSync(log) ? readFileSync(log, 'utf8').slice(0, 800) : '');
    });
  }
} catch (error) {
  // Every check catches its own errors; this is a fault of the test itself.
  checks.push({ step, name: 'the test itself ran to the end', ok: false, detail: String(error?.stack ?? error).slice(0, 1200), ms: 0 });
  console.log('FAIL  the test itself ran to the end: ' + String(error?.message ?? error));
  for (const app of running) await closeApp(app, 15000);
}

clearTimeout(watchdog);
report();
// The run ends here even if something still holds Node open (a connection to an app that did
// not close, say); the report is written and printed by now.
const exitCode = checks.some((c) => !c.ok) ? 1 : 0;
await flushOutput();
process.exit(exitCode);

/**
 * Keeps a copy of the app's fault log (<profile>/errors.log) as <out>/errors.log, because the
 * profile itself is not kept with the results (release.yml leaves it out of the upload: it holds
 * a saved copy of the site and the browser's caches). Only a profile this run emptied counts.
 */
function keepFaultLog() {
  if (!profileEmptied) return;
  const target = path.join(out, 'errors.log');
  try {
    const source = path.join(profile, 'errors.log');
    if (existsSync(source)) copyFileSync(source, target);
    else rmSync(target, { force: true });
  } catch (error) {
    console.log('errors.log could not be copied: ' + String(error?.message ?? error).split('\n')[0]);
  }
}

function report() {
  if (finished) return;
  finished = true;
  keepFaultLog();
  const failed = checks.filter((c) => !c.ok && !c.skipped);
  const notRunCount = checks.filter((c) => c.skipped).length;
  const summary = {
    ok: checks.length > 0 && checks.every((c) => c.ok),
    exe,
    out,
    options: { sync, timeoutMin, packUrl, language, expectSandbox, appimageFuse: opts.appimageFuse, appArgs },
    host: { platform: process.platform, arch: process.arch, release: os.release(), node: process.versions.node },
    app: appInfo,
    sandbox: sandboxInfo,
    packageVersion,
    startedAt: new Date(runStarted).toISOString(),
    durationMs: Date.now() - runStarted,
    timings,
    sync: syncInfo,
    checks,
    warnings,
    shots: shotFiles,
  };
  try {
    writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1) + '\n');
  } catch (error) {
    console.log('summary.json could not be written: ' + String(error?.message ?? error));
  }
  console.log('\n=== release smoke test ===');
  console.log(`program: ${exe}`);
  if (appInfo) console.log(`app:     ${appInfo.name} ${appInfo.version} on ${appInfo.platform} ${appInfo.arch} (Electron ${appInfo.electron}, Chromium ${appInfo.chrome})`);
  if (sandboxInfo) {
    const state = sandboxInfo.noSandboxSwitch === true ? 'runs with --no-sandbox' : sandboxInfo.noSandboxSwitch === false ? 'runs without --no-sandbox' : 'not known';
    console.log(`sandbox: ${state}${sandboxInfo.expected ? ' (required: --expect-sandbox)' : ''}`);
  }
  if (syncInfo) console.log(`library: ${syncInfo.pages} pages, ${syncInfo.files} files, ${(syncInfo.bytes / 1e6).toFixed(1)} MB in ${syncInfo.seconds} s`);
  console.log(`time:    ${Object.entries(timings).map(([k, v]) => `${k} ${Math.round(v / 1000)} s`).join(', ')}; ${Math.round(summary.durationMs / 1000)} s in all`);
  for (const c of checks) console.log(`${c.skipped ? 'SKIP' : c.ok ? 'PASS' : 'FAIL'}  [${c.step}] ${c.name}${c.detail ? '  (' + c.detail.slice(0, 300) + ')' : ''}`);
  for (const w of warnings) console.log(`NOTE  ${w}`);
  console.log(`\n${checks.filter((c) => c.ok).length} of ${checks.length} checks passed${failed.length ? `, ${failed.length} failed` : ''}${notRunCount ? `, ${notRunCount} not run` : ''}; ${shotFiles.length} pictures in ${shots}; summary in ${path.join(out, 'summary.json')}`);
}
