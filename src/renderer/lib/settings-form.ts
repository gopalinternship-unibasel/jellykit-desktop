import type { DeepPartial, PermissionChoice, Settings, ShellTheme, StartPage } from '../../shared/types';

/**
 * The settings the Settings form owns, flattened to one value per field. Zoom, the last page
 * and the downloads folder are changed elsewhere. Kept free of React and of window.shell so
 * the unit tests can run it.
 */
export interface FormValues {
  askEachTime: boolean;
  autoSync: boolean;
  workOffline: boolean;
  startPage: StartPage;
  camera: PermissionChoice;
  microphone: PermissionChoice;
  clipboard: PermissionChoice;
  shellTheme: ShellTheme;
  globalToggle: string;
  siteAnalytics: boolean;
  devTools: boolean;
}

export type FormField = keyof FormValues;

export const toForm = (s: Settings): FormValues => ({
  askEachTime: s.downloads.askEachTime,
  autoSync: s.offline.autoSync,
  workOffline: s.offline.workOffline,
  startPage: s.startup.page,
  camera: s.permissions.camera,
  microphone: s.permissions.microphone,
  clipboard: s.permissions.clipboard,
  shellTheme: s.appearance.shellTheme,
  globalToggle: s.shortcuts.globalToggle ?? '',
  siteAnalytics: s.privacy.siteAnalytics,
  devTools: s.advanced.devTools,
});

/**
 * The patch that saves one field and nothing else, so that one setting can never hold back
 * another (an unfinished shortcut used to block every other change on the page).
 */
export function patchFor<K extends FormField>(field: K, value: FormValues[K]): DeepPartial<Settings> {
  const v = value as never;
  switch (field) {
    case 'askEachTime':
      return { downloads: { askEachTime: v } };
    case 'autoSync':
      return { offline: { autoSync: v } };
    case 'workOffline':
      return { offline: { workOffline: v } };
    case 'startPage':
      return { startup: { page: v } };
    case 'camera':
      return { permissions: { camera: v } };
    case 'microphone':
      return { permissions: { microphone: v } };
    case 'clipboard':
      return { permissions: { clipboard: v } };
    case 'shellTheme':
      return { appearance: { shellTheme: v } };
    case 'globalToggle':
      return { shortcuts: { globalToggle: (value as string) === '' ? null : v } };
    case 'siteAnalytics':
      return { privacy: { siteAnalytics: v } };
    case 'devTools':
      return { advanced: { devTools: v } };
    default:
      return {};
  }
}

/**
 * Whether a value that arrived from outside (another window, the menu) may replace what a
 * field shows: only when the field still shows what was last saved. Otherwise the person is in
 * the middle of changing it, and their change wins.
 */
export const shouldCopyExternal = <T>(shown: T, lastSaved: T, incoming: T): boolean => shown === lastSaved && incoming !== shown;

export interface SaveQueue {
  /** Remembers a field's new value and saves it after the delay, or sooner on flush. */
  queue<K extends FormField>(field: K, value: FormValues[K]): void;
  /** Saves every waiting change now. Called when the page goes away. */
  flush(): void;
}

/**
 * Collects changes for a short while, so that a select changed with the arrow keys does not
 * send every value it passes, and then saves each changed field on its own.
 */
export function createSaveQueue(save: <K extends FormField>(field: K, value: FormValues[K]) => void, delayMs: number): SaveQueue {
  const waiting = new Map<FormField, unknown>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const entries = [...waiting.entries()];
    waiting.clear();
    for (const [field, value] of entries) save(field, value as never);
  };

  return {
    queue(field, value) {
      waiting.set(field, value);
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}
