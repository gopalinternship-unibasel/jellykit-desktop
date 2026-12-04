import type { DeepPartial, PermissionChoice, Settings, ShellTheme, StartPage } from './types';

export const DEFAULT_SETTINGS: Settings = {
  downloads: { askEachTime: false, directory: null },
  offline: { autoSync: true, workOffline: false },
  startup: { page: 'home', lastPath: null },
  permissions: { camera: 'ask', microphone: 'ask', clipboard: 'ask' },
  appearance: { shellTheme: 'match-site', zoom: 1 },
  shortcuts: { globalToggle: null },
  privacy: { siteAnalytics: true },
  advanced: { devTools: false },
};

const CHOICES: PermissionChoice[] = ['ask', 'allow', 'deny'];
const START_PAGES: StartPage[] = ['home', 'last', 'recent', 'favorites'];
const THEMES: ShellTheme[] = ['match-site', 'system', 'light', 'dark'];

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/** A site path such as "/tools/pdf-merge/": starts with one slash, no scheme, no backslash. */
export function isSitePath(v: unknown): v is string {
  return typeof v === 'string' && /^\/(?!\/)[^\\\s]*$/.test(v) && v.length < 2048;
}

/**
 * The modifiers a global shortcut may use on Windows and Linux: the list of version 1.3, kept
 * as it was. Electron would take Command, Cmd and Meta there too, but reads them as the Windows
 * or Super key, and Option as Alt, which a PC user who writes those names would not expect.
 */
const PC_MODIFIERS = ['Control', 'Ctrl', 'Alt', 'Shift', 'Super', 'CommandOrControl', 'CmdOrCtrl'];
/**
 * On a Mac the names of its own keys are accepted as well: Command, Cmd and Meta for the
 * Command key and Option for Alt. AltGr is refused on every system: the listeners of global
 * shortcuts ignore it, so a shortcut with AltGr would register the bare key.
 */
const MAC_MODIFIERS = [...PC_MODIFIERS, 'Option', 'Meta', 'Command', 'Cmd'];
const modifiersFor = (platform?: string) => (platform === 'darwin' ? MAC_MODIFIERS : PC_MODIFIERS);
const NAMED_KEYS = ['Space', 'Tab', 'Home', 'End', 'PageUp', 'PageDown', 'Insert', 'Delete'];
const canonical = (names: string[]) => new Map(names.map((n) => [n.toLowerCase(), n]));
const KEY_NAMES = canonical(NAMED_KEYS);

/**
 * Brings typed shortcut text into the form isAccelerator accepts: the parts are trimmed,
 * modifiers are matched without regard to case and written as Electron spells them, and the
 * key is upper case ("ctrl + alt + j" becomes "Ctrl+Alt+J"; named keys such as "pageup"
 * become "PageUp"). Parts it does not recognise are kept, trimmed, so validation still fails.
 * `platform` is the system the shortcut is for: only the modifiers valid there are rewritten,
 * so on Windows and Linux "cmd+j" stays "cmd+J", as in version 1.3. Without it the Windows and
 * Linux rules apply.
 */
export function normalizeAccelerator(text: string, platform?: string): string {
  if (text.trim() === '') return '';
  const modifierNames = canonical(modifiersFor(platform));
  const parts = text.split('+').map((p) => p.trim());
  const last = parts.length - 1;
  return parts
    .map((part, i) => {
      if (i < last) return modifierNames.get(part.toLowerCase()) ?? part;
      return KEY_NAMES.get(part.toLowerCase()) ?? part.toUpperCase();
    })
    .join('+');
}

/**
 * An Electron accelerator made of at least one modifier and one key, e.g. "Control+Alt+J".
 * `platform` is the system the shortcut is for; without it the Windows and Linux rules apply.
 */
export function isAccelerator(v: unknown, platform?: string): v is string {
  if (typeof v !== 'string' || v.length > 40) return false;
  const parts = v.split('+');
  if (parts.length < 2) return false;
  const key = parts[parts.length - 1]!;
  const modifiers = parts.slice(0, -1);
  const allowed = modifiersFor(platform);
  if (!modifiers.every((m) => allowed.includes(m))) return false;
  if (!modifiers.some((m) => m !== 'Shift')) return false;
  return /^([A-Z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Tab|Home|End|PageUp|PageDown|Insert|Delete)$/.test(key);
}

/** The stored form of a shortcut: normalised, or null when it is not a valid accelerator. */
function acceleratorOrNull(v: unknown, platform?: string): string | null {
  if (typeof v !== 'string') return null;
  const normal = normalizeAccelerator(v, platform);
  return isAccelerator(normal, platform) ? normal : null;
}

/**
 * Returns a complete, valid settings object built from untrusted input laid over `base`.
 * Unknown keys are dropped and invalid values keep the base value. `platform` decides which
 * shortcut modifiers are valid (see isAccelerator).
 */
export function sanitizeSettings(input: unknown, base: Settings = DEFAULT_SETTINGS, platform?: string): Settings {
  const i = obj(input);
  const downloads = obj(i.downloads);
  const offline = obj(i.offline);
  const startup = obj(i.startup);
  const permissions = obj(i.permissions);
  const appearance = obj(i.appearance);
  const shortcuts = obj(i.shortcuts);
  const privacy = obj(i.privacy);
  const advanced = obj(i.advanced);

  const dir = downloads.directory;
  const zoom = appearance.zoom;
  const toggle = shortcuts.globalToggle;
  const last = startup.lastPath;

  return {
    downloads: {
      askEachTime: bool(downloads.askEachTime, base.downloads.askEachTime),
      directory:
        dir === null ? null : typeof dir === 'string' && dir.length > 0 && dir.length < 1024 ? dir : base.downloads.directory,
    },
    offline: {
      autoSync: bool(offline.autoSync, base.offline.autoSync),
      workOffline: bool(offline.workOffline, base.offline.workOffline),
    },
    startup: {
      page: oneOf(startup.page, START_PAGES, base.startup.page),
      lastPath: last === null ? null : isSitePath(last) ? last : base.startup.lastPath,
    },
    permissions: {
      camera: oneOf(permissions.camera, CHOICES, base.permissions.camera),
      microphone: oneOf(permissions.microphone, CHOICES, base.permissions.microphone),
      // Added after the first release: a settings file written before it has no value, and the
      // base may be such an older object too, so 'ask' is the last fallback.
      clipboard: oneOf(permissions.clipboard, CHOICES, base.permissions.clipboard ?? 'ask'),
    },
    appearance: {
      shellTheme: oneOf(appearance.shellTheme, THEMES, base.appearance.shellTheme),
      zoom: typeof zoom === 'number' && Number.isFinite(zoom) ? Math.min(3, Math.max(0.5, zoom)) : base.appearance.zoom,
    },
    shortcuts: {
      globalToggle: toggle === null ? null : (acceleratorOrNull(toggle, platform) ?? base.shortcuts.globalToggle),
    },
    privacy: {
      siteAnalytics: bool(privacy.siteAnalytics, base.privacy.siteAnalytics),
    },
    advanced: {
      devTools: bool(advanced.devTools, base.advanced.devTools),
    },
  };
}

/** Applies a partial update to current settings and validates the result. */
export function applySettingsPatch(current: Settings, patch: DeepPartial<Settings>, platform?: string): Settings {
  const merged: Record<string, unknown> = {};
  const p = obj(patch);
  for (const key of Object.keys(current) as Array<keyof Settings>) {
    merged[key] = { ...current[key], ...obj(p[key]) };
  }
  return sanitizeSettings(merged, current, platform);
}
