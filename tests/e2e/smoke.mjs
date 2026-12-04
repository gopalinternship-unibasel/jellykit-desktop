// First-light check: the app starts, shows the real site at its real origin, and the
// request handler answers from the store on the second load.
//   node tests/e2e/smoke.mjs <profile-dir> <shots-dir> [--exe <packaged program>]
// Works on Windows, macOS and Linux (under xvfb-run where there is no display). The fuller
// check of a packaged build, with the offline library, is tests/e2e/release-smoke.mjs.
import path from 'node:path';
import { closeApp, launch, sitePage, sleep, viewShots, windowShot } from './harness.mjs';

const argv = process.argv.slice(2);
const exeAt = argv.indexOf('--exe');
// "--exe" needs a path after it; another option in its place means the path was left out.
if (exeAt >= 0 && (!argv[exeAt + 1] || argv[exeAt + 1].startsWith('-'))) {
  console.error('usage: node tests/e2e/smoke.mjs <profile-dir> <shots-dir> [--exe <packaged program>]');
  process.exit(2);
}
const executablePath = exeAt >= 0 ? path.resolve(argv[exeAt + 1]) : undefined;
const positional = argv.filter((a, i) => a !== '--exe' && (exeAt < 0 || i !== exeAt + 1));
const profile = path.resolve(positional[0] ?? '.e2e/profile-smoke');
const shots = path.resolve(positional[1] ?? '.e2e/shots');

const app = await launch({ profile, executablePath });
const logs = [];
app.process().stderr?.on('data', (d) => logs.push(String(d)));
try {
  const page = await sitePage(app, 45000);
  await page.waitForLoadState('load', { timeout: 45000 });
  await sleep(2500);
  const info = await page.evaluate(async () => {
    const res = await fetch('/llms.txt');
    return {
      origin: location.origin,
      title: document.title,
      theme: document.documentElement.getAttribute('data-theme'),
      toolLinks: document.querySelectorAll('a[href^="/tools/"]').length,
      llmsStatus: res.status,
      llmsCache: res.headers.get('x-shell-cache'),
      hasShellGlobal: 'shell' in window,
      hasRequire: typeof window.require,
    };
  });
  console.log('site view:', JSON.stringify(info));
  console.log('views:', app.windows().map((p) => p.url()).join(' | '));
  // Best effort: a picture that cannot be taken is reported and does not end the check.
  await windowShot(app, path.join(shots, 'smoke-window.png'));
  await viewShots(app, path.join(shots, 'smoke'), { only: ['site', 'toolbar'] });
  const stats = await app.evaluate(({ app: a }) => ({ userData: a.getPath('userData'), version: a.getVersion(), platform: process.platform, arch: process.arch }));
  console.log('main:', JSON.stringify(stats));
} finally {
  await closeApp(app);
  const err = logs.join('').trim();
  if (err) console.log('stderr:\n' + err.slice(0, 3000));
}
