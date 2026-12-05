import { dialog } from 'electron';
import { APP_NAME, SITE_ORIGIN } from '../shared/constants';
import { ENGLISH, isLanguageCode, languageName, languageOfPath, sortLanguages } from '../shared/site-pages';
import type { LibraryTask, PanelRoute } from '../shared/types';
import type { RunOptions } from './cache/library';
import type { PackManifest, SitePack } from './cache/pack';
import { languageOfKey } from './cache/store';
import type { AppContext } from './context';
import { chooseAndOpenFiles } from './files';
import type { MainWindow } from './main-window';
import type { PackSource } from './github-pack';
import type { CapturePicker, PanelWindow } from './panel-windows';

/** How long the app waits for the English pack on GitHub to catch up with a new version of the site before it updates English from the site. */
const PACK_GRACE_MS = 2 * 24 * 60 * 60 * 1000;
/** While the copy waits for the pack on GitHub, or after the pack could not be fetched, it is looked for again this often. */
const PACK_RETRY_MS = 60 * 60 * 1000;

interface TaskOptions {
  /** The user asked for it (they hear how it went even when nothing is to be done). */
  user: boolean;
  force?: boolean;
  /** A language to save in addition to the saved ones. */
  addLanguage?: string;
}

export interface AppWindows {
  main(): MainWindow | null;
  ensureMain(): MainWindow;
  panel: PanelWindow;
  picker: CapturePicker;
}

/** Operations shared by the menu, the toolbar and the Library window. */
export class Actions {
  private statusTimer: NodeJS.Timeout | null = null;
  /** The download task in progress (English pack, a language, an update), if any. */
  private taskRunning: Promise<void> | null = null;
  private cancelTask = false;
  private taskAbort: AbortController | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  /** Languages asked for while a task ran. */
  private readonly queued = new Set<string>();
  /** Languages whose pages the user opened in this run (see noteSitePath). */
  private readonly noticedLanguages = new Set<string>();

  constructor(
    private readonly ctx: AppContext,
    private readonly windows: AppWindows,
    private readonly packs: PackSource,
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

  /**
   * Saves the offline copy or brings it up to date, because the user asked (the Library
   * window, the Library menu): the English pages come from the English pack on GitHub, the
   * other saved languages from the site.
   */
  startSync(force: boolean): void {
    void this.runTask({ user: true, force });
  }

  /** Stops the running download (or the download of the English pack). */
  cancelSync(): void {
    this.cancelTask = true;
    for (const language of this.queued) this.noticedLanguages.delete(language);
    this.queued.clear();
    this.taskAbort?.abort();
    this.ctx.library.cancel();
    this.publishStatus(true);
  }

  /**
   * The regular check (at start-up, on reconnect, every 6 hours, after the site changed):
   * with automatic updates on, it saves the English pages when they are not saved yet and
   * brings the saved copy up to date; otherwise it only looks for a new version of the site.
   */
  async checkForUpdate(): Promise<void> {
    if (this.ctx.workOffline() || !this.ctx.isOnline() || this.taskRunning || this.ctx.library.isRunning) return;
    if (this.ctx.settings.value.offline.autoSync) {
      await this.runTask({ user: false });
      return;
    }
    try {
      // A fresh answer for the root tree names the build the site runs now. When that is the
      // saved build (a rollback), "update pending" ends here without a download.
      await this.ctx.fetcher.checkLiveBuild(15000);
    } catch {
      return;
    }
    this.publishStatus(true);
  }

  /** Saves the pages of a language for offline use, because the user asked for it. */
  addLanguage(language: string): void {
    if (!isLanguageCode(language)) return;
    if (language === ENGLISH) {
      this.startSync(false);
      return;
    }
    void this.runTask({ user: true, addLanguage: language });
  }

  /** Removes the saved pages of a language other than English, after asking. */
  async removeLanguage(language: string): Promise<void> {
    if (!isLanguageCode(language) || language === ENGLISH) return;
    const meta = this.ctx.store.meta;
    if (!meta.languages.includes(language)) return;
    const name = languageName(language);
    const parent = this.windows.panel.window ?? this.windows.main()?.win;
    const options = {
      type: 'warning' as const,
      title: APP_NAME,
      message: `Remove the saved ${name} pages?`,
      detail: `The ${name} pages are deleted from this computer and then need a connection. The other languages stay saved.`,
      buttons: ['Remove', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
    if (result.response !== 0) return;
    // A download running now could save pages of the language again; it is stopped first.
    if (this.taskRunning) {
      this.cancelSync();
      await this.taskRunning.catch(() => undefined);
    }
    await this.ctx.library.cancelAndWait();
    const store = this.ctx.store;
    store.removeKeys((key) => languageOfKey(key) === language);
    const now = store.meta;
    store.setMeta({
      languages: now.languages.filter((l) => l !== language),
      routes: now.routes.filter((r) => languageOfPath(r) !== language),
    });
    this.noticedLanguages.delete(language);
    if (await store.flush()) await store.gc();
    this.publishStatus(true);
  }

  /**
   * The site view opened a page. A page in a language that is not saved, opened while online,
   * saves that language for offline use when automatic updates are on, and otherwise offers
   * to. Each language is handled once per run.
   */
  noteSitePath(pathname: string): void {
    const language = languageOfPath(pathname);
    if (language === ENGLISH || this.noticedLanguages.has(language)) return;
    const meta = this.ctx.store.meta;
    if (meta.complete && meta.languages.includes(language)) return;
    if (this.ctx.workOffline() || !this.ctx.isOnline()) return;
    this.noticedLanguages.add(language);
    const name = languageName(language);
    const win = this.windows.main();
    if (this.ctx.settings.value.offline.autoSync) {
      win?.toast({ id: `language-${language}`, kind: 'info', text: `Saving the ${name} pages for offline use.`, action: { label: 'Details', command: 'panel:library' } });
      void this.runTask({ user: false, addLanguage: language });
    } else {
      win?.toast({
        id: `language-${language}`,
        kind: 'info',
        text: `The ${name} pages are not saved for offline use.`,
        action: { label: `Save ${name}`, command: 'library:addLanguage', arg: language },
      });
    }
  }

  /** Runs one download task at a time; a language asked for meanwhile follows it. */
  private runTask(opts: TaskOptions): Promise<void> {
    if (this.taskRunning) {
      if (opts.addLanguage) {
        this.queued.add(opts.addLanguage);
        if (opts.user) {
          this.windows.main()?.toast({ id: `language-${opts.addLanguage}`, kind: 'info', text: `The ${languageName(opts.addLanguage)} pages are saved after the download that runs now.` });
        }
      }
      return this.taskRunning;
    }
    this.cancelTask = false;
    const abort = new AbortController();
    this.taskAbort = abort;
    const run = this.bringUpToDate(opts, abort.signal)
      .catch((error: unknown) => {
        if (this.cancelTask) this.cancelled();
        else this.ctx.library.showFailure(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (this.taskAbort === abort) this.taskAbort = null;
        this.ctx.libraryTask = null;
        this.taskRunning = null;
        this.publishStatus(true);
        const meta = this.ctx.store.meta;
        for (const l of [...this.queued]) {
          if (meta.complete && meta.languages.includes(l)) this.queued.delete(l);
        }
        if (this.cancelTask || this.ctx.library.progress.phase === 'error') {
          for (const l of this.queued) this.noticedLanguages.delete(l);
          this.queued.clear();
          return;
        }
        const [next] = this.queued;
        if (next) {
          this.queued.delete(next);
          void this.runTask({ user: false, addLanguage: next });
        }
      });
    this.taskRunning = run;
    return run;
  }

  /** Looks for the English pack again later, while automatic updates are on. */
  private retryLater(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.checkForUpdate();
    }, PACK_RETRY_MS);
    this.retryTimer.unref?.();
  }

  private toast(kind: 'info' | 'error', text: string): void {
    this.windows.main()?.toast({ id: `sync-${Date.now()}`, kind, text, action: { label: 'Details', command: 'panel:library' } });
  }

  /**
   * Decides what to download, and from where:
   *  - No English pages saved yet: the English pack from GitHub (never the site). With a
   *    language to add as well, it comes from the site in the same run when the pack is of the
   *    site's current version; otherwise it follows in a run of its own.
   *  - The saved copy is of the site's current version: only a language to add is downloaded,
   *    from the site, and the saved languages are kept as they are.
   *  - The site has a newer version: the English pages from the pack on GitHub once the pack has
   *    caught up with the site, the other saved languages from the site in the same run. Until
   *    the pack has caught up, the copy waits (looked for again every hour). A language the user
   *    asks for meanwhile, or a pack that has not caught up for two days, makes the app take
   *    everything from the site.
   */
  private async bringUpToDate(opts: TaskOptions, signal: AbortSignal): Promise<void> {
    const { ctx } = this;
    if (ctx.workOffline() || !ctx.isOnline()) {
      if (opts.user) {
        this.toast(
          'error',
          ctx.settings.value.offline.workOffline
            ? 'Turn off “Work offline” to save or update the offline copy.'
            : 'No connection. The offline copy can be saved or updated when you are back online.',
        );
      }
      return;
    }
    if (ctx.library.isRunning) return;
    ctx.waitingForPack = false;

    let live: string | null = null;
    try {
      live = await ctx.fetcher.checkLiveBuild(15000);
    } catch {
      // The site cannot be reached. The English pack may still come from GitHub.
    }
    if (this.cancelTask) return;
    const meta = ctx.store.meta;
    const haveEnglish = meta.complete && meta.languages.includes(ENGLISH);
    const saved = haveEnglish ? meta.languages : [ENGLISH];
    const add = opts.addLanguage && !(haveEnglish && meta.languages.includes(opts.addLanguage)) ? opts.addLanguage : null;
    const languages = sortLanguages([...saved, ...(add ? [add] : [])]);

    if (haveEnglish && !opts.force && (live === null || live === meta.buildId)) {
      if (!add) {
        if (opts.user) this.toast(live === null ? 'error' : 'info', live === null ? 'The site cannot be reached right now, so no newer version could be looked for.' : 'The saved copy is up to date.');
        this.publishStatus(true);
        return;
      }
      if (live === null) {
        if (opts.user) this.toast('error', `The site cannot be reached right now, so the ${languageName(add)} pages cannot be saved.`);
        return;
      }
      // The copy is of the site's current version: only the new language is downloaded.
      ctx.libraryTask = { kind: 'language', language: add };
      await this.runLibrary({ languages, reuse: meta.languages, force: false }, ctx.libraryTask);
      return;
    }

    ctx.libraryTask = { kind: haveEnglish ? (add ? 'language' : 'update') : 'english', language: add };
    ctx.library.showPreparation({ done: 0, total: 0, bytes: 0, current: null });
    this.publishStatus(true);
    let manifest: PackManifest | null = null;
    let packError = '';
    try {
      manifest = await this.packs.manifest(signal);
    } catch (error) {
      packError = error instanceof Error ? error.message : String(error);
    }
    if (this.cancelTask) {
      this.cancelled();
      return;
    }
    const packIsCurrent = manifest !== null && (live === null || manifest.buildId === live);

    if (!haveEnglish) {
      if (!manifest) {
        ctx.library.showFailure(`the English pages could not be fetched from GitHub: ${packError}`);
        this.toast('error', 'The English pages could not be fetched from GitHub. The app tries again later.');
        if (ctx.settings.value.offline.autoSync) this.retryLater();
        return;
      }
      const together = add !== null && packIsCurrent;
      const pack = await this.fetchPack(manifest, signal);
      if (!pack) return;
      await this.runLibrary({ languages: together ? languages : [ENGLISH], pack, force: opts.force === true }, ctx.libraryTask);
      if (add && !together) this.queued.add(add);
      return;
    }

    if (manifest && packIsCurrent && manifest.buildId !== meta.buildId) {
      const pack = await this.fetchPack(manifest, signal);
      if (!pack) return;
      await this.runLibrary({ languages, pack, force: opts.force === true }, ctx.libraryTask);
      return;
    }

    // The pack on GitHub is not of the site's current version (it has not caught up yet, or
    // GitHub cannot be reached).
    const waitedTooLong = meta.liveSince !== null && Date.now() - meta.liveSince > PACK_GRACE_MS;
    if (add || waitedTooLong || opts.force) {
      await this.runLibrary({ languages, force: opts.force === true }, ctx.libraryTask);
      return;
    }
    ctx.library.showPreparation(null);
    ctx.waitingForPack = true;
    if (opts.user) {
      this.toast('info', 'The site has a newer version. The saved copy is updated as soon as the English pages for it are on GitHub, usually within the hour.');
    }
    if (ctx.settings.value.offline.autoSync) this.retryLater();
  }

  /** Downloads the English pack, showing its progress. Null when it failed or was stopped. */
  private async fetchPack(manifest: PackManifest, signal: AbortSignal): Promise<SitePack | null> {
    const library = this.ctx.library;
    library.showPreparation({ done: 0, total: manifest.size, bytes: 0, current: manifest.file });
    try {
      const pack = await this.packs.download(
        manifest,
        (n) => library.showPreparation({ done: n, total: manifest.size, bytes: n, current: manifest.file }),
        () => this.cancelTask,
        signal,
      );
      if (this.cancelTask) return this.cancelled();
      return pack;
    } catch (error) {
      if (this.cancelTask) return this.cancelled();
      const reason = error instanceof Error ? error.message : String(error);
      library.showFailure(`the English pages could not be fetched from GitHub: ${reason}`);
      this.toast('error', 'The English pages could not be fetched from GitHub. The app tries again later.');
      if (this.ctx.settings.value.offline.autoSync) this.retryLater();
      return null;
    }
  }

  private cancelled(): null {
    this.ctx.library.showPreparation({ running: false, phase: 'cancelled', finishedAt: Date.now() });
    return null;
  }

  /** Runs the download and tells the user how it ended. */
  private async runLibrary(run: RunOptions, task: LibraryTask): Promise<void> {
    if (this.cancelTask) {
      this.cancelled();
      return;
    }
    await this.ctx.library.run(run);
    this.publishStatus(true);
    const p = this.ctx.library.progress;
    if (p.phase === 'done') {
      const name = task.language ? languageName(task.language) : '';
      this.toast(
        'info',
        task.kind === 'english'
          ? task.language && this.ctx.store.meta.languages.includes(task.language)
            ? `The English and ${name} pages are saved. They now work without a connection.`
            : 'The English pages are saved. They now work without a connection.'
          : task.kind === 'language'
            ? `The ${name} pages are saved. They now work without a connection.`
            : 'The saved copy is up to date.',
      );
    } else if (p.phase === 'error') {
      this.toast('error', `The offline copy is not complete: ${p.error ?? 'some files failed'}.`);
    }
  }

  async clearLibrary(): Promise<void> {
    const parent = this.windows.panel.window ?? this.windows.main()?.win;
    const options = {
      type: 'warning' as const,
      title: APP_NAME,
      message: 'Remove the offline library?',
      detail:
        'The saved pages are deleted from this computer, in every language. Your favorites, recent files and projects are kept. The tools need a connection until the pages are saved again.',
      buttons: ['Remove', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
    if (result.response !== 0) return;
    // Wait until a running download has really stopped; otherwise its requests in flight
    // would write files into the emptied store.
    if (this.taskRunning) {
      this.cancelSync();
      await this.taskRunning.catch(() => undefined);
    }
    await this.ctx.library.cancelAndWait();
    await this.ctx.store.clear();
    this.ctx.waitingForPack = false;
    this.noticedLanguages.clear();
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
   * Non-English pages translate the button's aria-label, so its sun/moon icon is checked too.
   */
  toggleSiteTheme(): void {
    void this.windows
      .main()
      ?.runInPage(
        `(() => { const b = document.querySelector('button[aria-label^="Switch to "]') || document.querySelector('header button:has(> svg.lucide-moon, > svg.lucide-sun)') || document.querySelector('button[aria-label]:has(> svg.lucide-moon, > svg.lucide-sun)'); if (b) b.click(); return !!b; })()`,
        true,
      );
  }
}
