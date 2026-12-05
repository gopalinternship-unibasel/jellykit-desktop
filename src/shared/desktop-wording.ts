import { APP_NAME, SITE_NAME } from './constants';
import { type DesktopOs, desktopOs } from './platform';
import { LANGUAGE_WORDING } from './wording';
import type { LanguageWording } from './wording/types';

/**
 * The tools were written for a website, and their texts say so: "right in your browser",
 * "stored in this browser", "after your first visit", "close other tabs". In the desktop app
 * those texts are reworded as the files are handed to the window (see cache/desktop-pages.ts
 * for where). The same list of phrases is applied to all three places a text can come from,
 * the page's markup, the page's data and the scripts, because the site's code compares the
 * three when it takes over a page and would put back whatever differs.
 *
 * Rules are whole phrases, never the bare word: "Browser Mockup", "Archive Browser", "sent by
 * browsers" and "Opens in the reader's browser" are the tools' own subject and stay.
 *
 * A replacement must not bring in a character that markup, data or a script would have to
 * escape (no quotation mark, backslash, angle bracket, ampersand or line break); the unit
 * tests check that, and that a reworded text is not changed by a second pass.
 *
 * Every phrase a rule looks for must itself pass TRIGGER (below): page data is tested row by
 * row, and a rule that changed the markup but not the row would make the two disagree.
 *
 * A few texts depend on the system the app runs on: the print dialog, the keyboard, the
 * system's own settings and what the engine can record. There is one list of rules for each of
 * Windows, macOS and Linux, built from the same entries in the same order; an entry either
 * names its words for each system or is left out where it does not apply. The Windows list is
 * the one the app had when it was made for Windows alone, word for word.
 *
 * The rules below are for the site's English texts. Each of its other languages has a list of
 * plain phrases in wording/ (wording/types.ts says how they are written); those are applied
 * first, so that a rule for English never sees a phrase of another language half changed.
 */

type Replacement = string | ((...groups: string[]) => string);

export interface WordingRule {
  /** What the website says. */
  readonly from: RegExp;
  /** What the desktop app says. */
  readonly to: Replacement;
}

/** An apostrophe in the forms markup, data and scripts may write it. */
const AP_FORMS = String.raw`’|'|&#x27;|&#X27;|&#39;|&rsquo;|\\u2019|\\u0027|\\x27`;
/** The same as a group; always the first group of a rule that uses it. */
const AP = `(${AP_FORMS})`;
/** Not followed by a possessive or by a word that makes "browser" part of a thing's name. */
const NOT_A_NAME = `(?!${AP_FORMS}${String.raw`|-|\w| (?:(?:window|frame|tab|extension|console|bar|mockup)s?|chrome|navigation|support)\b)`}`;

/** A rule, or nothing where its words are null because it does not apply on that system. */
const rule = (source: string, to: Replacement | null): WordingRule | null => (to === null ? null : { from: new RegExp(source, 'g'), to });

/** Keeps the capital of a sentence's first word: "Your browser" becomes "The app". */
const cased = (lower: string) => (match: string) => (/^[A-Z]/.test(match) ? lower[0]!.toUpperCase() + lower.slice(1) : lower);

/** The words of one rule on each system; null leaves the rule out on that system. */
type BySystem = Readonly<Record<DesktopOs, Replacement | null>>;

/** The list of rules for one system. */
function buildRules(os: DesktopOs): readonly WordingRule[] {
  const on = (words: BySystem): Replacement | null => words[os];
  const rules: ReadonlyArray<WordingRule | null> = [
    // ---- the home page ---------------------------------------------------------------
    rule('Right in your browser', 'Right on your desktop'),
    // The headline's last word stands in an element of its own, in the markup and in the script.
    rule(String.raw`Right in your (<span class="mark[^"<>]*">)browser\.`, 'Right on your $1desktop.'),
    rule(String.raw`"Right in your ",(\(0,[\w$]+\.jsxs?\)\("span",\{className:"mark[^"]*",children:)"browser\."`, '"Right on your ",$1"desktop."'),
    // Since December 2026 the script holds the headline in every language the site offers,
    // as {en:"...",zh:"...",...} for each of the two parts; only the English parts change.
    rule(
      String.raw`\{en:"Right in your ",([^{}]{0,4000}\}\),\(0,[\w$]+\.jsxs?\)\("span",\{className:"mark[^"]*",children:[\w$]+\(\{en:)"browser\."`,
      '{en:"Right on your ",$1"desktop."',
    ),
    // The app itself is installed; the tools need nothing more.
    rule(String.raw`No sign-up, no install\.`, 'No sign-up, nothing else to install.'),
    rule(String.raw`Files are read by this tab and processed with browser APIs\.`, 'Files are read by this app and processed on your computer.'),
    rule(String.raw`\b([Tt])ap the (star|☆)`, (_m, t, star) => `${t === 'T' ? 'Click' : 'click'} the ${star}`),
    // Only from the start of a number: a start anywhere in a long run of digits and commas
    // would make such a run slow.
    rule(String.raw`\b(?<![\d,])(\d[\d,]*\+? )free online tools\b`, '$1free tools'),
    // The sentence would otherwise name the computer twice.
    rule(String.raw`, your files never leave this device\.`, ', and your files never leave it.'),
    rule('Once loaded, the tools keep working without a connection', 'Once the offline library is downloaded, the tools work without a connection'),
    // The app counts page views for the site unless that is switched off in its settings.
    rule(String.raw`Hand-picked, we don${AP}t track usage\.`, 'Hand-picked.'),

    // ---- the texts every tool page carries --------------------------------------------
    // The HTTP Client is the one tool whose own job is to send what is entered to a server.
    rule(
      'HTTP Client is free and works in your browser: nothing you enter is sent to a server',
      'HTTP Client is free and runs in this app: what you enter goes only to the address you send it to',
    ),
    rule(
      String.raw`No\. HTTP Client runs entirely in your browser on your own device, so your text is never uploaded\. After your first visit it even works offline\.`,
      'Only to the address you enter. HTTP Client sends each request straight from this computer.',
    ),
    // Its description for search engines (not shown in the app) and the note under its Send button.
    rule(
      String.raw`(?<=requests from your browser\. )Free, no sign-up, runs in your browser and nothing is sent to a server\.`,
      'Free, no sign-up, runs in this app and sends your requests only to the address you enter.',
    ),
    rule(String.raw`, no proxy, no server of ours\.`, ', with no proxy in between.'),
    // The developer tools' common answer further down the same page says the opposite ("No. ...
    // nothing is logged or uploaded"). It is put right where it follows the HTTP Client's own
    // answer; on every other developer tool it stays, because there it is true.
    rule(
      String.raw`No\. Tokens, keys, JSON and code are processed locally in your browser, nothing is logged or uploaded\.(?<=HTTP Client sends each request straight from this computer\.[^]{0,3000})`,
      'Only to the address you enter. What you put into a request goes there and nowhere else.',
    ),
    // Descriptions that are not shown on a page; here so that they do not name the computer twice.
    rule('runs in your browser, so your files never leave your device', 'runs on your computer, so your files never leave it'),
    rule('is free and works in your browser:', 'is free and runs in this app:'),
    rule(String.raw` on Jellykit \(https://jellykit\.site/[^)\s"\\<]*\)`, ` in ${APP_NAME}`),
    rule('onto the page, or click to choose', 'onto the window, or click to choose'),
    rule('runs entirely in your browser on your own device', 'runs entirely on your own computer'),
    rule('stay on your device because the PDF is processed in your browser', 'stay on your computer because the PDF is processed there'),
    rule(String.raw`After your first visit it even works offline\.`, 'Once the offline library is downloaded, it even works without a connection.'),
    rule('Works offline after the first visit', 'Works offline once the library is downloaded'),
    rule(String.raw`Does it work on iPhone, Android, Mac and Windows\?`, 'Do I need to install anything else?'),
    rule(
      String.raw`Yes\. It works in any modern browser, Chrome, Safari, Edge or Firefox, with nothing to install\.`,
      `No. It runs inside ${APP_NAME} on this computer, with nothing else to install.`,
    ),
    rule(String.raw`\b(edit a (?:photo|PDF)) online for free`, '$1 for free'),

    // ---- single tools -----------------------------------------------------------------
    // The tools that print: in the app, Print opens the print dialog of the system, not the
    // engine's own preview with its "Save as PDF" destination. On Windows the printer that writes
    // a file is called "Microsoft Print to PDF" (tests/e2e/probe-print.mjs). The print panel of
    // macOS saves a PDF from the PDF menu at its foot, whose first item is "Save as PDF". On
    // Linux the engine shows the GTK print dialog, whose printer that writes a file is "Print to
    // File", with PDF as one of its output formats.
    rule(
      String.raw`Use Print → Save as PDF\. Your browser renders it`,
      on({
        win32: 'Use Print and choose Microsoft Print to PDF as the printer. The app renders it',
        darwin: 'Use Print and choose Save as PDF from the PDF menu. The app renders it',
        linux: 'Use Print and choose Print to File as the printer, with PDF as the output format. The app renders it',
      }),
    ),
    rule(
      'use Print → Save as PDF for non-Latin text',
      on({
        win32: 'use Print and choose Microsoft Print to PDF for non-Latin text',
        darwin: 'use Print and choose Save as PDF from the PDF menu for non-Latin text',
        linux: 'use Print and choose Print to File, with PDF as the output format, for non-Latin text',
      }),
    ),
    // "Click Save as PDF, then choose Save as PDF (or Microsoft Print to PDF) as the printer.":
    // the first "Save as PDF" is the tool's own button and stays. On a Mac the second one is the
    // right name already.
    rule(
      String.raw`(?<=", then choose ",\(0,[\w$]+\.jsx\)\("b",\{children:")Save as PDF(?="\}\)," \(or Microsoft Print to PDF\) as the printer\.")`,
      on({ win32: 'Microsoft Print to PDF', darwin: null, linux: 'Print to File' }),
    ),
    rule(
      String.raw` \(or Microsoft Print to PDF\) as the printer\.`,
      on({ win32: ' as the printer.', darwin: ' from the PDF menu.', linux: ' as the printer, with PDF as the output format.' }),
    ),
    rule(String.raw`Desktop browsers only\. Your recording stays in this tab until you download it\.`, 'Your recording stays in the app until you download it.'),
    // The engine records the sound of the whole system on Windows only (Electron's "loopback"
    // audio), so elsewhere the app offers the microphone alone.
    rule(
      'Record your screen, a window or a tab, with mic and system audio',
      on({
        win32: 'Record your screen or a window, with mic and system audio',
        darwin: 'Record your screen or a window, with mic audio',
        linux: 'Record your screen or a window, with mic audio',
      }),
    ),
    rule(
      'Include tab/system audio',
      on({ win32: 'Include system audio', darwin: 'Include system audio (Windows only)', linux: 'Include system audio (Windows only)' }),
    ),
    rule(String.raw`Output is WebM \(or MP4 in Safari\)\.`, 'Output is WebM, or MP4 if chosen under Format.'),
    rule(String.raw`MP4 output needs a browser that records MP4 \(recent Chrome, Edge and Safari\)\.`, 'The app records both WebM and MP4.'),
    // "Offline" meant "faster than real time" on the website; in this app it would mean the network.
    rule('Browsers can decode most formats but only encode WAV offline, so the output is always WAV', 'The app can decode most formats, and this tool always writes WAV'),
    rule(`can${AP}t be encoded by browsers natively`, 'can$1t be encoded by the app natively'),
    // The app can change files in a folder the user chooses; these two tools do not.
    rule(`Browsers can${AP}t rename files on your disk directly`, 'This tool does not rename the files on your disk'),
    rule(`Browsers can${AP}t delete files on disk`, 'This tool does not delete files on disk'),
    // The engine of the app is fixed: it encodes WebM, MP4 and WebP.
    rule(', whatever this browser can encode', ''),
    rule(String.raw` \(where the browser supports it\)`, ''),
    // Nothing is uploaded: the image is chosen from a file.
    rule('Upload a signature image', 'Choose a signature image'),
    rule('typed or uploaded image', 'typed or imported image'),
    // The File Type Detector: the type that goes with the file's name, next to what its contents say.
    rule(String.raw`\bBrowser says\b`, 'Name suggests'),
    rule('Read directly from this browser', 'Read directly from the built-in browser engine'),
    rule('exist only in this tab', 'exist only in memory'),
    // The tools' System theme follows the light or dark setting of the system.
    rule('System follows your device', on({ win32: 'System follows Windows', darwin: 'System follows macOS', linux: 'System follows the desktop theme' })),
    // The tools' own button erases what the tools keep, not the app's settings or its offline library.
    rule('and preferences from this browser', 'and tool preferences'),
    // Shown with "Try again." when a recording did not start for a reason the engine does not name.
    rule(`This browser doesn${AP}t support it here`, 'The recording could not be started'),
    rule(String.raw`The editor handles files up to 300 MB in the browser\.`, 'The editor handles files up to 300 MB.'),
    rule(String.raw`\bwork in most browsers\b`, 'work in this app'),
    rule(`a compression method browsers (cannot|can${AP}t) decode`, 'a compression method the app $1 decode'),
    rule(String.raw`AVIF decoding needs Chrome, Edge, Firefox or Safari \d+\+\.`, 'AVIF decoding is built into the app.'),
    rule('choose a screen, window or tab', 'choose a screen or a window'),
    rule('Reading browser capabilities', 'Reading the capabilities'),
    // The Browser Info tool reports on the engine the app is built on.
    rule('capabilities of this browser', 'capabilities of the built-in browser engine'),
    // Not shown on screen: the Producer field of the PDFs the editor exports.
    rule(String.raw`\(local, in-browser\)`, '(local)'),
    rule('loaded into this page only', 'loaded into this app only'),
    rule(String.raw`\(OCR\) isn${AP}t available offline`, '(OCR) isn$1t available in this app'),
    // A sample text of the HTML tools, written as markup.
    rule('Generated in your <em>browser</em>', 'Generated on your <em>computer</em>'),
    rule('cannot be decoded by every browser', 'cannot be decoded by the app'),
    rule(String.raw`Browsers limit memory per tab\.`, 'The app limits the memory a tool can use.'),
    rule(String.raw`\bvia your browser${NOT_A_NAME}`, 'via the print dialog'),
    rule(`in a browser you don${AP}t trust, although nothing leaves this page`, 'on a computer you don$1t trust, although nothing leaves this app'),
    rule('requests from other websites', 'requests from other origins'),
    // Shown under the title "Not available in this app.", so the reason says something more.
    rule(String.raw`Screen capture needs a desktop browser \(mobile browsers can${AP}t record the screen\)\.`, 'The app has no way to capture the screen on this computer.'),
    rule(
      String.raw`Camera and microphone access needs a secure \(https or localhost\) page in a current browser\.`,
      'The app has no access to a camera or microphone on this computer.',
    ),
    // After a failed or cancelled recording the same step can simply be repeated.
    rule(String.raw`Try a current version of Chrome, Edge, Firefox or Safari\.`, 'Try again.'),
    // The engine lacks something; only a newer version of the app brings a newer engine.
    rule(String.raw`Try Chrome, Edge, Firefox or Safari(?: on a computer)?\.`, `A newer version of ${APP_NAME} may help.`),
    // Shown when access was refused. Besides the app's own setting there is the system's: the
    // privacy settings of Windows, the Privacy & Security pane of macOS (written with "and",
    // since a replacement brings in no ampersand). Linux desktops differ: some have one switch
    // for every program, none has one per program for an AppImage, deb or rpm install, so the
    // text names the app's own setting only.
    rule(
      String.raw`Allow access in the address bar${AP}s site settings and try again\. On macOS, also check System Settings › Privacy (?:&|&amp;|\\u0026) Security\.`,
      on({
        win32: 'Allow access under Camera, microphone and clipboard in the app settings and try again. Also check the Windows privacy settings.',
        darwin:
          'Allow access under Camera, microphone and clipboard in the app settings and try again. Also check Camera and Microphone under System Settings › Privacy and Security.',
        linux: 'Allow access under Camera, microphone and clipboard in the app settings and try again.',
      }),
    ),
    // What the engine cannot do, the app cannot do; where it is done is the next section.
    rule(String.raw`\b([Nn]ot (?:available|supported)) in this browser${NOT_A_NAME}`, '$1 in this app'),
    rule(String.raw`couldn${AP}t be ((?:re-)?encoded) in this browser${NOT_A_NAME}`, 'couldn$1t be $2 in this app'),

    // ---- keyboard shortcuts -----------------------------------------------------------
    // The site names the Mac key first. On Windows and Linux the key is Ctrl. On a Mac these
    // rules are left out: the engine says Macintosh in its user agent, so the site shows ⌘ and
    // listens for Command itself, and its texts are right as they are.
    ...(os === 'darwin'
      ? []
      : [
          rule(String.raw`⌘([A-Z]) / Ctrl\+\1`, 'Ctrl+$1'),
          rule(String.raw`⌘([A-Z])\b`, 'Ctrl+$1'),
          // The PDF editor's menus: "⌘/Ctrl ⇧Z", "⌘/Ctrl +", "⌘/Ctrl −" (a minus sign), "⌘/Ctrl Z".
          rule('⌘/Ctrl ⇧', 'Ctrl+Shift+'),
          rule(String.raw`⌘/Ctrl \+`, 'Ctrl+Plus'),
          rule('⌘/Ctrl −', 'Ctrl+Minus'),
          rule('⌘/Ctrl ', 'Ctrl+'),
          rule('⌘/Ctrl', 'Ctrl'),
          rule('Ctrl/⌘', 'Ctrl'),
          // A key drawn as a key: the site draws the Mac symbol first and the right name only once
          // its code runs, so the symbol would show for a moment on every page. Changed in the
          // markup and in the script's list of Mac key names alike, so the page's code finds what
          // it expects.
          rule('(?<=>)⌘(?=</kbd>)', 'Ctrl'),
          rule('(?<=aria-label=")⌘(?= [A-Z0-9]")', 'Ctrl'),
          rule(String.raw`(?<=\{mod:")⌘(?=",shift:")`, 'Ctrl'),
        ]),

    // ---- where things are kept and where they run -------------------------------------
    rule(
      String.raw`Clearing site data in your browser, or using the button below, removes everything\.`,
      'Erasing the site data in the app settings, or using the button below, removes everything.',
    ),
    rule(
      String.raw`This browser blocked access to IndexedDB, which can happen in private browsing or when storage is full\.`,
      'Saved data could not be opened, which can happen when the disk is full.',
    ),
    rule(String.raw` \(e\.g\. private browsing\)`, ''),
    rule(String.raw`Exit private mode or free up space\.`, 'Free up disk space.'),
    // The app counts page views for the site unless that is switched off in its settings.
    rule(String.raw`No account, no server, no analytics\.`, 'No account. Page views are counted while online, unless switched off under Privacy in the app settings.'),
    rule(String.raw`stored by this app in this browser\.`, 'stored by the tools on this computer.'),
    rule('this browser-only app', 'this app'),
    rule(String.raw`\b[Ii]n this browser tab\b`, cased('in this app')),
    rule(String.raw`\b[Ii]n this browser profile\b`, cased('on this computer')),
    rule('exceed what a browser tab can hold', 'exceed the available memory'),
    rule(String.raw`\bclose other tabs\b`, 'close other programs'),
    // A text tool's sample post repeats the home page's headline; the two rules below would
    // make it name the computer twice.
    rule(String.raw`right in your browser\. Your files never leave your device`, 'right on your desktop. Your files never leave your computer'),
    rule(String.raw`\b(?:[Ii]n|[Ii]nside|[Ww]ithin) (your|this) browser${NOT_A_NAME}`, (match, which) => cased(`on ${which} computer`)(match)),
    rule(String.raw`\b(from|leaves?) your browser${NOT_A_NAME}`, '$1 your computer'),

    // ---- this device ------------------------------------------------------------------
    // On the website a phone, a tablet or a computer; here always this computer. A thing's name
    // ("device frame", "device pixel ratio") and a camera or microphone ("No device found.") stay.
    rule(String.raw`\b([Yy]our(?: own)?|[Tt]his) device\b(?!-| (?:frame|pixel|type|link|profile)s?\b)`, '$1 computer'),
    rule(String.raw`\b(never leaves?) the device\b`, '$1 the computer'),

    // ---- this tab ---------------------------------------------------------------------
    rule(String.raw`\b([Bb])y this tab\b`, '$1y this app'),
    rule(String.raw`\bthis tab${AP}s memory`, 'the app$1s memory'),
    rule(String.raw`\buntil this tab closes`, 'until the app closes'),
    rule(String.raw`\bin this same tab\b`, 'in the app'),
    rule(String.raw`\bin this tab\b`, 'in the app'),
    // A recording is held in memory by the tool's page, so leaving the tool loses it as well.
    rule('close the tab without downloading', 'leave this tool or close the app without downloading'),

    // ---- the browser as the one that does something ------------------------------------
    // Copying fails for other reasons than a refusal; the clipboard choice in Settings is about reading.
    rule('Clipboard access was blocked by the browser', 'Could not copy to the clipboard'),
    rule('This browser blocked copying images to the clipboard', 'Could not copy the image to the clipboard'),
    rule(`This browser can${AP}t copy images, use Export`, 'Could not copy the image to the clipboard. Use Export instead'),
    rule(String.raw`\b[Yy]our browser${AP}s`, (match, ap) => cased(`the app${ap}s`)(match)),
    rule(String.raw`\b[Tt]his browser${AP}s`, (match, ap) => cased(`this app${ap}s`)(match)),
    rule(String.raw`\b[Tt]he browser${AP}s`, (match, ap) => cased(`the app${ap}s`)(match)),
    rule(String.raw`\b[Yy]our browser${NOT_A_NAME}`, cased('the app')),
    rule(String.raw`\b[Tt]his browser${NOT_A_NAME}`, cased('this app')),
    rule(String.raw`\b[Tt]he browser${NOT_A_NAME}`, cased('the app')),
  ];
  return rules.filter((r): r is WordingRule => r !== null);
}

/**
 * The system the app runs on. The module is used by the main process and the tests; where no
 * process is known it falls back to the rules for Linux, which name no system's own program.
 */
const HOST_PLATFORM: string = typeof process === 'undefined' ? 'linux' : process.platform;

const RULES = new Map<DesktopOs, readonly WordingRule[]>();

/** The rules for a system (process.platform's spelling); any other platform gets Linux's. */
export function wordingRules(platform: string = HOST_PLATFORM): readonly WordingRule[] {
  const os = desktopOs(platform);
  let rules = RULES.get(os);
  if (!rules) {
    rules = buildRules(os);
    RULES.set(os, rules);
  }
  return rules;
}

/**
 * One cheap test that is true for every text a rule could change. Most scripts and many rows
 * of page data fail it and are handed on without running the rules. It is the same on every
 * system: the Windows and Linux lists look for the same phrases, and the Mac list leaves out the
 * keyboard rules, so it looks for a subset of them.
 */
const TRIGGER =
  /brows(?:er|ing)|\btabs?\b|first visit|Safari|online|address bar|Jellykit \(|iPhone|\b[Tt]ap the\b|private mode|this page only|available offline|\bdevice\b|onto the page|⌘|other websites|no analytics|Once loaded|track usage|Upload a signature|uploaded image|(?:Save as|Print to) PDF|server of ours|no install/i;

// ---- the site's other languages ------------------------------------------------------------

/** Characters of a phrase that files may write in other forms, and those forms. */
const CHARACTER_FORMS: Readonly<Record<string, string>> = {
  "'": AP_FORMS,
  '’': AP_FORMS,
  ' ': String.raw` |&nbsp;|&#160;|&#xa0;|\\u00a0|\\xa0`,
  ' ': String.raw` |&#8239;|\\u202f`,
  '‌': String.raw`‌|&zwnj;|\\u200c`,
  '‍': String.raw`‍|&zwj;|\\u200d`,
};

/** Languages written without spaces between words; in the others a phrase matches whole words. */
const WITHOUT_SPACES: ReadonlySet<string> = new Set(['ja', 'zh']);
const LETTER = /[\p{L}\p{M}\p{N}]/u;
const NEXT_TO_LETTER = String.raw`[\p{L}\p{M}\p{N}]`;
/**
 * Escapes in scripts and page data that stand for a line break, a tab, a space or a sign that
 * separates words (non-breaking spaces, ·, « », ’, “ ”, dashes). They end in a letter or a digit,
 * so a whole word may start right after them although the plain check sees a letter there.
 */
const ESCAPED_SEPARATOR = String.raw`\\(?:[nrtv]|x(?:a0|A0|ab|AB|b7|B7|bb|BB)|u(?:00(?:a0|A0|ab|AB|b7|B7|bb|BB)|20(?:1[3489cdCD]|2[fF])))`;
const escapeText = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * The pattern for one character of a phrase: the character itself and the forms files may
 * write it in. Scripts write the characters from U+0080 to U+00FF as \xNN inside template
 * strings (`f\xfcr ${x}`), and JSON may write them as \u00NN.
 */
function characterPattern(ch: string): string {
  const forms = CHARACTER_FORMS[ch];
  if (forms !== undefined) return `(?:${forms})`;
  const code = ch.codePointAt(0) ?? 0;
  if (code < 0x80 || code > 0xff) return escapeText(ch);
  const hex = code.toString(16).padStart(2, '0');
  const either = hex === hex.toUpperCase() ? hex : `${hex}|${hex.toUpperCase()}`;
  return String.raw`(?:${escapeText(ch)}|\\x(?:${either})|\\u00(?:${either}))`;
}

/**
 * In a phrase, stands for the address of one of the site's pages. The address is made of
 * printable ASCII characters other than ) " \ and <, so it ends before a closing bracket, a
 * quote, a tag, a space or any other script's letters (Japanese and Chinese close it with ）).
 */
export const SITE_ADDRESS_MARK = '{url}';
const SITE_ADDRESS = String.raw`https://jellykit\.site/[\x21\x23-\x28\x2A-\x3B\x3D-\x5B\x5D-\x7E]*`;

/** The pattern for a phrase written as plain text. */
function phrasePattern(phrase: string, wholeWords: boolean): string {
  const chars = [...phrase];
  let source = phrase
    .split(SITE_ADDRESS_MARK)
    .map((part) => [...part].map(characterPattern).join(''))
    .join(SITE_ADDRESS);
  if (wholeWords && LETTER.test(chars[0] ?? '')) source = `(?:(?<=${ESCAPED_SEPARATOR})|(?<!${NEXT_TO_LETTER}))${source}`;
  if (wholeWords && LETTER.test(chars[chars.length - 1] ?? '')) source += `(?!${NEXT_TO_LETTER})`;
  return source;
}

/** The quick test for a list of trigger words, with the same character forms as the phrases. */
function triggerPattern(words: readonly string[]): RegExp {
  return words.length > 0 ? new RegExp(words.map((word) => phrasePattern(word, false)).join('|'), 'iu') : NEVER;
}

/** The phrases of one language on one system, as one pattern. */
interface LanguageRules {
  readonly code: string;
  readonly trigger: RegExp;
  /** Every phrase, the longest first, each in a group of its own; null when there is none. */
  readonly find: RegExp | null;
  /** For each group of `find`: the desktop words and the phrase's place in the language's list. */
  readonly words: ReadonlyArray<{ readonly to: string; readonly id: number }>;
  /** The home page's headline as markup writes it: the first piece, the element, the second piece. */
  readonly headline: RegExp | null;
  readonly headlineWords: readonly [string, string] | null;
}

const NEVER = /(?!)/;

function buildLanguage(language: LanguageWording, os: DesktopOs): LanguageRules {
  const whole = !WITHOUT_SPACES.has(language.code);
  const entries = language.phrases
    .map(([site, desktop], id) => ({ site, to: typeof desktop === 'string' ? desktop : desktop[os], id }))
    .filter((e): e is { site: string; to: string; id: number } => e.to !== null)
    // The longest first, so that a phrase wins over a shorter one that starts at the same place.
    .sort((a, b) => [...b.site].length - [...a.site].length || a.id - b.id);
  const groups = entries.map((e) => `(${phrasePattern(e.site, whole)})`);
  const head = language.headline;
  return {
    code: language.code,
    trigger: triggerPattern(language.triggers),
    find: groups.length > 0 ? new RegExp(groups.join('|'), 'gu') : null,
    words: entries.map(({ to, id }) => ({ to, id })),
    headline: head ? new RegExp(`${phrasePattern(head.site[0], false)}(<span class="mark[^"<>]*">)${phrasePattern(head.site[1], false)}`, 'gu') : null,
    headlineWords: head ? head.desktop : null,
  };
}

const LANGUAGE_RULES = new Map<DesktopOs, readonly LanguageRules[]>();

function languageRules(platform: string): readonly LanguageRules[] {
  const os = desktopOs(platform);
  let rules = LANGUAGE_RULES.get(os);
  if (!rules) {
    rules = LANGUAGE_WORDING.map((language) => buildLanguage(language, os));
    LANGUAGE_RULES.set(os, rules);
  }
  return rules;
}

/** The quick test of every language together. */
const ANY_LANGUAGE_TRIGGER: RegExp = triggerPattern(LANGUAGE_WORDING.flatMap((language) => language.triggers));

/**
 * The home page's headline as the script holds it: one list of the first piece in every
 * language, then the element of the second piece with its own list. The English values are
 * left to the English rules. The site's build writes each list with English first and the
 * codes unquoted, two or three letters ({en:"…",zh:"…",bho:"…"}); a build that writes them
 * otherwise needs a new form here.
 */
const HEADLINE_IN_SCRIPT = /\{en:"Right in your ",([^{}]{0,4000})\}\),(\(0,[\w$]+\.jsxs?\)\("span",\{className:"mark[^"]*",children:[\w$]+\(\{en:"browser\.",)([^{}]{0,4000})\}/g;
const HEADLINES: ReadonlyMap<string, NonNullable<LanguageWording['headline']>> = new Map(
  LANGUAGE_WORDING.flatMap((language) => (language.headline ? [[language.code, language.headline] as const] : [])),
);

/** A string as a script writes it between quotation marks, read; null when it holds an escape this does not know. */
function scriptValue(raw: string): string | null {
  try {
    return JSON.parse(`"${raw.replace(/\\x([0-9a-fA-F]{2})/g, '\\u00$1')}"`) as string;
  } catch {
    return null;
  }
}

/** The values of one list of the headline, with the languages whose value was changed. */
function rewordHeadlineValues(values: string, part: 0 | 1, changed: Set<string>): string {
  return values.replace(/(?<![\w$])([a-z]{2,3}):"((?:[^"\\]|\\.)*)"/g, (whole, code: string, raw: string) => {
    const words = HEADLINES.get(code);
    if (!words || scriptValue(raw) !== words.site[part]) return whole;
    changed.add(code);
    return `${code}:"${words.desktop[part]}"`;
  });
}

function rewordLanguages(text: string, seen: WordingObserver | undefined, platform: string): string {
  let out = text;
  if (HEADLINES.size > 0 && out.includes('{en:"Right in your "')) {
    const current = out;
    out = current.replace(HEADLINE_IN_SCRIPT, (match: string, first: string, middle: string, second: string, at: number) => {
      const changed = new Set<string>();
      const after = `{en:"Right in your ",${rewordHeadlineValues(first, 0, changed)}}),${middle}${rewordHeadlineValues(second, 1, changed)}}`;
      for (const code of changed) seen?.(`${code}:headline`, match, after, at, current);
      return after;
    });
  }
  for (const language of languageRules(platform)) {
    if (!language.trigger.test(out)) continue;
    const words = language.headlineWords;
    if (language.headline && words) {
      const current = out;
      out = current.replace(language.headline, (match: string, element: string, at: number) => {
        const after = words[0] + element + words[1];
        seen?.(`${language.code}:headline`, match, after, at, current);
        return after;
      });
    }
    if (!language.find) continue;
    const current = out;
    out = current.replace(language.find, (...args: unknown[]) => {
      const match = args[0] as string;
      const position = args.findIndex((a, i) => i > 0 && typeof a === 'number');
      let group = 1;
      while (group < position && args[group] === undefined) group++;
      const word = language.words[group - 1];
      if (!word) return match;
      seen?.(`${language.code}:${word.id}`, match, word.to, args[position] as number, current);
      return word.to;
    });
  }
  return out;
}

export function mayNeedRewording(text: string): boolean {
  return TRIGGER.test(text) || ANY_LANGUAGE_TRIGGER.test(text);
}

/**
 * Tells a caller which rule changed what; for the tests and the wording survey. A rule for
 * English is told by its place in wordingRules(platform), a phrase of another language as
 * "<code>:<place in its list>", and that language's headline as "<code>:headline".
 */
export type WordingObserver = (rule: number | string, before: string, after: string, at: number, text: string) => void;

/**
 * A text of the website in the words of the desktop app on the given system, by default the
 * one the app runs on: first the phrases of the site's other languages, then the English rules.
 */
export function rewordText(text: string, seen?: WordingObserver, platform: string = HOST_PLATFORM): string {
  let out = ANY_LANGUAGE_TRIGGER.test(text) || text.includes('{en:"Right in your "') ? rewordLanguages(text, seen, platform) : text;
  if (!TRIGGER.test(out)) return out;
  wordingRules(platform).forEach(({ from, to }, index) => {
    from.lastIndex = 0;
    if (!from.test(out)) return;
    from.lastIndex = 0;
    const current = out;
    out = current.replace(from, (...args: unknown[]) => {
      const match = args[0] as string;
      // The arguments after the groups are the position and the whole text.
      const position = args.findIndex((a, i) => i > 0 && typeof a === 'number');
      const groups = args.slice(1, position) as string[];
      const after = typeof to === 'string' ? to.replace(/\$(\d)/g, (_m, n: string) => groups[Number(n) - 1] ?? '') : to(match, ...groups);
      seen?.(index, match, after, args[position] as number, current);
      return after;
    });
  });
  return out;
}

/**
 * Page names that read wrongly in the app: the site's category pages name their group in the
 * plural before "Tools", and its Settings page is not the app's own Settings window (the
 * app's menu calls it "Tool Settings" as well).
 */
const PAGE_TITLES: Readonly<Record<string, string>> = {
  'Images Tools': 'Image Tools',
  'Files Tools': 'File Tools',
  'Utilities Tools': 'Utilities',
  Settings: 'Tool Settings',
  ...Object.fromEntries(LANGUAGE_WORDING.flatMap((language) => Object.entries(language.pageTitles ?? {}))),
};

/** What the site adds after a name in its other languages, the longest first. */
const TITLE_EXTRAS: readonly string[] = LANGUAGE_WORDING.flatMap((language) => language.titleExtras ?? []).sort((a, b) => b.length - a.length);

/**
 * A page title of the website for the window's title bar and the toolbar: the tool's own
 * name without the website's additions ("| Free, No Upload | Jellykit", or what the site adds
 * in another language). The home page's title is an advertising line and gives no name at all.
 */
export function desktopTitle(title: string): string {
  const parts = title
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean);
  const first = parts[0] ?? '';
  if (parts.length <= 1 && new RegExp(`^${SITE_NAME}\\b`).test(first)) return '';
  const kept = parts.filter((part, i) => i === 0 || !(part === SITE_NAME || /^Free\b/.test(part)));
  let name = kept.join(' | ').trim();
  const extra = TITLE_EXTRAS.find((words) => name.endsWith(words));
  name = extra
    ? name.slice(0, name.length - extra.length).trim()
    : name
        .replace(/^(?:Free )?Online /, '')
        .replace(/ Online\b/g, '')
        .trim();
  return PAGE_TITLES[name] ?? name;
}
