import { net, shell, type Session, type WebContents } from 'electron';
import { SITE_ORIGIN } from '../shared/constants';
import type { EventChannel, EventMap } from '../shared/ipc';
import type { LibraryStatus, LibraryTask } from '../shared/types';
import type { SiteFetcher } from './cache/fetcher';
import type { LibrarySync } from './cache/library';
import type { CacheStore } from './cache/store';
import type { CatalogService } from './catalog';
import type { DownloadManager } from './downloads';
import type { SettingsStore } from './settings';

const EXTERNAL_SCHEMES = new Set(['https:', 'http:', 'mailto:', 'tel:', 'sms:']);

/** The URL in the form handed to the operating system, or null when it may not leave the app. */
function externalUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  return EXTERNAL_SCHEMES.has(url.protocol) ? url.toString() : null;
}

/**
 * Limits the links the site itself opens in the default browser: at most one per second and
 * five per minute, so a page cannot flood the desktop with browser tabs. Links the user
 * opens from the shell's menus and pages do not pass through here.
 */
export class LinkLimiter {
  private opened: number[] = [];
  private lastWarning = -Infinity;

  constructor(
    private readonly minGapMs = 1000,
    private readonly perMinute = 5,
  ) {}

  /**
   * "open" when the link may open now. A dropped link gives "drop-and-tell" at most once a
   * minute, so the user hears about it once, and "drop" otherwise.
   */
  take(now: number): 'open' | 'drop-and-tell' | 'drop' {
    this.opened = this.opened.filter((t) => now - t < 60_000);
    const last = this.opened[this.opened.length - 1];
    if ((last === undefined || now - last >= this.minGapMs) && this.opened.length < this.perMinute) {
      this.opened.push(now);
      return 'open';
    }
    if (now - this.lastWarning < 60_000) return 'drop';
    this.lastWarning = now;
    return 'drop-and-tell';
  }
}

/** Everything the main-process modules share. Built once in index.ts. */
export class AppContext {
  /** WebContents that show the shell's own interface and receive pushed events. */
  private shellContents = new Set<WebContents>();
  /** Set by tests (JELLYKIT_FORCE_OFFLINE=1) to make the app behave as if the network were gone. */
  forceOffline = process.env.JELLYKIT_FORCE_OFFLINE === '1';

  /** What the running download of the offline copy does (set by Actions), for the status. */
  libraryTask: LibraryTask | null = null;
  /** The saved copy waits for the English pack on GitHub to catch up with the site (set by Actions). */
  waitingForPack = false;

  constructor(
    readonly userData: string,
    readonly rendererDir: string,
    readonly preloadDir: string,
    readonly settings: SettingsStore,
    readonly store: CacheStore,
    readonly fetcher: SiteFetcher,
    readonly library: LibrarySync,
    readonly downloads: DownloadManager,
    readonly catalog: CatalogService,
    readonly siteSession: Session,
    readonly shellSession: Session,
  ) {}

  registerShellContents(wc: WebContents): void {
    this.shellContents.add(wc);
    wc.once('destroyed', () => this.shellContents.delete(wc));
  }

  isShellContents(wc: WebContents): boolean {
    return this.shellContents.has(wc);
  }

  broadcast<C extends EventChannel>(channel: C, payload: EventMap[C]): void {
    for (const wc of this.shellContents) {
      if (!wc.isDestroyed()) wc.send(channel, payload);
    }
  }

  isOnline(): boolean {
    return !this.forceOffline && net.online;
  }

  workOffline(): boolean {
    return this.forceOffline || this.settings.value.offline.workOffline;
  }

  libraryStatus(): LibraryStatus {
    const meta = this.store.meta;
    const stats = this.store.stats();
    return {
      buildId: meta.buildId,
      liveBuildId: meta.liveBuildId,
      syncedAt: meta.syncedAt,
      complete: meta.complete,
      routesTotal: meta.routes.length,
      routesCached: this.library.routesCached(),
      files: stats.files,
      bytes: stats.bytes,
      diskBytes: stats.diskBytes,
      missing: meta.missing,
      languages: meta.complete ? meta.languages : [],
      siteLanguages: meta.siteLanguages,
      englishFrom: meta.complete ? meta.englishFrom : null,
      task: this.libraryTask,
      waitingForPack: this.waitingForPack,
      online: this.isOnline(),
      workOffline: this.settings.value.offline.workOffline,
      autoSync: this.settings.value.offline.autoSync,
      progress: this.library.progress,
    };
  }

  /** Opens a link in the user's default browser or mail program. Only web and contact schemes. */
  openExternal(raw: string): boolean {
    const url = externalUrl(raw);
    if (!url) return false;
    shell.openExternal(url).catch(() => undefined);
    return true;
  }

  /** True when openExternal would accept the URL. */
  canOpenExternal(raw: string): boolean {
    return externalUrl(raw) !== null;
  }

  /** True for URLs that belong to the site and may load inside the site view. */
  isSiteUrl(raw: string): boolean {
    try {
      return new URL(raw).origin === SITE_ORIGIN;
    } catch {
      return false;
    }
  }
}
