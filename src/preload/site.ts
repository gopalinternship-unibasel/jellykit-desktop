import { ipcRenderer, webFrame } from 'electron';
import { SITE_ORIGIN } from '../shared/constants';
import { SITE_CHANNELS, type InjectedFile } from '../shared/ipc';
import {
  APP_SETTINGS_ROW,
  REPLACED_ATTRIBUTE,
  SITE_STYLE,
  SUPPORT_POPUP_CLOSED,
  SUPPORT_POPUP_STORAGE_KEY,
  isRemovedSitePath,
  panelForSitePath,
} from '../shared/site-pages';

// Runs in an isolated world next to the tools' pages and exposes nothing to them. It tells the
// shell which theme the page shows, hands files chosen in the shell to a file input of the
// page, and adapts the pages to the desktop app: a style sheet hides the parts that do not
// apply (the sponsors and the donation pop-up among them), links to the Contact and Privacy pages open the app's own
// pages, a page the app leaves out is not shown, and the tools' Settings page gets a way to
// the app's settings. The wording of the pages is not changed here but before they reach the
// window (main/cache/desktop-pages.ts); touching text while the site's code takes over a
// page, or text a person typed into a tool, would break the page.

const isSitePage = location.origin === SITE_ORIGIN && window.top === window;

function reportTheme(): void {
  const attr = document.documentElement?.getAttribute('data-theme');
  const theme = attr === 'light' || attr === 'dark' ? attr : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  ipcRenderer.send(SITE_CHANNELS.theme, theme);
}

function watchTheme(): void {
  const root = document.documentElement;
  if (!root) return;
  reportTheme();
  new MutationObserver(reportTheme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
}

/** Marks the document while it shows a page the app replaces or leaves out, so that the page is not painted. */
function markReplacedPage(): void {
  const root = document.documentElement;
  if (!root) return;
  const replaced = panelForSitePath(location.pathname) !== null || isRemovedSitePath(location.pathname);
  if (replaced !== root.hasAttribute(REPLACED_ATTRIBUTE)) root.toggleAttribute(REPLACED_ATTRIBUTE, replaced);
}

/** A click on a link to a replaced page opens the app's page instead; one to a removed page does nothing. */
function openAppPageInstead(event: MouseEvent): void {
  if (event.button !== 0) return;
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!(link instanceof HTMLAnchorElement)) return;
  let url: URL;
  try {
    url = new URL(link.href);
  } catch {
    return;
  }
  if (url.origin !== SITE_ORIGIN) return;
  const panel = panelForSitePath(url.pathname);
  if (!panel && !isRemovedSitePath(url.pathname)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (panel) ipcRenderer.send(SITE_CHANNELS.openPanel, panel);
}

/**
 * The tools' Settings page knows nothing of the app's own settings, so a row that opens them
 * is added; it borrows the classes of the row below it and looks the same in both themes. The
 * page arrives in desktop wording already; should its data ever come in a form that cannot be
 * reworded on the way, "in this browser" is still put right here. Text and nodes are only
 * changed or added, never removed: the page's own code keeps working on the nodes it made.
 */
function adaptSettingsPage(): void {
  if (location.pathname !== '/settings/') return;
  const main = document.querySelector('main');
  if (!main) return;
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    if (text.includes('in this browser')) node.nodeValue = text.replaceAll('in this browser', 'on this computer');
  }
  if (main.querySelector(`[${APP_SETTINGS_ROW}]`)) return;
  const first = main.querySelector('header + div');
  const title = first?.querySelector('h2');
  if (!first || !title) return; // the page has not been drawn yet
  const sample = [...main.querySelectorAll('button')].find((b) => /clear tool history/i.test(b.textContent ?? ''));

  const row = document.createElement('div');
  row.setAttribute(APP_SETTINGS_ROW, '');
  row.className = first.className;
  const text = document.createElement('div');
  const heading = document.createElement('h2');
  heading.className = title.className;
  heading.textContent = 'App settings';
  const detail = document.createElement('div');
  detail.className = title.nextElementSibling?.className ?? '';
  detail.textContent = 'Downloads folder, offline library, camera and microphone, keyboard shortcut and privacy of the desktop app.';
  text.append(heading, detail);
  const actions = document.createElement('div');
  actions.className = first.lastElementChild?.className ?? '';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = sample?.className ?? '';
  button.textContent = 'Open app settings';
  button.addEventListener('click', () => ipcRenderer.send(SITE_CHANNELS.openPanel, 'settings'));
  actions.append(button);
  row.append(text, actions);
  first.before(row);
}

/**
 * The page's own code first takes over the markup it was delivered with and expects it
 * untouched, so the Settings page is adapted only once that is over.
 */
let settled = false;

function adapt(): void {
  markReplacedPage();
  if (settled) adaptSettingsPage();
}

function watchPage(): void {
  const root = document.documentElement;
  if (!root) return;
  watchTheme();
  adapt();
  // Moving between pages changes the document without loading a new one.
  new MutationObserver(adapt).observe(root, { childList: true, subtree: true, characterData: true });
}

if (isSitePage) {
  webFrame.insertCSS(SITE_STYLE);
  // Before the page's code runs: its donation pop-up counts as closed and never opens.
  try {
    window.sessionStorage.setItem(SUPPORT_POPUP_STORAGE_KEY, SUPPORT_POPUP_CLOSED);
  } catch {
    // Storage refused: the style sheet still hides the pop-up.
  }

  if (document.documentElement) watchPage();
  else {
    const waiter = new MutationObserver(() => {
      if (!document.documentElement) return;
      waiter.disconnect();
      watchPage();
    });
    waiter.observe(document, { childList: true });
  }
  document.addEventListener('DOMContentLoaded', reportTheme, { once: true });
  window.addEventListener(
    'load',
    () =>
      setTimeout(() => {
        settled = true;
        adapt();
      }, 800),
    { once: true },
  );
  document.addEventListener('click', openAppPageInstead, true);
  // A step in the history can change the address without changing the document.
  window.addEventListener('popstate', adapt);
  window.addEventListener('hashchange', adapt);

  ipcRenderer.on(SITE_CHANNELS.openFiles, (_event, payload: { selector: string; files: InjectedFile[] }) => {
    const input = document.querySelector(payload.selector);
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return;
    const transfer = new DataTransfer();
    for (const f of payload.files) {
      const bytes = new Uint8Array(f.data);
      transfer.items.add(new File([bytes], f.name, { type: f.type, lastModified: f.lastModified }));
    }
    input.files = transfer.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
