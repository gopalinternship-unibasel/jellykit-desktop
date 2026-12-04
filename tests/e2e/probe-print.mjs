// Whether the tools that print (Text to PDF, Markdown to PDF, HTML to PDF) get a print dialog in
// the app, and which window that is. The tools' hints about printing are worded from this.
// The dialog belongs to Windows, so it is found by comparing the windows on screen before and
// after the click (tests/e2e/list-windows.ps1); a new window of the app is closed again. Keeps the result in
// .e2e/probe-print.json.
//   node tests/e2e/probe-print.mjs [route]
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyProfile, launch, root, sitePage, sleep } from './harness.mjs';

// The probe lists and closes the windows of Windows itself (PowerShell and list-windows.ps1)
// and ends a stuck app with taskkill; none of that exists on macOS or Linux. The printing
// wording it informs is the Windows wording ("Microsoft Print to PDF") in any case.
if (process.platform !== 'win32') {
  console.log('probe-print: Windows only, skipped');
  process.exit(0);
}

const route = process.argv[2] ?? '/tools/text-to-pdf/';
const profile = path.join(root, '.e2e', 'profile-probe-print');
emptyProfile(profile);
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));

function windows(args = []) {
  const script = path.join(root, 'tests', 'e2e', 'list-windows.ps1');
  const out = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], { encoding: 'utf8' });
  if (out.status !== 0) throw new Error(out.stderr || 'the windows could not be listed');
  const parsed = JSON.parse(out.stdout.trim() || '[]');
  return Array.isArray(parsed) ? parsed : [parsed];
}

const app = await launch({ profile });
const pid = app.process().pid;
let report = { route };
try {
  const page = await sitePage(app, 45000);
  await page.goto('https://jellykit.site' + route, { waitUntil: 'load', timeout: 45000 });
  await sleep(3000);
  const before = new Set(windows().map((w) => w.handle));
  const button = page.getByRole('button', { name: /^(Print \/ Save as PDF|Save as PDF|Print)$/ }).first();
  report.button = ((await button.textContent({ timeout: 8000 }).catch(() => null)) ?? '').trim() || null;
  // The page waits inside print() until the dialog is closed, so the click is not waited for.
  void button.click({ noWaitAfter: true, timeout: 5000 }).catch(() => undefined);
  await sleep(5000);
  const fresh = windows().filter((w) => !before.has(w.handle));
  // The print dialog of Windows 11 is a window of the system, named after the program that
  // prints (seen on an English Windows 11; a dialog with another name is listed under
  // "leftAlone" and stays). Only that window, or a window of the app or of a process it
  // started, is closed: another program may have opened a window of its own in the meantime.
  const ours = new Set(windows(['-Tree', String(pid)]));
  const isDialog = (w) => ours.has(w.pid) || /^(?:Electron|Jellykit Desktop) - Print$/.test(w.title);
  const opened = fresh.filter(isDialog);
  report.appProcess = pid;
  report.opened = opened;
  report.leftAlone = fresh.filter((w) => !isDialog(w)).map((w) => `${w.process}: ${w.title}`);
  for (const w of opened) windows(['-Close', w.handle]);
  await sleep(2000);
  report.stillOpen = windows()
    .filter((w) => opened.some((o) => o.handle === w.handle))
    .map((w) => w.title);
} finally {
  const closed = await Promise.race([app.close().then(() => true, () => false), sleep(8000).then(() => false)]);
  // Only when the app did not close by itself (a dialog that stayed open keeps it): the app is
  // started through a command shell, so everything below that process is ended. After a clean
  // close nothing is ended, because the number may by then belong to another process.
  if (!closed && app.process().exitCode === null && app.process().signalCode === null) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']);
}
console.log(JSON.stringify(report, null, 1));
writeFileSync(path.join(root, '.e2e', 'probe-print.json'), JSON.stringify(report, null, 1) + '\n');
