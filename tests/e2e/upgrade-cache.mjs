// A profile that an OLDER build of the app has used must still work with the build under test.
// The engine keeps compiled code for the site's scripts in the profile and checks it against a
// script only by the script's length; the app hands the scripts to the window reworded, so a
// build with other wording rules can meet compiled code that belongs to another text. The app
// therefore throws the kept code away at every start (src/main/code-cache.ts);
// this check fails if a file of the older build's compiled code is still there afterwards, or
// if a page does not work.
//
// The older build opens a few pages several times (that is what makes the engine keep compiled
// code), then the build under test opens the same pages with the same profile. Both run with
// the network cut, from a copy of a complete offline library.
//   node tests/e2e/upgrade-cache.mjs <profile with a complete library> <work dir> --old-exe <older packaged exe> [--exe <packaged exe under test>]
//   ... --code-cache-from <profile>   uses the compiled code of that profile instead of running an older build
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, sitePage, sleep } from './harness.mjs';

const args = process.argv.slice(2);
const take = (name) => {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const [, value] = args.splice(at, 2);
  return value;
};
const oldExe = take('--old-exe');
const exe = take('--exe');
const rounds = Number(take('--rounds') ?? 4);
// In place of running the older build: the compiled code another profile already holds.
const cacheFrom = take('--code-cache-from');
const source = path.resolve(args[0] ?? '.e2e/profile-offline');
const work = path.resolve(args[1] ?? '.e2e/upgrade-cache');
if (!cacheFrom && (!oldExe || !existsSync(oldExe))) throw new Error('--old-exe <older packaged exe> or --code-cache-from <profile> is needed');
if (!existsSync(path.join(source, 'offline-library', 'index.json'))) throw new Error('no offline library in ' + source);

const ROUTES = ['/', '/favorites/', '/recent/', '/settings/', '/tools/image-rotate/', '/tools/screen-recorder/'];
const WEBSITE = String.raw`\b(?:in|inside|from|by|via) (?:your|this|the) browser\b|\b(?:your|this) browser\b|first visit|\bthis tab\b|any modern browser|on Jellykit \(|\b(?:your|this) device\b(?! (?:frame|pixel))`;

const profile = path.join(work, 'profile');
rmSync(work, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
cpSync(path.join(source, 'offline-library'), path.join(profile, 'offline-library'), { recursive: true });
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));

/** The files in which the engine keeps compiled code: name -> when written and how large. */
function compiledCodeFiles() {
  const found = new Map();
  for (const kind of ['js', 'wasm']) {
    const dir = path.join(profile, 'Partitions', 'jellykit-site', 'Code Cache', kind);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const stat = statSync(path.join(dir, name));
      if (stat.isFile() && /_\d$/.test(name)) found.set(kind + '/' + name, `${stat.mtimeMs}:${stat.size}`);
    }
  }
  return found;
}

async function visit(app, report) {
  const page = await sitePage(app, 45000);
  await page.waitForLoadState('load', { timeout: 45000 });
  const said = [];
  page.on('pageerror', (e) => said.push('page error: ' + String(e.message).slice(0, 200)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/when fetching the script/.test(m.text())) said.push('console error: ' + m.text().slice(0, 200));
  });
  for (const route of ROUTES) {
    said.length = 0;
    await page.goto('https://jellykit.site' + route, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
    await sleep(1200);
    if (!report) continue;
    const seen = await page.evaluate((websiteSource) => {
      const text = document.body.innerText.replace(/\s+/g, ' ');
      return {
        heading: (document.querySelector('h1')?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 60),
        length: text.length,
        website: [...text.matchAll(new RegExp(`.{0,40}(?:${websiteSource}).{0,30}`, 'gi'))].map((m) => m[0].trim()).slice(0, 2),
      };
    }, WEBSITE);
    report.push({ route, ...seen, said: [...new Set(said)] });
  }
}

// ---- the older build fills the profile ------------------------------------------------------
let app;
if (cacheFrom) {
  const from = path.join(path.resolve(cacheFrom), 'Partitions', 'jellykit-site', 'Code Cache');
  cpSync(from, path.join(profile, 'Partitions', 'jellykit-site', 'Code Cache'), { recursive: true });
} else {
  app = await launch({ profile, offline: true, executablePath: path.resolve(oldExe) });
  try {
    for (let round = 0; round < rounds; round++) await visit(app, null);
  } finally {
    await app.close().catch(() => undefined);
  }
  await sleep(1500);
}
const before = compiledCodeFiles();
console.log(`${cacheFrom ? 'copied from another profile' : `older build: ${ROUTES.length} pages opened ${rounds} times`}; ${before.size} files of compiled code in the profile`);
if (before.size === 0) throw new Error('the older build left no compiled code, so this run would show nothing');

// ---- the build under test opens the same profile --------------------------------------------
const report = [];
app = await launch({ profile, offline: true, executablePath: exe ? path.resolve(exe) : undefined });
try {
  await visit(app, report);
} finally {
  await app.close().catch(() => undefined);
}
await sleep(1000);
const after = compiledCodeFiles();
// A file with the same name, time and size as before was not written again by this build.
const left = [...before].filter(([name, stamp]) => after.get(name) === stamp).map(([name]) => name);
let bad = 0;
for (const r of report) {
  const problems = [...r.said, ...r.website.map((w) => 'website wording: ' + w), ...(r.length < 200 ? [`page is nearly empty (${r.length} characters)`] : [])];
  if (problems.length) bad++;
  console.log(`${problems.length ? 'FAIL' : 'PASS'}  ${r.route}  heading "${r.heading}"${problems.length ? '\n        ' + problems.join('\n        ') : ''}`);
}
console.log(`${left.length ? 'FAIL' : 'PASS'}  compiled code of the older build still in the profile: ${left.length} of ${before.size} files (${after.size} files there now)`);
console.log(bad ? `${bad} of ${report.length} pages have problems with the older build's profile` : `all ${report.length} pages work with the older build's profile`);
writeFileSync(path.join(work, 'result.json'), JSON.stringify({ rounds, filesBefore: before.size, filesAfter: after.size, left, report }, null, 1));
process.exitCode = bad || left.length ? 1 : 0;
