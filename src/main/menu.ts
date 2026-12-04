import { BaseWindow, BrowserWindow, Menu, app, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { APP_NAME, CATEGORY_SLUGS, SITE_HOME, SITE_ORIGIN } from '../shared/constants';
import { shortcut } from '../shared/platform';
import type { CatalogCategory } from '../shared/types';
import type { Actions, AppWindows } from './actions';
import type { AppContext } from './context';
import { zoomShellContents } from './panel-windows';

/**
 * Builds the application menu. On Windows and Linux the menu bar is hidden behind the toolbar's
 * menu button; the accelerators work either way. On a Mac it is the menu bar at the top of the
 * screen, with the app menu first, as macOS expects.
 *
 * The open-file and search shortcuts belong to the site itself. On Windows and Linux they are
 * shown here for reference but not registered, so the key press reaches the page. macOS cannot
 * leave a menu shortcut unregistered, so there the two items ignore a selection made with the
 * shortcut itself, and the page alone answers the key, as on the other systems. Electron marks
 * every selection that is not a mouse click as coming from an accelerator, also one made with
 * the keyboard in the open menu or from the search field of the Help menu; of those, only the
 * shortcut (Command+O, Command+K) holds the Command key, so that is what the items look at.
 * Not yet tried on a Mac. The paste shortcut is registered by the Paste role,
 * which pastes into the focused page just as the key press itself would.
 */
export function buildAppMenu(ctx: AppContext, windows: AppWindows, actions: Actions, categories: CatalogCategory[]): Menu {
  const platform = process.platform;
  const mac = platform === 'darwin';
  const key = (name: Parameters<typeof shortcut>[0]) => shortcut(name, platform);
  // The "&" marks the letter for Alt on Windows and Linux; macOS has no such letters.
  const top = (label: string) => (mac ? label.replace('&', '') : label);
  const main = () => windows.ensureMain();
  const cats = categories.length ? categories.map((c) => [c.slug, c.name] as const) : CATEGORY_SLUGS;
  const settings = ctx.settings.value;
  const status = ctx.libraryStatus();

  /**
   * The shell window in front (Library, Settings…, the screen picker), when there is one. A Mac
   * has one menu bar for all windows, so its View items must act on the window the user is
   * looking at. On Windows and Linux those windows have no menu, and this is always null.
   */
  const frontShellPage = (): WebContents | null => {
    if (!mac) return null;
    const focused = BrowserWindow.getFocusedWindow();
    return focused && !focused.webContents.isDestroyed() ? focused.webContents : null;
  };
  const reload = (ignoreCache: boolean) => {
    const page = frontShellPage();
    if (!page) return main().reload(ignoreCache);
    if (ignoreCache) page.reloadIgnoringCache();
    else page.reload();
  };
  const zoom = (change: 'in' | 'out' | 'reset') => {
    const page = frontShellPage();
    if (page) return zoomShellContents(page, change);
    if (change === 'reset') main().setZoom(1);
    else main().zoomBy(change === 'in' ? 0.1 : -0.1);
  };
  // The shell windows have no find bar; the search of the main window would surprise there.
  const find = () => {
    if (!frontShellPage()) main().openFind();
  };

  /**
   * Closes the window in front. The main window goes through its usual close, which lets a
   * tool with unsaved edits ask first; any other window simply closes.
   */
  const closeFrontWindow = () => {
    const focused = BaseWindow.getFocusedWindow();
    if (!focused || focused.isDestroyed()) return;
    focused.close();
  };

  /**
   * Windows says Exit and Linux says Quit. Not the quit role: that closes every window at
   * once, and the Library window would be gone even when the user chooses Stay in the
   * unsaved-changes prompt. Closing the main window asks the page first and quits the app
   * afterwards. On a Mac, Quit is in the app menu.
   */
  const exitItems: MenuItemConstructorOptions[] = mac
    ? []
    : [
        { type: 'separator' },
        {
          label: platform === 'win32' ? 'Exit' : 'Quit',
          click: () => {
            const w = windows.main();
            if (w && !w.win.isDestroyed()) w.win.close();
            else app.quit();
          },
        },
      ];

  const settingsItem: MenuItemConstructorOptions = { label: 'Settings…', accelerator: key('settings'), click: () => actions.openPanel('settings') };

  const template: MenuItemConstructorOptions[] = [
    {
      label: top('&File'),
      submenu: [
        {
          label: 'Open File…',
          accelerator: key('openFile'),
          registerAccelerator: false,
          // A Mac runs the menu for the key too (registerAccelerator works on Windows and Linux
          // only), and the site already acts on it, so there the shortcut itself is ignored.
          // A click, the keyboard in the open menu and the Help menu's search still count.
          click: (_item, _win, event) => {
            if (mac && event.triggeredByAccelerator && event.metaKey) return;
            void actions.openFiles();
          },
        },
        { type: 'separator' },
        { label: 'Downloads', accelerator: key('downloads'), click: () => actions.openPanel('downloads') },
        { label: 'Open Downloads Folder', click: () => void ctx.downloads.openFolder() },
        ...(mac
          ? ([
              { type: 'separator' },
              { label: 'Close Window', accelerator: key('closeWindow'), click: closeFrontWindow },
            ] as MenuItemConstructorOptions[])
          : []),
        ...exitItems,
      ],
    },
    {
      label: top('&Edit'),
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'delete' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find in Page…', accelerator: key('find'), click: find },
      ],
    },
    {
      label: top('&View'),
      submenu: [
        { label: 'Reload', accelerator: key('reload'), click: () => reload(false) },
        // A second key for the same command, as in browsers. Macs have no such habit for F5.
        ...(mac ? [] : ([{ label: 'Reload', accelerator: 'F5', visible: false, click: () => reload(false) }] as MenuItemConstructorOptions[])),
        { label: 'Reload and Refresh Files', accelerator: key('reloadHard'), click: () => reload(true) },
        { type: 'separator' },
        { label: 'Zoom In', accelerator: key('zoomIn'), click: () => zoom('in') },
        // Plus needs Shift on many keyboards, so the key it shares a cap with zooms in too.
        { label: 'Zoom In', accelerator: mac ? 'Cmd+=' : 'Ctrl+=', visible: false, click: () => zoom('in') },
        { label: 'Zoom Out', accelerator: key('zoomOut'), click: () => zoom('out') },
        { label: 'Actual Size', accelerator: key('zoomReset'), click: () => zoom('reset') },
        { type: 'separator' },
        { label: 'Full Screen', accelerator: key('fullScreen'), click: () => main().win.setFullScreen(!main().win.isFullScreen()) },
        { label: 'Switch Light / Dark Theme', click: () => actions.toggleSiteTheme() },
        ...(settings.advanced.devTools
          ? ([
              { type: 'separator' },
              { label: 'Developer Tools', accelerator: key('devTools'), click: () => main().contents.openDevTools({ mode: 'detach' }) },
            ] as MenuItemConstructorOptions[])
          : []),
      ],
    },
    {
      label: top('&Go'),
      submenu: [
        { label: 'Back', accelerator: key('back'), click: () => main().back() },
        { label: 'Forward', accelerator: key('forward'), click: () => main().forward() },
        { label: 'Home', accelerator: key('home'), click: () => main().goHome() },
        { type: 'separator' },
        {
          label: 'Search Tools…',
          accelerator: key('searchTools'),
          registerAccelerator: false,
          // As Open File… above: on a Mac the shortcut itself is left to the site.
          click: (_item, _win, event) => {
            if (mac && event.triggeredByAccelerator && event.metaKey) return;
            main().sendShortcut('K');
          },
        },
        { label: 'Recent', click: () => main().goTo('/recent/') },
        { label: 'Favorites', click: () => main().goTo('/favorites/') },
        { type: 'separator' },
        ...cats.map(([slug, name]): MenuItemConstructorOptions => ({ label: name, click: () => main().goTo(`/${slug}/`) })),
        { type: 'separator' },
        { label: 'Tool Settings', click: () => main().goTo('/settings/') },
      ],
    },
    {
      label: top('&Library'),
      submenu: [
        { label: 'Offline Library…', accelerator: key('library'), click: () => actions.openPanel('library') },
        status.progress.running
          ? { label: 'Stop Download', click: () => actions.cancelSync() }
          : {
              label: status.complete ? 'Check for Updates Now' : 'Download Everything for Offline Use',
              enabled: !settings.offline.workOffline,
              click: () => actions.startSync(false),
            },
        {
          label: 'Work Offline',
          type: 'checkbox',
          checked: settings.offline.workOffline,
          click: (item) => actions.setWorkOffline(item.checked),
        },
        // On a Mac, Settings… is in the app menu.
        ...(mac ? [] : ([{ type: 'separator' }, settingsItem] as MenuItemConstructorOptions[])),
      ],
    },
    // The Window menu macOS expects: Minimize, Zoom and the list of open windows.
    ...(mac ? ([{ role: 'windowMenu' }] as MenuItemConstructorOptions[]) : []),
    {
      label: top('&Help'),
      // The help role gives the menu the search field that macOS puts into its Help menu.
      ...(mac ? { role: 'help' as const } : {}),
      submenu: [
        // On a Mac, About is in the app menu.
        ...(mac
          ? []
          : ([{ label: `About ${APP_NAME}`, click: () => actions.openPanel('about') }, { type: 'separator' }] as MenuItemConstructorOptions[])),
        { label: 'Privacy', click: () => actions.openPanel('privacy') },
        { label: 'Contact', click: () => actions.openPanel('contact') },
        { label: 'Open the Tools in Browser', click: () => ctx.openExternal(SITE_HOME) },
        { type: 'separator' },
        { label: 'Open Current Page in Browser', click: () => {
            const p = windows.main()?.currentPath();
            ctx.openExternal(p ? SITE_ORIGIN + p : SITE_HOME);
          } },
      ],
    },
  ];
  if (mac) {
    // The app menu. About opens the app's own About page instead of the stock panel: it says
    // where the tools come from and that the app is unofficial, and lists the version, the
    // Electron and Chromium versions, the system and the data folder. The quit role quits
    // through before-quit, which asks the main window to close first (see index.ts).
    template.unshift({
      label: app.name,
      submenu: [
        { label: `About ${APP_NAME}`, click: () => actions.openPanel('about') },
        { type: 'separator' },
        settingsItem,
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }
  return Menu.buildFromTemplate(template);
}
