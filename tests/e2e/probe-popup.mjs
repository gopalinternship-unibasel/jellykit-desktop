// Whether the site's donation pop-up ("Love Jellykit?") opens when the app is simply left open,
// the way a person uses it. The site opens it after a minute in which the page is on screen,
// and not at all in a browser that says it is driven by a program; so this probe tells the
// page it is not, keeps the window in front, waits longer than that minute and then looks.
// With --without-entry the probe takes away, before the page's code runs, the entry by which
// the app keeps the pop-up from opening: then the site's code draws the pop-up after its
// minute, which shows that the probe waits long enough to see it, and only the style sheet is
// left to keep it off the screen.
//   node tests/e2e/probe-popup.mjs <profile-dir> [--exe <exe>] [--seconds <n>] [--without-entry]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyProfile, launch, sitePage, sleep } from './harness.mjs';

const args = process.argv.slice(2);
const take = (name) => {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const [, value] = args.splice(at, 2);
  return value;
};
const exeArg = take('--exe');
const exe = exeArg ? path.resolve(exeArg) : undefined;
const seconds = Number(take('--seconds') ?? 80);
const withoutEntry = args.includes('--without-entry');
if (withoutEntry) args.splice(args.indexOf('--without-entry'), 1);
const profile = path.resolve(args[0] ?? '.e2e/profile-probe-popup');
emptyProfile(profile);
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));

const app = await launch({ profile, executablePath: exe });
let shown = false;
try {
  const site = await sitePage(app, 45000);
  // Before any script of the page: the page is told that no program drives it.
  await site.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
  });
  // Runs after the app's own part and before the page's code.
  if (withoutEntry) await site.addInitScript(() => sessionStorage.removeItem('jellykit-support-popup'));
  await app.evaluate(({ BaseWindow }) => {
    for (const win of BaseWindow.getAllWindows()) {
      win.show();
      win.setAlwaysOnTop(true);
    }
  });
  await site.goto('https://jellykit.site/', { waitUntil: 'load', timeout: 45000 });
  const start = await site.evaluate(() => ({ webdriver: navigator.webdriver, entry: sessionStorage.getItem('jellykit-support-popup') }));
  let visible = 0;
  for (let i = 0; i < seconds; i++) {
    await sleep(1000);
    if ((await site.evaluate(() => document.visibilityState).catch(() => '')) === 'visible') visible++;
  }
  const end = await site.evaluate(() => {
    const aside = document.querySelector('aside[role="dialog"]');
    return {
      entry: sessionStorage.getItem('jellykit-support-popup'),
      drawn: aside !== null,
      title: aside?.querySelector('h2')?.textContent ?? null,
      shown: aside !== null && aside.getClientRects().length > 0 && getComputedStyle(aside).display !== 'none',
      textOnPage: (/love jellykit|support me on|maybe later/i.exec(document.body.innerText) ?? [null])[0],
    };
  });
  shown = end.shown || end.textOnPage !== null;
  const report = { build: exe ?? 'development build', withoutTheAppsEntry: withoutEntry, secondsWaited: seconds, secondsThePageWasOnScreen: visible, atStart: start, atEnd: end };
  console.log(JSON.stringify(report, null, 1));
  if (visible < 62) console.log('NOT CONCLUSIVE  the page was on screen for less than the minute the site waits');
  else if (withoutEntry && !end.drawn) console.log('NOT CONCLUSIVE  the site did not draw its pop-up although the entry was taken away');
  else if (shown) console.log('SHOWN  the donation pop-up opened');
  else console.log(end.drawn ? 'not shown  the site drew its pop-up and the style sheet kept it off the screen' : 'not shown  the donation pop-up was never drawn');
  if (visible < 62 || (withoutEntry && !end.drawn)) shown = true;
} finally {
  await app.evaluate(({ BaseWindow }) => {
    for (const win of BaseWindow.getAllWindows()) win.setAlwaysOnTop(false);
  }).catch(() => undefined);
  await app.close().catch(() => undefined);
}
process.exit(shown ? 1 : 0);
