import { describe, expect, it } from 'vitest';
import {
  desktopOs,
  fileManagerName,
  keyLabel,
  osName,
  primaryKeyName,
  shortcut,
  shortcutLabel,
  showInFolderLabel,
  withShortcut,
} from '../../src/shared/platform';

describe('platform names', () => {
  it('maps every platform to one of the three systems', () => {
    expect(desktopOs('win32')).toBe('win32');
    expect(desktopOs('darwin')).toBe('darwin');
    expect(desktopOs('linux')).toBe('linux');
    expect(desktopOs('freebsd')).toBe('linux');
  });

  it('names the system and its programs', () => {
    expect([osName('win32'), osName('darwin'), osName('linux')]).toEqual(['Windows', 'macOS', 'Linux']);
    expect([fileManagerName('win32'), fileManagerName('darwin'), fileManagerName('linux')]).toEqual([
      'File Explorer',
      'Finder',
      'the file manager',
    ]);
    expect(showInFolderLabel('darwin')).toBe('Show in Finder');
    expect(showInFolderLabel('win32')).toBe('Show in folder');
    expect(primaryKeyName('darwin')).toBe('Command');
    expect(primaryKeyName('linux')).toBe('Ctrl');
  });
});

describe('keyLabel', () => {
  it('writes shortcuts the Windows and Linux way', () => {
    expect(keyLabel('CmdOrCtrl+Shift+L', 'win32')).toBe('Ctrl+Shift+L');
    expect(keyLabel('Shift+CmdOrCtrl+L', 'linux')).toBe('Ctrl+Shift+L');
    expect(keyLabel('Alt+Left', 'win32')).toBe('Alt+Left');
    expect(keyLabel('CmdOrCtrl+Plus', 'win32')).toBe('Ctrl+Plus');
    expect(keyLabel('Ctrl++', 'linux')).toBe('Ctrl+Plus');
    expect(keyLabel('F11', 'win32')).toBe('F11');
    expect(keyLabel('Super+Alt+J', 'win32')).toBe('Alt+Win+J');
    expect(keyLabel('Super+Alt+J', 'linux')).toBe('Alt+Super+J');
    expect(keyLabel('ctrl+alt+j', 'win32')).toBe('Ctrl+Alt+J');
  });

  it('writes shortcuts the Mac way, symbols in the order macOS uses', () => {
    expect(keyLabel('CmdOrCtrl+Shift+L', 'darwin')).toBe('⇧⌘L');
    expect(keyLabel('Ctrl+Cmd+F', 'darwin')).toBe('⌃⌘F');
    expect(keyLabel('Cmd+Alt+I', 'darwin')).toBe('⌥⌘I');
    expect(keyLabel('Cmd+[', 'darwin')).toBe('⌘[');
    expect(keyLabel('Cmd+Plus', 'darwin')).toBe('⌘+');
    expect(keyLabel('Cmd+-', 'darwin')).toBe('⌘-');
    expect(keyLabel('Alt+Left', 'darwin')).toBe('⌥←');
  });
});

describe('the app shortcuts', () => {
  it('follow each system', () => {
    expect(shortcut('back', 'darwin')).toBe('Cmd+[');
    expect(shortcut('back', 'win32')).toBe('Alt+Left');
    expect(shortcut('fullScreen', 'darwin')).toBe('Ctrl+Cmd+F');
    expect(shortcut('fullScreen', 'linux')).toBe('F11');
    expect(shortcutLabel('library', 'darwin')).toBe('⇧⌘L');
    expect(shortcutLabel('library', 'win32')).toBe('Ctrl+Shift+L');
    expect(withShortcut('Reload', 'reload', 'darwin')).toBe('Reload (⌘R)');
    expect(withShortcut('Reload', 'reload', 'linux')).toBe('Reload (Ctrl+R)');
  });

  it('keep the Windows shortcuts the app had before', () => {
    const before: Record<string, string> = {
      openFile: 'Ctrl+O',
      downloads: 'Ctrl+J',
      find: 'Ctrl+F',
      reload: 'Ctrl+R',
      reloadHard: 'Ctrl+Shift+R',
      zoomIn: 'Ctrl+Plus',
      zoomOut: 'Ctrl+-',
      zoomReset: 'Ctrl+0',
      fullScreen: 'F11',
      devTools: 'F12',
      back: 'Alt+Left',
      forward: 'Alt+Right',
      home: 'Alt+Home',
      searchTools: 'Ctrl+K',
      library: 'Ctrl+Shift+L',
      settings: 'Ctrl+,',
    };
    for (const [name, accel] of Object.entries(before)) {
      expect(shortcut(name as Parameters<typeof shortcut>[0], 'win32')).toBe(accel);
    }
  });
});
