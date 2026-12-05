import { BaseWindow, Menu, WebContentsView, app, dialog, nativeTheme, screen, type Rectangle, type WebContents } from 'electron';
import path from 'node:path';
import {
  APP_NAME,
  SHELL_ORIGIN,
  SHELL_PARTITION,
  SITE_HOME,
  SITE_ORIGIN,
  SITE_PARTITION,
  TOOLBAR_HEIGHT,
} from '../shared/constants';
import { desktopTitle } from '../shared/desktop-wording';
import { SITE_CHANNELS } from '../shared/ipc';
import { isSitePath } from '../shared/settings-schema';
import { homeForSitePath, isHiddenSitePath, isRemovedSitePath, panelForSitePath } from '../shared/site-pages';
import { SHELL_COLORS, SITE_BACKGROUND, type ThemeName } from '../shared/theme';
import type { FindState, NavState, PanelRoute, Toast } from '../shared/types';
import { LinkLimiter, type AppContext } from './context';
import { JsonFile } from './settings';
import { shellUrl } from './shell-path';

interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

const DEFAULT_STATE: WindowState = { width: 1360, height: 860, maximized: false };

/** Shortest time between two repaints of the window for a theme change the page reports. */
const THEME_INTERVAL_MS = 250;

/** Where the menu opens when it is called up with F10 and the toolbar's button cannot be found. */
const MENU_FALLBACK = { x: 8, y: TOOLBAR_HEIGHT };

const plainKey = (input: Electron.Input, key: string): boolean =>
  input.type === 'keyDown' && input.key === key && !input.control && !input.alt && !input.shift && !input.meta;

export interface MainWindowHooks {
  showContextMenu: (window: MainWindow, contents: WebContents, params: Electron.ContextMenuParams) => void;
  onClosed: () => void;
  /**
   * The user chose Stay in the unsaved-changes prompt. A quit that asked the window to close
   * is then off: the window stays, and the app with it.
   */
  onStay: () => void;
  /** Opens a page of the app (Settings, Privacy, Contact) in its own window. */
  openPanel: (route: PanelRoute) => void;
  /** The site view now shows this path of the site (for the languages of the offline copy). */
  onSitePath?: (pathname: string) => void;
  icon: string | undefined;
}

/** The app window: a slim shell toolbar on top and the site below it. */
export class MainWindow {
  readonly win: BaseWindow;
  readonly toolbar: WebContentsView;
  readonly site: WebContentsView;
  /**
   * The two pages, kept by reference: a view's `webContents` property becomes undefined as
   * soon as its page is destroyed, which happens before the window's "closed" event.
   */
  private readonly toolbarContents: WebContents;
  private readonly siteContents: WebContents;

  private siteTheme: ThemeName = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  private find: FindState = { active: false, matches: 0, current: 0 };
  private htmlFullScreen = false;
  private closing = false;
  private lastPathTimer: NodeJS.Timeout | null = null;
  /** When the view last stepped back from a replaced or removed page. */
  private leftPageAt = 0;
  /** True from such a step back until another page is reported. */
  private leavingPage = false;
  private readonly stateFile: JsonFile<WindowState>;
  /**
   * Maximised state as the maximize and unmaximize events report it. Windows clears the
   * maximised flag while the window is minimised, so isMaximized() cannot be asked then.
   */
  private wasMaximized: boolean;
  private themeTimer: NodeJS.Timeout | null = null;
  private lastThemeApply = 0;
  /** Links the site opens in the default browser are rate-limited (see LinkLimiter). */
  private readonly links = new LinkLimiter();
  /** Toasts raised before the toolbar page can show them, for example at start-up. */
  private pendingToasts: Toast[] = [];
  private toolbarReady = false;
  private toastTimers = new Set<NodeJS.Timeout>();
  /** When the page process was last ended on purpose (see stopPage), and why. */
  private stopped: { at: number; reason: 'screen-capture' } | null = null;

  constructor(
    private readonly ctx: AppContext,
    private readonly hooks: MainWindowHooks,
  ) {
    this.stateFile = new JsonFile<WindowState>(path.join(ctx.userData, 'window-state.json'));
    const state = this.restoreState();
    this.wasMaximized = state.maximized;
    const theme = this.shellTheme();

    this.win = new BaseWindow({
      ...(state.x !== undefined && state.y !== undefined ? { x: state.x, y: state.y } : {}),
      width: state.width,
      height: state.height,
      minWidth: 480,
      minHeight: 420,
      show: false,
      title: APP_NAME,
      backgroundColor: SHELL_COLORS[theme].window,
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: SHELL_COLORS[theme].chrome,
        symbolColor: SHELL_COLORS[theme].chromeText,
        // One pixel short, so the toolbar's bottom line runs on under the caption buttons.
        height: TOOLBAR_HEIGHT - 1,
      },
      ...(hooks.icon ? { icon: hooks.icon } : {}),
    });
    this.win.setMenuBarVisibility(false);

    this.toolbar = new WebContentsView({
      webPreferences: {
        partition: SHELL_PARTITION,
        preload: path.join(ctx.preloadDir, 'shell.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });
    this.toolbar.setBackgroundColor(SHELL_COLORS[theme].chrome);
    this.toolbarContents = this.toolbar.webContents;
    ctx.registerShellContents(this.toolbarContents);

    this.site = new WebContentsView({
      webPreferences: {
        partition: SITE_PARTITION,
        preload: path.join(ctx.preloadDir, 'site.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        // From the second alert() on, the dialog offers to stop the page showing more, so a
        // page cannot lock the window with an endless chain of them.
        safeDialogs: true,
        spellcheck: true,
        // The timer tool plays its alarm from an effect and the video tools encode in real
        // time, so audio must not wait for a click and timers must keep running when hidden.
        autoplayPolicy: 'no-user-gesture-required',
        backgroundThrottling: false,
      },
    });
    this.site.setBackgroundColor(SITE_BACKGROUND[this.siteTheme]);
    this.siteContents = this.site.webContents;

    this.win.contentView.addChildView(this.site);
    this.win.contentView.addChildView(this.toolbar);
    this.layout();

    this.wireWindow();
    this.wireSite();
    this.wireToolbar();

    // loadURL rejects when a load is replaced, cancelled or fails; the page shows that itself.
    this.toolbarContents.loadURL(shellUrl('toolbar', theme)).catch(() => undefined);
    this.siteContents.loadURL(this.startUrl()).catch(() => undefined);

    if (state.maximized) this.win.maximize();
    this.win.show();
    this.siteContents.focus();
  }

  // ---- window state ------------------------------------------------------------------

  private restoreState(): WindowState {
    const s = { ...DEFAULT_STATE, ...this.stateFile.read(DEFAULT_STATE) };
    const width = Math.max(480, Math.min(Number(s.width) || DEFAULT_STATE.width, 10000));
    const height = Math.max(420, Math.min(Number(s.height) || DEFAULT_STATE.height, 10000));
    const out: WindowState = { width, height, maximized: !!s.maximized };
    if (typeof s.x === 'number' && typeof s.y === 'number') {
      const rect: Rectangle = { x: s.x, y: s.y, width, height };
      const visible = screen.getAllDisplays().some((d) => {
        const a = d.workArea;
        return rect.x < a.x + a.width - 80 && rect.x + rect.width > a.x + 80 && rect.y >= a.y - 10 && rect.y < a.y + a.height - 80;
      });
      if (visible) {
        out.x = s.x;
        out.y = s.y;
      }
    }
    return out;
  }

  private saveState(): void {
    if (this.win.isDestroyed()) return;
    const minimized = this.win.isMinimized();
    const maximized = minimized ? this.wasMaximized : this.win.isMaximized();
    const b = maximized || minimized || this.win.isFullScreen() ? this.win.getNormalBounds() : this.win.getBounds();
    this.stateFile.write({ x: b.x, y: b.y, width: b.width, height: b.height, maximized });
  }

  // ---- layout and theme --------------------------------------------------------------

  private layout(): void {
    if (this.win.isDestroyed()) return;
    const [width = 0, height = 0] = this.win.getContentSize();
    const top = this.htmlFullScreen ? 0 : TOOLBAR_HEIGHT;
    this.toolbar.setVisible(!this.htmlFullScreen);
    this.toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_HEIGHT });
    this.site.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  }

  shellTheme(): ThemeName {
    const choice = this.ctx.settings.value.appearance.shellTheme;
    if (choice === 'light' || choice === 'dark') return choice;
    if (choice === 'system') return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    return this.siteTheme;
  }

  /** Re-applies the shell colours after the site theme or the theme setting changed. */
  applyTheme(): void {
    if (this.win.isDestroyed()) return;
    const theme = this.shellTheme();
    this.win.setBackgroundColor(SHELL_COLORS[theme].window);
    this.toolbar.setBackgroundColor(SHELL_COLORS[theme].chrome);
    this.site.setBackgroundColor(SITE_BACKGROUND[this.siteTheme]);
    // Windows and Linux draw the caption buttons in an overlay whose colours follow the theme.
    // macOS keeps its own traffic lights, which take no colours.
    if (process.platform !== 'darwin') {
      this.win.setTitleBarOverlay({
        color: SHELL_COLORS[theme].chrome,
        symbolColor: SHELL_COLORS[theme].chromeText,
        // One pixel short, so the toolbar's bottom line runs on under the caption buttons.
        height: TOOLBAR_HEIGHT - 1,
      });
    }
    this.pushState();
  }

  setSiteTheme(theme: ThemeName): void {
    if (theme === this.siteTheme) return;
    this.siteTheme = theme;
    // The page decides how often this arrives, and every repaint calls into the native
    // window. Apply at most one change per interval; a pending timer picks up the latest.
    if (this.themeTimer) return;
    const wait = this.lastThemeApply + THEME_INTERVAL_MS - Date.now();
    if (wait <= 0) {
      this.lastThemeApply = Date.now();
      this.applyTheme();
      return;
    }
    this.themeTimer = setTimeout(() => {
      this.themeTimer = null;
      this.lastThemeApply = Date.now();
      this.applyTheme();
    }, wait);
  }

  // ---- navigation --------------------------------------------------------------------

  private startUrl(): string {
    const { page, lastPath } = this.ctx.settings.value.startup;
    if (page === 'recent') return `${SITE_ORIGIN}/recent/`;
    if (page === 'favorites') return `${SITE_ORIGIN}/favorites/`;
    if (page === 'last' && isSitePath(lastPath) && !isHiddenSitePath(lastPath)) return SITE_ORIGIN + lastPath;
    return SITE_HOME;
  }

  get contents(): WebContents {
    return this.siteContents;
  }

  /** False from the moment the page is gone (the window is closing or has closed). */
  private get alive(): boolean {
    return !this.win.isDestroyed() && !this.siteContents.isDestroyed();
  }

  currentPath(): string | null {
    try {
      const u = new URL(this.contents.getURL());
      return u.origin === SITE_ORIGIN ? u.pathname : null;
    } catch {
      return null;
    }
  }

  /** Opens a link of the site that was chosen from the context menu, by the rules a click follows. */
  openSiteLink(url: string): void {
    if (!this.alive || !this.ctx.isSiteUrl(url)) return;
    const { pathname } = new URL(url);
    const panel = panelForSitePath(pathname);
    if (panel) this.hooks.openPanel(panel);
    else if (!isRemovedSitePath(pathname)) this.contents.loadURL(url).catch(() => undefined);
  }

  /**
   * Takes a replaced or removed page out of the history next to the current entry, so that
   * Back and Forward do not lead to a page the view would only leave again.
   */
  private dropHiddenNeighbours(): void {
    const history = this.contents.navigationHistory;
    for (const offset of [1, -1]) {
      const index = history.getActiveIndex() + offset;
      if (index < 0 || index >= history.length()) continue;
      let hidden = false;
      try {
        const url = new URL(history.getEntryAtIndex(index).url);
        hidden = url.origin === SITE_ORIGIN && isHiddenSitePath(url.pathname);
      } catch {
        hidden = false;
      }
      if (hidden) history.removeEntryAtIndex(index);
    }
  }

  goTo(sitePath: string): void {
    if (!this.alive || !isSitePath(sitePath)) return;
    const panel = panelForSitePath(sitePath);
    if (panel) {
      this.hooks.openPanel(panel);
      return;
    }
    // A page the app leaves out is answered with the home page in its language.
    const target = SITE_ORIGIN + (isRemovedSitePath(sitePath) ? homeForSitePath(sitePath) : sitePath);
    // A navigation the user cancels ("Stay") rejects the promise; that is not an error.
    this.contents.loadURL(target).catch(() => undefined);
    this.focusSite();
  }

  goHome(): void {
    this.goTo('/');
  }

  back(): void {
    if (this.alive && this.contents.navigationHistory.canGoBack()) this.contents.navigationHistory.goBack();
  }

  forward(): void {
    if (this.alive && this.contents.navigationHistory.canGoForward()) this.contents.navigationHistory.goForward();
  }

  reload(ignoreCache = false): void {
    if (!this.alive) return;
    if (ignoreCache) this.contents.reloadIgnoringCache();
    else this.contents.reload();
  }

  focusSite(): void {
    if (!this.contents.isDestroyed()) this.contents.focus();
  }

  show(): void {
    if (this.win.isDestroyed()) return;
    if (this.win.isMinimized()) this.win.restore();
    this.win.show();
    this.win.focus();
  }

  /**
   * Ends the page's process at once and goes back to the site's start page. For a page that
   * did something the app cannot refuse in any other way. The process is gone when this
   * returns; the "render-process-gone" handler tells the user and loads the start page.
   */
  stopPage(reason: 'screen-capture'): void {
    const wc = this.siteContents;
    if (this.win.isDestroyed() || wc.isDestroyed() || wc.isCrashed()) return;
    this.stopped = { at: Date.now(), reason };
    wc.forcefullyCrashRenderer();
  }

  /**
   * Sends a key combination to the page, for the shortcuts the site handles itself. The site
   * listens for Command on a Mac and for Ctrl elsewhere, so that is the default modifier.
   */
  sendShortcut(
    key: string,
    modifiers: Array<'control' | 'meta' | 'shift' | 'alt'> = [process.platform === 'darwin' ? 'meta' : 'control'],
  ): void {
    if (!this.alive) return;
    this.focusSite();
    this.contents.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers });
    this.contents.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers });
  }

  /**
   * Runs a snippet in the page. Only fixed, shell-authored code is ever passed here.
   * userGesture gives the page a user activation, which it could spend on gesture-gated
   * features, so only a snippet that stands for a click of the user asks for it.
   */
  runInPage<T>(code: string, userGesture = false): Promise<T | null> {
    if (this.contents.isDestroyed() || this.currentPath() === null) return Promise.resolve(null);
    return this.contents.executeJavaScript(code, userGesture).catch(() => null) as Promise<T | null>;
  }

  // ---- zoom --------------------------------------------------------------------------

  setZoom(factor: number): void {
    if (!this.alive) return;
    const z = Math.min(3, Math.max(0.5, Math.round(factor * 100) / 100));
    this.contents.setZoomFactor(z);
    this.ctx.settings.update({ appearance: { zoom: z } });
    this.pushState();
  }

  zoomBy(step: number): void {
    if (!this.alive) return;
    this.setZoom(this.contents.getZoomFactor() + step);
  }

  // ---- find in page ------------------------------------------------------------------

  openFind(): void {
    if (!this.alive || this.htmlFullScreen) return;
    this.find = { ...this.find, active: true };
    this.pushState();
    if (this.toolbarContents.isDestroyed()) return;
    this.toolbarContents.focus();
    this.toolbarContents.send('find:focus', null);
  }

  findQuery(text: string, opts: { forward: boolean; findNext: boolean }): void {
    if (!this.alive) return;
    if (!text) {
      this.contents.stopFindInPage('clearSelection');
      this.find = { active: true, matches: 0, current: 0 };
      this.pushState();
      return;
    }
    this.find.active = true;
    // Our "findNext" means "move to the next match of the same text". Electron's option of
    // the same name means the opposite: true starts a new search, false continues one.
    this.contents.findInPage(text, { forward: opts.forward, findNext: !opts.findNext });
  }

  stopFind(): void {
    if (!this.alive) return;
    this.contents.stopFindInPage('clearSelection');
    this.find = { active: false, matches: 0, current: 0 };
    this.pushState();
    this.focusSite();
  }

  // ---- state for the toolbar ---------------------------------------------------------

  navState(): NavState {
    const wc = this.contents;
    const url = wc.isDestroyed() ? '' : wc.getURL();
    return {
      url,
      path: this.currentPath(),
      title: wc.isDestroyed() ? '' : desktopTitle(wc.getTitle()),
      canGoBack: !wc.isDestroyed() && wc.navigationHistory.canGoBack(),
      canGoForward: !wc.isDestroyed() && wc.navigationHistory.canGoForward(),
      loading: !wc.isDestroyed() && wc.isLoadingMainFrame(),
      zoom: wc.isDestroyed() ? 1 : wc.getZoomFactor(),
      fullScreen: this.win.isFullScreen(),
      maximized: this.win.isMaximized(),
      focused: this.win.isFocused(),
      theme: this.shellTheme(),
      find: this.find,
    };
  }

  pushState(): void {
    if (this.win.isDestroyed()) return;
    this.ctx.broadcast('nav:state', this.navState());
  }

  toast(toast: Toast): void {
    if (this.toolbarContents.isDestroyed()) return;
    if (!this.toolbarReady) {
      this.pendingToasts.push(toast);
      return;
    }
    this.toolbarContents.send('toast', toast);
  }

  // ---- keyboard routes into the shell ------------------------------------------------

  /** Opens the application menu under the toolbar's menu button, as a click on it does. */
  private async popupMenu(): Promise<void> {
    const menu = Menu.getApplicationMenu();
    if (!menu || this.win.isDestroyed()) return;
    let pos: { x: number; y: number } | null = null;
    if (!this.htmlFullScreen && !this.toolbarContents.isDestroyed()) {
      pos = (await this.toolbarContents
        .executeJavaScript(
          `(() => { const b = document.querySelector('button[aria-label="Menu"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.bottom + 2) }; })()`,
        )
        .catch(() => null)) as { x: number; y: number } | null;
    }
    if (this.win.isDestroyed()) return;
    const x = typeof pos?.x === 'number' ? pos.x : MENU_FALLBACK.x;
    const y = typeof pos?.y === 'number' ? pos.y : MENU_FALLBACK.y;
    menu.popup({ window: this.win, x, y });
  }

  /** Moves keyboard focus to the toolbar; the toolbar page then focuses its first control. */
  private focusToolbar(): void {
    if (this.toolbarContents.isDestroyed()) return;
    this.toolbarContents.focus();
    this.toolbarContents.send('toolbar:focus', null);
  }

  /**
   * Opens a link the site asked for in the default browser, within the rate limit. Dropped
   * links are reported once, so a page cannot bury the user in browser tabs or toasts.
   */
  private openLinkFromSite(url: string): void {
    if (!this.ctx.canOpenExternal(url)) return;
    const verdict = this.links.take(Date.now());
    if (verdict === 'open') this.ctx.openExternal(url);
    else if (verdict === 'drop-and-tell') {
      this.toast({ id: `links-${Date.now()}`, kind: 'error', text: 'The page tried to open many links in your browser. Some of them were not opened.' });
    }
  }

  // ---- wiring ------------------------------------------------------------------------

  private wireWindow(): void {
    const relayout = () => {
      this.layout();
      this.pushState();
    };
    this.win.on('resize', relayout);
    this.win.on('maximize', () => {
      this.wasMaximized = true;
      relayout();
    });
    this.win.on('unmaximize', () => {
      this.wasMaximized = false;
      relayout();
    });
    // Windows sends no before-quit or will-quit when it shuts down or logs off.
    this.win.on('session-end', () => this.saveState());
    this.win.on('enter-full-screen', relayout);
    this.win.on('leave-full-screen', relayout);
    this.win.on('focus', () => this.pushState());
    this.win.on('blur', () => this.pushState());

    this.win.on('close', (event) => {
      if (this.closing) return;
      this.saveState();
      const wc = this.contents;
      if (wc.isDestroyed()) return;
      // Give a page with unsaved edits (PDF editor, photo editor) the chance to object.
      event.preventDefault();
      wc.once('destroyed', () => {
        this.closing = true;
        if (!this.win.isDestroyed()) this.win.close();
      });
      wc.close({ waitForBeforeUnload: true });
    });
    this.win.on('closed', () => {
      if (this.lastPathTimer) clearTimeout(this.lastPathTimer);
      if (this.themeTimer) clearTimeout(this.themeTimer);
      for (const timer of this.toastTimers) clearTimeout(timer);
      this.toastTimers.clear();
      if (!this.toolbarContents.isDestroyed()) this.toolbarContents.close();
      if (!this.siteContents.isDestroyed()) this.siteContents.close();
      this.hooks.onClosed();
    });
  }

  private wireToolbar(): void {
    const wc = this.toolbarContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (event, url) => {
      if (!url.startsWith(SHELL_ORIGIN + '/')) event.preventDefault();
    });
    // The page registers its toast listener once its first render has run, which can be a
    // moment after the load event; toasts raised before that are held back until then. They
    // are released in any case: after a failed load, or when the page takes too long. The
    // toolbar shows one toast at a time, so several held ones follow each other.
    const release = (delayMs: number) => {
      if (this.toolbarReady) return;
      const timer = setTimeout(() => {
        this.toastTimers.delete(timer);
        if (this.toolbarReady) return;
        this.toolbarReady = true;
        this.pendingToasts.splice(0).forEach((t, i) => {
          if (i === 0) return this.toast(t);
          const next = setTimeout(() => {
            this.toastTimers.delete(next);
            this.toast(t);
          }, i * 5000);
          this.toastTimers.add(next);
        });
      }, delayMs);
      this.toastTimers.add(timer);
    };
    wc.on('did-finish-load', () => {
      this.pushState();
      release(1000);
    });
    wc.on('did-fail-load', (_event, _code, _description, _url, isMainFrame) => {
      if (isMainFrame) release(1000);
    });
    release(15000);

    // F6 or Escape in the toolbar hands the keyboard back to the page. While the find bar is
    // open, Escape belongs to it: it closes the bar, which also returns focus to the page.
    wc.on('before-input-event', (event, input) => {
      if (plainKey(input, 'F6') || (plainKey(input, 'Escape') && !this.find.active)) {
        event.preventDefault();
        this.focusSite();
      }
    });
  }

  private wireSite(): void {
    const wc = this.contents;

    wc.setWindowOpenHandler(({ url }) => {
      if (this.ctx.isSiteUrl(url)) {
        // The site opens nothing in new windows itself; a middle click on a tool link lands here.
        const { pathname } = new URL(url);
        const panel = panelForSitePath(pathname);
        if (panel) this.hooks.openPanel(panel);
        else if (!isRemovedSitePath(pathname)) wc.loadURL(url).catch(() => undefined);
      } else {
        this.openLinkFromSite(url);
      }
      return { action: 'deny' };
    });

    wc.on('will-navigate', (event, url) => {
      if (this.ctx.isSiteUrl(url)) {
        const { pathname } = new URL(url);
        const panel = panelForSitePath(pathname);
        if (panel || isRemovedSitePath(pathname)) event.preventDefault();
        if (panel) this.hooks.openPanel(panel);
        return;
      }
      event.preventDefault();
      this.openLinkFromSite(url);
    });

    // will-navigate does not see server redirects, nor loads started with loadURL. A page of
    // the site that redirects elsewhere must not take the view off the site either. Frames
    // inside the page are left alone: they cannot move the view.
    wc.on('will-redirect', (event) => {
      if (!event.isMainFrame || this.ctx.isSiteUrl(event.url)) return;
      event.preventDefault();
      this.openLinkFromSite(event.url);
    });

    // Two keys of the shell, since the menu bar is hidden: F10 opens the application menu
    // and F6 moves to the toolbar (not while a page is in full screen, where it is hidden).
    // A Mac shows its menu bar at all times and uses F10 for the sound, so there F10 is left
    // to the page. Every other key belongs to the page.
    wc.on('before-input-event', (event, input) => {
      if (process.platform !== 'darwin' && plainKey(input, 'F10')) {
        event.preventDefault();
        void this.popupMenu();
      } else if (plainKey(input, 'F6') && !this.htmlFullScreen) {
        event.preventDefault();
        this.focusToolbar();
      }
    });

    wc.on('will-prevent-unload', (event) => {
      // Without a window there is nothing to stay in; let the page go.
      if (this.win.isDestroyed()) return event.preventDefault();
      // The prompt blocks the app until it is answered, so it must be on screen. On a Mac the
      // app may be hidden (Command-H) when Quit in the Dock asks the window to close.
      if (process.platform === 'darwin') app.show();
      if (this.win.isMinimized()) this.win.restore();
      this.win.focus();
      const choice = dialog.showMessageBoxSync(this.win, {
        type: 'question',
        title: APP_NAME,
        message: 'Leave this tool?',
        detail: 'It has changes that have not been exported. They will be lost if you leave.',
        buttons: ['Leave', 'Stay'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      });
      if (choice === 0) event.preventDefault();
      else this.hooks.onStay();
    });

    wc.on('context-menu', (_event, params) => this.hooks.showContextMenu(this, wc, params));

    const push = () => this.pushState();
    wc.on('did-start-loading', push);
    wc.on('did-stop-loading', push);
    wc.on('page-title-updated', (_e, title) => {
      // The site's titles advertise the website ("| Free, No Upload | Jellykit"); the window
      // shows the tool's name.
      const name = desktopTitle(title);
      if (!this.win.isDestroyed()) this.win.setTitle(name ? `${name} - ${APP_NAME}` : APP_NAME);
      push();
    });
    const navigated = () => {
      // A replaced or removed page reached without a click on a link (the site's own code, a
      // step in the history): show the app's page, if there is one, and step back.
      const path = this.currentPath() ?? '';
      const panel = panelForSitePath(path);
      if (panel || isRemovedSitePath(path)) {
        // The site's own code rewrites the history entry right after it was added, which
        // reports the same page a second time while the step back is under way; stepping
        // back twice would leave the page the user was on. Such repeats are ignored until
        // another page is reported (three seconds at most), and for a moment after that.
        const now = Date.now();
        if (now - this.leftPageAt < (this.leavingPage ? 3000 : 400)) return;
        this.leavingPage = true;
        this.leftPageAt = now;
        if (panel) this.hooks.openPanel(panel);
        if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
        else wc.loadURL(SITE_ORIGIN + homeForSitePath(path)).catch(() => undefined);
        return;
      }
      this.leavingPage = false;
      this.dropHiddenNeighbours();
      push();
      this.rememberPath();
      if (path) this.hooks.onSitePath?.(path);
    };
    wc.on('did-navigate', navigated);
    wc.on('did-navigate-in-page', navigated);
    wc.on('did-finish-load', () => {
      const zoom = this.ctx.settings.value.appearance.zoom;
      if (Math.abs(wc.getZoomFactor() - zoom) > 0.001) wc.setZoomFactor(zoom);
      push();
    });

    wc.on('found-in-page', (_event, result) => {
      if (!result.finalUpdate) return;
      this.find = { active: true, matches: result.matches, current: result.activeMatchOrdinal };
      push();
    });

    wc.on('enter-html-full-screen', () => {
      this.htmlFullScreen = true;
      this.layout();
    });
    wc.on('leave-html-full-screen', () => {
      this.htmlFullScreen = false;
      this.layout();
    });

    wc.on('render-process-gone', (_event, details) => {
      if (this.win.isDestroyed()) return;
      const stopped = this.stopped;
      this.stopped = null;
      if (stopped && Date.now() - stopped.at < 10_000) {
        // The app ended this page itself (stopPage). No question to answer: say why, and go
        // back to the start page, not to the page that did it.
        this.toast({
          id: `stopped-${Date.now()}`,
          kind: 'error',
          text: 'The page tried to record the screen without asking, so it was closed.',
        });
        setImmediate(() => {
          if (this.alive) wc.loadURL(SITE_HOME).catch(() => undefined);
        });
        return;
      }
      if (details.reason === 'clean-exit') return;
      const choice = dialog.showMessageBoxSync(this.win, {
        type: 'error',
        title: APP_NAME,
        message: 'The page stopped working',
        detail: `The page process ended unexpectedly (${details.reason}). Reload to continue.`,
        buttons: ['Reload', 'Close'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      if (choice === 0) wc.reload();
    });

    wc.ipc.on(SITE_CHANNELS.theme, (event, theme: unknown) => {
      if (event.senderFrame !== wc.mainFrame) return;
      if (theme === 'light' || theme === 'dark') this.setSiteTheme(theme);
    });
    wc.ipc.on(SITE_CHANNELS.openPanel, (event, route: unknown) => {
      if (event.senderFrame !== wc.mainFrame) return;
      if (route === 'contact' || route === 'privacy' || route === 'settings') this.hooks.openPanel(route);
    });
  }

  private rememberPath(): void {
    if (this.lastPathTimer) clearTimeout(this.lastPathTimer);
    this.lastPathTimer = setTimeout(() => {
      const p = this.currentPath();
      if (p && !isHiddenSitePath(p) && p !== this.ctx.settings.value.startup.lastPath) this.ctx.settings.update({ startup: { lastPath: p } });
    }, 1500);
  }
}
