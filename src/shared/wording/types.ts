import type { DesktopOs } from '../platform';

/**
 * The desktop words of one phrase on each system; null leaves the phrase as the site wrote it
 * on that system (a Mac keeps the ⌘ key, for example).
 */
export type BySystem = Readonly<Record<DesktopOs, string | null>>;

/** One phrase of the site in one of its languages and what the desktop app says instead. */
export type PhraseRule = readonly [site: string, desktop: string | BySystem];

/**
 * The desktop wording of one of the site's languages other than English.
 *
 * Phrases are written exactly as the site writes them, as plain text: no pattern characters
 * are needed or understood, except {url}, which stands for the address of any of the site's
 * pages. An apostrophe, a non-breaking space, a zero-width (non-)joiner and the letters and
 * signs from U+0080 to U+00FF (ä, é, ·, « and so on) also match the escaped forms that markup
 * and scripts use for them; the triggers do too. In languages written with spaces, a phrase
 * that starts or ends with a letter matches only whole words there.
 *
 * Rules for both phrases and desktop words:
 * - no quotation mark ("), backslash, angle bracket, ampersand, straight apostrophe ('),
 *   backtick (`) or line break: markup, page data and scripts would have to escape them;
 * - a phrase never spans two separately written pieces of a page's text;
 * - every phrase contains one of `triggers`, and no desktop text contains a phrase again;
 * - a phrase that another language writes the same way has the same desktop words there: a
 *   script holds every language's text side by side, so the app cannot tell the two apart.
 */
export interface LanguageWording {
  /** The language's code, as in the site's paths: 'de' for /de/. */
  readonly code: string;
  /** Words of this language of which every phrase contains at least one: the quick test. */
  readonly triggers: readonly string[];
  readonly phrases: readonly PhraseRule[];
  /**
   * The home page's headline ends with two pieces, the second one in an element of its own
   * ("Right in your " and "browser." in English): as the site writes them, and as the app says them.
   */
  readonly headline?: { readonly site: readonly [string, string]; readonly desktop: readonly [string, string] };
  /** What the site adds after the name of a tool or category in a page's title in this language. */
  readonly titleExtras?: readonly string[];
  /** Page names that read wrongly in the app, and the app's name for them. */
  readonly pageTitles?: Readonly<Record<string, string>>;
}
