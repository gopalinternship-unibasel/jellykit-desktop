import { dialog } from 'electron';
import { APP_NAME, SITE_ORIGIN } from '../shared/constants';
import type { PanelRoute } from '../shared/types';
import type { AppContext } from './context';
import { chooseAndOpenFiles } from './files';
import type { MainWindow } from './main-window';
import type { CapturePicker, PanelWindow } from './panel-windows';

export interface AppWindows {
  main(): MainWindow | null;
  ensureMain(): MainWindow;
  panel: PanelWindow;
  picker: CapturePicker;
}

/** Operations shared by the menu, the toolbar and the Library window. */
export class Actions {
  private statusTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly ctx: AppContext,
    private readonly windows: AppWindows,
  ) {}

  /** Pushes the library status to the interface, at most a few times a second. */
  publishStatus(immediate = false): void {
    if (immediate) {
      if (this.statusTimer) clearTimeout(this.statusTimer);
      this.statusTimer = null;
      this.ctx.broadcast('library:status', this.ctx.libraryStatus());
      return;
    }
    if (this.statusTimer) return;
    this.statusTimer = setTimeout(() => {
      this.statusTimer = null;
      this.ctx.broadcast('library:status', this.ctx.libraryStatus());
    }, 200);
  }

  openPanel(route: PanelRoute): void {
    this.windows.panel.open(route);
  }

  async openFiles(): Promise<void> {
    await chooseAndOpenFiles(this.windows.ensureMain());
  }

  /** Starts downloading the whole site for offline use. */
  startSync(force: boolean): void {
    if (this.ctx.workOffline() || !this.ctx.isOnline()) {
      this.windows.main()?.toast({
        id: `sync-${Date.now()}`,
        kind: 'error',
        text: this.ctx.settings.value.offline.workOffline
          ? 'Turn off “Work offline” to update the offline library.'
          : 'No connection. The offline library can be updated when you are back online.',
      });
      return;
    }
    void this.ctx.library.run({ force }).then(() => {
      this.publishStatus(true);
      const p = this.ctx.library.progress;
      const win = this.windows.main();
      if (!win) return;
      if (p.phase === 'done') {
        win.toast({ id: `sync-${Date.now()}`, kind: 'info', text: 'Offline library is up to date. Every tool now works without a connection.', action: { label: 'Details', command: 'panel:library' } });
      } else if (p.phase === 'error') {
        win.toast({ id: `sync-${Date.now()}`, kind: 'error', text: `Offline library is incomplete: ${p.error ?? 'some files failed'}.`, action: { label: 'Details', command: 'panel:library' } });
      }
    });
    this.publishStatus(true);
  }

  cancelSync(): void {
    this.ctx.library.cancel();
    this.publishStatus(true);
  }

  /**
   * Looks for a new deployment of the site and refreshes the offline library when the
   * user keeps automatic updates on.
   */
  async checkForUpdate(): Promise<void> {
    if (this.ctx.workOffline() || !this.ctx.isOnline() || this.ctx.library.isRunning) return;
    try {
      // A fresh answer for the root tree names the build the site runs now. When that is the
      // saved build (a rollback), "update pending" ends here without a download.
      await this.ctx.fetcher.checkLiveBuild(15000);
    } catch {
      return;
    }
    const meta = this.ctx.store.meta;
    const stale = !meta.complete || (meta.liveBuildId !== null && meta.liveBuildId !== meta.buildId);
    this.publishStatus(true);
    if (stale && this.ctx.settings.value.offline.autoSync) this.startSync(false);
  }

  async clearLibrary(): Promise<void> {
    const parent = this.windows.panel.window ?? this.windows.main()?.win;
    const options = {
      type: 'warning' as const,
      title: APP_NAME,
      message: 'Remove the offline library?',
      detail:
        'The saved copy of the site is deleted from this computer. Your favorites, recent files and projects are kept. The tools need a connection until the library is downloaded again.',
      buttons: ['Remove', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
    if (result.response !== 0) return;
    // Wait until a running download has really stopped; otherwise its requests in flight
    // would write files into the emptied store.
    await this.ctx.library.cancelAndWait();
    await this.ctx.store.clear();
    this.publishStatus(true);
  }

  setWorkOffline(on: boolean): void {
    this.ctx.settings.update({ offline: { workOffline: on } });
  }

  /** Erases everything the site stored on this computer (favorites, recents, projects, theme). */
  async clearSiteData(): Promise<void> {
    const parent = this.windows.panel.window ?? this.windows.main()?.win;
    const options = {
      type: 'warning' as const,
      title: APP_NAME,
      message: 'Erase all data the site stored on this computer?',
      detail:
        'This removes favorites, recent files, saved projects, drafts, PDF editor recovery sessions and the theme choice. It cannot be undone. The offline library is kept.',
      buttons: ['Erase', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
    if (result.response !== 0) return;
    await this.ctx.siteSession.clearStorageData({ origin: SITE_ORIGIN });
    this.windows.main()?.reload();
  }

  /**
   * Presses the site's own theme button, so the site's logic stays in charge of its theme.
   * It stands for the user's click on the menu item, so it runs with a user gesture.
   */
  toggleSiteTheme(): void {
    void this.windows
      .main()
      ?.runInPage(`(() => { const b = document.querySelector('button[aria-label^="Switch to "]'); if (b) b.click(); return !!b; })()`, true);
  }
}
