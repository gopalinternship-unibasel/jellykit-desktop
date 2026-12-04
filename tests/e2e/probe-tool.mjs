// Prints what a tool page looks like inside the app: the site build, the file inputs and their
// surroundings, and the buttons. For finding out why a feature check no longer finds its marks
// after the site has been redeployed.
//   node tests/e2e/probe-tool.mjs <profile-dir> </tools/name/> [more paths]
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, shellPage, sitePage, sleep } from './harness.mjs';

const profile = path.resolve(process.argv[2] ?? '.e2e/profile-probe');
const paths = process.argv.slice(3).filter((a) => a.includes('tools') || a === '/');
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ offline: { autoSync: false } }));

const app = await launch({ profile });
const site = await sitePage(app, 45000);
await site.waitForLoadState('load', { timeout: 45000 });
const toolbar = await shellPage(app, 'toolbar');
const invoke = (channel, ...args) => toolbar.evaluate(([c, a]) => window.shell.invoke(c, ...a), [channel, args]);

for (const p of paths) {
  await invoke('nav:go', p);
  await site.waitForURL('https://jellykit.site' + p, { timeout: 30000 });
  await site.waitForLoadState('load');
  await sleep(6000);
  const seen = await site.evaluate(() => {
    const describe = (el) => (el ? `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : ''}` : null);
    const build = [...document.scripts].map((s) => /\\"b\\":\\"([\w-]+)\\"/.exec(s.textContent ?? '')?.[1]).find(Boolean) ?? null;
    return {
      build,
      title: document.title,
      inputs: [...document.querySelectorAll('input[type=file]')].map((i) => ({
        self: describe(i),
        accept: i.accept,
        multiple: i.multiple,
        parent: describe(i.parentElement),
        grandparent: describe(i.parentElement?.parentElement),
      })),
      dropzones: document.querySelectorAll('.dropzone').length,
      classesWithDrop: [...new Set([...document.querySelectorAll('[class*="drop" i], [class*="upload" i]')].map(describe))].slice(0, 12),
      buttons: [...document.querySelectorAll('main button, main [role=button]')].map((b) => (b.textContent ?? '').trim().slice(0, 40)).filter(Boolean).slice(0, 30),
      text: (document.querySelector('main')?.innerText ?? document.body.innerText).slice(0, 400),
    };
  });
  console.log(p, JSON.stringify(seen, null, 1));
}
await app.close().catch(() => undefined);
