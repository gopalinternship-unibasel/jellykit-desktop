import { SITE_ORIGIN } from './constants';
import type { PanelRoute } from './types';

/**
 * How the tools' pages are adapted to the desktop app. The saved files are not rewritten:
 * some parts are hidden by a style sheet, two pages are answered by pages of the app, one page
 * is left out, and the tools' Settings page gets desktop wording (src/preload/site.ts and
 * src/main/main-window.ts do the last three).
 */

/** Pages of the site that the app answers with a page of its own. */
const REPLACED: Readonly<Record<string, PanelRoute>> = { '/contact/': 'contact', '/privacy/': 'privacy' };

/**
 * The site's languages besides English, each under a folder of its own (/zh/, /ja/ and so on),
 * as the site added them in December 2026. English is at the root.
 */
export const SITE_LANGUAGES: readonly string[] = ['zh', 'ja', 'es', 'fr', 'de', 'hi', 'ar'];

/**
 * Pages of the site that the app leaves out, each with everything below it, in English and in
 * each of the other languages. The Career category holds no tool, only a sponsored listing, so
 * the app neither links to it nor shows it.
 */
const REMOVED: readonly string[] = ['/career/'].flatMap((page) => [page, ...SITE_LANGUAGES.map((lang) => `/${lang}${page}`)]);

/**
 * A path the way the saved files are keyed: without query and fragment, with "." and ".."
 * resolved and percent signs decoded, and with a closing slash.
 */
function normalPath(pathname: string): string {
  let p = pathname.split(/[?#]/)[0] ?? '';
  try {
    p = decodeURIComponent(new URL(p, 'https://site.invalid/').pathname);
  } catch {
    // Not something an address can carry: compared as written.
  }
  return p.endsWith('/') ? p : p + '/';
}

/** The app page that stands in for a path of the site, or null. */
export function panelForSitePath(pathname: string): PanelRoute | null {
  return REPLACED[normalPath(pathname)] ?? null;
}

/** Whether a path of the site belongs to a page the app leaves out. */
export function isRemovedSitePath(pathname: string): boolean {
  const p = normalPath(pathname);
  return REMOVED.some((removed) => p.startsWith(removed));
}

/** The home page in the language of a path of the site: /zh/ for /zh/career/, / for /career/. */
export function homeForSitePath(pathname: string): string {
  const lang = /^\/([a-z]{2})\//.exec(normalPath(pathname))?.[1];
  return lang && SITE_LANGUAGES.includes(lang) ? `/${lang}/` : '/';
}

/** Whether the app never shows the page at a path of the site, because it replaces it or leaves it out. */
export function isHiddenSitePath(pathname: string): boolean {
  return panelForSitePath(pathname) !== null || isRemovedSitePath(pathname);
}

/** Set on the root element while the document shows a replaced or removed page, so that it is not painted. */
export const REPLACED_ATTRIBUTE = 'data-desktop-replaced';

/** Marks the row that the app adds to the tools' Settings page. */
export const APP_SETTINGS_ROW = 'data-desktop-app-settings';

/** The box on the home page that offers a sponsor slot; the column that holds it holds the sponsors. */
const SPONSOR_BOX = 'section[aria-label="Sponsor slots" i]';

/**
 * Links to a removed page or to anything below it, written with or without the site's
 * address, together with the list item that holds nothing else (the narrow layout's Browse
 * sheet) and the sidebar row built around such a link.
 */
const REMOVED_LINKS = REMOVED.flatMap((removed) =>
  [removed, SITE_ORIGIN + removed].flatMap((start) => {
    const link = `a[href^="${start}" i]`;
    return [link, `li:has(> ${link}:only-child)`, `li:has(> div > ${link})`];
  }),
).join(',\n');

/**
 * The site's code asks for a donation in a pop-up after a minute of use, unless this entry of
 * the session's storage says the pop-up was closed. The app writes that entry before the
 * page's code runs, so the pop-up never opens; the style sheet below hides it as well.
 */
export const SUPPORT_POPUP_STORAGE_KEY = 'jellykit-support-popup';
export const SUPPORT_POPUP_CLOSED = '{"state":"closed"}';

/** The home page's badge with the number of people who use the website. */
const SITE_USERS_BADGE = 'div:has(+ h1) > span:has(> svg.lucide-users)';

/**
 * Hidden in the desktop app: the site's donation link wherever it stands (alone, with its
 * wrapper, or as a whole settings row), the pop-up that asks for a donation, the notes that
 * ask for feedback through the site's own addresses, the sponsors (every link the site marks
 * as sponsored, the label above such links, the home page's sponsor column with its offer of
 * a slot), the website's count of its users, the links to a removed page, and a replaced or
 * removed page for the moment before the app shows something else.
 * The second rule takes the emptied column out of the home page's top section; what stays in
 * that section keeps the widths the site gives it.
 *
 * One selector the browser cannot read drops the whole rule it stands in, a ":has()" inside
 * a ":has()" for example, so every selector here is plain.
 */
export const SITE_STYLE = `
a[href*="buymeacoffee.com" i],
div:has(> a[href*="buymeacoffee.com" i]:only-child),
div.grid:has(> div > a[href*="buymeacoffee.com" i]),
aside[aria-labelledby="support-popup-title" i],
aside[role="dialog" i]:has(a[href*="buymeacoffee.com" i]),
a[href^="mailto:" i][href*="subject=Jellykit" i],
p:has(> a[href^="mailto:" i][href*="subject=Jellykit" i]),
a[data-sponsor-link],
a[rel~="sponsored" i],
p:has(+ div > a[data-sponsor-link]),
a[href^="mailto:" i][href*="subject=Sponsoring" i],
${SPONSOR_BOX},
div:has(> ${SPONSOR_BOX}),
${SITE_USERS_BADGE},
${REMOVED_LINKS},
html[${REPLACED_ATTRIBUTE}] main {
  display: none !important;
}
section:has(> div > ${SPONSOR_BOX}) {
  grid-template-columns: minmax(0, 1fr) !important;
}
`;
