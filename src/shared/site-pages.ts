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
 * The site's languages. English is at the root; every other language has a folder of its own,
 * named by its code: two letters (/de/, /zh/, /pt/ ...) or, for a language without a two-letter
 * code, three (/bho/ for Bhojpuri, /mai/ for Maithili). The site adds languages now and then
 * (from 8 to 22 within three days in December 2026), so any first folder of two small letters
 * counts as a language (no English page has such a name), and a first folder of three small
 * letters counts when it is the code of a language (Intl knows its name): /pdf/ is an English
 * category.
 */
export const ENGLISH = 'en';

const LANGUAGE_NAMES = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' });
  } catch {
    return null;
  }
})();
const THREE_LETTER_LANGUAGES = new Map<string, boolean>();

/** Whether a first folder of the site's paths names a language: two small letters, or three that are a language's code. */
export function isLanguageCode(code: string): boolean {
  if (/^[a-z]{2}$/.test(code)) return true;
  if (!/^[a-z]{3}$/.test(code)) return false;
  let known = THREE_LETTER_LANGUAGES.get(code);
  if (known === undefined) {
    let name: string | undefined;
    try {
      name = LANGUAGE_NAMES?.of(code);
    } catch {
      name = undefined;
    }
    known = name !== undefined && name !== code;
    THREE_LETTER_LANGUAGES.set(code, known);
  }
  return known;
}

/** The language folder a path of the site starts with, or null for an English page. */
function languageFolder(pathname: string): string | null {
  const folder = /^\/([a-z]{2,3})(?:\/|$)/.exec(pathname)?.[1];
  return folder !== undefined && isLanguageCode(folder) ? folder : null;
}

/** The language of a path of the site: its language folder, or 'en' for the pages at the root. */
export function languageOfPath(pathname: string): string {
  return languageFolder(pathname) ?? ENGLISH;
}

/** A path of the site without its language folder: /contact/ for /de/contact/. */
export function withoutLanguage(path: string): string {
  const folder = languageFolder(path);
  return folder === null ? path : path.slice(folder.length + 1) || '/';
}

/** The English name of a language code, for example 'German' for 'de'. */
export function languageName(code: string): string {
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
    if (name && name !== code) return name;
  } catch {
    /* not a code Intl knows */
  }
  return code.toUpperCase();
}

/** Language codes in a stable order: English first, then the others by code. */
export function sortLanguages(codes: Iterable<string>): string[] {
  return [...new Set(codes)].sort((a, b) => (a === ENGLISH ? -1 : b === ENGLISH ? 1 : a.localeCompare(b)));
}

/**
 * Pages of the site that the app leaves out, each with everything below it, in English and in
 * every other language (/career/, /de/career/ ...). The Career category holds no tool, only a
 * sponsored listing, so the app neither links to it nor shows it.
 */
const REMOVED_PAGES: readonly string[] = ['career'];
const REMOVED = new RegExp(`^/(?:${REMOVED_PAGES.join('|')})/`);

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

/**
 * The app page that stands in for a path of the site, or null. The same page in another
 * language (/de/contact/) is answered by the same page of the app.
 */
export function panelForSitePath(pathname: string): PanelRoute | null {
  const path = normalPath(pathname);
  return REPLACED[path] ?? REPLACED[withoutLanguage(path)] ?? null;
}

/** Whether a path of the site belongs to a page the app leaves out. */
export function isRemovedSitePath(pathname: string): boolean {
  return REMOVED.test(withoutLanguage(normalPath(pathname)));
}

/** The home page in the language of a path of the site: /zh/ for /zh/career/, / for /career/. */
export function homeForSitePath(pathname: string): string {
  const lang = languageOfPath(normalPath(pathname));
  return lang === ENGLISH ? '/' : `/${lang}/`;
}

/** Whether the app never shows the page at a path of the site, because it replaces it or leaves it out. */
export function isHiddenSitePath(pathname: string): boolean {
  return panelForSitePath(pathname) !== null || isRemovedSitePath(pathname);
}

/** Set on the root element while the document shows a replaced or removed page, so that it is not painted. */
export const REPLACED_ATTRIBUTE = 'data-desktop-replaced';

/** Marks the row that the app adds to the tools' Settings page. */
export const APP_SETTINGS_ROW = 'data-desktop-app-settings';

/**
 * The box on the home page that offers a sponsor slot; the column that holds it holds the
 * sponsors. The box is found by its label, which the site writes in the page's language, so
 * there is one selector for each language the site offered in December 2026. A language added
 * later is caught by the last selector: a labelled box whose list holds a link to a profile on X.
 */
const SPONSOR_BOX_LABELS: readonly string[] = [
  'Sponsor slots',
  'مساحات الرعاية',
  'Sponsorenplätze',
  'Espacios de patrocinio',
  'Emplacements sponsor',
  'प्रायोजक स्लॉट',
  'スポンサー枠',
  'Espaços de patrocínio',
  'Места для спонсоров',
  'ஸ்பான்சர் இடங்கள்',
  'స్పాన్సర్ స్లాట్‌లు',
  '赞助位',
];
const SPONSOR_BOXES = SPONSOR_BOX_LABELS.map((label) => `section[aria-label="${label}" i]`);
/** The box in any language: a labelled box whose list holds a link to a profile on X. */
const SPONSOR_BOX_SHAPE = 'section[aria-label] > p + div > a[href^="https://x.com/" i]';
const SPONSOR_BOX_ANY_LANGUAGE = 'section[aria-label]:has(> p + div > a[href^="https://x.com/" i])';

/**
 * The home page's sponsors since 5 December 2026: the page's top section is a grid of two
 * columns, and the second one holds a "powered by" sponsor link, the label "Sponsored by", a grid
 * of sponsor links and the offer of a slot. Each sponsor link carries data-sponsor-link. The
 * block that holds such a link is hidden, and so is the column (its link sits one or two blocks
 * down); the section then gets one column.
 */
const SPONSOR_LINK = 'a[data-sponsor-link]';
const SPONSOR_HOLDERS = `div:has(> ${SPONSOR_LINK})`;
const SPONSOR_COLUMNS = [
  `section > div:has(${SPONSOR_LINK})`,
  `section > div:has(a[rel~="sponsored" i])`,
  `section > div:has(> div > ${SPONSOR_LINK})`,
  `section > div:has(> div > div > ${SPONSOR_LINK})`,
];
const SPONSOR_GRIDS = [
  `section:has(> div ${SPONSOR_LINK})`,
  `section:has(> div a[rel~="sponsored" i])`,
  `section:has(> div > div > ${SPONSOR_LINK})`,
  `section:has(> div > div > div > ${SPONSOR_LINK})`,
];

/**
 * A paragraph, list item or box that holds a link to a profile on X or Twitter, directly or in a
 * span: the site links there only to its owner (the footer with his name, the notes that ask for
 * feedback, the offer of a sponsor slot with his picture), and no tool writes such a link
 * (checked on every saved page and script in December 2026). So these stay hidden even when the
 * site drops the e-mail link the next rules look for. His picture is the site's file
 * /x-avatar.jpg.
 */
const PROFILE_LINKS = ['a[href^="https://x.com/" i]', 'a[href^="https://twitter.com/" i]'];
const PROFILE_PARTS = [
  ...PROFILE_LINKS.flatMap((link) => [`p:has(> ${link})`, `li:has(> ${link})`, `div:has(> span > ${link})`]),
  'img[src*="/x-avatar." i]',
  'div:has(> img[src*="/x-avatar." i])',
].join(',\n');

/**
 * Links to a removed page or to anything below it, in any language, written with or without
 * the site's address, together with the list item that holds nothing else (the narrow layout's
 * Browse sheet) and the sidebar row built around such a link. A style sheet cannot test for
 * "two letters", so a link counts when it points into the site and holds /career/ anywhere in
 * its path; no tool's address contains that word.
 */
const REMOVED_LINKS = REMOVED_PAGES.flatMap((page) =>
  ['/', SITE_ORIGIN + '/'].flatMap((start) => {
    const link = `a[href^="${start}" i][href*="/${page}/" i]`;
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
a[data-support-link],
div:has(> a[data-support-link]:only-child),
div.grid:has(> div > a[data-support-link]),
aside[aria-labelledby="support-popup-title" i],
aside[role="dialog" i]:has(a[href*="buymeacoffee.com" i]),
aside[role="dialog" i]:has(a[data-support-link]),
a[href^="mailto:" i][href*="subject=Jellykit" i],
p:has(> a[href^="mailto:" i][href*="subject=Jellykit" i]),
a[data-sponsor-link],
a[rel~="sponsored" i],
p:has(+ div > a[data-sponsor-link]),
a[href^="mailto:" i][href*="subject=Sponsoring" i],
${PROFILE_PARTS},
${SPONSOR_BOXES.map((box) => `${box},\ndiv:has(> ${box}),`).join('\n')}
${SPONSOR_BOX_ANY_LANGUAGE},
div:has(> ${SPONSOR_BOX_SHAPE}),
${SPONSOR_HOLDERS},
${SPONSOR_COLUMNS.join(',\n')},
${SITE_USERS_BADGE},
${REMOVED_LINKS},
html[${REPLACED_ATTRIBUTE}] main {
  display: none !important;
}
${SPONSOR_BOXES.map((box) => `section:has(> div > ${box})`).join(',\n')},
section:has(> div > ${SPONSOR_BOX_SHAPE}),
${SPONSOR_GRIDS.join(',\n')} {
  grid-template-columns: minmax(0, 1fr) !important;
}
`;
