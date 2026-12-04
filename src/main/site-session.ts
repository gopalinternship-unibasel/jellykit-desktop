import path from 'node:path';
import { desktopCapturer, dialog, shell, systemPreferences, type BaseWindow, type Session, type WebContents } from 'electron';
import { APP_NAME, SITE_ORIGIN } from '../shared/constants';
import { shortcutLabel } from '../shared/platform';
import type { CaptureSource, PermissionChoice } from '../shared/types';
import { RewordedFiles } from './cache/desktop-pages';
import { createSiteHandler } from './cache/handler';
import { LinkLimiter, type AppContext } from './context';
import { createCrossOriginGuard } from './cross-origin';

const ANALYTICS_HOST = 'analytics.jellykit.site';

/**
 * Permissions the site may use without a prompt. Writing to the clipboard and full screen
 * need a click on the page anyway; persistent storage only protects the site's own saved
 * projects from being evicted. Everything that reads from the computer (camera, microphone,
 * clipboard, screen, folders) is handled one by one below, and whatever is not named in this
 * file is refused.
 */
const ALWAYS_ALLOWED = new Set(['clipboard-sanitized-write', 'fullscreen', 'persistent-storage']);

const CLIPBOARD_READ = new Set(['clipboard-read', 'deprecated-sync-clipboard-read']);

const CONTACT_SCHEMES = new Set(['mailto:', 'tel:', 'sms:']);

type Asked = 'camera' | 'microphone' | 'clipboard';

/**
 * The pages of macOS System Settings (System Preferences on older versions) where the user
 * allows an app to record the screen or use the camera or microphone. Fixed addresses of the
 * system, opened only from the app's own dialogs.
 */
const MAC_PRIVACY_SETTINGS = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  camera: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera',
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
} as const;

/**
 * How long the capture safeguard waits for the chooser on a system where the order of the two
 * calls has not been seen yet in this run (see the display-capture case below).
 */
const LATE_CHOOSER_MS = 500;

/**
 * True when the system's sound can be recorded along with a screen or window. Electron
 * supports its "loopback" audio device on Windows only; elsewhere a recording has picture only.
 */
export function systemAudioAvailable(platform: string): boolean {
  return platform === 'win32';
}

/**
 * True for a Linux desktop session running on Wayland, by the same test that the screen
 * capturer of the Chromium inside Electron makes (IsRunningUnderWayland in WebRTC's
 * desktop_capturer.cc): XDG_SESSION_TYPE starts with "wayland", in exactly that case, and
 * WAYLAND_DISPLAY is set, even to an empty value. When it holds, the list of sources comes from
 * the system's own screen-sharing dialog (xdg-desktop-portal), in which the user has already
 * picked a screen or window. Nothing in that chain looks at the app's ozone platform: started
 * with --ozone-platform=x11 under XWayland, the app still gets its sources through that dialog.
 */
export function isWaylandSession(platform: string, env: Record<string, string | undefined>): boolean {
  return platform === 'linux' && (env.XDG_SESSION_TYPE ?? '').startsWith('wayland') && env.WAYLAND_DISPLAY !== undefined;
}

/** The detail line of the clipboard prompt, naming the paste shortcut of the system. */
export function clipboardPromptDetail(platform: string): string {
  return `A Jellykit tool asked to read what you copied last, as its Paste button does. Pasting with ${shortcutLabel('paste', platform)} works without this permission.`;
}

/**
 * The answer to a screen recording request: the chosen source and, only where the system can
 * record it and the user asked for it, the system's sound. A page that asked for sound and gets
 * none still records: getDisplayMedia resolves with a video track only, because Electron adds
 * an audio track only when the answer names one.
 */
export function captureStreams<T>(video: T, withSystemAudio: boolean, platform: string): { video: T; audio?: 'loopback' } {
  return withSystemAudio && systemAudioAvailable(platform) ? { video, audio: 'loopback' } : { video };
}

/**
 * Whether Electron is known to call the screen chooser from inside the permission callback,
 * which the capture safeguard relies on. "known": measured (Windows) or seen in this run;
 * "unconfirmed": not seen yet on this system; "late": the chooser was seen to come afterwards.
 */
export type ChooserOrder = 'known' | 'unconfirmed' | 'late';

export function initialChooserOrder(platform: string): ChooserOrder {
  return platform === 'win32' ? 'known' : 'unconfirmed';
}

/**
 * What the safeguard does right after it allowed a display-capture request. "fine": the request
 * went to the chooser. "stop": end the page now. "wait": look again after LATE_CHOOSER_MS.
 * The order is updated when a request reached the chooser at once.
 */
export function chooserVerdict(order: ChooserOrder, reachedChooser: boolean): { action: 'fine' | 'stop' | 'wait'; order: ChooserOrder } {
  if (reachedChooser) return { action: 'fine', order: order === 'unconfirmed' ? 'known' : order };
  return { action: order === 'known' ? 'stop' : 'wait', order };
}

/**
 * The second look, LATE_CHOOSER_MS after a request that did not reach the chooser at once.
 * `chooserCallsSince` and `grantsSince` count the chooser calls and the display-capture
 * grants since just before that request was granted (its own grant included). The request
 * counts as gone to the chooser only when every grant since then is matched by a chooser call:
 * a page cannot cover an old-style "desktop" capture by sending a getDisplayMedia call next.
 * Once the order is known (another request reached the chooser at once), the page is stopped.
 */
export function lateChooserVerdict(
  order: ChooserOrder,
  chooserCallsSince: number,
  grantsSince: number,
): { stop: boolean; order: ChooserOrder } {
  if (order === 'known') return { stop: true, order };
  if (chooserCallsSince >= grantsSince) return { stop: false, order: order === 'unconfirmed' ? 'late' : order };
  return { stop: true, order };
}

function originOf(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export interface SiteSessionHooks {
  /** Window to attach permission prompts to. */
  parentWindow: () => BaseWindow | null;
  /** Shows the screen and window picker; resolves null when the user cancels. */
  pickCaptureSource: (sources: CaptureSource[], audioRequested: boolean) => Promise<{ sourceId: string; audio: boolean } | null>;
  /**
   * Ends the page's process at once and tells the user why. Used when the page reached for
   * the screen without going through the chooser; must not return before the process is gone.
   */
  stopPage: (webContents: WebContents, reason: 'screen-capture') => void;
  /**
   * Told the address of a page, data file or script that could not be put into the words of a
   * desktop app and is shown as the site wrote it.
   */
  notReworded?: (key: string) => void;
}

/**
 * Configures the session that runs the site: the offline-capable request handler,
 * permission rules, screen capture and downloads.
 */
export function setupSiteSession(ctx: AppContext, hooks: SiteSessionHooks): void {
  const ses: Session = ctx.siteSession;

  // Requests to other hosts go to the network from here, which would skip the browser's
  // cross-origin rules; the guard puts them back (see cross-origin.ts).
  const crossOrigin = createCrossOriginGuard({
    trustedHosts: new Set([ANALYTICS_HOST]),
    send: (request, init) => ses.fetch(request, { ...init, bypassCustomProtocolHandlers: true }),
  });
  // Pages, page data and scripts reach the window in the words of a desktop app.
  const reworded = new RewordedFiles(undefined, (key) => hooks.notReworded?.(key));
  const siteHandler = createSiteHandler({
    store: ctx.store,
    fetcher: ctx.fetcher,
    adapt: (key, entry, body) => reworded.get(key, entry.t, entry.h, body),
    network: { isOnline: () => ctx.isOnline(), workOffline: () => ctx.workOffline() },
    passThrough: (request) => {
      if (ctx.forceOffline) return Promise.reject(new Error('offline'));
      return crossOrigin(request);
    },
  });

  ses.protocol.handle('https', (request) => {
    let host = '';
    try {
      host = new URL(request.url).host;
    } catch {
      /* handled by the site handler */
    }
    if (host === ANALYTICS_HOST && (!ctx.settings.value.privacy.siteAnalytics || ctx.workOffline())) {
      // The user switched the site's page-view analytics off (or works offline): answer
      // with an empty success so the page carries on.
      return new Response(null, { status: 204 });
    }
    return siteHandler(request);
  });

  // ---- permissions -------------------------------------------------------------------

  /** Grants made with "Allow" but without "Remember", for this run. */
  const grantedThisRun = new Set<Asked>();

  const choiceFor = (kind: Asked): PermissionChoice => (grantedThisRun.has(kind) ? 'allow' : ctx.settings.value.permissions[kind]);

  const showPrompt = (options: Electron.MessageBoxOptions) => {
    const parent = hooks.parentWindow();
    return parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
  };

  /** One prompt per question at a time: a page that asks again while it is open gets the same answer. */
  const openPrompts = new Map<string, Promise<boolean>>();

  function ask(kinds: Asked[]): Promise<boolean> {
    if (kinds.some((k) => choiceFor(k) === 'deny')) return Promise.resolve(false);
    const toAsk = kinds.filter((k) => choiceFor(k) === 'ask');
    if (toAsk.length === 0) return Promise.resolve(true);

    const key = [...toAsk].sort().join('+');
    const open = openPrompts.get(key);
    if (open) return open;

    const clipboard = toAsk.includes('clipboard');
    const devices = toAsk.filter((k) => k !== 'clipboard');
    const message = clipboard ? 'Let this tool read the clipboard?' : `Let this tool use your ${devices.length === 2 ? 'camera and microphone' : devices[0]}?`;
    const detail = clipboard
      ? clipboardPromptDetail(process.platform)
      : 'A Jellykit tool asked for access. According to the site, recordings are processed on this computer and are not uploaded.';

    const prompt = showPrompt({
      type: 'question',
      title: 'Permission',
      message,
      detail,
      buttons: ['Allow', 'Don’t allow'],
      defaultId: 0,
      cancelId: 1,
      checkboxLabel: 'Remember this choice',
      checkboxChecked: false,
      noLink: true,
    })
      .then((result) => {
        const allowed = result.response === 0;
        if (result.checkboxChecked) {
          const patch: Partial<Record<Asked, PermissionChoice>> = {};
          for (const k of toAsk) patch[k] = allowed ? 'allow' : 'deny';
          ctx.settings.update({ permissions: patch });
        } else if (allowed) {
          for (const k of toAsk) grantedThisRun.add(k);
        }
        return allowed;
      })
      .finally(() => openPrompts.delete(key));
    openPrompts.set(key, prompt);
    return prompt;
  }

  /**
   * Folders and files the user let a tool write to in this run. A tool gets write access
   * only to what the user picked in the system's own dialog, and is asked about once.
   */
  const writableThisRun: string[] = [];
  // Windows ignores letter case in file names. macOS usually does too, but a disk can be
  // formatted case-sensitive, where /a/Project and /a/project are different folders; there an
  // exact match is required (at worst the user is asked once more).
  const normalise = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const covered = (target: string) => {
    const t = normalise(target);
    return writableThisRun.some((allowed) => t === allowed || t.startsWith(allowed.endsWith(path.sep) ? allowed : allowed + path.sep));
  };

  function askForWrite(target: string, isDirectory: boolean): Promise<boolean> {
    if (!target) return Promise.resolve(false);
    if (covered(target)) return Promise.resolve(true);
    const key = `write:${normalise(target)}`;
    const open = openPrompts.get(key);
    if (open) return open;
    const prompt = showPrompt({
      type: 'question',
      title: 'Permission',
      message: isDirectory ? 'Let this tool save files into this folder?' : 'Let this tool save changes to this file?',
      detail: `${target}\n\nThe tool can then change ${isDirectory ? 'the files in this folder' : 'this file'} until you close the app.`,
      buttons: ['Allow', 'Don’t allow'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    })
      .then((result) => {
        const allowed = result.response === 0;
        if (allowed) writableThisRun.push(normalise(target));
        return allowed;
      })
      .finally(() => openPrompts.delete(key));
    openPrompts.set(key, prompt);
    return prompt;
  }

  // ---- macOS privacy settings ----------------------------------------------------------

  /**
   * Explains that macOS itself keeps the app from the screen, camera or microphone, and offers
   * to open the right page of System Settings. The address is fixed and belongs to the system,
   * so it is opened directly: the app's openExternal accepts only web and contact links.
   */
  async function explainMacPrivacy(kind: 'screen' | 'camera' | 'microphone'): Promise<void> {
    const list = kind === 'screen' ? 'Screen & System Audio Recording' : kind === 'camera' ? 'Camera' : 'Microphone';
    const what = kind === 'screen' ? 'record the screen' : `use the ${kind}`;
    const older = kind === 'screen' ? ' On older versions of macOS the list is called Screen Recording.' : '';
    const result = await showPrompt({
      type: 'info',
      title: 'Permission',
      message: `Allow ${APP_NAME} to ${what} in System Settings`,
      detail:
        `macOS lets ${APP_NAME} ${what} only after you allow it. Open System Settings > Privacy & Security > ${list} and turn on ${APP_NAME}.${older}\n\n` +
        'Then quit the app and open it again: macOS applies the change only after a restart.',
      buttons: ['Open System Settings', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (result.response === 0) shell.openExternal(MAC_PRIVACY_SETTINGS[kind]).catch(() => undefined);
  }

  /** Camera and microphone refusals of macOS already explained in this run; told once each. */
  const macRefusalShown = new Set<'camera' | 'microphone'>();

  /**
   * After the user allowed the camera or microphone in the app's own prompt, asks macOS too. The
   * system shows its own prompt the first time; once refused there, only System Settings can
   * change it, and the page's request would otherwise fail without a word.
   */
  async function macMediaAccess(kinds: Asked[]): Promise<boolean> {
    for (const kind of kinds) {
      if (kind !== 'camera' && kind !== 'microphone') continue;
      const granted = await systemPreferences.askForMediaAccess(kind).catch(() => false);
      if (granted) continue;
      if (!macRefusalShown.has(kind)) {
        macRefusalShown.add(kind);
        await explainMacPrivacy(kind);
      }
      return false;
    }
    return true;
  }

  // ---- capture safeguard -------------------------------------------------------------

  /**
   * Counts calls of the display-media handler below. Electron calls that handler from inside
   * the permission callback for getDisplayMedia, so a count that grew while the callback ran
   * tells that the request went to the chooser.
   */
  let chooserCalls = 0;
  /** Counts display-capture requests that were granted, for lateChooserVerdict. */
  let displayGrants = 0;
  let chooserOrder = initialChooserOrder(process.platform);

  /** Ends the page that reached for the screen without the chooser and tells the user why. */
  const stopForCapture = (webContents: WebContents) => {
    if (webContents.isDestroyed()) return;
    hooks.stopPage(webContents, 'screen-capture');
    // Whatever the hook did, the process must not outlive this call.
    if (!webContents.isDestroyed() && !webContents.isCrashed()) webContents.forcefullyCrashRenderer();
  };

  const contactLinks = new LinkLimiter();

  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const origin = originOf(details.requestingUrl) ?? originOf(webContents.getURL());
    if (origin !== SITE_ORIGIN) return callback(false);

    if (permission === 'media') {
      const types = 'mediaTypes' in details && Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
      const kinds: Asked[] = [];
      if (types.includes('video')) kinds.push('camera');
      if (types.includes('audio')) kinds.push('microphone');
      if (kinds.length === 0) return callback(false);
      void ask(kinds)
        .then((allowed) => (allowed && process.platform === 'darwin' ? macMediaAccess(kinds) : allowed))
        .then(callback, () => callback(false));
      return;
    }

    if (permission === 'display-capture') {
      // Two different calls of the page arrive here looking exactly alike: getDisplayMedia,
      // which continues to the chooser, and the old getUserMedia "desktop" source, which
      // would hand over a screen of the page's own choosing without any chooser (measured:
      // a silent full-screen stream). They can only be told apart after the answer: for
      // getDisplayMedia, Electron has called the chooser handler before callback() returns.
      // The site's tools use getDisplayMedia only. A page that took the other path is ended.
      // Where the order is known (on Windows from the start; on macOS and Linux once a request
      // has reached the chooser at once in this run), that happens right here, before the
      // capture can deliver a frame. On macOS and Linux while the order is unconfirmed, and for
      // the whole run once the chooser was seen to come late, the capture is granted and runs
      // for up to LATE_CHOOSER_MS (500 ms) before the page is ended.
      //
      // The order was measured on Windows. Electron's code for it (the permission helper, the
      // browser context and the session's handler wrapper) has no part that differs between
      // systems, so it should hold on macOS and Linux too, but there it has not been seen. Were
      // it different, stopping at once would end every real recording. So on those systems the
      // first request waits briefly for a chooser that comes late; once a request has reached
      // the chooser at once, the order is known for this run and the page is stopped at once,
      // as on Windows. If the chooser is seen to come late, waiting stays the rule for the run.
      if (details.isMainFrame === false) return callback(false);
      const before = chooserCalls;
      const grantsBefore = displayGrants;
      displayGrants++;
      callback(true);
      const verdict = chooserVerdict(chooserOrder, chooserCalls > before);
      chooserOrder = verdict.order;
      if (verdict.action === 'stop') stopForCapture(webContents);
      else if (verdict.action === 'wait') {
        setTimeout(() => {
          const late = lateChooserVerdict(chooserOrder, chooserCalls - before, displayGrants - grantsBefore);
          chooserOrder = late.order;
          if (late.stop) stopForCapture(webContents);
        }, LATE_CHOOSER_MS);
      }
      return;
    }

    if (CLIPBOARD_READ.has(permission)) {
      void ask(['clipboard']).then(callback, () => callback(false));
      return;
    }

    if (permission === 'fileSystem') {
      // Reading what the user picked in the system dialog needs no second question.
      // Writing does: the folder was picked once, the tool could keep changing it.
      const access = 'fileAccessType' in details ? details.fileAccessType : undefined;
      if (access !== 'writable') return callback(true);
      const target = 'filePath' in details && typeof details.filePath === 'string' ? details.filePath : '';
      const isDirectory = 'isDirectory' in details && details.isDirectory === true;
      void askForWrite(target, isDirectory).then(callback, () => callback(false));
      return;
    }

    if (permission === 'openExternal') {
      const external = 'externalURL' in details && typeof details.externalURL === 'string' ? details.externalURL : '';
      let scheme = '';
      try {
        scheme = new URL(external).protocol;
      } catch {
        /* denied below */
      }
      // Mail and phone links open another program; a page gets the same allowance as for
      // links to the browser (one a second, five a minute).
      return callback(CONTACT_SCHEMES.has(scheme) && contactLinks.take(Date.now()) === 'open');
    }

    callback(ALWAYS_ALLOWED.has(permission));
  });

  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details) => {
    if (originOf(requestingOrigin) !== SITE_ORIGIN) return false;
    if (permission === 'media') {
      // Lets a tool list cameras and microphones by name once access has been allowed.
      if (details.mediaType === 'video') return choiceFor('camera') === 'allow';
      if (details.mediaType === 'audio') return choiceFor('microphone') === 'allow';
      return choiceFor('camera') === 'allow' || choiceFor('microphone') === 'allow';
    }
    if (CLIPBOARD_READ.has(permission)) return choiceFor('clipboard') === 'allow';
    // Asked for again, case by case, in the request handler above.
    if (permission === 'display-capture' || permission === 'fileSystem') return true;
    return ALWAYS_ALLOWED.has(permission);
  });

  // No tool uses USB, serial, HID or Bluetooth; never offer a device.
  ses.setDevicePermissionHandler(() => false);

  // ---- screen capture ----------------------------------------------------------------

  let pickerOpen = false;

  ses.setDisplayMediaRequestHandler(async (request, callback) => {
    chooserCalls++;
    // Only the site's own top-level page may capture the screen, on a click, one chooser at a time.
    const requester = originOf(request.securityOrigin) ?? originOf(request.frame?.url);
    const topLevel = !!request.frame && request.frame.parent === null;
    if (requester !== SITE_ORIGIN || !topLevel || !request.userGesture || pickerOpen) return callback(null);
    pickerOpen = true;
    try {
      if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
        // Without the Screen Recording permission the sources show only the desktop picture.
        // Asking for them once makes macOS list the app in System Settings and show its own
        // prompt; a permission granted there takes effect only after the app restarts.
        await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 16, height: 16 } }).catch(() => []);
        await explainMacPrivacy('screen');
        return callback(null);
      }
      const raw = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 320, height: 200 },
        fetchWindowIcons: true,
      });
      const sources: CaptureSource[] = raw.map((s) => ({
        id: s.id,
        name: s.name,
        kind: s.id.startsWith('screen:') ? 'screen' : 'window',
        thumbnail: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL(),
        appIcon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
      }));
      const only = raw.length === 1 ? raw[0] : undefined;
      if (only && isWaylandSession(process.platform, process.env)) {
        // The user has just picked this source in the system's own dialog; a second chooser
        // would ask the same question again. The system's sound is not available here.
        return callback(captureStreams(only, false, process.platform));
      }
      // The picker offers the system's sound only where it can be recorded (see picker.tsx).
      const choice = await hooks.pickCaptureSource(sources, request.audioRequested);
      const picked = choice ? raw.find((s) => s.id === choice.sourceId) : undefined;
      if (!choice || !picked) return callback(null);
      callback(captureStreams(picked, choice.audio && request.audioRequested, process.platform));
    } catch {
      callback(null);
    } finally {
      pickerOpen = false;
    }
  });

  ctx.downloads.attach(ses);
}
