/** Types shared by the main process, the preloads and the shell interface. */

export interface CatalogTool {
  id: string;
  name: string;
  description: string;
  /** Category slug, for example "pdf". */
  category: string;
  /** Site path, for example "/tools/merge-pdf/". */
  path: string;
}

export interface CatalogCategory {
  slug: string;
  name: string;
  count: number;
}

export interface Catalog {
  categories: CatalogCategory[];
  tools: CatalogTool[];
}

export interface ToolRow extends CatalogTool {
  categoryName: string;
  /** True when the tool's page is in the offline library. */
  offline: boolean;
}

/** 'pack' is the download of the English pack from GitHub, before the files are saved. */
export type SyncPhase = 'idle' | 'pack' | 'listing' | 'downloading' | 'finishing' | 'done' | 'error' | 'cancelled';

export interface SyncProgress {
  running: boolean;
  phase: SyncPhase;
  /** Files handled so far and files known so far (the total grows while files are scanned). */
  done: number;
  total: number;
  /** Bytes downloaded in this run. */
  bytes: number;
  failed: number;
  current: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  error: string | null;
  /** Files taken from the English pack, and files asked of the site, in this run. */
  fromPack: number;
  fromSite: number;
}

/** What the running download does, for its labels. */
export interface LibraryTask {
  /** 'english': the English pages from GitHub; 'language': another language from the site; 'update': a newer version of the saved languages. */
  kind: 'english' | 'language' | 'update';
  /** The language being added, for 'language'. */
  language: string | null;
}

export interface LibraryStatus {
  /** Build of the site that the last completed download captured. */
  buildId: string | null;
  /** Latest build seen on the network. */
  liveBuildId: string | null;
  syncedAt: number | null;
  /** True when the last download finished without a failed file. */
  complete: boolean;
  routesTotal: number;
  routesCached: number;
  files: number;
  /** Uncompressed size of the cached files and their size on disk. */
  bytes: number;
  diskBytes: number;
  /** Files that could not be downloaded in the last run (at most 50 are kept). */
  missing: string[];
  /** Languages the saved copy holds ('en' for English), and every language the site offered at the last download. */
  languages: string[];
  siteLanguages: string[];
  /** Where the saved English pages came from: the English pack on GitHub, or the site. */
  englishFrom: 'github' | 'site' | null;
  /** What the running download does, or null. */
  task: LibraryTask | null;
  /**
   * The site has a newer version than the saved copy, and the English pack on GitHub has not
   * caught up yet; the copy is updated when it has.
   */
  waitingForPack: boolean;
  online: boolean;
  workOffline: boolean;
  autoSync: boolean;
  progress: SyncProgress;
}

export type DownloadState = 'progressing' | 'completed' | 'cancelled' | 'interrupted';

export interface DownloadRecord {
  id: string;
  filename: string;
  path: string;
  mime: string;
  bytes: number;
  receivedBytes: number;
  state: DownloadState;
  startedAt: number;
  finishedAt: number | null;
  /** Site path of the tool that produced the file. */
  sourcePath: string;
  /** Filled in when the list is read: whether the file is still on disk. */
  exists?: boolean;
}

export type PermissionChoice = 'ask' | 'allow' | 'deny';
export type StartPage = 'home' | 'last' | 'recent' | 'favorites';
export type ShellTheme = 'match-site' | 'system' | 'light' | 'dark';

export interface Settings {
  downloads: {
    /** Show a save dialog for every file instead of saving straight to the folder. */
    askEachTime: boolean;
    /** Null means the operating system's Downloads folder. */
    directory: string | null;
  };
  offline: {
    /** Keep the offline library up to date automatically. */
    autoSync: boolean;
    /** Never use the network for the site's files. */
    workOffline: boolean;
  };
  startup: {
    page: StartPage;
    lastPath: string | null;
  };
  permissions: {
    camera: PermissionChoice;
    microphone: PermissionChoice;
    clipboard: PermissionChoice;
  };
  appearance: {
    shellTheme: ShellTheme;
    /** Zoom factor of the site view, 0.5 to 3. */
    zoom: number;
  };
  shortcuts: {
    /** Electron accelerator that shows or hides the window from anywhere, or null. */
    globalToggle: string | null;
  };
  privacy: {
    /** Let the site load its own page-view analytics (analytics.jellykit.site), as it does in a browser. */
    siteAnalytics: boolean;
  };
  advanced: {
    devTools: boolean;
  };
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export interface FindState {
  active: boolean;
  matches: number;
  current: number;
}

export interface NavState {
  url: string;
  /** Site path, or null when the view shows something that is not a site page. */
  path: string | null;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  zoom: number;
  fullScreen: boolean;
  maximized: boolean;
  focused: boolean;
  theme: 'light' | 'dark';
  find: FindState;
}

export interface Toast {
  id: string;
  kind: 'download' | 'info' | 'error';
  text: string;
  /** Optional follow-up the toolbar can offer. */
  action?: { label: string; command: 'download:show' | 'download:open' | 'panel:library' | 'panel:downloads' | 'library:addLanguage'; arg?: string };
}

export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  userData: string;
  site: {
    origin: string;
    name: string;
  };
  /** Where to write about the app, or null while no address has been set. */
  contact: { label: string; href: string } | null;
}

export interface CaptureSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  /** PNG data URL. */
  thumbnail: string;
  appIcon: string | null;
}

export interface PickerRequest {
  requestId: string;
  /**
   * True when the page asked for sound along with the picture. The picker offers the system's
   * sound only where Electron can record it (Windows); elsewhere the recording has no system
   * sound and the picker says so.
   */
  audioRequested: boolean;
  sources: CaptureSource[];
}

export type PanelRoute = 'library' | 'downloads' | 'settings' | 'privacy' | 'contact' | 'about';
