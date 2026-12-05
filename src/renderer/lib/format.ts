import { fileManagerName, isMac, osName, primaryKeyName, showInFolderLabel } from '../../shared/platform';
import { withoutLanguage } from '../../shared/site-pages';
import type { DownloadRecord, LibraryStatus } from '../../shared/types';

const UNITS = ['bytes', 'KB', 'MB', 'GB'] as const;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 bytes';
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}

const numberFormat = new Intl.NumberFormat();
export const formatCount = (n: number): string => numberFormat.format(n);

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const timeOnly = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

export function formatWhen(ms: number | null, now = Date.now()): string {
  if (!ms) return 'Never';
  const day = (t: number) => new Date(t).toDateString();
  if (day(ms) === day(now)) return `Today, ${timeOnly.format(ms)}`;
  if (day(ms) === day(now - 86_400_000)) return `Yesterday, ${timeOnly.format(ms)}`;
  return dateTime.format(ms);
}

export type LibraryState = 'downloading' | 'ready' | 'update' | 'partial' | 'empty';

/** One word for the state of the offline library, shared by the toolbar and the Library page. */
export function libraryState(status: LibraryStatus): LibraryState {
  if (status.progress.running) return 'downloading';
  if (status.complete) {
    return status.liveBuildId && status.buildId && status.liveBuildId !== status.buildId ? 'update' : 'ready';
  }
  return status.routesCached > 0 ? 'partial' : 'empty';
}

export function progressPercent(status: LibraryStatus): number {
  const { done, total } = status.progress;
  if (total <= 0) return 0;
  return Math.max(0, Math.min(99, Math.floor((done / total) * 100)));
}

/**
 * Whether a new library status may change the per-tool "saved" flags enough to read the list
 * again: a download starts or ends, the copy becomes complete or not, files are removed, or
 * files change while no download runs. Growth during a download is left to the page's timer.
 */
export function toolsMayHaveChanged(previous: LibraryStatus, next: LibraryStatus): boolean {
  if (previous.progress.running !== next.progress.running || previous.complete !== next.complete) return true;
  if (next.files < previous.files) return true;
  return !next.progress.running && next.files !== previous.files;
}

/** The list of files that could not be saved is cut to this many entries by the main process (src/main/cache/library.ts). */
export const MISSING_LIST_CAP = 50;

/** Heading of the "could not be saved" list. A full list may have been cut, so it says so. */
export function missingSummary(listed: number): string {
  if (listed >= MISSING_LIST_CAP) return `At least ${formatCount(MISSING_LIST_CAP)} files could not be saved; the first ${formatCount(MISSING_LIST_CAP)} are listed`;
  return `${formatCount(listed)} file${listed === 1 ? '' : 's'} could not be saved`;
}

/**
 * The notice under a download that failed. It promises no automatic retry, since one happens
 * only in some settings, and points at the connection only when there is none.
 */
export function syncErrorNotice(error: string, online: boolean): string {
  const reason = error.trim().replace(/[.\s]+$/, '');
  return `The last download did not finish: ${reason}. ${online ? 'Try again.' : 'Check the connection and try again.'}`;
}

/** Readable tool label for the "Made with" column of Downloads, in English or any other language folder. */
export function downloadToolName(sourcePath: string): string {
  const stripped = withoutLanguage(sourcePath);
  const id = /^\/tools\/([^/]+)\/$/.exec(stripped)?.[1];
  if (id) return id.replace(/-/g, ' ');
  return stripped === '/' ? 'Home' : sourcePath;
}

/** The state line under a file on the Downloads page, or null when the file is simply there. */
export function downloadNote(record: DownloadRecord): string | null {
  if (record.state === 'progressing') {
    // bytes stays 0 while the total size is unknown (a stream without a length).
    if (record.bytes > 0) return `Saving, ${Math.min(100, Math.floor((record.receivedBytes / record.bytes) * 100))}%`;
    return record.receivedBytes > 0 ? `Saving, ${formatBytes(record.receivedBytes)}` : 'Saving';
  }
  if (record.state === 'cancelled') return 'Cancelled';
  if (record.state === 'interrupted') return 'Did not finish';
  if (record.exists === false) return 'Moved or deleted';
  return null;
}

/**
 * A short message for a failed request to the main process. Electron wraps the original
 * message as "Error invoking remote method 'x': Error: ..."; only the original is shown.
 */
export function describeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const message = raw.replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^(\w*Error):\s*/, '').trim();
  return message || 'Something went wrong';
}

/**
 * The system and its processor for the About and Contact pages. On Windows it is the text the
 * main process reports, "win32 x64", as before. On macOS and Linux it reads e.g. "macOS (arm64)":
 * the system's name comes from the shell's own platform and the architecture is the last word
 * of the reported text ("darwin arm64"). Without one, only the name is shown.
 */
export function systemLabel(platform: string, appInfoPlatform: string): string {
  if (platform === 'win32') return appInfoPlatform;
  const words = appInfoPlatform.trim().split(/\s+/);
  const arch = words.length > 1 ? words[words.length - 1] : '';
  return arch ? `${osName(platform)} (${arch})` : osName(platform);
}

/**
 * How a shortened path writes the home folder: %USERPROFILE% on Windows, which File Explorer and
 * the Run dialog expand to the user's folder, and "~" on macOS and Linux, as their shells do.
 */
export function homeSymbol(platform: string): string {
  return platform === 'win32' ? '%USERPROFILE%' : '~';
}

/**
 * A folder path with the home directory written as homeSymbol(platform), so that a path shown
 * on a page cannot give away the person's user name when it is copied into a public place such
 * as an issue. It knows the layouts of the three systems: C:\Users\name, /Users/name,
 * /home/name (also /var/home/name on image-based Linux systems) and /root. Whatever follows
 * the home directory is kept as it is. A path outside a home directory is returned unchanged.
 */
export function shortenHome(path: string, platform: string): string {
  const symbol = homeSymbol(platform);
  return path.replace(/^(?:[A-Za-z]:[\\/]+Users[\\/]+[^\\/]+|\/Users\/[^/]+|\/(?:var\/)?home\/[^/]+|\/root)(?=[\\/]|$)/i, () => symbol);
}

/** The sentence of the Contact page that says what the symbol in a shortened path stands for. */
export function homeSymbolNote(platform: string): string {
  return platform === 'win32'
    ? 'In the data folder, %USERPROFILE% stands for your user folder, so that your user name is not in the text.'
    : 'In the data folder, ~ stands for your home folder, so that your user name is not in the text.';
}

/** What a person sends files to the app from: "Windows" as before, "Finder" or "the file manager". */
export function fileSourceName(platform: string): string {
  return platform === 'win32' ? osName(platform) : fileManagerName(platform);
}

/**
 * The accessible name of the Downloads page's button that shows a file in its folder: the
 * button's label with the file name after "Show". Put together as a template, so that a file
 * name with "$&" or "$'" in it is read as it is written.
 */
export function showInFolderAria(filename: string, platform: string): string {
  return `Show ${filename} ${showInFolderLabel(platform).replace(/^Show /, '')}`;
}

/** What the Downloads folder setting reads while no folder has been chosen. */
export function defaultDownloadsText(platform: string): string {
  return platform === 'win32' ? 'Your Windows Downloads folder' : 'Your Downloads folder';
}

/** The line under the zoom setting. */
export function zoomHint(percent: number, platform: string): string {
  return `${percent}%. Change it with ${primaryKeyName(platform)} and plus or minus.`;
}

/**
 * The hint for the shortcut field. Electron accepts Command and Option as modifier names, which
 * is how a Mac user thinks of those keys.
 */
export function shortcutHelp(platform: string): string {
  const example = isMac(platform) ? 'Command+Option+J' : 'Ctrl+Alt+J';
  return `Write a modifier and a key joined with plus signs, for example ${example}.`;
}
