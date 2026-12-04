// The app must not start on a page it does not show, even when the settings remember one (an
// older version could have saved it). A page it does show must still be restored, which also
// proves that the remembered path is read at all.
//   node tests/e2e/start-path.mjs <work-dir> [--exe <exe>]
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, sitePage, sleep } from './harness.mjs';

const work = path.resolve(process.argv[2] ?? '.e2e/start-path');
const exeAt = process.argv.indexOf('--exe');
const exe = exeAt > 0 ? path.resolve(process.argv[exeAt + 1]) : undefined;

const CASES = [
  { remembered: '/images/', expected: '/images/', why: 'a page of the tools is restored' },
  { remembered: '/career/', expected: '/', why: 'the Career page is left out' },
  { remembered: '/contact/', expected: '/', why: 'the Contact page is a page of the app' },
];

let failed = 0;
for (const [n, c] of CASES.entries()) {
  const profile = path.join(work, `profile-${n}`);
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false }, startup: { page: 'last', lastPath: c.remembered } }));
  const app = await launch({ profile, executablePath: exe });
  let result;
  try {
    const site = await sitePage(app, 45000);
    await site.waitForLoadState('load', { timeout: 45000 });
    // Long enough for a wrong start to show: a load of the hidden page followed by a step away.
    await sleep(3000);
    const state = await app.evaluate(({ webContents, BrowserWindow }) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://jellykit.site'));
      const h = wc.navigationHistory;
      const paths = [];
      for (let i = 0; i < h.length(); i++) paths.push(new URL(h.getEntryAtIndex(i).url).pathname);
      return { paths, panels: BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length };
    });
    const at = new URL(site.url()).pathname;
    const mainShown = await site.evaluate(() => {
      const main = document.querySelector('main');
      return !!main && main.getClientRects().length > 0;
    });
    const ok = at === c.expected && state.paths.length === 1 && state.paths[0] === c.expected && state.panels === 0 && mainShown;
    result = `${ok ? 'PASS' : 'FAIL'}  remembered ${c.remembered}: starts at ${at} (${c.why}); history ${JSON.stringify(state.paths)}, app windows opened ${state.panels}, page shown ${mainShown}`;
    if (!ok) failed += 1;
  } catch (error) {
    failed += 1;
    result = `FAIL  remembered ${c.remembered}: ${error.message.split('\n')[0]}`;
  } finally {
    await app.close().catch(() => undefined);
  }
  console.log(result);
}
console.log(`\n${CASES.length - failed} of ${CASES.length} checks passed`);
process.exit(failed ? 1 : 0);
