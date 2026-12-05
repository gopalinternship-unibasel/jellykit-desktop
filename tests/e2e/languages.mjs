// The site's language folders, by the app's rule (src/shared/site-pages.ts): a first folder of two
// small letters, or of three that are a language's code (/bho/, /mai/; not the English /pdf/).
const names = new Intl.DisplayNames(['en'], { type: 'language' });
const known = new Map();

/** Whether a first folder of the site's paths names a language. */
export function isLanguageFolder(folder) {
  if (/^[a-z]{2}$/.test(folder)) return true;
  if (!/^[a-z]{3}$/.test(folder)) return false;
  if (!known.has(folder)) {
    let name;
    try {
      name = names.of(folder);
    } catch {
      name = undefined;
    }
    known.set(folder, name !== undefined && name !== folder);
  }
  return known.get(folder);
}

/** The language folder a path starts with, or null for an English page or a shared file. */
export function languageFolderOf(pathname) {
  const folder = /^\/([a-z]{2,3})(?:\/|$)/.exec(pathname)?.[1];
  return folder !== undefined && isLanguageFolder(folder) ? folder : null;
}

/** A language code as a command line gives it: two letters, or three that are a language's code. */
export const LANGUAGE_CODE = /^[a-z]{2,3}$/;
