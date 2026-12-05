import { BrowserWindow, Menu, app, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { APP_NAME, SHELL_ORIGIN, SITE_NAME, SITE_ORIGIN, SUPPORT_CONTACT } from '../shared/constants';
import type { InvokeChannel, InvokeMap } from '../shared/ipc';
import { isSitePath } from '../shared/settings-schema';
import type { NavState, PanelRoute } from '../shared/types';
import type { Actions, AppWindows } from './actions';
import type { AppContext } from './context';

const PANEL_ROUTES: readonly PanelRoute[] = ['library', 'downloads', 'settings', 'privacy', 'contact', 'about'];

type Handler<C extends InvokeChannel> = (
  event: IpcMainInvokeEvent,
  ...args: InvokeMap[C]['args']
) => InvokeMap[C]['result'] | Promise<InvokeMap[C]['result']>;

const str = (v: unknown, max = 4096): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error('Invalid argument');
  return v;
};

const emptyNav = (): NavState => ({
  url: '',
  path: null,
  title: '',
  canGoBack: false,
  canGoForward: false,
  loading: false,
  zoom: 1,
  fullScreen: false,
  maximized: false,
  focused: false,
  theme: 'dark',
  find: { active: false, matches: 0, current: 0 },
});

/**
 * Answers the shell interface. Every call is checked: the sender must be one of the shell's
 * own views and its frame must have been served from app://shell. The site never reaches
 * these handlers; its preload has no access to them.
 */
export function registerIpc(ctx: AppContext, windows: AppWindows, actions: Actions): void {
  const handle = <C extends InvokeChannel>(channel: C, fn: Handler<C>): void => {
    ipcMain.handle(channel, (event, ...args) => {
      const frame = event.senderFrame;
      const trusted =
        ctx.isShellContents(event.sender) &&
        frame !== null &&
        frame === event.sender.mainFrame &&
        frame.url.startsWith(SHELL_ORIGIN + '/');
      if (!trusted) throw new Error('Not allowed');
      return fn(event, ...(args as InvokeMap[C]['args']));
    });
  };

  /** The panel window that sent the call, when it was not the main window's toolbar. */
  const panelOf = (event: IpcMainInvokeEvent): BrowserWindow | null => BrowserWindow.fromWebContents(event.sender);

  handle('nav:state', () => windows.main()?.navState() ?? emptyNav());
  handle('nav:back', () => windows.main()?.back());
  handle('nav:forward', () => windows.main()?.forward());
  handle('nav:reload', () => windows.main()?.reload());
  handle('nav:home', () => windows.main()?.goHome());
  handle('nav:go', (_e, sitePath) => {
    const p = str(sitePath, 512);
    if (!isSitePath(p)) return;
    const main = windows.ensureMain();
    main.goTo(p);
    main.show();
  });

  handle('menu:popup', (_e, pos) => {
    const main = windows.main();
    const menu = Menu.getApplicationMenu();
    if (!main || !menu) return;
    const x = Math.max(0, Math.round(Number(pos?.x) || 0));
    const y = Math.max(0, Math.round(Number(pos?.y) || 0));
    menu.popup({ window: main.win, x, y });
  });

  handle('window:minimize', (event) => {
    const w = panelOf(event) ?? windows.main()?.win;
    w?.minimize();
  });
  handle('window:toggleMaximize', (event) => {
    const w = panelOf(event) ?? windows.main()?.win;
    if (!w) return;
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
  });
  handle('window:close', (event) => {
    const w = panelOf(event) ?? windows.main()?.win;
    w?.close();
  });

  handle('find:query', (_e, text, opts) => {
    windows.main()?.findQuery(str(text, 1000), { forward: opts?.forward !== false, findNext: opts?.findNext === true });
  });
  handle('find:stop', () => windows.main()?.stopFind());

  handle('library:status', () => ctx.libraryStatus());
  handle('library:sync', (_e, opts) => actions.startSync(opts?.force === true));
  handle('library:cancel', () => actions.cancelSync());
  handle('library:clear', () => actions.clearLibrary());
  handle('library:addLanguage', (_e, language) => actions.addLanguage(str(language, 10)));
  handle('library:removeLanguage', (_e, language) => actions.removeLanguage(str(language, 10)));
  handle('library:tools', () => ctx.catalog.toolRows());
  handle('catalog:get', () => ctx.catalog.get());

  handle('downloads:list', () => ctx.downloads.list());
  handle('downloads:open', (_e, id) => ctx.downloads.open(str(id, 100)));
  handle('downloads:show', (_e, id) => ctx.downloads.show(str(id, 100)));
  handle('downloads:remove', (_e, id) => ctx.downloads.remove(str(id, 100)));
  handle('downloads:clear', () => ctx.downloads.clear());
  handle('downloads:openFolder', () => ctx.downloads.openFolder());

  handle('settings:get', () => ctx.settings.value);
  handle('settings:set', (_e, patch) => {
    if (typeof patch !== 'object' || patch === null) throw new Error('Invalid argument');
    return ctx.settings.update(patch);
  });
  handle('settings:chooseDownloadDir', async (event) => {
    const parent = panelOf(event) ?? windows.main()?.win;
    const options = {
      title: 'Choose where files are saved',
      defaultPath: ctx.downloads.directory(),
      properties: ['openDirectory' as const, 'createDirectory' as const],
    };
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    const dir = result.canceled ? null : (result.filePaths[0] ?? null);
    if (dir) ctx.settings.update({ downloads: { directory: dir } });
    return dir;
  });

  handle('app:info', () => ({
    name: APP_NAME,
    version: app.getVersion(),
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
    userData: ctx.userData,
    site: { origin: SITE_ORIGIN, name: SITE_NAME },
    contact: SUPPORT_CONTACT.label && /^(mailto:|https:\/\/)/.test(SUPPORT_CONTACT.href) ? { ...SUPPORT_CONTACT } : null,
  }));
  handle('app:openExternal', (_e, url) => ctx.openExternal(str(url, 2048)));
  handle('app:openPanel', (_e, route) => {
    if (PANEL_ROUTES.includes(route)) actions.openPanel(route);
  });
  handle('app:openFiles', () => actions.openFiles());
  handle('app:showDataFolder', () => {
    void shell.openPath(ctx.userData);
  });
  handle('site:clearData', () => actions.clearSiteData());

  handle('picker:request', (_e, id) => windows.picker.request(str(id, 100)));
  handle('picker:choose', (_e, id, sourceId, withAudio) => {
    windows.picker.choose(str(id, 100), sourceId === null ? null : str(sourceId, 200), withAudio === true);
  });
}
