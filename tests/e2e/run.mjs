// Runs the end-to-end checks against the real app, one after the other, in throw-away profiles.
//   node tests/e2e/run.mjs            features, the start page, saving the English pages, all saved pages offline, the update path
//   node tests/e2e/run.mjs --quick    features and the start page only
//   node tests/e2e/run.mjs --exe "release/win-unpacked/Jellykit Desktop.exe"   test a packaged build
// The packaged program on the other systems (a path to the .app bundle works on macOS too):
//   macOS:  --exe "release/mac-arm64/Jellykit Desktop.app/Contents/MacOS/Jellykit Desktop"
//           (an Intel build is in release/mac/)
//   Linux:  --exe release/linux-unpacked/jellykit-desktop
// On Linux without a display, run it under a virtual one: xvfb-run -a node tests/e2e/run.mjs
//   node tests/e2e/run.mjs --pack-url http://127.0.0.1:8789   take the English pack from there
// The app saves its English pages from the English pack on GitHub. --pack-url (or the variable
// JELLYKIT_PACK_URL) points it at another one instead: the address of a folder that holds
// pack-en.json, such as one written by node scripts/site-pack.mjs and served locally. The update
// check needs a pack of the site's current version.
// The check that the packaged app works at all on each system, as the release build runs it,
// is tests/e2e/release-smoke.mjs.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { root } from './harness.mjs';

const args = process.argv.slice(2);
const quick = args.includes('--quick');
const exeAt = args.indexOf('--exe');
const exe = exeAt >= 0 ? ['--exe', path.resolve(args[exeAt + 1])] : [];
const packAt = args.indexOf('--pack-url');
// The scripts below start the app with this process's environment.
if (packAt >= 0) process.env.JELLYKIT_PACK_URL = args[packAt + 1];
const base = path.join(root, '.e2e');
mkdirSync(base, { recursive: true });

function run(label, script, scriptArgs) {
  console.log(`\n=== ${label} ===`);
  const result = spawnSync(process.execPath, [path.join(root, 'tests', 'e2e', script), ...scriptArgs], { cwd: root, stdio: 'inherit' });
  return result.status === 0;
}

const outcomes = [];
outcomes.push(['features', run('Desktop features (needs a connection)', 'features.mjs', [path.join(base, 'profile-features'), path.join(base, 'features'), ...exe])]);
outcomes.push(['start page', run('The app does not start on a page it does not show', 'start-path.mjs', [path.join(base, 'start-path'), ...exe])]);
if (!quick) {
  outcomes.push(['download', run('Save the English pages for offline use', 'look.mjs', [path.join(base, 'profile-offline'), path.join(base, 'shots'), '--wait-sync', ...exe])]);
  outcomes.push(['offline pages', run('Open every saved page with the network cut', 'offline-routes.mjs', [path.join(base, 'profile-offline'), path.join(base, 'offline-routes.json'), ...exe])]);
  outcomes.push(['update', run('A newer site version must not damage the saved copy', 'update.mjs', [path.join(base, 'profile-offline'), path.join(base, 'update'), ...exe])]);
}

console.log('\n' + outcomes.map(([name, ok]) => `${ok ? 'passed' : 'FAILED'}  ${name}`).join('\n'));
process.exitCode = outcomes.every(([, ok]) => ok) ? 0 : 1;
