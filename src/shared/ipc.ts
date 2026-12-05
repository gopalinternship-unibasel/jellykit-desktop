import type {
  AppInfo,
  Catalog,
  DeepPartial,
  DownloadRecord,
  LibraryStatus,
  NavState,
  PanelRoute,
  PickerRequest,
  Settings,
  Toast,
  ToolRow,
} from './types';

/**
 * Request/response channels the shell interface may call. The preload only forwards
 * channels listed here, and the main process only answers frames served from app://shell.
 */
export interface InvokeMap {
  'nav:state': { args: []; result: NavState };
  'nav:back': { args: []; result: void };
  'nav:forward': { args: []; result: void };
  'nav:reload': { args: []; result: void };
  'nav:home': { args: []; result: void };
  /** Open a site path in the main window. */
  'nav:go': { args: [path: string]; result: void };
  'menu:popup': { args: [pos: { x: number; y: number }]; result: void };
  'window:minimize': { args: []; result: void };
  'window:toggleMaximize': { args: []; result: void };
  'window:close': { args: []; result: void };
  'find:query': { args: [text: string, opts: { forward: boolean; findNext: boolean }]; result: void };
  'find:stop': { args: []; result: void };
  'library:status': { args: []; result: LibraryStatus };
  'library:sync': { args: [opts: { force: boolean }]; result: void };
  'library:cancel': { args: []; result: void };
  'library:clear': { args: []; result: void };
  /** Save the pages of a language (its two-letter code) for offline use. */
  'library:addLanguage': { args: [language: string]; result: void };
  /** Remove the saved pages of a language other than English. */
  'library:removeLanguage': { args: [language: string]; result: void };
  'library:tools': { args: []; result: ToolRow[] };
  'catalog:get': { args: []; result: Catalog };
  'downloads:list': { args: []; result: DownloadRecord[] };
  'downloads:open': { args: [id: string]; result: boolean };
  'downloads:show': { args: [id: string]; result: boolean };
  'downloads:remove': { args: [id: string]; result: void };
  'downloads:clear': { args: []; result: void };
  'downloads:openFolder': { args: []; result: void };
  'settings:get': { args: []; result: Settings };
  'settings:set': { args: [patch: DeepPartial<Settings>]; result: Settings };
  'settings:chooseDownloadDir': { args: []; result: string | null };
  'app:info': { args: []; result: AppInfo };
  'app:openExternal': { args: [url: string]; result: boolean };
  'app:openPanel': { args: [route: PanelRoute]; result: void };
  'app:openFiles': { args: []; result: void };
  'app:showDataFolder': { args: []; result: void };
  'site:clearData': { args: []; result: void };
  'picker:request': { args: [requestId: string]; result: PickerRequest | null };
  'picker:choose': { args: [requestId: string, sourceId: string | null, withAudio: boolean]; result: void };
}

/** Events the main process pushes to the shell interface. */
export interface EventMap {
  'nav:state': NavState;
  'library:status': LibraryStatus;
  'downloads:changed': DownloadRecord[];
  'settings:changed': Settings;
  toast: Toast;
  'find:focus': null;
  /** F6 in the site view moved keyboard focus to the toolbar; focus its first control. */
  'toolbar:focus': null;
  'panel:route': PanelRoute;
}

export type InvokeChannel = keyof InvokeMap;
export type EventChannel = keyof EventMap;

export const INVOKE_CHANNELS: readonly InvokeChannel[] = [
  'nav:state',
  'nav:back',
  'nav:forward',
  'nav:reload',
  'nav:home',
  'nav:go',
  'menu:popup',
  'window:minimize',
  'window:toggleMaximize',
  'window:close',
  'find:query',
  'find:stop',
  'library:status',
  'library:sync',
  'library:cancel',
  'library:clear',
  'library:addLanguage',
  'library:removeLanguage',
  'library:tools',
  'catalog:get',
  'downloads:list',
  'downloads:open',
  'downloads:show',
  'downloads:remove',
  'downloads:clear',
  'downloads:openFolder',
  'settings:get',
  'settings:set',
  'settings:chooseDownloadDir',
  'app:info',
  'app:openExternal',
  'app:openPanel',
  'app:openFiles',
  'app:showDataFolder',
  'site:clearData',
  'picker:request',
  'picker:choose',
];

export const EVENT_CHANNELS: readonly EventChannel[] = [
  'nav:state',
  'library:status',
  'downloads:changed',
  'settings:changed',
  'toast',
  'find:focus',
  'toolbar:focus',
  'panel:route',
];

/** The API the shell preload exposes as `window.shell`. */
export interface ShellApi {
  invoke<C extends InvokeChannel>(channel: C, ...args: InvokeMap[C]['args']): Promise<InvokeMap[C]['result']>;
  on<C extends EventChannel>(channel: C, listener: (payload: EventMap[C]) => void): () => void;
  platform: string;
}

/** Channels between the main process and the site view's preload. Kept deliberately tiny. */
export const SITE_CHANNELS = {
  /** preload -> main: the site's current theme ("light" | "dark"). */
  theme: 'site:theme',
  /** main -> preload: files to hand to the page as if the user had dropped them. */
  openFiles: 'site:open-files',
  /** preload -> main: open a page of the app ("contact" | "privacy" | "settings"). */
  openPanel: 'site:open-panel',
} as const;

export interface InjectedFile {
  name: string;
  type: string;
  lastModified: number;
  data: Uint8Array;
}
