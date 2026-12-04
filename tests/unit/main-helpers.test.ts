import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: {}, shell: {}, dialog: {}, net: {}, BrowserWindow: {} }));

import { LinkLimiter } from '../../src/main/context';
import { AutoSaveGuard, caseInsensitivePaths, isRiskyFileName, isSiteDownload, reservationKey, safeFileName, uniquePath } from '../../src/main/downloads';
import { filesFromArgv, runDelivery, type DeliverySteps, type InputState } from '../../src/main/files';
import { nextShellZoom, zoomKey } from '../../src/main/panel-windows';
import { JsonFile, SettingsStore } from '../../src/main/settings';
import { resolveShellFile, shellUrl } from '../../src/main/shell-path';

describe('resolveShellFile', () => {
  const root = path.resolve('/app/out/renderer');

  it('maps app://shell URLs to files below the interface folder', () => {
    expect(resolveShellFile(root, 'app://shell/index.html')).toBe(path.join(root, 'index.html'));
    expect(resolveShellFile(root, 'app://shell/')).toBe(path.join(root, 'index.html'));
    expect(resolveShellFile(root, 'app://shell/assets/a%20b.js?x=1#/library')).toBe(path.join(root, 'assets', 'a b.js'));
  });

  it('refuses anything outside the folder or from another host', () => {
    expect(resolveShellFile(root, 'app://shell/..%2f..%2fsecret.txt')).toBeNull();
    // The URL parser resolves dot segments first, so this stays inside the folder.
    expect(resolveShellFile(root, 'app://shell/%2e%2e/%2e%2e/secret.txt')).toBe(path.join(root, 'secret.txt'));
    expect(resolveShellFile(root, 'app://shell/a%5C..%5C..%5Csecret')).toBeNull();
    expect(resolveShellFile(root, 'app://other/index.html')).toBeNull();
    expect(resolveShellFile(root, 'https://shell/index.html')).toBeNull();
    expect(resolveShellFile(root, 'nonsense')).toBeNull();
  });
});

describe('download file names', () => {
  it('makes names safe for Windows', () => {
    expect(safeFileName('report.pdf')).toBe('report.pdf');
    expect(safeFileName('..\\..\\evil.exe')).toBe('..-..-evil.exe');
    expect(safeFileName('a<b>c:d"e|f?g*.txt')).toBe('a-b-c-d-e-f-g-.txt');
    expect(safeFileName('con.txt')).toBe('_con.txt');
    expect(safeFileName('name. . .')).toBe('name');
    expect(safeFileName('   ')).toBe('download');
    expect(safeFileName('x'.repeat(300) + '.png').length).toBeLessThanOrEqual(180);
    expect(safeFileName('x'.repeat(300) + '.png').endsWith('.png')).toBe(true);
  });

  it('never overwrites an existing file', () => {
    const taken = new Set([path.join('D', 'out.zip'), path.join('D', 'out (1).zip')]);
    expect(uniquePath('D', 'out.zip', (p) => taken.has(p))).toBe(path.join('D', 'out (2).zip'));
    expect(uniquePath('D', 'new.zip', (p) => taken.has(p))).toBe(path.join('D', 'new.zip'));
    expect(uniquePath('D', 'noext', (p) => p === path.join('D', 'noext'))).toBe(path.join('D', 'noext (1)'));
  });

  it('does not hand out a taken name after 9,999 numbered copies', () => {
    // Every plain and numbered name is taken; only a name with a random part is free.
    const taken = (p: string) => !/\([0-9a-f]{8}-[0-9a-f-]{27}\)/.test(path.basename(p));
    const p = uniquePath('D', 'out.zip', taken);
    expect(taken(p)).toBe(false);
    expect(path.dirname(p)).toBe('D');
    expect(p.endsWith('.zip')).toBe(true);
  });

  it('reserves paths without regard to letter case on Windows and macOS', () => {
    expect(reservationKey('C:/D/Invoice.pdf', 'win32')).toBe(reservationKey('C:/D/invoice.PDF', 'win32'));
    // The default disk format of macOS ignores letter case as well.
    expect(reservationKey('/Users/a/Downloads/Invoice.pdf', 'darwin')).toBe(reservationKey('/Users/a/Downloads/invoice.PDF', 'darwin'));
    expect(reservationKey('/d/Invoice.pdf', 'linux')).not.toBe(reservationKey('/d/invoice.pdf', 'linux'));
    expect(caseInsensitivePaths('win32')).toBe(true);
    expect(caseInsensitivePaths('darwin')).toBe(true);
    expect(caseInsensitivePaths('linux')).toBe(false);
    expect(caseInsensitivePaths('freebsd')).toBe(false);
  });
});

describe('download checks', () => {
  it('recognises programs and scripts by extension', () => {
    for (const name of ['setup.exe', 'SETUP.EXE', 'a.msi', 'run.bat', 'x.cmd', 'x.ps1', 'x.vbs', 'x.js', 'x.hta', 'x.lnk', 'x.reg', 'x.jar', 'x.dll', 'x.application', 'x.gadget', 'invoice.pdf.exe', 'setup.exe.', 'setup.exe .', 'x.url', 'x.chm', 'x.psm1', 'x.msp', 'x.scf', 'x.iso', 'x.vhd', 'x.appref-ms', 'x.msix']) {
      expect(isRiskyFileName(name), name).toBe(true);
    }
    // Programs, installers, scripts and launchers of macOS and Linux count on every system.
    for (const name of [
      'Setup.app', 'run.command', 'x.terminal', 'x.tool', 'x.pkg', 'x.mpkg', 'Installer.DMG', 'x.workflow', 'x.action',
      'x.scpt', 'x.applescript', 'x.webloc', 'x.fileloc', 'x.inetloc', 'x.osax', 'x.prefpane', 'x.kext',
      'install.sh', 'x.bash', 'x.zsh', 'x.csh', 'x.ksh', 'x.fish', 'x.run', 'x.bin', 'x.desktop', 'Tool.AppImage',
      'x.deb', 'x.rpm', 'x.snap', 'x.flatpakref', 'x.flatpak', 'x.py', 'x.pl', 'x.rb', 'notes.pdf.sh', 'install.sh.',
    ]) {
      expect(isRiskyFileName(name), name).toBe(true);
    }
    for (const name of ['report.pdf', 'image.png', 'data.json', 'notes.txt', 'archive.zip', 'exe', 'script.jsx', 'app', 'shell.svg', 'binary.txt', 'x.pyc.txt', 'photo.heic', 'x.docx']) {
      expect(isRiskyFileName(name), name).toBe(false);
    }
  });

  it('treats only the site itself, its blob: URLs and data: URLs as the site', () => {
    expect(isSiteDownload(['blob:https://jellykit.site/2f1c-44'])).toBe(true);
    expect(isSiteDownload(['data:image/png;base64,AAAA'])).toBe(true);
    expect(isSiteDownload(['https://jellykit.site/samples/a.pdf'])).toBe(true);
    expect(isSiteDownload(['blob:https://evil.example/2f1c-44'])).toBe(false);
    expect(isSiteDownload(['https://evil.example/a.pdf'])).toBe(false);
    expect(isSiteDownload(['https://jellykit.site.evil.example/a.pdf'])).toBe(false);
    // A redirect away from the site counts as another origin.
    expect(isSiteDownload(['https://jellykit.site/get', 'https://evil.example/a.exe'])).toBe(false);
    expect(isSiteDownload([])).toBe(false);
    expect(isSiteDownload(['not a url'])).toBe(false);
  });

  it('allows 20 automatic saves within 10 seconds, then asks', () => {
    const guard = new AutoSaveGuard();
    for (let i = 0; i < 20; i++) expect(guard.take(1000 + i)).toBe(true);
    expect(guard.take(1500)).toBe(false);
    expect(guard.take(10_999)).toBe(false);
    // Ten seconds after the first saves, room opens up again.
    expect(guard.take(11_000)).toBe(true);
  });
});

describe('links the site opens in the browser', () => {
  it('opens at most one per second and five per minute, and tells once', () => {
    const limiter = new LinkLimiter();
    expect(limiter.take(0)).toBe('open');
    expect(limiter.take(500)).toBe('drop-and-tell');
    expect(limiter.take(700)).toBe('drop');
    expect(limiter.take(1000)).toBe('open');
    expect(limiter.take(2000)).toBe('open');
    expect(limiter.take(3000)).toBe('open');
    expect(limiter.take(4000)).toBe('open');
    // Five within the minute: the sixth is dropped, quietly, since the user was told.
    expect(limiter.take(5000)).toBe('drop');
    expect(limiter.take(30_000)).toBe('drop');
    expect(limiter.take(60_000)).toBe('open');
    // The last notice was at 500 ms: within a minute of it a drop stays quiet, after it tells again.
    expect(limiter.take(60_100)).toBe('drop');
    expect(limiter.take(60_600)).toBe('drop-and-tell');
  });
});

describe('shell URLs', () => {
  it('carry the theme in the query and the route in the hash', () => {
    expect(shellUrl('toolbar', 'light')).toBe('app://shell/index.html?theme=light#/toolbar');
    expect(shellUrl('picker?request=abc', 'dark')).toBe('app://shell/index.html?theme=dark#/picker?request=abc');
    const root = path.resolve('/app/out/renderer');
    expect(resolveShellFile(root, shellUrl('library', 'dark'))).toBe(path.join(root, 'index.html'));
    const url = new URL(shellUrl('picker?request=abc', 'light'));
    expect(url.searchParams.get('theme')).toBe('light');
    expect(url.hash).toBe('#/picker?request=abc');
  });
});

describe('shell window zoom', () => {
  it('steps by 10% within 50% to 200%', () => {
    expect(nextShellZoom(1, 'in')).toBe(1.1);
    expect(nextShellZoom(1, 'out')).toBe(0.9);
    expect(nextShellZoom(2, 'in')).toBe(2);
    expect(nextShellZoom(0.5, 'out')).toBe(0.5);
    expect(nextShellZoom(1.7, 'reset')).toBe(1);
  });

  it('reads Ctrl with plus, minus and zero', () => {
    const key = (k: string, extra: Partial<Electron.Input> = {}) =>
      zoomKey({ type: 'keyDown', key: k, code: '', control: true, alt: false, meta: false, ...extra }, 'win32');
    expect(key('+')).toBe('in');
    expect(key('=')).toBe('in');
    expect(key('-')).toBe('out');
    expect(key('0')).toBe('reset');
    expect(key('', { code: 'NumpadAdd' })).toBe('in');
    expect(key('+', { control: false })).toBeNull();
    expect(key('+', { alt: true })).toBeNull();
    expect(key('+', { type: 'keyUp' })).toBeNull();
    expect(key('a')).toBeNull();
  });
});

describe('settings file', () => {
  it('reports a write that failed and keeps the new value for the run', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'jk-settings-'));
    try {
      const good = new JsonFile<{ a: number }>(path.join(dir, 'ok.json'));
      expect(good.write({ a: 1 })).toBe(true);
      expect(JSON.parse(readFileSync(path.join(dir, 'ok.json'), 'utf8'))).toEqual({ a: 1 });

      // The parent "folder" is a file, so nothing can be written below it.
      writeFileSync(path.join(dir, 'blocker'), '');
      const bad = new JsonFile<{ a: number }>(path.join(dir, 'blocker', 'x.json'));
      expect(bad.write({ a: 1 })).toBe(false);
      expect(bad.lastError).toBeTruthy();

      const store = new SettingsStore(path.join(dir, 'blocker', 'settings.json'));
      const failures: unknown[] = [];
      store.on('saveFailed', (e) => failures.push(e));
      const next = store.update({ advanced: { devTools: !store.value.advanced.devTools } });
      expect(failures).toHaveLength(1);
      expect(store.value).toBe(next);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('file hand-over', () => {
  /** A fake page: `reacts` says on which hand-over the change event runs (0 = never). */
  function page(opts: { hydratedAfter?: number; reacts?: number; removesInput?: boolean; result?: 'sent' | 'posted' | 'missing' | 'too-large' }) {
    let probes = 0;
    let handOvers = 0;
    let changed = false;
    let present = true;
    const steps: DeliverySteps = {
      probe: async () => {
        probes++;
        if (!present) return null;
        const state: InputState = { multiple: true, hydrated: probes > (opts.hydratedAfter ?? 0) };
        return state;
      },
      arm: async () => present,
      handOver: async () => {
        handOvers++;
        if (opts.result && opts.result !== 'sent') return opts.result;
        if (handOvers === opts.reacts) {
          changed = true;
          if (opts.removesInput) present = false;
        }
        return 'sent';
      },
      outcome: async () => ({ changed, present }),
      sleep: async () => undefined,
    };
    return { steps, handOvers: () => handOvers, probes: () => probes };
  }

  it('hands the files over once when the page took them', async () => {
    const p = page({ reacts: 1 });
    expect(await runDelivery(p.steps)).toBe('delivered');
    expect(p.handOvers()).toBe(1);
  });

  it('hands files posted to the page over once, however late their change event runs', async () => {
    // With DevTools open the bytes travel to the page by themselves and the event runs when
    // they arrive, for a large file long after the waiting here. No event is ever seen in this
    // page, and still there must be no second hand-over: the tool would get the files twice.
    const p = page({ result: 'posted' });
    expect(await runDelivery(p.steps)).toBe('delivered');
    expect(p.handOvers()).toBe(1);
  });

  it('counts a tool that replaced its input as delivered', async () => {
    const p = page({ reacts: 1, removesInput: true });
    expect(await runDelivery(p.steps)).toBe('delivered');
    expect(p.handOvers()).toBe(1);
  });

  it('retries only while no change event has run', async () => {
    const p = page({ reacts: 3 });
    expect(await runDelivery(p.steps)).toBe('delivered');
    expect(p.handOvers()).toBe(3);
    const never = page({});
    expect(await runDelivery(never.steps)).toBe('failed');
    expect(never.handOvers()).toBe(5);
  });

  it('waits for the page to attach its handlers before the first hand-over', async () => {
    const p = page({ hydratedAfter: 3, reacts: 1 });
    expect(await runDelivery(p.steps)).toBe('delivered');
    expect(p.probes()).toBe(4);
    expect(p.handOvers()).toBe(1);
    // A page that never reports it gets the files after the waiting limit all the same.
    const q = page({ hydratedAfter: 1000, reacts: 1 });
    expect(await runDelivery(q.steps)).toBe('delivered');
    expect(q.handOvers()).toBe(1);
  });

  it('reports files too large for the fallback, and an input that vanished', async () => {
    expect(await runDelivery(page({ result: 'too-large' }).steps)).toBe('too-large');
    expect(await runDelivery(page({ result: 'missing' }).steps)).toBe('failed');
  });
});

describe('filesFromArgv', () => {
  it('keeps file arguments and drops switches', () => {
    expect(filesFromArgv(['app.exe', '--inspect=0', 'C:/a.pdf', '-x', 'b.png'], true)).toEqual(['C:/a.pdf', 'b.png']);
    expect(filesFromArgv(['app.exe'], true)).toEqual([]);
    // From source the app folder is an argument too, and switches may stand before it.
    expect(filesFromArgv(['electron.exe', '.', 'C:/a.pdf'], false)).toEqual(['C:/a.pdf']);
    expect(filesFromArgv(['electron.exe', '--inspect=0', '--remote-debugging-port=0', 'C:/src/app', 'C:/a.pdf'], false)).toEqual(['C:/a.pdf']);
    expect(filesFromArgv(['electron.exe', '--inspect=0', 'C:/src/app'], false)).toEqual([]);
    expect(filesFromArgv(['electron.exe'], false)).toEqual([]);
  });
});
