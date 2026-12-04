// Shows what the engine does with its compiled-code cache for the site's scripts: for every
// script it compiles while two pages are opened, whether kept code was used, whether the engine
// refused it, and whether new code was kept. Runs the given builds one after the other on one
// profile (network cut, from a copy of a complete offline library), so the effect of an older
// build's cache on a newer build can be read off.
//   node tests/e2e/probe-code-cache.mjs <profile with a complete library> <work dir> <build> [<build> ...]
// A build is "dev" for the development build or the path of a packaged exe.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, sitePage, sleep } from './harness.mjs';

const [sourceArg, workArg, ...builds] = process.argv.slice(2);
const source = path.resolve(sourceArg ?? '.e2e/profile-offline');
const work = path.resolve(workArg ?? '.e2e/probe-code-cache');
if (builds.length === 0) builds.push('dev');
const WATCH = (process.env.WATCH ?? '').split(',').filter(Boolean);
const ROUTES = ['/favorites/', '/recent/', '/settings/'];

const profile = path.join(work, 'profile');
rmSync(work, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
cpSync(path.join(source, 'offline-library'), path.join(profile, 'offline-library'), { recursive: true });
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));

let run = 0;
for (const build of builds) {
  run++;
  const exe = build === 'dev' ? undefined : path.resolve(build);
  if (exe && !existsSync(exe)) throw new Error('no such build: ' + exe);
  const app = await launch({ profile, offline: true, executablePath: exe });
  const said = [];
  let events = [];
  try {
    const page = await sitePage(app, 45000);
    await page.waitForLoadState('load', { timeout: 45000 });
    page.on('pageerror', (e) => said.push('page error: ' + String(e.message).slice(0, 160)));
    // The window's own trace (the app-wide recording is written in a binary format).
    const cdp = await page.context().newCDPSession(page);
    const collected = [];
    cdp.on('Tracing.dataCollected', (m) => collected.push(...m.value));
    await cdp.send('Tracing.start', {
      transferMode: 'ReportEvents',
      traceConfig: { includedCategories: ['v8', 'devtools.timeline', 'disabled-by-default-v8.compile', 'disabled-by-default-devtools.timeline'] },
    });
    for (const route of ROUTES) {
      await page.goto('https://jellykit.site' + route, { waitUntil: 'load' });
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
      await sleep(4000);
    }
    const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
    await cdp.send('Tracing.end');
    await Promise.race([done, sleep(20000)]);
    events = collected.filter((e) => /compile|[Cc]ache/.test(e.name ?? '') && /_next\/static\/chunks\//.test(JSON.stringify(e.args ?? {})));
  } finally {
    await app.close().catch(() => undefined);
  }
  await sleep(1500);
  // One line per script: what happened to it in this run.
  const scripts = new Map();
  for (const e of events) {
    const d = e.args?.data ?? e.args ?? {};
    const url = String(d.url ?? d.fileName ?? e.args?.fileName ?? '');
    const name = url.split('/').pop();
    if (!name) continue;
    const s = scripts.get(name) ?? { compiled: 0, used: 0, usedBytes: 0, refused: 0, kept: 0, keptBytes: 0, names: new Set() };
    s.names.add(e.name);
    if (e.name === 'v8.compile' && (e.ph === 'E' || e.ph === 'X' || d.cacheConsumeOptions !== undefined || d.streamed !== undefined)) s.compiled++;
    if (d.consumedCacheSize) {
      s.used++;
      s.usedBytes = d.consumedCacheSize;
    }
    if (d.cacheRejected) s.refused++;
    if (d.producedCacheSize) {
      s.kept++;
      s.keptBytes = d.producedCacheSize;
    }
    scripts.set(name, s);
  }
  const all = [...scripts.entries()];
  console.log(`\nrun ${run}: ${build === 'dev' ? 'development build' : path.basename(path.dirname(exe)) + '/' + path.basename(exe)}  (${events.length} events)`);
  console.log(`  scripts seen ${all.length}; kept code used for ${all.filter(([, s]) => s.used).length}; refused by the engine for ${all.filter(([, s]) => s.refused).length}; new code kept for ${all.filter(([, s]) => s.kept).length}`);
  for (const [name, s] of all) {
    if (WATCH.length ? WATCH.some((w) => name.includes(w)) : s.used || s.refused || s.kept) {
      console.log(`    ${name}  used ${s.used ? s.usedBytes + ' bytes' : 'no'}${s.refused ? '  REFUSED' : ''}  kept ${s.kept ? s.keptBytes + ' bytes' : 'no'}`);
    }
  }
  console.log(`  page errors: ${said.length ? [...new Set(said)].join(' | ') : 'none'}`);
  writeFileSync(path.join(work, `run-${run}.json`), JSON.stringify({ build, events: events.slice(0, 4000) }));
}
