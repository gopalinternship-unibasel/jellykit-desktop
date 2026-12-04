// Opens a few pages as documents and prints what the page reports while the site's code takes
// them over, and what it shows afterwards. Used to see that a disagreement between a page's
// markup and its data is noticed (the wording checks rely on that).
//   node tests/e2e/probe-wording.mjs [route ...]
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, root, sitePage, sleep } from './harness.mjs';

const routes = process.argv.slice(2).filter((a) => a.startsWith('/'));
if (routes.length === 0) routes.push('/', '/tools/image-rotate/');
const profile = path.join(root, '.e2e', 'profile-probe-wording');
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));

const app = await launch({ profile });
try {
  const page = await sitePage(app, 45000);
  await page.waitForLoadState('load');
  const said = [];
  page.on('pageerror', (e) => said.push('page error: ' + String(e.message).slice(0, 220)));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') said.push(`${m.type()}: ${m.text().slice(0, 220)}`);
  });
  for (const route of routes) {
    said.length = 0;
    await page.goto('https://jellykit.site' + route, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
    await sleep(1500);
    const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
    const website = text.match(/[^.]{0,40}\b(?:in|inside) (?:your|this) browser\b[^.]{0,30}/gi) ?? [];
    const desktop = text.match(/[^.]{0,40}\bon (?:your|this) computer\b[^.]{0,30}/gi) ?? [];
    console.log(`\n${route}`);
    console.log(`  shown with website wording: ${website.length}${website.length ? ' e.g. "' + website[0].trim() + '"' : ''}`);
    console.log(`  shown with desktop wording: ${desktop.length}${desktop.length ? ' e.g. "' + desktop[0].trim() + '"' : ''}`);
    const real = [...new Set(said)].filter((line) => !/when fetching the script/.test(line));
    console.log(`  reported: ${real.length ? real.join('\n            ') : 'nothing'}`);
  }
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}
