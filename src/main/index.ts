import { BaseWindow, Menu, app, dialog, globalShortcut, nativeTheme, session } from 'electron';
import { appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import pdfjsFiles from '../generated/pdfjs-files.json';
import { APP_ID, APP_NAME, SITE_PARTITION, SHELL_PARTITION } from '../shared/constants';
import { showInFolderLabel } from '../shared/platform';
import type { CatalogCategory } from '../shared/types';
import { Actions, type AppWindows } from './actions';
import { SiteFetcher } from './cache/fetcher';
import { LibrarySync } from './cache/library';
import { CacheStore } from './cache/store';
import { CatalogService } from './catalog';
import { dropCompiledCode } from './code-cache';
import { showSiteContextMenu } from './context-menu';
import { AppContext } from './context';
import { DownloadManager } from './downloads';
import { FileBatcher, filesFromArgv, openFilesInSite, reportOpenResult } from './files';
import { registerIpc } from './ipc';
import { MainWindow } from './main-window';
import { buildAppMenu } from './menu';
import { CapturePicker, PanelWindow } from './panel-windows';
import { SettingsStore } from './settings';
import { registerShellScheme, serveShell } from './shell-protocol';
import { setupSiteSession } from './site-session';
import { createPackSource } from './github-pack';
import { createUpstream } from './upstream';

const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000;

// Tests point the app at a throw-away profile so they never touch the real one. This also
// works in packaged builds, which the end-to-end checks test; setting it needs control of
// the user's environment already.
if (process.env.JELLYKIT_USER_DATA) app.setPath('userData', path.resolve(process.env.JELLYKIT_USER_DATA));
app.setName(APP_NAME);
// The identity Windows groups the taskbar button and the notifications by. It must match the
// identity the installer gives the Start menu shortcut (build.appId in package.json).
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

// A fault in one handler must not put up a dialog that blocks the app or its shutdown.
// It is written to errors.log in the profile folder instead, and the app carries on.
function logFault(kind: string, error: unknown): void {
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  try {
    appendFileSync(path.join(app.getPath('userData'), 'errors.log'), `${new Date().toISOString()} ${kind}: ${text}\n`);
  } catch {
    /* nothing more can be done */
  }
  console.error(kind, text);
}
process.on('uncaughtException', (error) => logFault('uncaughtException', error));
process.on('unhandledRejection', (reason) => logFault('unhandledRejection', reason));

registerShellScheme();

/**
 * Files handed over before the window can take them: given at start-up, by a second launch or
 * by macOS while the app starts. Once the first page has loaded, openQueued takes them at once.
 */
const queuedFiles: string[] = [];
let openQueued: ((files: string[]) => void) | null = null;
const takeFiles = (files: string[]): void => {
  if (files.length === 0) return;
  if (openQueued) openQueued(files);
  else queuedFiles.push(...files);
};

// macOS hands files over in this event (a double click in Finder, a drop on the Dock icon,
// "Open With"), never on the command line. It can arrive before the app is ready, so it is
// listened for from the start. Handling it tells macOS the file was taken.
const openFileBatch = new FileBatcher(takeFiles);
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  openFileBatch.add(filePath);
});

const firstInstance = app.requestSingleInstanceLock();
if (!firstInstance) {
  app.quit();
} else {
  // A failed start would otherwise leave a process without a window that still holds the
  // single-instance lock, so every later launch would quietly hand over to it.
  start().catch((error: unknown) => {
    logFault('startup', error);
    const reason = error instanceof Error ? error.message : String(error);
    try {
      dialog.showErrorBox(APP_NAME, `${APP_NAME} could not start: ${reason}`);
    } finally {
      app.exit(1);
    }
  });
}

async function start(): Promise<void> {
  /** Brings the main window forward; set as soon as the window exists. */
  let showMain: (() => void) | null = null;
  /**
   * Set when the app is asked to quit (app menu, Dock, logout on a Mac). The main window may
   * hold the quit up to ask about unsaved edits; when it has closed, the quit goes on.
   */
  let quitRequested = false;

  app.on('second-instance', (_event, argv, workingDirectory) => {
    const files = filesFromArgv(argv, app.isPackaged).map((f) => path.resolve(workingDirectory, f));
    // A plain second launch only brings the window forward, which need not wait for the page.
    if (files.length === 0 && showMain) return showMain();
    takeFiles(files);
  });

  // No page in this app may embed a <webview>.
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  await app.whenReady();

  const userData = app.getPath('userData');
  const appRoot = app.getAppPath();
  const settings = new SettingsStore(path.join(userData, 'settings.json'));
  const store = new CacheStore(path.join(userData, 'offline-library'));
  await store.load();
  // Remove bodies no entry refers to any more (left by window updates, cancelled downloads or
  // a crash). It runs alongside the first requests; the store keeps blobs in use safe.
  void store.gc().catch(() => undefined);

  const siteSession = session.fromPartition(SITE_PARTITION);
  const shellSession = session.fromPartition(SHELL_PARTITION);
  if (process.env.JELLYKIT_FORCE_OFFLINE === '1') {
    // Test mode: cut the session off below the request handler as well, so anything that
    // slipped past the handler would fail visibly instead of quietly reaching the network.
    siteSession.enableNetworkEmulation({ offline: true });
  }
  // Compiled code that an earlier run kept for the site's scripts must not meet this build's
  // texts (see code-cache.ts). Done before the first window asks for a script.
  await dropCompiledCode(siteSession)
    .then((done) => {
      if (!done) logFault('code cache', 'the compiled code kept in the profile was not thrown away in time');
    })
    .catch((error: unknown) => logFault('code cache', error));

  // The pieces below refer to each other, so a few of them are bound late.
  let actions: Actions | null = null;
  let ctxRef: AppContext | null = null;

  // A site whose servers flip between builds would otherwise start one update after another.
  // At most one check is started by a build change every 10 minutes; a change inside that
  // window starts nothing by itself (the regular check at start-up, on reconnect and every 6
  // hours catches up).
  const BUILD_SYNC_INTERVAL_MS = 10 * 60 * 1000;
  let lastBuildSyncAt = -Infinity;
  // Files the window stores change the library numbers; they are pushed at most every 2 s.
  let windowStatusTimer: NodeJS.Timeout | null = null;

  const fetcher = new SiteFetcher(store, createUpstream(siteSession), {
    onBuildChange: () => {
      // The site was redeployed. Show it, and bring the saved copy up to date in the
      // background when the user keeps automatic updates on (checkForUpdate waits for the
      // English pack on GitHub to catch up).
      actions?.publishStatus();
      setTimeout(() => {
        if (Date.now() - lastBuildSyncAt < BUILD_SYNC_INTERVAL_MS) return;
        if (!library.progress.running && settings.value.offline.autoSync && ctxRef && ctxRef.isOnline() && !ctxRef.workOffline()) {
          lastBuildSyncAt = Date.now();
          void actions?.checkForUpdate();
        }
      }, 1500);
    },
    onWindowStore: () => {
      if (windowStatusTimer) return;
      windowStatusTimer = setTimeout(() => {
        windowStatusTimer = null;
        actions?.publishStatus();
      }, 2000);
      windowStatusTimer.unref?.();
    },
  });
  const library = new LibrarySync(store, fetcher, {
    pdfjsFiles: pdfjsFiles as string[],
    onProgress: () => actions?.publishStatus(),
  });
  const downloads = new DownloadManager(path.join(userData, 'downloads.json'), settings);
  const catalog = new CatalogService(store, fetcher, () => !!ctxRef && ctxRef.isOnline() && !ctxRef.workOffline());

  const ctx = new AppContext(
    userData,
    path.join(__dirname, '..', 'renderer'),
    path.join(__dirname, '..', 'preload'),
    settings,
    store,
    fetcher,
    library,
    downloads,
    catalog,
    siteSession,
    shellSession,
  );
  ctxRef = ctx;

  const iconPath = path.join(appRoot, 'build', 'icon.png');
  const icon = existsSync(iconPath) ? iconPath : undefined;

  let main: MainWindow | null = null;
  let categories: CatalogCategory[] = [];

  const refreshMenu = (): void => {
    if (!actions) return;
    Menu.setApplicationMenu(buildAppMenu(ctx, windows, actions, categories));
  };

  const createMain = (): MainWindow => {
    const created = new MainWindow(ctx, {
      showContextMenu: (window, contents, params) => showSiteContextMenu(ctx, window, contents, params),
      openPanel: (route) => windows.panel.open(route),
      onClosed: () => {
        if (main === created) main = null;
        windows.panel.close();
        // On a Mac the app stays in the Dock when its window is closed, unless it was closing
        // the window in order to quit.
        if (process.platform !== 'darwin' || quitRequested) app.quit();
      },
      onStay: () => {
        quitRequested = false;
      },
      onSitePath: (pathname) => actions?.noteSitePath(pathname),
      icon,
    });
    // Windows sends no before-quit or will-quit when it shuts down or logs off; the window
    // saves its own position, and the library index and download history are written here.
    created.win.on('session-end', () => {
      actions?.cancelSync();
      downloads.persistForQuit();
      store.flushSync();
    });
    main = created;
    showMain = () => created.show();
    return created;
  };

  const shellTheme = () => main?.shellTheme() ?? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
  const windows: AppWindows = {
    main: () => main,
    ensureMain: () => main ?? createMain(),
    panel: new PanelWindow(ctx, () => main?.win ?? null, shellTheme, icon),
    picker: new CapturePicker(ctx, () => main?.win ?? null, shellTheme, icon),
  };

  actions = new Actions(ctx, windows, createPackSource(siteSession));
  const act = actions;

  serveShell(ctx);
  setupSiteSession(ctx, {
    parentWindow: () => main?.win ?? null,
    pickCaptureSource: (sources, audioRequested) => windows.picker.pick(sources, audioRequested),
    stopPage: (contents, reason) => {
      if (main && contents === main.contents) main.stopPage(reason);
    },
    notReworded: (key) => logFault('wording', `${key} could not be reworded and is shown as the site wrote it`),
  });
  registerIpc(ctx, windows, act);

  // ---- events that keep the interface current -------------------------------------------

  downloads.on('changed', (records) => ctx.broadcast('downloads:changed', records));
  downloads.on('finished', (record) => {
    if (record.state !== 'completed') {
      // 'finished' is not sent for a cancelled download, so this one failed (for example a
      // full disk or a folder that cannot be written to). Say so instead of letting it vanish.
      main?.toast({
        id: `dl-${record.id}`,
        kind: 'error',
        text: `Could not save ${record.filename}`,
        action: { label: 'Downloads', command: 'panel:downloads' },
      });
      return;
    }
    main?.toast({
      id: `dl-${record.id}`,
      kind: 'download',
      text: `Saved ${record.filename}`,
      action: { label: showInFolderLabel(process.platform), command: 'download:show', arg: record.id },
    });
  });

  /**
   * Registers the shortcut from the settings. register() returns false when another program
   * holds the key combination. A shortcut the user just set is then removed again and the
   * user is told at once; at start-up the setting is kept and a toast explains it.
   */
  const applyGlobalShortcut = (fromUser: boolean): void => {
    globalShortcut.unregisterAll();
    const accelerator = settings.value.shortcuts.globalToggle;
    if (!accelerator) return;
    let registered = false;
    let refused = false;
    try {
      registered = globalShortcut.register(accelerator, () => {
        const w = windows.ensureMain();
        if (w.win.isVisible() && w.win.isFocused()) w.win.minimize();
        else w.show();
      });
    } catch {
      // The system does not accept this combination at all.
      refused = true;
    }
    if (registered) return;
    const text = refused
      ? `${accelerator} cannot be used as a shortcut, so it was not set.`
      : `${accelerator} is already used by another program, so it was not set.`;
    if (fromUser) {
      settings.update({ shortcuts: { globalToggle: null } });
      const options = { type: 'warning' as const, title: APP_NAME, message: text, buttons: ['OK'], noLink: true };
      const parent = BaseWindow.getFocusedWindow();
      void (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options));
    } else {
      main?.toast({
        id: 'shortcut',
        kind: 'error',
        text: refused
          ? `The shortcut ${accelerator} cannot be used, so it does nothing.`
          : `The shortcut ${accelerator} is used by another program, so it does nothing right now.`,
      });
    }
  };

  // The new value stays in effect for this run; the user learns that it will not last. Said
  // once per run: the app saves settings on its own too (the last page, the zoom), and a
  // profile that cannot be written to would otherwise bring the message up again and again.
  let saveFailureReported = false;
  settings.on('saveFailed', (error) => {
    if (saveFailureReported) return;
    saveFailureReported = true;
    logFault('settings', error);
    main?.toast({ id: 'settings-save', kind: 'error', text: 'Settings could not be saved. Changes last until the app is closed.' });
  });

  settings.on('change', (next, previous) => {
    ctx.broadcast('settings:changed', next);
    if (next.appearance.shellTheme !== previous.appearance.shellTheme) main?.applyTheme();
    if (next.shortcuts.globalToggle !== previous.shortcuts.globalToggle) applyGlobalShortcut(true);
    if (next.offline.workOffline !== previous.offline.workOffline) {
      if (next.offline.workOffline) act.cancelSync();
      else void act.checkForUpdate();
    }
    if (
      next.offline.workOffline !== previous.offline.workOffline ||
      next.offline.autoSync !== previous.offline.autoSync ||
      next.advanced.devTools !== previous.advanced.devTools
    ) {
      refreshMenu();
      act.publishStatus(true);
    }
  });

  nativeTheme.on('updated', () => main?.applyTheme());

  // The network state has no event in the main process; a slow poll is enough for a status dot.
  let lastOnline = ctx.isOnline();
  let lastRunning = false;
  let lastComplete = store.meta.complete;
  const statusPoll = setInterval(() => {
    const online = ctx.isOnline();
    const running = library.progress.running;
    const complete = store.meta.complete;
    if (online !== lastOnline) {
      act.publishStatus(true);
      if (online) void act.checkForUpdate();
    }
    if (running !== lastRunning || complete !== lastComplete) refreshMenu();
    lastOnline = online;
    lastRunning = running;
    lastComplete = complete;
  }, 3000);

  const updateTimer = setInterval(() => void act.checkForUpdate(), UPDATE_CHECK_MS);

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || quitRequested) app.quit();
  });
  app.on('before-quit', (event) => {
    quitRequested = true;
    // On a Mac, Quit in the app menu, the Dock and logging out all quit through here. Left to
    // itself, Electron would close every window at once: the Library window would be gone, and
    // the main window, which asks a tool with unsaved edits first, would call the quit off. So
    // the main window is closed on its own first; once it has closed, onClosed quits again and
    // the other windows follow. Windows and Linux quit by closing the main window (File > Exit
    // or Quit), so a quit there finds the main window gone and is left alone.
    if (process.platform !== 'darwin') return;
    const w = main;
    if (w && !w.win.isDestroyed()) {
      event.preventDefault();
      w.win.close();
    }
  });
  app.on('activate', () => windows.ensureMain().show());
  app.on('will-quit', () => {
    clearInterval(statusPoll);
    clearInterval(updateTimer);
    globalShortcut.unregisterAll();
    // Stop the library run (or GitHub pack download) first, so no further entries arrive while the index is written.
    act.cancelSync();
    downloads.persistForQuit();
    store.flushSync();
  });

  // ---- first window ---------------------------------------------------------------------

  refreshMenu();
  const first = createMain();
  // After the window exists, so a start-up failure can be shown in its toolbar.
  applyGlobalShortcut(false);

  /**
   * Runs `then` once the window's first page has loaded, or has failed to load: files wait for
   * the page, which holds the input they go to, but a failed load must not leave them waiting
   * forever.
   */
  const afterFirstLoad = (win: MainWindow, then: () => void): void => {
    const done = (): void => {
      win.contents.off('did-finish-load', done);
      win.contents.off('did-fail-load', failed);
      then();
    };
    const failed = (_event: Electron.Event, code: number, _description: string, _url: string, isMainFrame: boolean): void => {
      // -3 is a load that was replaced by another one, which reports for itself.
      if (isMainFrame && code !== -3) done();
    };
    win.contents.on('did-finish-load', done);
    win.contents.on('did-fail-load', failed);
  };

  const openWhenReady = (files: string[]): void => {
    const existing = windows.main();
    const win = windows.ensureMain();
    if (files.length === 0) {
      win.show();
      return;
    }
    // openFilesInSite runs one opening at a time, so this may wait for an earlier one.
    const open = (): void => {
      openFilesInSite(win, files, 'universal')
        .then((result) => reportOpenResult(win, result))
        .catch((error: unknown) => logFault('openFiles', error));
    };
    // On a Mac the app runs on without a window, so the window may have been made just now.
    if (existing) open();
    else afterFirstLoad(win, open);
  };

  const startupFiles = [...filesFromArgv(process.argv, app.isPackaged).map((f) => path.resolve(f)), ...queuedFiles];
  queuedFiles.length = 0;
  // Files wait for the first page, which holds the input they go to. A first load that fails
  // must not leave them, and every later launch, waiting forever.
  afterFirstLoad(first, () => {
    if (openQueued) return;
    openQueued = openWhenReady;
    const pending = [...startupFiles, ...queuedFiles.splice(0)];
    if (pending.length) openWhenReady(pending);
  });

  void catalog
    .get()
    .then((c) => {
      categories = c.categories;
      refreshMenu();
    })
    .catch(() => undefined);

  // Let the first page load before the library check starts competing for the connection.
  setTimeout(() => void act.checkForUpdate(), 5000);
}
