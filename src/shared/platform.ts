/**
 * What differs between Windows, macOS and Linux in what the app shows: the system's name, the
 * keyboard shortcuts and how they are written, and the names of the system's own programs.
 * Shared by the main process (process.platform) and the shell interface (shell.platform), so
 * that menus, tooltips and texts always agree.
 */

/** The three systems the app is built for. Any other platform is treated like Linux. */
export type DesktopOs = 'win32' | 'darwin' | 'linux';

export function desktopOs(platform: string): DesktopOs {
  return platform === 'win32' || platform === 'darwin' ? platform : 'linux';
}

export const isMac = (platform: string): boolean => platform === 'darwin';

/** "Windows", "macOS" or "Linux". */
export function osName(platform: string): string {
  switch (desktopOs(platform)) {
    case 'win32':
      return 'Windows';
    case 'darwin':
      return 'macOS';
    default:
      return 'Linux';
  }
}

/** The program that shows folders: "File Explorer", "Finder" or "the file manager". */
export function fileManagerName(platform: string): string {
  switch (desktopOs(platform)) {
    case 'win32':
      return 'File Explorer';
    case 'darwin':
      return 'Finder';
    default:
      return 'the file manager';
  }
}

/** The label of the action that shows a file in its folder. */
export function showInFolderLabel(platform: string): string {
  return isMac(platform) ? 'Show in Finder' : 'Show in folder';
}

/** The name of the key that most shortcuts use, for sentences: "Ctrl" or "Command". */
export function primaryKeyName(platform: string): string {
  return isMac(platform) ? 'Command' : 'Ctrl';
}

/**
 * The app's own keyboard shortcuts, as Electron accelerators. Where a system has its own
 * convention the shortcut differs: on a Mac, Option with the arrow keys moves the caret by
 * word in every text field, F11 shows the desktop and the menu bar is always visible.
 */
const SHORTCUTS = {
  openFile: { mac: 'Cmd+O', other: 'Ctrl+O' },
  downloads: { mac: 'Cmd+Shift+J', other: 'Ctrl+J' },
  find: { mac: 'Cmd+F', other: 'Ctrl+F' },
  reload: { mac: 'Cmd+R', other: 'Ctrl+R' },
  reloadHard: { mac: 'Cmd+Shift+R', other: 'Ctrl+Shift+R' },
  zoomIn: { mac: 'Cmd+Plus', other: 'Ctrl+Plus' },
  zoomOut: { mac: 'Cmd+-', other: 'Ctrl+-' },
  zoomReset: { mac: 'Cmd+0', other: 'Ctrl+0' },
  fullScreen: { mac: 'Ctrl+Cmd+F', other: 'F11' },
  devTools: { mac: 'Alt+Cmd+I', other: 'F12' },
  back: { mac: 'Cmd+[', other: 'Alt+Left' },
  forward: { mac: 'Cmd+]', other: 'Alt+Right' },
  home: { mac: 'Cmd+Shift+H', other: 'Alt+Home' },
  searchTools: { mac: 'Cmd+K', other: 'Ctrl+K' },
  library: { mac: 'Cmd+Shift+L', other: 'Ctrl+Shift+L' },
  settings: { mac: 'Cmd+,', other: 'Ctrl+,' },
  closeWindow: { mac: 'Cmd+W', other: 'Ctrl+W' },
  paste: { mac: 'Cmd+V', other: 'Ctrl+V' },
} as const;

export type ShortcutName = keyof typeof SHORTCUTS;

/** The accelerator of one of the app's shortcuts on the given system. */
export function shortcut(name: ShortcutName, platform: string): string {
  const s = SHORTCUTS[name];
  return isMac(platform) ? s.mac : s.other;
}

const MAC_MODIFIERS: Record<string, string> = {
  control: '⌃',
  ctrl: '⌃',
  alt: '⌥',
  option: '⌥',
  altgr: '⌥',
  shift: '⇧',
  cmd: '⌘',
  command: '⌘',
  cmdorctrl: '⌘',
  commandorcontrol: '⌘',
  meta: '⌘',
  super: '⌘',
};
/** The order macOS writes its modifier symbols in. */
const MAC_ORDER = ['⌃', '⌥', '⇧', '⌘'];

const PC_MODIFIERS: Record<string, string> = {
  control: 'Ctrl',
  ctrl: 'Ctrl',
  cmdorctrl: 'Ctrl',
  commandorcontrol: 'Ctrl',
  cmd: 'Ctrl',
  command: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  altgr: 'AltGr',
  shift: 'Shift',
};
const PC_ORDER = ['Ctrl', 'Alt', 'AltGr', 'Shift', 'Win', 'Super', 'Meta'];

const MAC_KEYS: Record<string, string> = {
  plus: '+',
  left: '←',
  right: '→',
  up: '↑',
  down: '↓',
  enter: '↩',
  return: '↩',
  escape: 'Esc',
  esc: 'Esc',
  backspace: '⌫',
  delete: '⌦',
  tab: '⇥',
  space: 'Space',
};
const PC_KEYS: Record<string, string> = { plus: 'Plus', esc: 'Esc', escape: 'Esc', return: 'Enter' };

/**
 * An accelerator written the way the system writes shortcuts: "⇧⌘L" on a Mac, "Ctrl+Shift+L"
 * on Windows and Linux. Accepts Electron's spelling ("CmdOrCtrl+Shift+L", "Alt+Left").
 */
export function keyLabel(accelerator: string, platform: string): string {
  const parts = accelerator.split('+');
  // "Ctrl+Plus" may also be written "Ctrl++": an empty last part is the plus key.
  if (parts.length > 1 && parts[parts.length - 1] === '' && parts[parts.length - 2] === '') parts.splice(-2, 2, 'Plus');
  const key = parts.pop() ?? '';
  const mac = isMac(platform);
  const table = mac ? MAC_MODIFIERS : PC_MODIFIERS;
  const winKey = desktopOs(platform) === 'win32' ? 'Win' : 'Super';
  const mods = parts.map((m) => table[m.toLowerCase()] ?? (mac ? m : /^(super|meta)$/i.test(m) ? winKey : m));
  const order = mac ? MAC_ORDER : PC_ORDER;
  const sorted = [...new Set(mods)].sort((a, b) => rank(order, a) - rank(order, b));
  const keyName = (mac ? MAC_KEYS : PC_KEYS)[key.toLowerCase()] ?? (key.length === 1 ? key.toUpperCase() : key);
  return mac ? sorted.join('') + keyName : [...sorted, keyName].join('+');
}

function rank(order: readonly string[], value: string): number {
  const i = order.indexOf(value);
  return i === -1 ? order.length : i;
}

/** A shortcut of the app written for the system, e.g. "⌘[" or "Alt+Left". */
export function shortcutLabel(name: ShortcutName, platform: string): string {
  return keyLabel(shortcut(name, platform), platform);
}

/** A label with its shortcut in brackets, for tooltips: "Back (⌘[)", "Back (Alt+Left)". */
export function withShortcut(label: string, name: ShortcutName, platform: string): string {
  return `${label} (${shortcutLabel(name, platform)})`;
}
