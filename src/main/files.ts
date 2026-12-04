import { app, dialog, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_CHANNELS, type InjectedFile } from '../shared/ipc';
import type { MainWindow } from './main-window';

/** The hidden file input of the home page's "Drop anything" box. */
const UNIVERSAL_INPUT = 'section[aria-label="Open a file"] > input[type=file]';
/** The file input of a tool's drop zone (not the folder input). */
const TOOL_INPUT = '.dropzone > input[type=file]:not([webkitdirectory])';

/**
 * Largest total size the fallback path will copy through memory. The bytes travel in one IPC
 * message and are copied again in the page, so larger files are left to a drop on the window.
 */
export const FALLBACK_LIMIT = 128 * 1024 * 1024;

/** What became of a request to open files. */
export type OpenResult = 'opened' | 'no-files' | 'too-large' | 'failed';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function existingFiles(paths: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const p of paths) {
    try {
      if ((await stat(p)).isFile()) out.push(path.resolve(p));
    } catch {
      /* skip what cannot be read */
    }
  }
  return out;
}

type Send = (method: string, params?: Record<string, unknown>) => Promise<any>;

/** Runs DevTools-protocol commands against the page, attaching only for the duration. */
async function withDebugger<T>(wc: WebContents, fn: (send: Send) => Promise<T>): Promise<T> {
  const dbg = wc.debugger;
  let attached = false;
  if (!dbg.isAttached()) {
    dbg.attach('1.3');
    attached = true;
  }
  try {
    return await fn((method, params) => dbg.sendCommand(method, params));
  } finally {
    if (attached) {
      try {
        dbg.detach();
      } catch {
        /* already detached */
      }
    }
  }
}

/**
 * Hands real files to a file input, exactly as the native file dialog would: the page gets
 * File objects backed by the files on disk and a genuine change event.
 * Returns false when the input does not exist.
 */
async function setInputFiles(wc: WebContents, selector: string, files: string[]): Promise<boolean> {
  return withDebugger(wc, async (send) => {
    const { root } = await send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
    if (!nodeId) return false;
    await send('DOM.setFileInputFiles', { nodeId, files });
    return true;
  });
}

/**
 * "sent": the input has the files and its change event has been fired. "posted": the bytes are
 * on their way to the page, which fires the event itself when they arrive.
 */
export type HandOver = 'sent' | 'posted' | 'missing' | 'too-large';

/** Fallback when the DevTools protocol is busy (DevTools open): copy the bytes to the preload. */
async function injectThroughPreload(wc: WebContents, selector: string, files: string[]): Promise<HandOver> {
  let total = 0;
  const payload: InjectedFile[] = [];
  for (const f of files) {
    const info = await stat(f);
    total += info.size;
    if (total > FALLBACK_LIMIT) return 'too-large';
    payload.push({ name: path.basename(f), type: '', lastModified: info.mtimeMs, data: await readFile(f) });
  }
  // The window may have closed while the files were read.
  if (wc.isDestroyed()) return 'missing';
  wc.send(SITE_CHANNELS.openFiles, { selector, files: payload });
  return 'posted';
}

/** The input as the page shows it. */
export interface InputState {
  multiple: boolean;
  /**
   * True once React has attached its handlers to the input (it keeps them in a property
   * named "__reactProps$…"). Before that a change event reaches no handler of the page.
   */
  hydrated: boolean;
}

const inputState = (selector: string) =>
  `(() => { const i = document.querySelector(${JSON.stringify(selector)}); return i ? { multiple: i.multiple, hydrated: Object.keys(i).some((k) => k.startsWith('__reactProps$')) } : null; })()`;

const clearInput = (selector: string) =>
  `(() => { const i = document.querySelector(${JSON.stringify(selector)}); if (i) i.value = ''; })()`;

/** Installs a one-shot listener that records the change event of this hand-over. */
const armInput = (selector: string, key: string) =>
  `(() => { const i = document.querySelector(${JSON.stringify(selector)}); if (!i) return false; if (window[${JSON.stringify(key)}] !== true) window[${JSON.stringify(key)}] = false; i.addEventListener('change', () => { window[${JSON.stringify(key)}] = true; }, { once: true, capture: true }); return true; })()`;

/** Whether the change event ran, and whether the input is still there. */
const handOverState = (selector: string, key: string) =>
  `(() => { const changed = window[${JSON.stringify(key)}] === true; if (changed) delete window[${JSON.stringify(key)}]; return { changed, present: !!document.querySelector(${JSON.stringify(selector)}) }; })()`;

/** The page operations one delivery needs; separate from Electron so the logic can be tested. */
export interface DeliverySteps {
  /** The input, or null while it is not on the page. */
  probe(): Promise<InputState | null>;
  /** Installs the change listener; false when the input has gone. */
  arm(): Promise<boolean>;
  /** Hands the files to the input (all of them, or only the first for a single-file input). */
  handOver(multiple: boolean): Promise<HandOver>;
  /** Null when the page can no longer be asked. */
  outcome(): Promise<{ changed: boolean; present: boolean } | null>;
  sleep(ms: number): Promise<void>;
}

/**
 * Hands files to a file input until the page has received them once.
 *
 * Delivery is judged by what happened: a change event on the input, or the input being
 * replaced (tools swap the drop zone for an editor). It is retried only when neither
 * happened, so a tool never gets the same files twice, whatever it does with the input.
 * Before the first hand-over it waits, within limits, until the page's handlers are attached.
 */
export async function runDelivery(
  steps: DeliverySteps,
  limits = { attempts: 5, hydrationWaits: 10, pollMs: 250, polls: 6, waitMs: 350 },
): Promise<'delivered' | 'failed' | 'too-large'> {
  let hydrationWaits = 0;
  for (let attempt = 0; attempt < limits.attempts; ) {
    const state = await steps.probe();
    if (state && !state.hydrated && hydrationWaits < limits.hydrationWaits) {
      hydrationWaits++;
      await steps.sleep(limits.waitMs);
      continue;
    }
    attempt++;
    if (!state || !(await steps.arm())) {
      await steps.sleep(limits.waitMs);
      continue;
    }
    const sent = await steps.handOver(state.multiple);
    if (sent === 'too-large') return 'too-large';
    if (sent === 'missing') return 'failed';
    // Posted bytes arrive by themselves, for large files well after any wait here. Handing
    // them over again would give the tool the same files twice, so this is final.
    if (sent === 'posted') return 'delivered';
    // The debugger has fired the event by now; the page may still be reacting to it.
    for (let poll = 0; poll < limits.polls; poll++) {
      await steps.sleep(limits.pollMs);
      const out = await steps.outcome();
      // When the page cannot be asked any more, do not risk handing the files over twice.
      if (!out || out.changed || !out.present) return 'delivered';
    }
  }
  return 'failed';
}

function deliver(win: MainWindow, selector: string, files: string[]): Promise<'delivered' | 'failed' | 'too-large'> {
  const wc = win.contents;
  const key = `__jellykitHandOver_${randomUUID().replace(/-/g, '')}`;
  return runDelivery({
    probe: () => win.runInPage<InputState>(inputState(selector)),
    arm: async () => (await win.runInPage<boolean>(armInput(selector, key))) === true,
    handOver: async (multiple) => {
      const batch = multiple ? files : files.slice(0, 1);
      // Emptied first, so the same files given again still count as a change.
      await win.runInPage(clearInput(selector));
      try {
        return (await setInputFiles(wc, selector, batch)) ? 'sent' : 'missing';
      } catch {
        return injectThroughPreload(wc, selector, batch);
      }
    },
    outcome: () => win.runInPage<{ changed: boolean; present: boolean }>(handOverState(selector, key)),
    sleep,
  });
}

/** The opening in progress (or the last one), which the next one waits for. */
let openQueue: Promise<unknown> = Promise.resolve();

function waitForLoad(wc: WebContents, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      wc.off('did-stop-loading', done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    wc.once('did-stop-loading', done);
  });
}

/**
 * Opens files in the site.
 *  - "current": give them to the tool on screen when it has a drop zone.
 *  - "universal": go to the home page and use its "Drop anything" box, which suggests
 *    the matching tools.
 */
export function openFilesInSite(win: MainWindow, paths: string[], mode: 'current' | 'universal'): Promise<OpenResult> {
  // One opening at a time: two of them would clear each other's input and share (and
  // detach) one debugger session. Later requests wait for the earlier ones.
  const run = openQueue.then(() => openNow(win, paths, mode));
  openQueue = run.catch(() => undefined);
  return run;
}

async function openNow(win: MainWindow, paths: string[], mode: 'current' | 'universal'): Promise<OpenResult> {
  const files = await existingFiles(paths);
  // The window may have closed while an earlier opening ran.
  if (win.win.isDestroyed() || win.contents.isDestroyed()) return 'failed';
  // Bring the window forward even when nothing can be opened, so the launch is not silent.
  win.show();
  if (files.length === 0) return 'no-files';
  // Recent documents exist on Windows (the jump list) and macOS (Open Recent, the Dock) only.
  if (process.platform !== 'linux') for (const f of files) app.addRecentDocument(f);

  if (mode === 'current' && win.currentPath() !== '/') {
    const state = await win.runInPage<InputState>(inputState(TOOL_INPUT));
    if (state) {
      const result = await deliver(win, TOOL_INPUT, files);
      // Only a hand-over that never reached the page falls back to the home page.
      if (result !== 'failed') {
        win.focusSite();
        return result === 'delivered' ? 'opened' : 'too-large';
      }
    }
  }

  if (win.currentPath() !== '/') {
    const loaded = waitForLoad(win.contents, 15000);
    win.goHome();
    await loaded;
    // "Stay" in the unsaved-changes dialog cancels the navigation.
    if (win.currentPath() !== '/') return 'failed';
  }
  const result = await deliver(win, UNIVERSAL_INPUT, files);
  win.focusSite();
  return result === 'delivered' ? 'opened' : result;
}

/** Tells the user, in the toolbar, why files were not opened. */
export function reportOpenResult(win: MainWindow, result: OpenResult): void {
  const text =
    result === 'no-files'
      ? 'Only files can be opened, not folders or paths that no longer exist.'
      : result === 'too-large'
        ? `Files over ${FALLBACK_LIMIT / (1024 * 1024)} MB cannot be handed to the page this way. Drop them onto the window instead.`
        : result === 'failed'
          ? 'The files could not be handed to the page. Drop them onto the window instead.'
          : null;
  if (text) win.toast({ id: `open-${Date.now()}`, kind: 'error', text });
}

/** Shows the native file chooser and opens the chosen files in the tool on screen. */
export async function chooseAndOpenFiles(win: MainWindow): Promise<void> {
  const result = await dialog.showOpenDialog(win.win, {
    title: 'Open files',
    properties: ['openFile', 'multiSelections'],
  });
  if (result.canceled || result.filePaths.length === 0) return;
  reportOpenResult(win, await openFilesInSite(win, result.filePaths, 'current'));
}

/**
 * A command-line argument as a file path. Linux desktop launchers start the app with the %U
 * field code of its .desktop entry, so they pass file:// URLs ("file:///home/a/My%20File.pdf")
 * instead of paths. Such a URL is turned into the path it names. A URL with a host name gives
 * null on macOS and Linux and a network (UNC) path on Windows; a URL that cannot be read gives
 * null. Anything else is returned unchanged.
 */
export function fileArgToPath(arg: string, platform: string = process.platform): string | null {
  if (!/^file:\/\//i.test(arg)) return arg;
  try {
    return fileURLToPath(arg, { windows: platform === 'win32' });
  } catch {
    return null;
  }
}

/**
 * File paths among command-line arguments. The program itself and switches are left out, and,
 * when the app runs from source ("electron <switches> <app folder> <files>"), the app folder
 * too: it is the first argument that is not a switch, wherever the switches stand. File URLs
 * become paths (see fileArgToPath).
 */
export function filesFromArgv(argv: string[], packaged: boolean, platform: string = process.platform): string[] {
  const rest = argv.slice(1).filter((a) => a && !a.startsWith('-') && !a.startsWith('jellykit:'));
  const files = packaged ? rest : rest.slice(1);
  return files.map((a) => fileArgToPath(a, platform)).filter((p): p is string => p !== null);
}

/**
 * Gathers files that arrive one at a time and hands them on together. macOS reports each file
 * of a multiple selection opened from Finder in an event of its own, in quick succession; opened
 * one by one, each would replace the one before in the page's file input.
 */
export class FileBatcher {
  private files: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly deliver: (files: string[]) => void,
    private readonly delayMs = 200,
  ) {}

  add(file: string): void {
    this.files.push(file);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.deliver(this.files.splice(0));
    }, this.delayMs);
  }
}
