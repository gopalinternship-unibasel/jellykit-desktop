import { app, shell, type DownloadItem, type Session, type WebContents } from 'electron';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { SITE_ORIGIN } from '../shared/constants';
import type { DownloadRecord } from '../shared/types';
import { JsonFile, type SettingsStore } from './settings';

const MAX_HISTORY = 200;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Makes a file name safe for Windows: no reserved characters, device names or trailing dots. */
export function safeFileName(name: string): string {
  let n = path.basename(name.replace(/[\\/]/g, '-'));
  n = n.replace(/[<>:"|?*\x00-\x1f]/g, '-').replace(/[. ]+$/g, '').trim();
  if (!n) n = 'download';
  const dot = n.indexOf('.');
  const stem = dot === -1 ? n : n.slice(0, dot);
  if (RESERVED.test(stem)) n = '_' + n;
  if (n.length > 180) {
    const ext = path.extname(n).slice(0, 20);
    n = n.slice(0, 180 - ext.length) + ext;
  }
  return n;
}

/** First free path of the form "name.ext", "name (1).ext", "name (2).ext" ... */
export function uniquePath(dir: string, fileName: string, taken: (p: string) => boolean = existsSync): string {
  const ext = path.extname(fileName);
  const stem = fileName.slice(0, fileName.length - ext.length);
  let candidate = path.join(dir, fileName);
  for (let i = 1; taken(candidate) && i < 10000; i++) candidate = path.join(dir, `${stem} (${i})${ext}`);
  // After 9,999 numbered copies the last candidate may still exist; never hand that one out.
  if (taken(candidate)) candidate = path.join(dir, `${stem} (${randomUUID()})${ext}`);
  return candidate;
}

/**
 * Extensions that Windows, macOS or Linux run, install, mount or interpret when the file is
 * opened. A download with one of these always asks where to save it, and "Open" shows it in
 * its folder instead of running it. The list is the same on every system: Windows also runs
 * .py, .pl, .rb and .sh files when Python, Perl, Ruby or Git Bash is installed, and a file saved
 * on one computer is often copied to another.
 */
const RISKY_EXTENSIONS = new Set([
  // Windows programs, scripts, shortcuts, installers and disk images.
  '.exe', '.msi', '.bat', '.cmd', '.com', '.scr', '.pif', '.ps1', '.vbs', '.vbe', '.js', '.jse',
  '.wsf', '.wsh', '.hta', '.lnk', '.reg', '.jar', '.cpl', '.msc', '.dll', '.application', '.gadget',
  '.psm1', '.psd1', '.ps1xml', '.msp', '.mst', '.msix', '.msixbundle', '.appx', '.appxbundle', '.appinstaller',
  '.appref-ms', '.settingcontent-ms', '.url', '.website', '.scf', '.sct', '.wsc', '.inf', '.chm', '.xll',
  '.iso', '.img', '.vhd', '.vhdx',
  // macOS apps, Terminal scripts, installers, disk images, Automator and AppleScript files,
  // link files that open an address, and system extensions.
  '.app', '.command', '.terminal', '.tool', '.pkg', '.mpkg', '.dmg', '.workflow', '.action', '.scpt',
  '.applescript', '.webloc', '.fileloc', '.inetloc', '.osax', '.prefpane', '.kext',
  // Linux and Unix shell scripts, self-extracting installers, desktop launchers and packages.
  '.sh', '.bash', '.zsh', '.csh', '.ksh', '.fish', '.run', '.bin', '.desktop', '.appimage', '.deb',
  '.rpm', '.snap', '.flatpakref', '.flatpak',
  // Scripts that macOS and most Linux systems run with an interpreter they ship with.
  '.py', '.pl', '.rb',
]);

/** True when the file name ends in an executable or script extension. */
export function isRiskyFileName(name: string): boolean {
  // Windows ignores trailing dots and spaces, so "setup.exe." still runs as a program.
  const trimmed = name.replace(/[. ]+$/g, '');
  return RISKY_EXTENSIONS.has(path.extname(trimmed).toLowerCase());
}

/**
 * True when every URL of the download (redirects included) belongs to the site: its own
 * files, a blob: URL the site created, or a data: URL. The site's tools export this way.
 */
export function isSiteDownload(urls: string[]): boolean {
  if (urls.length === 0) return false;
  return urls.every((raw) => {
    if (raw.startsWith('data:')) return true;
    try {
      // The origin of "blob:https://jellykit.site/<id>" is the page that created it.
      return new URL(raw).origin === SITE_ORIGIN;
    } catch {
      return false;
    }
  });
}

/** Counts automatic saves, so a page cannot drop an endless stream of files into the folder. */
export class AutoSaveGuard {
  private times: number[] = [];

  constructor(
    private readonly limit = 20,
    private readonly windowMs = 10_000,
  ) {}

  /** Records an automatic save at `now`; false when the limit for the window is reached. */
  take(now: number): boolean {
    this.times = this.times.filter((t) => now - t < this.windowMs);
    if (this.times.length >= this.limit) return false;
    this.times.push(now);
    return true;
  }
}

/**
 * True when file names on the system's usual disks ignore letter case: always on Windows, and
 * on macOS with its default disk format (APFS or Mac OS Extended, case-insensitive unless the
 * user chose otherwise). Linux file systems tell "a.txt" and "A.txt" apart. Treating a
 * case-sensitive disk as case-insensitive only costs a needless "(1)" in a download name, the reverse
 * would let two downloads write to one file, so macOS is counted as case-insensitive. Used for
 * download names only; the write permission in site-session.ts folds case on Windows alone.
 */
export function caseInsensitivePaths(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'win32' || platform === 'darwin';
}

/** Key for paths handed out but not created yet. Windows and macOS file names ignore letter case. */
export function reservationKey(p: string, platform: NodeJS.Platform = process.platform): string {
  const resolved = path.resolve(p);
  return caseInsensitivePaths(platform) ? resolved.toLowerCase() : resolved;
}

/** True when a file can be created in the folder (read-only folders and ACLs included). */
function isWritableDir(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.jellykit-${randomUUID()}.tmp`);
    writeFileSync(probe, '', { flag: 'wx' });
    unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

export interface DownloadEvents {
  changed: [records: DownloadRecord[]];
  finished: [record: DownloadRecord];
}

/** Saves files the site produces and keeps a short history of them. */
export class DownloadManager extends EventEmitter<DownloadEvents> {
  private records: DownloadRecord[];
  private readonly file: JsonFile<DownloadRecord[]>;
  /** Paths handed out to downloads that have not created their file yet (see reservationKey). */
  private reserved = new Set<string>();
  private lastDialogDir: string | null = null;
  private readonly autoSaves = new AutoSaveGuard();

  constructor(
    historyPath: string,
    private readonly settings: SettingsStore,
  ) {
    super();
    this.file = new JsonFile<DownloadRecord[]>(historyPath);
    const stored = this.file.read([]);
    this.records = (Array.isArray(stored) ? stored : [])
      .filter((r) => r && typeof r.id === 'string' && typeof r.path === 'string')
      // Without a path the save dialog was never answered: nothing was downloaded.
      .filter((r) => r.path !== '' || (r.state !== 'progressing' && r.state !== 'interrupted'))
      // A download that was in flight when the app closed did not finish.
      .map((r) => (r.state === 'progressing' ? { ...r, state: 'interrupted' as const } : r));
  }

  directory(): string {
    const custom = this.settings.value.downloads.directory;
    // A folder that exists but cannot be written to would make every download fail quietly.
    if (custom && isWritableDir(custom)) return custom;
    return app.getPath('downloads');
  }

  attach(ses: Session): void {
    ses.on('will-download', (_event, item, webContents) => this.onDownload(item, webContents));
  }

  private onDownload(item: DownloadItem, webContents: WebContents | undefined): void {
    const fileName = safeFileName(item.getFilename());
    const dir = this.directory();
    let target: string | null = null;
    // Only the site's own exports are saved without a question. A file from another origin,
    // a program or script, or one more file after a burst of them, goes through the dialog
    // whatever the setting says. The burst check comes last so it counts only silent saves.
    const chain = item.getURLChain();
    const ask =
      this.settings.value.downloads.askEachTime ||
      !isSiteDownload(chain.length ? chain : [item.getURL()]) ||
      isRiskyFileName(fileName) ||
      !this.autoSaves.take(Date.now());
    if (ask) {
      item.setSaveDialogOptions({ title: 'Save file', defaultPath: path.join(this.lastDialogDir ?? dir, fileName) });
    } else {
      target = uniquePath(dir, fileName, (p) => existsSync(p) || this.reserved.has(reservationKey(p)));
      this.reserved.add(reservationKey(target));
      item.setSavePath(target);
    }

    let sourcePath = '/';
    try {
      const u = new URL(webContents?.getURL() ?? '');
      if (u.origin === SITE_ORIGIN) sourcePath = u.pathname;
    } catch {
      /* keep the default */
    }

    const record: DownloadRecord = {
      id: randomUUID(),
      filename: fileName,
      path: target ?? '',
      mime: item.getMimeType(),
      bytes: item.getTotalBytes(),
      receivedBytes: 0,
      state: 'progressing',
      startedAt: Date.now(),
      finishedAt: null,
      sourcePath,
    };
    this.records.unshift(record);
    this.records = this.records.slice(0, MAX_HISTORY);
    // Written now, so a download still running when the app ends is listed as not finished.
    this.changed(true);

    item.on('updated', () => {
      record.receivedBytes = item.getReceivedBytes();
      // Stays 0 while the total size is unknown; it is filled in when the download is done.
      record.bytes = item.getTotalBytes();
      if (!record.path) record.path = item.getSavePath();
      this.changed(false);
    });
    item.once('done', (_e, state) => {
      if (target) this.reserved.delete(reservationKey(target));
      record.state = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';
      record.path = item.getSavePath() || record.path;
      if (record.path) {
        record.filename = path.basename(record.path);
        if (ask) this.lastDialogDir = path.dirname(record.path);
      }
      record.receivedBytes = item.getReceivedBytes();
      record.bytes = record.bytes || record.receivedBytes;
      record.finishedAt = Date.now();
      if (record.state === 'cancelled' && !record.path) {
        // The save dialog was dismissed: nothing happened, so keep it out of the history.
        this.records = this.records.filter((r) => r.id !== record.id);
      }
      this.changed(true);
      if (record.state !== 'cancelled') this.emit('finished', { ...record });
    });
  }

  private changed(persist: boolean): void {
    if (persist) this.file.write(this.records);
    this.emit('changed', this.list());
  }

  list(): DownloadRecord[] {
    return this.records.map((r) => ({ ...r, exists: r.state === 'completed' && !!r.path && existsSync(r.path) }));
  }

  private find(id: string): DownloadRecord | undefined {
    return this.records.find((r) => r.id === id);
  }

  async open(id: string): Promise<boolean> {
    const r = this.find(id);
    if (!r || r.state !== 'completed' || !existsSync(r.path)) return false;
    if (isRiskyFileName(r.path)) {
      // A program or script is never started from here; the user can run it from the folder.
      shell.showItemInFolder(r.path);
      return true;
    }
    return (await shell.openPath(r.path)) === '';
  }

  /**
   * Writes the history when the app ends or Windows logs off. Downloads still in flight are
   * stored as not finished, since nothing will complete them.
   */
  persistForQuit(): void {
    this.file.write(
      this.records
        // A download still waiting for its save dialog has no file; it leaves no entry.
        .filter((r) => !(r.state === 'progressing' && !r.path))
        .map((r) => (r.state === 'progressing' ? { ...r, state: 'interrupted' as const } : r)),
    );
  }

  show(id: string): boolean {
    const r = this.find(id);
    if (!r || !r.path || !existsSync(r.path)) return false;
    shell.showItemInFolder(r.path);
    return true;
  }

  /** Removes the entry from the history; the file itself is left alone. */
  remove(id: string): void {
    this.records = this.records.filter((r) => r.id !== id);
    this.changed(true);
  }

  clear(): void {
    this.records = this.records.filter((r) => r.state === 'progressing');
    this.changed(true);
  }

  async openFolder(): Promise<void> {
    await shell.openPath(this.directory());
  }
}
