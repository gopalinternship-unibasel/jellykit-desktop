import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MenuItemConstructorOptions } from 'electron';

// The menu is built from its template; the stand-in returns the template itself, so the test
// can read what each system gets without Electron.
vi.mock('electron', () => ({
  app: { name: 'Jellykit Desktop' },
  shell: {},
  dialog: {},
  net: {},
  BaseWindow: { getFocusedWindow: () => null },
  BrowserWindow: { getFocusedWindow: () => null },
  Menu: { buildFromTemplate: (template: unknown) => template },
}));

import { FileBatcher, fileArgToPath, filesFromArgv } from '../../src/main/files';
import { buildAppMenu } from '../../src/main/menu';
import { zoomKey } from '../../src/main/panel-windows';

describe('file arguments from Linux launchers', () => {
  it('turns file:// URLs into paths', () => {
    expect(fileArgToPath('file:///home/ana/My%20File.pdf', 'linux')).toBe('/home/ana/My File.pdf');
    expect(fileArgToPath('FILE:///tmp/a.png', 'linux')).toBe('/tmp/a.png');
    expect(fileArgToPath('file:///home/ana/%C3%BCber.txt', 'linux')).toBe('/home/ana/über.txt');
    expect(fileArgToPath('file:///C:/Users/ana/a%20b.pdf', 'win32')).toBe('C:\\Users\\ana\\a b.pdf');
  });

  it('drops file URLs that name no local path and leaves plain paths alone', () => {
    expect(fileArgToPath('file://server/share/a.pdf', 'linux')).toBeNull();
    expect(fileArgToPath('/home/ana/a.pdf', 'linux')).toBe('/home/ana/a.pdf');
    expect(fileArgToPath('C:/a.pdf', 'win32')).toBe('C:/a.pdf');
    expect(fileArgToPath('relative/file.txt', 'linux')).toBe('relative/file.txt');
  });

  it('reads file URLs among the command-line arguments', () => {
    const argv = ['/opt/Jellykit Desktop/jellykit-desktop', '--no-sandbox', 'file:///home/ana/a%20b.pdf', 'file:///home/ana/c.png'];
    expect(filesFromArgv(argv, true, 'linux')).toEqual(['/home/ana/a b.pdf', '/home/ana/c.png']);
    // From source the app folder comes first and is left out, as before.
    expect(filesFromArgv(['electron', '.', 'file:///tmp/x.txt'], false, 'linux')).toEqual(['/tmp/x.txt']);
    expect(filesFromArgv(['app', 'file://server/a.pdf', '/tmp/b.pdf'], true, 'linux')).toEqual(['/tmp/b.pdf']);
  });

  it('leaves Windows paths exactly as before', () => {
    expect(filesFromArgv(['app.exe', '--inspect=0', 'C:/a.pdf', '-x', 'b.png'], true, 'win32')).toEqual(['C:/a.pdf', 'b.png']);
    expect(filesFromArgv(['app.exe', 'C:\\Users\\ana\\a b.pdf'], true, 'win32')).toEqual(['C:\\Users\\ana\\a b.pdf']);
  });
});

describe('files that macOS hands over one at a time', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('are handed on together once they stop arriving', () => {
    vi.useFakeTimers();
    const batches: string[][] = [];
    const batcher = new FileBatcher((files) => batches.push(files), 200);
    batcher.add('/a.pdf');
    vi.advanceTimersByTime(150);
    batcher.add('/b.pdf');
    vi.advanceTimersByTime(150);
    expect(batches).toEqual([]);
    vi.advanceTimersByTime(60);
    expect(batches).toEqual([['/a.pdf', '/b.pdf']]);
    batcher.add('/c.pdf');
    vi.advanceTimersByTime(200);
    expect(batches).toEqual([['/a.pdf', '/b.pdf'], ['/c.pdf']]);
  });
});

describe('zoom keys of the shell windows', () => {
  const key = (k: string, platform: string, extra: Partial<Electron.Input> = {}) =>
    zoomKey({ type: 'keyDown', key: k, code: '', control: false, alt: false, meta: false, ...extra }, platform);

  it('uses Command on a Mac', () => {
    expect(key('=', 'darwin', { meta: true })).toBe('in');
    expect(key('+', 'darwin', { meta: true })).toBe('in');
    expect(key('-', 'darwin', { meta: true })).toBe('out');
    expect(key('0', 'darwin', { meta: true })).toBe('reset');
    expect(key('=', 'darwin', { control: true })).toBeNull();
    expect(key('=', 'darwin', { meta: true, control: true })).toBeNull();
    expect(key('=', 'darwin', { meta: true, alt: true })).toBeNull();
  });

  it('uses Ctrl on Windows and Linux', () => {
    for (const platform of ['win32', 'linux']) {
      expect(key('=', platform, { control: true })).toBe('in');
      expect(key('=', platform, { meta: true })).toBeNull();
      expect(key('=', platform, { control: true, meta: true })).toBeNull();
    }
  });
});

describe('application menu', () => {
  const realPlatform = process.platform;
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: realPlatform });
  });

  const build = (platform: string, devTools = true): MenuItemConstructorOptions[] => {
    Object.defineProperty(process, 'platform', { value: platform });
    const ctx = {
      settings: { value: { advanced: { devTools }, offline: { workOffline: false, autoSync: true } } },
      libraryStatus: () => ({ progress: { running: false }, complete: true }),
    };
    const windows = { main: () => null, ensureMain: () => null, panel: {}, picker: {} };
    const actions = { openPanel: vi.fn() };
    // The stand-in Menu.buildFromTemplate hands the template back.
    return buildAppMenu(ctx as never, windows as never, actions as never, []) as unknown as MenuItemConstructorOptions[];
  };

  /** Each menu as "label" or "label [accelerator]" lines; roles as "(role)", separators as "-". */
  const outline = (template: MenuItemConstructorOptions[]) =>
    Object.fromEntries(
      template.map((menu) => [
        menu.label ?? `(${menu.role})`,
        ((menu.submenu as MenuItemConstructorOptions[] | undefined) ?? []).map((item) => {
          if (item.type === 'separator') return '-';
          if (item.role) return `(${item.role})`;
          const hidden = item.visible === false ? ' hidden' : '';
          return item.accelerator ? `${item.label} [${item.accelerator}]${hidden}` : `${item.label}${hidden}`;
        }),
      ]),
    );

  it('keeps the Windows menu as it was', () => {
    const menu = outline(build('win32'));
    // Electron reads Ctrl and CmdOrCtrl alike on Windows, so these are the accelerators of before.
    expect(Object.keys(menu)).toEqual(['&File', '&Edit', '&View', '&Go', '&Library', '&Help']);
    expect(menu['&File']).toEqual(['Open File… [Ctrl+O]', '-', 'Downloads [Ctrl+J]', 'Open Downloads Folder', '-', 'Exit']);
    expect(menu['&Edit']).toEqual(['(undo)', '(redo)', '-', '(cut)', '(copy)', '(paste)', '(delete)', '(selectAll)', '-', 'Find in Page… [Ctrl+F]']);
    expect(menu['&View']).toEqual([
      'Reload [Ctrl+R]',
      'Reload [F5] hidden',
      'Reload and Refresh Files [Ctrl+Shift+R]',
      '-',
      'Zoom In [Ctrl+Plus]',
      'Zoom In [Ctrl+=] hidden',
      'Zoom Out [Ctrl+-]',
      'Actual Size [Ctrl+0]',
      '-',
      'Full Screen [F11]',
      'Switch Light / Dark Theme',
      '-',
      'Developer Tools [F12]',
    ]);
    expect(menu['&Go']!.slice(0, 7)).toEqual(['Back [Alt+Left]', 'Forward [Alt+Right]', 'Home [Alt+Home]', '-', 'Search Tools… [Ctrl+K]', 'Recent', 'Favorites']);
    expect(menu['&Library']).toEqual(['Offline Library… [Ctrl+Shift+L]', 'Check for Updates Now', 'Work Offline', '-', 'Settings… [Ctrl+,]']);
    expect(menu['&Help']).toEqual(['About Jellykit Desktop', '-', 'Privacy', 'Contact', 'Open the Tools in Browser', '-', 'Open Current Page in Browser']);
  });

  it('leaves the site its own shortcuts on Windows and Linux', () => {
    for (const platform of ['win32', 'linux']) {
      const items = build(platform).flatMap((m) => (m.submenu as MenuItemConstructorOptions[]) ?? []);
      expect(items.find((i) => i.label === 'Open File…')?.registerAccelerator).toBe(false);
      expect(items.find((i) => i.label === 'Search Tools…')?.registerAccelerator).toBe(false);
    }
  });

  it('says Quit on Linux and is otherwise the Windows menu', () => {
    const linux = outline(build('linux'));
    const windows = outline(build('win32'));
    expect(linux['&File']!.at(-1)).toBe('Quit');
    expect({ ...linux, '&File': [] }).toEqual({ ...windows, '&File': [] });
  });

  it('builds the menu bar a Mac expects', () => {
    const template = build('darwin');
    const menu = outline(template);
    expect(Object.keys(menu)).toEqual(['Jellykit Desktop', 'File', 'Edit', 'View', 'Go', 'Library', '(windowMenu)', 'Help']);
    expect(menu['Jellykit Desktop']).toEqual([
      'About Jellykit Desktop',
      '-',
      'Settings… [Cmd+,]',
      '-',
      '(services)',
      '-',
      '(hide)',
      '(hideOthers)',
      '(unhide)',
      '-',
      '(quit)',
    ]);
    expect(menu.File).toEqual(['Open File… [Cmd+O]', '-', 'Downloads [Cmd+Shift+J]', 'Open Downloads Folder', '-', 'Close Window [Cmd+W]']);
    expect(menu.View).toEqual([
      'Reload [Cmd+R]',
      'Reload and Refresh Files [Cmd+Shift+R]',
      '-',
      'Zoom In [Cmd+Plus]',
      'Zoom In [Cmd+=] hidden',
      'Zoom Out [Cmd+-]',
      'Actual Size [Cmd+0]',
      '-',
      'Full Screen [Ctrl+Cmd+F]',
      'Switch Light / Dark Theme',
      '-',
      'Developer Tools [Alt+Cmd+I]',
    ]);
    expect(menu.Go!.slice(0, 5)).toEqual(['Back [Cmd+[]', 'Forward [Cmd+]]', 'Home [Cmd+Shift+H]', '-', 'Search Tools… [Cmd+K]']);
    expect(menu.Library).toEqual(['Offline Library… [Cmd+Shift+L]', 'Check for Updates Now', 'Work Offline']);
    expect(menu.Help).toEqual(['Privacy', 'Contact', 'Open the Tools in Browser', '-', 'Open Current Page in Browser']);
    expect(template.find((m) => m.label === 'Help')?.role).toBe('help');
  });

  it('opens the app\'s own About page from the Mac app menu', () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const actions = { openPanel: vi.fn() };
    const ctx = {
      settings: { value: { advanced: { devTools: false }, offline: { workOffline: false, autoSync: true } } },
      libraryStatus: () => ({ progress: { running: false }, complete: false }),
    };
    const template = buildAppMenu(ctx as never, { main: () => null } as never, actions as never, []) as unknown as MenuItemConstructorOptions[];
    const about = (template[0]!.submenu as MenuItemConstructorOptions[])[0]!;
    about.click!({} as never, undefined, {} as never);
    expect(actions.openPanel).toHaveBeenCalledWith('about');
  });
});
