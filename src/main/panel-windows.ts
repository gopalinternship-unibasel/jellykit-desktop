import { BrowserWindow, type BaseWindow, type WebContents } from 'electron';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { APP_NAME, SHELL_ORIGIN, SHELL_PARTITION } from '../shared/constants';
import { SHELL_COLORS, type ThemeName } from '../shared/theme';
import type { CaptureSource, PanelRoute, PickerRequest } from '../shared/types';
import type { AppContext } from './context';
import { shellUrl } from './shell-path';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2;
const ZOOM_STEP = 0.1;

/** The next zoom factor of a shell window: a step in or out, or back to 1, within 50% to 200%. */
export function nextShellZoom(current: number, change: 'in' | 'out' | 'reset'): number {
  if (change === 'reset') return 1;
  const next = current + (change === 'in' ? ZOOM_STEP : -ZOOM_STEP);
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(next * 100) / 100));
}

/**
 * The zoom change a key press asks for (Ctrl with plus, minus or zero; Command on a Mac), or
 * null. The other of the two keys must not be held, so Ctrl with plus on a Mac stays the page's.
 */
export function zoomKey(
  input: Pick<Electron.Input, 'type' | 'key' | 'code' | 'control' | 'alt' | 'meta'>,
  platform: string = process.platform,
): 'in' | 'out' | 'reset' | null {
  const mac = platform === 'darwin';
  const primary = mac ? input.meta : input.control;
  const other = mac ? input.control : input.meta;
  if (input.type !== 'keyDown' || !primary || input.alt || other) return null;
  if (input.key === '+' || input.key === '=' || input.code === 'NumpadAdd') return 'in';
  if (input.key === '-' || input.key === '_' || input.code === 'NumpadSubtract') return 'out';
  if (input.key === '0' || input.code === 'Numpad0') return 'reset';
  return null;
}

/**
 * Zooms the page of a shell window one step, or back to 100%. The macOS menu calls this for the
 * shell window in front, since a Mac has one menu bar for all windows.
 */
export function zoomShellContents(wc: WebContents, change: 'in' | 'out' | 'reset'): void {
  if (!wc.isDestroyed()) wc.setZoomFactor(nextShellZoom(wc.getZoomFactor(), change));
}

/**
 * Keyboard and mouse-wheel zoom for a shell window. On Windows and Linux the window has no
 * menu, so the menu's zoom items do not reach it. On a Mac the one menu bar serves this window
 * too; a key press handled here is consumed, so the menu does not zoom a second time. Zoom is
 * isolated to this window: the toolbar of the main window shows the same origin and would
 * otherwise grow with it. It is not saved.
 */
function enableZoom(wc: WebContents): void {
  wc.setZoomMode('isolated');
  const apply = (change: 'in' | 'out' | 'reset') => zoomShellContents(wc, change);
  wc.on('before-input-event', (event, input) => {
    const change = zoomKey(input);
    if (!change) return;
    event.preventDefault();
    apply(change);
  });
  // Electron raises this twice for one notch of the wheel (measured: two events within 1 ms),
  // so a repeat in the same direction within a few milliseconds belongs to the same notch.
  let applied = { direction: '', at: 0 };
  wc.on('zoom-changed', (_event, direction) => {
    const now = Date.now();
    if (direction === applied.direction && now - applied.at < 10) return;
    applied = { direction, at: now };
    apply(direction);
  });
}

function shellWindow(
  ctx: AppContext,
  opts: Electron.BrowserWindowConstructorOptions,
  theme: ThemeName,
  icon: string | undefined,
): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    backgroundColor: SHELL_COLORS[theme].window,
    autoHideMenuBar: true,
    ...(icon ? { icon } : {}),
    ...opts,
    webPreferences: {
      partition: SHELL_PARTITION,
      preload: path.join(ctx.preloadDir, 'shell.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.removeMenu();
  ctx.registerShellContents(win.webContents);
  enableZoom(win.webContents);
  win.webContents.setWindowOpenHandler(({ url }) => {
    ctx.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(SHELL_ORIGIN + '/')) event.preventDefault();
  });
  win.once('ready-to-show', () => win.show());
  return win;
}

/** The Library window: offline library, downloads, settings and about. */
export class PanelWindow {
  private win: BrowserWindow | null = null;

  constructor(
    private readonly ctx: AppContext,
    private readonly parent: () => BaseWindow | null,
    private readonly theme: () => ThemeName,
    private readonly icon: string | undefined,
  ) {}

  open(route: PanelRoute): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('panel:route', route);
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      return;
    }
    const parent = this.parent();
    this.win = shellWindow(
      this.ctx,
      { width: 1060, height: 740, minWidth: 380, minHeight: 420, title: `Library - ${APP_NAME}`, ...(parent ? { parent } : {}) },
      this.theme(),
      this.icon,
    );
    this.win.on('closed', () => {
      this.win = null;
    });
    this.win.loadURL(shellUrl(route, this.theme())).catch(() => undefined);
  }

  close(): void {
    if (this.win && !this.win.isDestroyed()) this.win.close();
  }

  get window(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }
}

interface PendingPick {
  request: PickerRequest;
  resolve: (choice: { sourceId: string; audio: boolean } | null) => void;
  window: BrowserWindow;
}

/** Modal chooser for screen recording: the site asks, the user picks a screen or window. */
export class CapturePicker {
  private pending = new Map<string, PendingPick>();

  constructor(
    private readonly ctx: AppContext,
    private readonly parent: () => BaseWindow | null,
    /** The resolved shell theme, which the picker page also follows. */
    private readonly theme: () => ThemeName,
    private readonly icon: string | undefined,
  ) {}

  pick(sources: CaptureSource[], audioRequested: boolean): Promise<{ sourceId: string; audio: boolean } | null> {
    return new Promise((resolve) => {
      const requestId = randomUUID();
      const parent = this.parent();
      const theme = this.theme();
      const win = shellWindow(
        this.ctx,
        {
          width: 820,
          height: 620,
          minWidth: 420,
          minHeight: 380,
          title: 'Choose what to record',
          minimizable: false,
          maximizable: false,
          ...(parent ? { parent, modal: true } : {}),
        },
        theme,
        this.icon,
      );
      this.pending.set(requestId, { request: { requestId, audioRequested, sources }, resolve, window: win });
      win.on('closed', () => {
        const p = this.pending.get(requestId);
        if (p) {
          this.pending.delete(requestId);
          p.resolve(null);
        }
      });
      win.loadURL(shellUrl(`picker?request=${requestId}`, theme)).catch(() => undefined);
    });
  }

  request(requestId: string): PickerRequest | null {
    return this.pending.get(requestId)?.request ?? null;
  }

  choose(requestId: string, sourceId: string | null, withAudio: boolean): void {
    const p = this.pending.get(requestId);
    if (!p) return;
    this.pending.delete(requestId);
    const valid = sourceId !== null && p.request.sources.some((s) => s.id === sourceId);
    p.resolve(valid ? { sourceId: sourceId!, audio: withAudio } : null);
    if (!p.window.isDestroyed()) p.window.close();
  }
}
