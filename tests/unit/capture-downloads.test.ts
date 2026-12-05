import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {},
  shell: {},
  dialog: {},
  net: {},
  BrowserWindow: {},
  desktopCapturer: {},
  systemPreferences: {},
}));

import { offlinePageHtml } from '../../src/main/cache/offline-page';
import { shortcutLabel } from '../../src/shared/platform';
import {
  captureStreams,
  chooserVerdict,
  clipboardPromptDetail,
  initialChooserOrder,
  isWaylandSession,
  lateChooserVerdict,
  systemAudioAvailable,
} from '../../src/main/site-session';

describe('system audio in screen recordings', () => {
  it('is recorded on Windows only', () => {
    expect(systemAudioAvailable('win32')).toBe(true);
    expect(systemAudioAvailable('darwin')).toBe(false);
    expect(systemAudioAvailable('linux')).toBe(false);
  });

  it('adds the loopback device only on Windows and only when chosen', () => {
    const source = { id: 'screen:1:0' };
    expect(captureStreams(source, true, 'win32')).toEqual({ video: source, audio: 'loopback' });
    expect(captureStreams(source, false, 'win32')).toEqual({ video: source });
    // Elsewhere the page gets the picture alone, whatever was ticked.
    expect(captureStreams(source, true, 'darwin')).toEqual({ video: source });
    expect(captureStreams(source, true, 'linux')).toEqual({ video: source });
  });
});

describe('Wayland sessions', () => {
  // The same test as WebRTC's IsRunningUnderWayland, which decides whether the screen capturer
  // asks the system's own dialog for the sources.
  it('need both the Wayland session type and the Wayland display, on Linux', () => {
    expect(isWaylandSession('linux', { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' })).toBe(true);
    expect(isWaylandSession('linux', { XDG_SESSION_TYPE: 'wayland' })).toBe(false);
    expect(isWaylandSession('linux', { WAYLAND_DISPLAY: 'wayland-0' })).toBe(false);
    expect(isWaylandSession('linux', { XDG_SESSION_TYPE: 'x11', WAYLAND_DISPLAY: 'wayland-0' })).toBe(false);
    expect(isWaylandSession('linux', {})).toBe(false);
  });

  it('count a Wayland display that is set but empty, as WebRTC does', () => {
    expect(isWaylandSession('linux', { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: '' })).toBe(true);
  });

  it('compare the session type by its start and in its letter case, as WebRTC does', () => {
    expect(isWaylandSession('linux', { XDG_SESSION_TYPE: 'Wayland', WAYLAND_DISPLAY: 'wayland-0' })).toBe(false);
    expect(isWaylandSession('linux', { XDG_SESSION_TYPE: 'WAYLAND', WAYLAND_DISPLAY: 'wayland-0' })).toBe(false);
    expect(isWaylandSession('linux', { XDG_SESSION_TYPE: 'wayland-test', WAYLAND_DISPLAY: 'wayland-0' })).toBe(true);
  });

  it('are never seen on Windows or macOS', () => {
    const both = { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' };
    expect(isWaylandSession('darwin', both)).toBe(false);
    expect(isWaylandSession('win32', both)).toBe(false);
  });
});

describe('capture safeguard', () => {
  it('stops a page at once on Windows when the chooser was not reached', () => {
    expect(initialChooserOrder('win32')).toBe('known');
    expect(chooserVerdict('known', false)).toEqual({ action: 'stop', order: 'known' });
    expect(chooserVerdict('known', true)).toEqual({ action: 'fine', order: 'known' });
  });

  it('waits on macOS and Linux until a request has reached the chooser at once', () => {
    for (const platform of ['darwin', 'linux']) {
      let order = initialChooserOrder(platform);
      expect(order).toBe('unconfirmed');
      // Before the order is seen, a request that did not reach the chooser is looked at again later.
      expect(chooserVerdict(order, false).action).toBe('wait');
      // A real recording that reaches the chooser at once confirms the order for the run...
      const seen = chooserVerdict(order, true);
      expect(seen).toEqual({ action: 'fine', order: 'known' });
      order = seen.order;
      // ...after which the page is stopped at once, as on Windows.
      expect(chooserVerdict(order, false).action).toBe('stop');
    }
  });

  it('keeps waiting for the run once the chooser was seen to come late', () => {
    expect(chooserVerdict('late', false)).toEqual({ action: 'wait', order: 'late' });
    expect(chooserVerdict('late', true)).toEqual({ action: 'fine', order: 'late' });
  });

  it('lets a request through on the second look only when its chooser call came', () => {
    // One request, its chooser came late: fine, and the run keeps waiting from now on.
    expect(lateChooserVerdict('unconfirmed', 1, 1)).toEqual({ stop: false, order: 'late' });
    expect(lateChooserVerdict('late', 1, 1)).toEqual({ stop: false, order: 'late' });
    // No chooser call at all: the page took the old "desktop" path.
    expect(lateChooserVerdict('unconfirmed', 0, 1)).toEqual({ stop: true, order: 'unconfirmed' });
    expect(lateChooserVerdict('late', 0, 1)).toEqual({ stop: true, order: 'late' });
  });

  it('is not fooled by a getDisplayMedia call sent right after a "desktop" capture', () => {
    // Request A ("desktop", no chooser) and then B (getDisplayMedia, reaches the chooser at once).
    // B confirms the order, so A is stopped on its second look.
    let order = initialChooserOrder('darwin');
    expect(chooserVerdict(order, false).action).toBe('wait'); // A
    order = chooserVerdict(order, true).order; // B
    expect(lateChooserVerdict(order, 1, 2).stop).toBe(true);
    // The same pair once the chooser was seen to come late: two grants, one chooser call.
    expect(lateChooserVerdict('late', 1, 2)).toEqual({ stop: true, order: 'late' });
    expect(lateChooserVerdict('unconfirmed', 1, 2)).toEqual({ stop: true, order: 'unconfirmed' });
    // Two real recordings whose choosers both came late are both fine.
    expect(lateChooserVerdict('late', 2, 2).stop).toBe(false);
  });
});

describe('clipboard prompt', () => {
  it('names the paste shortcut that the prompt shows on each system', () => {
    // The prompt says "Pasting with <shortcut> works without this permission."; Windows keeps "Ctrl+V".
    expect(shortcutLabel('paste', 'win32')).toBe('Ctrl+V');
    expect(shortcutLabel('paste', 'linux')).toBe('Ctrl+V');
    expect(shortcutLabel('paste', 'darwin')).toBe('⌘V');
  });

  it('reads on Windows exactly as before', () => {
    expect(clipboardPromptDetail('win32')).toBe(
      'A Jellykit tool asked to read what you copied last, as its Paste button does. Pasting with Ctrl+V works without this permission.',
    );
    expect(clipboardPromptDetail('darwin')).toContain('Pasting with ⌘V works');
  });
});

describe('offline page', () => {
  const german = { code: 'de', saved: false };
  it('names the library shortcut the way each system writes it', () => {
    expect(offlinePageHtml('/de/tools/x/', false, 'win32', german)).toContain('save them in the offline library (Ctrl+Shift+L).');
    expect(offlinePageHtml('/de/tools/x/', false, 'linux', german)).toContain('save them in the offline library (Ctrl+Shift+L).');
    expect(offlinePageHtml('/de/tools/x/', false, 'darwin', german)).toContain('save them in the offline library (⇧⌘L).');
  });

  it('says which language is not saved, and how to save it', () => {
    const html = offlinePageHtml('/de/tools/x/', false, 'win32', german);
    expect(html).toContain('<p>There is no connection right now, and the German pages are not saved on this computer.</p>');
    expect(html).toContain('<p>Reconnect and try again. To use the German pages without a connection, save them in the offline library (Ctrl+Shift+L).</p>');
  });

  it('keeps it short for a missing page of a saved language', () => {
    const html = offlinePageHtml('/tools/x/', false, 'win32', { code: 'en', saved: true });
    expect(html).toContain('<p>There is no connection right now, and this page is not saved on this computer.</p>');
    expect(html).toContain('<p>Reconnect and try again.</p>');
  });

  it('points at Work offline when that is the reason', () => {
    const html = offlinePageHtml('/de/', true, 'win32', german);
    expect(html).toContain('The app is set to work offline, and the German pages are not saved on this computer.');
    expect(html).toContain('Turn off “Work offline” in the Library menu to load it from the site.');
  });
});
