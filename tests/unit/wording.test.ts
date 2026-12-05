import { describe, expect, it } from 'vitest';
import { RewordedFiles, rewordFlight, rewordPage, rewordSiteFile, siteFileKind } from '../../src/main/cache/desktop-pages';
import { desktopTitle, mayNeedRewording, rewordText, wordingRules } from '../../src/shared/desktop-wording';
import type { DesktopOs } from '../../src/shared/platform';

/** A backslash followed by "u2019": an apostrophe as a script may write it. */
const ESCAPED_APOSTROPHE = String.fromCharCode(92) + 'u2019';

/** The three systems the app is built for. */
const SYSTEMS: readonly DesktopOs[] = ['win32', 'darwin', 'linux'];

/**
 * What the website says and what the desktop app says on Windows, taken from the site's pages
 * and scripts. Every rule is used by at least one line on every system (checked below). The
 * Windows words are the ones the app had when it was made for Windows alone.
 */
const SAMPLES: ReadonlyArray<readonly [string, string]> = [
  // the home page
  ['Everything you need.\nRight in your browser.', 'Everything you need.\nRight on your desktop.'],
  [
    'Right in your <span class="mark mt-2 rotate-[-1.5deg] bg-[var(--yellow)] px-2">browser.</span>',
    'Right on your <span class="mark mt-2 rotate-[-1.5deg] bg-[var(--yellow)] px-2">desktop.</span>',
  ],
  [
    'children:["Right in your ",(0,a.jsx)("span",{className:"mark mt-2 px-2",children:"browser."})]',
    'children:["Right on your ",(0,a.jsx)("span",{className:"mark mt-2 px-2",children:"desktop."})]',
  ],
  // The same headline in the script of the site's build of December 2026, which holds it in
  // every language. The values of the other languages are changed by their own lists
  // (tests/unit/language-wording.test.ts); here they stand under a code the site does not use.
  [
    'children:[d({en:"Right in your ",xx:"Direkt in deinem ",xy:"就在你的"}),(0,a.jsx)("span",{className:"mark mt-2 rotate-[-1.5deg] bg-[var(--yellow)] px-2",children:d({en:"browser.",xx:"Browser.",xy:"浏览器。"})})]',
    'children:[d({en:"Right on your ",xx:"Direkt in deinem ",xy:"就在你的"}),(0,a.jsx)("span",{className:"mark mt-2 rotate-[-1.5deg] bg-[var(--yellow)] px-2",children:d({en:"desktop.",xx:"Browser.",xy:"浏览器。"})})]',
  ],
  ['Files are read by this tab and processed with browser APIs.', 'Files are read by this app and processed on your computer.'],
  // the home page's line under the headline, since December 2026
  [
    '546 free tools to edit photos, compress images, merge and sign PDFs, clean up data, format code and convert files. No sign-up, no install.',
    '546 free tools to edit photos, compress images, merge and sign PDFs, clean up data, format code and convert files. No sign-up, nothing else to install.',
  ],
  ['Tap the star on any tool to keep it here.', 'Click the star on any tool to keep it here.'],
  ['Open a tool and tap the ☆ next to its name.', 'Open a tool and click the ☆ next to its name.'],
  ['543 free online tools for PDFs, images and more.', '543 free tools for PDFs, images and more.'],
  ['Jellykit · runs in your browser', 'Jellykit · runs on your computer'],
  // a text tool's sample post, which repeats the headline
  [
    'Everything you need, right in your browser. Your files never leave your device ✨ https://example.com/jellykit',
    'Everything you need, right on your desktop. Your files never leave your computer ✨ https://example.com/jellykit',
  ],
  ['All processed directly inside your browser', 'All processed directly on your computer'],
  [
    'All processed directly inside your browser</span>, your files never leave this device.',
    'All processed directly on your computer</span>, and your files never leave it.',
  ],
  ['Once loaded, the tools keep working without a connection.', 'Once the offline library is downloaded, the tools work without a connection.'],
  ['The tools people reach for every day. Hand-picked, we don’t track usage.', 'The tools people reach for every day. Hand-picked.'],
  ['Favorites are stored in this browser.', 'Favorites are stored on this computer.'],
  // every tool page
  [
    'Rotate, flip and straighten images. Jellykit’s Image Rotator is free and works in your browser: your files are processed on your device and never uploaded.',
    'Rotate, flip and straighten images. Jellykit’s Image Rotator is free and runs in this app: your files are processed on your computer and never uploaded.',
  ],
  ['Runs in this browser · nothing uploaded', 'Runs on this computer · nothing uploaded'],
  [
    'Open Image Rotator on Jellykit (https://jellykit.site/tools/image-rotate/). Drop your image onto the page, or click to choose it.',
    'Open Image Rotator in Jellykit Desktop. Drop your image onto the window, or click to choose it.',
  ],
  [
    'No. Image Rotator runs entirely in your browser on your own device, so your images are never uploaded. After your first visit it even works offline.',
    'No. Image Rotator runs entirely on your own computer, so your images are never uploaded. Once the offline library is downloaded, it even works without a connection.',
  ],
  ['Works offline after the first visit', 'Works offline once the library is downloaded'],
  [
    'Send GET, POST, PUT, PATCH and DELETE requests from your browser. Jellykit’s HTTP Client is free and works in your browser: nothing you enter is sent to a server.',
    'Send GET, POST, PUT, PATCH and DELETE requests from your computer. Jellykit’s HTTP Client is free and runs in this app: what you enter goes only to the address you send it to.',
  ],
  [
    'No. HTTP Client runs entirely in your browser on your own device, so your text is never uploaded. After your first visit it even works offline.',
    'Only to the address you enter. HTTP Client sends each request straight from this computer.',
  ],
  [
    'Send GET, POST, PUT, PATCH and DELETE requests from your browser. Free, no sign-up, runs in your browser and nothing is sent to a server.',
    'Send GET, POST, PUT, PATCH and DELETE requests from your computer. Free, no sign-up, runs in this app and sends your requests only to the address you enter.',
  ],
  [
    'children:"Sent directly by your browser"}),", no proxy, no server of ours. Cookies aren’t included.',
    'children:"Sent directly by the app"}),", with no proxy in between. Cookies aren’t included.',
  ],
  // The developer tools' common answer: put right on the HTTP Client's page, kept everywhere else.
  [
    '<dd>No. HTTP Client runs entirely in your browser on your own device, so your text is never uploaded. After your first visit it even works offline.</dd><dt>Is my code or data sent anywhere?</dt><dd>No. Tokens, keys, JSON and code are processed locally in your browser, nothing is logged or uploaded.</dd>',
    '<dd>Only to the address you enter. HTTP Client sends each request straight from this computer.</dd><dt>Is my code or data sent anywhere?</dt><dd>Only to the address you enter. What you put into a request goes there and nowhere else.</dd>',
  ],
  [
    '<dd>No. JSON Formatter runs entirely in your browser on your own device, so your text is never uploaded.</dd><dt>Is my code or data sent anywhere?</dt><dd>No. Tokens, keys, JSON and code are processed locally in your browser, nothing is logged or uploaded.</dd>',
    '<dd>No. JSON Formatter runs entirely on your own computer, so your text is never uploaded.</dd><dt>Is my code or data sent anywhere?</dt><dd>No. Tokens, keys, JSON and code are processed locally on your computer, nothing is logged or uploaded.</dd>',
  ],
  [
    'Rotate, flip and straighten images. Free, no sign-up, runs in your browser, so your files never leave your device.',
    'Rotate, flip and straighten images. Free, no sign-up, runs on your computer, so your files never leave it.',
  ],
  ['Does it work on iPhone, Android, Mac and Windows?', 'Do I need to install anything else?'],
  [
    'Yes. It works in any modern browser, Chrome, Safari, Edge or Firefox, with nothing to install.',
    'No. It runs inside Jellykit Desktop on this computer, with nothing else to install.',
  ],
  ['Files never leave your device', 'Files never leave your computer'],
  [
    'Yes. Contracts, bank statements and IDs stay on your device because the PDF is processed in your browser and never sent to a server.',
    'Yes. Contracts, bank statements and IDs stay on your computer because the PDF is processed there and never sent to a server.',
  ],
  ['Files are read directly from your device; the only limit is your device’s memory.', 'Files are read directly from your computer; the only limit is your computer’s memory.'],
  ['Your files stay on this device.', 'Your files stay on this computer.'],
  ['It all happens on your own device.', 'It all happens on your own computer.'],
  ['The key never leaves the device.', 'The key never leaves the computer.'],
  ['Nothing leaves this device.', 'Nothing leaves this computer.'],
  ['How do I edit a photo online for free?', 'How do I edit a photo for free?'],
  ['How to edit a PDF online for free, with no upload', 'How to edit a PDF for free, with no upload'],
  ['The common formats your browser can read, JPG, PNG and more.', 'The common formats the app can read, JPG, PNG and more.'],
  ['No. Your text stays in this browser tab and is never sent to a server.', 'No. Your text stays in this app and is never sent to a server.'],
  ['Yes. They use your browser’s cryptographically secure random generator (Web Crypto).', 'Yes. They use the app’s cryptographically secure random generator (Web Crypto).'],
  ['Files are read directly from your disk by your browser; the only limit is memory.', 'Files are read directly from your disk by the app; the only limit is memory.'],
  // single tools
  ['Desktop browsers only. Your recording stays in this tab until you download it.', 'Your recording stays in the app until you download it.'],
  ['Record your screen, a window or a tab, with mic and system audio', 'Record your screen or a window, with mic and system audio'],
  ['Uses the browser’s built-in encoder in real time. Output is WebM (or MP4 in Safari).', 'Uses the app’s built-in encoder in real time. Output is WebM, or MP4 if chosen under Format.'],
  [
    'Encoding uses MediaRecorder in real time. MP4 output needs a browser that records MP4 (recent Chrome, Edge and Safari).',
    'Encoding uses MediaRecorder in real time. The app records both WebM and MP4.',
  ],
  ['Browsers can decode most formats but only encode WAV offline, so the output is always WAV.', 'The app can decode most formats, and this tool always writes WAV.'],
  ['Re-encode a video to WebM or MP4, whatever this browser can encode', 'Re-encode a video to WebM or MP4'],
  ['Render pages as WebP images (where the browser supports it). Jellykit’s PDF to WebP', 'Render pages as WebP images. Jellykit’s PDF to WebP'],
  ['label:"Upload a signature image"', 'label:"Choose a signature image"'],
  ['a drawn, typed or uploaded image placed on the page', 'a drawn, typed or imported image placed on the page'],
  ['children:"Browser says"', 'children:"Name suggests"'],
  ['Read directly from this browser. Nothing is sent anywhere.', 'Read directly from the built-in browser engine. Nothing is sent anywhere.'],
  [
    'Keys are generated by your browser’s Web Crypto with a secure random source and exist only in this tab.',
    'Keys are generated by the app’s Web Crypto with a secure random source and exist only in memory.',
  ],
  ['Dark keeps the same bold borders and colors. System follows your device.', 'Dark keeps the same bold borders and colors. System follows Windows.'],
  [
    'Deletes saved projects, favorites, recent files and tools, and preferences from this browser. Files on your computer are not affected.',
    'Deletes saved projects, favorites, recent files and tools, and tool preferences. Files on your computer are not affected.',
  ],
  ['This browser doesn’t support it here.', 'The recording could not be started.'],
  ['This PDF is 412 MB. The editor handles files up to 300 MB in the browser.', 'This PDF is 412 MB. The editor handles files up to 300 MB.'],
  ['compressed formats like MP3 can’t be encoded by browsers natively.', 'compressed formats like MP3 can’t be encoded by the app natively.'],
  ['MP4 (H.264) and WebM work in most browsers. HEVC/ProRes may not.', 'MP4 (H.264) and WebM work in this app. HEVC/ProRes may not.'],
  ['or use a compression method browsers cannot decode.', 'or use a compression method the app cannot decode.'],
  ["Some files use a compression method browsers can't decode.", "Some files use a compression method the app can't decode."],
  ['AVIF decoding needs Chrome, Edge, Firefox or Safari 16+.', 'AVIF decoding is built into the app.'],
  ['Press Record, then choose a screen, window or tab', 'Press Record, then choose a screen or a window'],
  ['Reading browser capabilities…', 'Reading the capabilities…'],
  ['Jellykit PDF Editor (local, in-browser)', 'Jellykit PDF Editor (local)'],
  ['TTF, OTF, WOFF, WOFF2, loaded into this page only, never installed', 'TTF, OTF, WOFF, WOFF2, loaded into this app only, never installed'],
  ['Text recognition (OCR) isn’t available offline.', 'Text recognition (OCR) isn’t available in this app.'],
  ['<p>Generated in your <em>browser</em>.</p>', '<p>Generated on your <em>computer</em>.</p>'],
  ['Some formats cannot be decoded by every browser.', 'Some formats cannot be decoded by the app.'],
  ['Browsers limit memory per tab. Very large images may exceed that limit', 'The app limits the memory a tool can use. Very large images may exceed that limit'],
  ['Print sanitized HTML as a PDF via your browser', 'Print sanitized HTML as a PDF via the print dialog'],
  [
    'Don’t use production secrets in a browser you don’t trust, although nothing leaves this page.',
    'Don’t use production secrets on a computer you don’t trust, although nothing leaves this app.',
  ],
  ['Screen capture needs a desktop browser (mobile browsers can’t record the screen).', 'The app has no way to capture the screen on this computer.'],
  ['Camera and microphone access needs a secure (https or localhost) page in a current browser.', 'The app has no access to a camera or microphone on this computer.'],
  ['Try Chrome, Edge, Firefox or Safari on a computer.', 'A newer version of Jellykit Desktop may help.'],
  ['Try Chrome, Edge, Firefox or Safari.', 'A newer version of Jellykit Desktop may help.'],
  ['Try a current version of Chrome, Edge, Firefox or Safari.', 'Try again.'],
  [
    'Allow access in the address bar’s site settings and try again. On macOS, also check System Settings › Privacy & Security.',
    'Allow access under Camera, microphone and clipboard in the app settings and try again. Also check the Windows privacy settings.',
  ],
  ['Include tab/system audio', 'Include system audio'],
  ['then download them as a ZIP. Browsers can’t rename files on your disk directly.', 'then download them as a ZIP. This tool does not rename the files on your disk.'],
  ['Browsers can’t delete files on disk; you get a list to act on.', 'This tool does not delete files on disk; you get a list to act on.'],
  ['Screen, features and capabilities of this browser', 'Screen, features and capabilities of the built-in browser engine'],
  ['Most often this is CORS: the server doesn’t allow requests from other websites.', 'Most often this is CORS: the server doesn’t allow requests from other origins.'],
  ['Not available in this browser.', 'Not available in this app.'],
  ['Output: not supported in this browser', 'Output: not supported in this app'],
  ['The icons couldn’t be encoded in this browser.', 'The icons couldn’t be encoded in this app.'],
  ['This video couldn’t be re-encoded in this browser', 'This video couldn’t be re-encoded in this app'],
  ['Frames are captured and encoded in this browser.', 'Frames are captured and encoded on this computer.'],
  ['Uses hardware decoding where the browser supports it.', 'Uses hardware decoding where the app supports it.'],
  // keyboard shortcuts
  ['Select pages and press ⌘D / Ctrl+D to duplicate them.', 'Select pages and press Ctrl+D to duplicate them.'],
  ['Search with ⌘K or head back to the dashboard.', 'Search with Ctrl+K or head back to the dashboard.'],
  ['{label:"Undo",shortcut:"⌘/Ctrl Z"}', '{label:"Undo",shortcut:"Ctrl+Z"}'],
  ['{label:"Redo",shortcut:"⌘/Ctrl ⇧Z"}', '{label:"Redo",shortcut:"Ctrl+Shift+Z"}'],
  ['{label:"Zoom in",shortcut:"⌘/Ctrl +"}', '{label:"Zoom in",shortcut:"Ctrl+Plus"}'],
  ['{label:"Zoom out",shortcut:"⌘/Ctrl −"}', '{label:"Zoom out",shortcut:"Ctrl+Minus"}'],
  ['shortcut:"mod+S".replace("mod","⌘/Ctrl")', 'shortcut:"mod+S".replace("mod","Ctrl")'],
  // A key drawn as a key, in the markup and in the script's list of Mac key names.
  [
    '<span class="inline-flex items-center gap-0.5 ml-auto" aria-label="⌘ K"><kbd class="min-w-[20px] px-1">⌘</kbd><kbd class="min-w-[20px] px-1">K</kbd></span>',
    '<span class="inline-flex items-center gap-0.5 ml-auto" aria-label="Ctrl K"><kbd class="min-w-[20px] px-1">Ctrl</kbd><kbd class="min-w-[20px] px-1">K</kbd></span>',
  ],
  [
    'let o={mod:"⌘",shift:"⇧",alt:"⌥",ctrl:"⌃",enter:"↵"},l={mod:"Ctrl",shift:"Shift",alt:"Alt"}',
    'let o={mod:"Ctrl",shift:"⇧",alt:"⌥",ctrl:"⌃",enter:"↵"},l={mod:"Ctrl",shift:"Shift",alt:"Alt"}',
  ],
  ['e.replaceAll("mod","Ctrl/⌘")', 'e.replaceAll("mod","Ctrl")'],
  // where things are kept and where they run
  ['Clearing site data in your browser, or using the button below, removes everything.', 'Erasing the site data in the app settings, or using the button below, removes everything.'],
  [
    'This browser blocked access to IndexedDB, which can happen in private browsing or when storage is full.',
    'Saved data could not be opened, which can happen when the disk is full.',
  ],
  ['IndexedDB is unavailable here (e.g. private browsing). Data is kept only until this tab closes.', 'IndexedDB is unavailable here. Data is kept only until the app closes.'],
  ['Exit private mode or free up space. Your work can still be exported as files.', 'Free up disk space. Your work can still be exported as files.'],
  ['Text recognition (OCR) isn’t available in this browser-only app.', 'Text recognition (OCR) isn’t available in this app.'],
  ['Using IndexedDB in this browser profile:', 'Using IndexedDB on this computer:'],
  ['Very large files can exceed what a browser tab can hold.', 'Very large files can exceed the available memory.'],
  ['Try a smaller file, close other tabs, or reduce the output size.', 'Try a smaller file, close other programs, or reduce the output size.'],
  ['Some pages may use features that cannot be rewritten in the browser, or memory ran out.', 'Some pages may use features that cannot be rewritten in the app, or memory ran out.'],
  ['Send GET, POST, PUT, PATCH and DELETE requests from your browser', 'Send GET, POST, PUT, PATCH and DELETE requests from your computer'],
  ['This token never leaves your browser.', 'This token never leaves your computer.'],
  [
    'No account, no server, no analytics. Recent files and saved projects stay in this browser’s storage until you clear them.',
    'No account. Page views are counted while online, unless switched off under Privacy in the app settings. Recent files and saved projects stay in this app’s storage until you clear them.',
  ],
  ['12 MB stored by this app in this browser.', '12 MB stored by the tools on this computer.'],
  // this tab
  ['Read by this tab only, not uploaded', 'Read by this app only, not uploaded'],
  ['the archive was too large for this tab’s memory.', 'the archive was too large for the app’s memory.'],
  ['background threads in this same tab: so the interface stays responsive.', 'background threads in the app: so the interface stays responsive.'],
  ['It stays in this tab and isn’t saved.', 'It stays in the app and isn’t saved.'],
  ['They’re lost if you close the tab without downloading.', 'They’re lost if you leave this tool or close the app without downloading.'],
  // the tools that print
  [
    'Use Print → Save as PDF. Your browser renders it, so every language and emoji works.',
    'Use Print and choose Microsoft Print to PDF as the printer. The app renders it, so every language and emoji works.',
  ],
  [
    '3 characters can’t be drawn by the built-in PDF font, use Print → Save as PDF for non-Latin text',
    '3 characters can’t be drawn by the built-in PDF font, use Print and choose Microsoft Print to PDF for non-Latin text',
  ],
  [
    'children:["Click ",(0,t.jsx)("b",{children:"Save as PDF"}),", then choose ",(0,t.jsx)("b",{children:"Save as PDF"})," (or Microsoft Print to PDF) as the printer."]',
    'children:["Click ",(0,t.jsx)("b",{children:"Save as PDF"}),", then choose ",(0,t.jsx)("b",{children:"Microsoft Print to PDF"})," as the printer."]',
  ],
  // the browser as the one that does something
  ['Use this browser’s User-Agent', 'Use this app’s User-Agent'],
  ["Restored your unsaved edits from this browser's recovery copy.", "Restored your unsaved edits from this app's recovery copy."],
  ['Clipboard access was blocked by the browser', 'Could not copy to the clipboard'],
  ['This browser blocked copying images to the clipboard', 'Could not copy the image to the clipboard'],
  ['This browser can’t copy images, use Export', 'Could not copy the image to the clipboard. Use Export instead'],
  ['It may be encrypted, corrupted, or unsupported by this browser.', 'It may be encrypted, corrupted, or unsupported by this app.'],
  ['The browser ran out of memory for this operation.', 'The app ran out of memory for this operation.'],
  ['Delete “Poster” from this browser? This cannot be undone.', 'Delete “Poster” from this app? This cannot be undone.'],
  ['Recent files and saved projects stay in this browser’s storage until you clear them.', 'Recent files and saved projects stay in this app’s storage until you clear them.'],
  ['Your browser may not support this.', 'The app may not support this.'],
];

const RECORD_SCREEN = 'Record your screen, a window or a tab, with mic and system audio';
const PRINT_HINT = 'Use Print → Save as PDF. Your browser renders it, so every language and emoji works.';
const PRINT_TOAST = '3 characters can’t be drawn by the built-in PDF font, use Print → Save as PDF for non-Latin text';
const PRINT_DIALOG =
  'children:["Click ",(0,t.jsx)("b",{children:"Save as PDF"}),", then choose ",(0,t.jsx)("b",{children:"Save as PDF"})," (or Microsoft Print to PDF) as the printer."]';
const THEME = 'Dark keeps the same bold borders and colors. System follows your device.';
const MEDIA_REFUSED =
  'Allow access in the address bar’s site settings and try again. On macOS, also check System Settings › Privacy & Security.';
const ALLOW_IN_APP = 'Allow access under Camera, microphone and clipboard in the app settings and try again.';

/**
 * Where macOS and Linux say something else than Windows; every other sample reads the same on
 * all three, except that on a Mac every text with the ⌘ key stays as the site wrote it (see
 * samplesFor).
 */
const ON_OTHER_SYSTEMS: Readonly<Record<Exclude<DesktopOs, 'win32'>, Readonly<Record<string, string>>>> = {
  darwin: {
    [PRINT_HINT]: 'Use Print and choose Save as PDF from the PDF menu. The app renders it, so every language and emoji works.',
    [PRINT_TOAST]: '3 characters can’t be drawn by the built-in PDF font, use Print and choose Save as PDF from the PDF menu for non-Latin text',
    [PRINT_DIALOG]: 'children:["Click ",(0,t.jsx)("b",{children:"Save as PDF"}),", then choose ",(0,t.jsx)("b",{children:"Save as PDF"})," from the PDF menu."]',
    [RECORD_SCREEN]: 'Record your screen or a window, with mic audio',
    'Include tab/system audio': 'Include system audio (Windows only)',
    [THEME]: 'Dark keeps the same bold borders and colors. System follows macOS.',
    [MEDIA_REFUSED]: `${ALLOW_IN_APP} Also check Camera and Microphone under System Settings › Privacy and Security.`,
  },
  linux: {
    [PRINT_HINT]:
      'Use Print and choose Print to File as the printer, with PDF as the output format. The app renders it, so every language and emoji works.',
    [PRINT_TOAST]:
      '3 characters can’t be drawn by the built-in PDF font, use Print and choose Print to File, with PDF as the output format, for non-Latin text',
    [PRINT_DIALOG]:
      'children:["Click ",(0,t.jsx)("b",{children:"Save as PDF"}),", then choose ",(0,t.jsx)("b",{children:"Print to File"})," as the printer, with PDF as the output format."]',
    [RECORD_SCREEN]: 'Record your screen or a window, with mic audio',
    'Include tab/system audio': 'Include system audio (Windows only)',
    [THEME]: 'Dark keeps the same bold borders and colors. System follows the desktop theme.',
    [MEDIA_REFUSED]: ALLOW_IN_APP,
  },
};

/** The samples with what the desktop app says on the given system. */
function samplesFor(os: DesktopOs): ReadonlyArray<readonly [string, string]> {
  if (os === 'win32') return SAMPLES;
  return SAMPLES.map(([website, onWindows]) => {
    const other = ON_OTHER_SYSTEMS[os][website];
    if (other !== undefined) return [website, other] as const;
    // On a Mac the site shows ⌘ and listens for Command itself, so its key texts stay.
    if (os === 'darwin' && website.includes('⌘')) return [website, website] as const;
    return [website, onWindows] as const;
  });
}

/** Texts that are the tools' own subject and must stay as the site wrote them. */
const KEPT = [
  // The buttons of the tools that print keep their names.
  'Print / Save as PDF',
  'children:"Save as PDF"})]})',
  'Print sanitized HTML as a PDF via the print dialog.',
  'Browser Mockup',
  'Archive Browser',
  'Browser Info',
  'Put a screenshot in a browser window',
  'screenshot · mockup · browser frame · background',
  'Parse browser, engine, OS and device from a UA string',
  'what is my browser',
  'Relationship between initiator and target origin (sent by browsers).',
  'User-Agent strings are easy to fake and often frozen by browsers, so treat results as hints.',
  "Opens in the reader's browser when clicked in the saved PDF.",
  'Enable or disable browser features (camera, geolocation…).',
  'Falling back to browser navigation.',
  'Comma-separated to tab-separated',
  'Reveal tabs, NBSPs and invisible characters',
  'Indent with tabs',
  'countdown · kitchen timer · online timer',
  'Link-preview images for websites and blogs',
  'No selectable text on this page.',
  'Forces HTTPS for future visits (HSTS).',
  'https://jellykit.site/tools/browser-info/',
  'Download the result. Nothing is uploaded at any point.',
  'Wrap a screenshot in a device frame',
  'Device pixel ratio',
  'No device found.',
  'Connect a device or choose another one.',
  'The device is busy.',
  'Estimate the electricity cost of a device per day',
  '<meta name="viewport" content="width=device-width, initial-scale=1"/>',
  'Arrange the browser windows side by side.',
  'Compare your browser tabs.',
  'The ⌘ key of a Mac keyboard',
  'shift:"⇧",alt:"⌥"',
  'No account needed',
  'record screen · screen capture · screencast · record tab · loom',
  'Your files have not been uploaded or changed.',
  'Your file and password are never uploaded or stored.',
  'Works offline',
];

describe('desktop wording', () => {
  it('has a sample for every text macOS and Linux word differently', () => {
    const websites = new Set(SAMPLES.map(([website]) => website));
    for (const os of ['darwin', 'linux'] as const) for (const website of Object.keys(ON_OTHER_SYSTEMS[os])) expect(websites.has(website), `${os}: ${website}`).toBe(true);
  });

  for (const os of SYSTEMS) {
    describe(`on ${os}`, () => {
      const samples = samplesFor(os);
      const rules = wordingRules(os);

      it('says what a desktop app says', () => {
        for (const [website, desktop] of samples) expect(rewordText(website, undefined, os), website).toBe(desktop);
      });

      it('uses every rule at least once in these samples', () => {
        const used = new Set<number | string>();
        for (const [website] of samples) rewordText(website, (rule) => used.add(rule), os);
        const unused = rules.map((rule, i) => (used.has(i) ? null : `#${i} ${rule.from.source}`)).filter(Boolean);
        expect(unused).toEqual([]);
      });

      it('leaves the tools’ own subject alone', () => {
        for (const text of KEPT) {
          expect(rewordText(text, undefined, os), text).toBe(text);
          // Many of these lines have no word the rules look for at all and would be handed back
          // unread. With a word added that no rule changes, every line runs through every rule.
          const read = `${text} · tab`;
          expect(mayNeedRewording(read), text).toBe(true);
          expect(rewordText(read, undefined, os), text).toBe(read);
        }
      });

      it('is not changed by a second pass', () => {
        for (const [website] of samples) {
          const once = rewordText(website, undefined, os);
          expect(rewordText(once, undefined, os), website).toBe(once);
        }
      });

      it('finds a trigger word in every phrase a rule looks for', () => {
        // Page data is tested row by row: a phrase without a trigger word of its own would be
        // reworded in the markup and left alone in a row that holds nothing else.
        for (const [website] of samples) {
          rewordText(website, (rule, before) => expect(mayNeedRewording(before), `rule #${rule}: ${before}`).toBe(true), os);
        }
      });

      it('keeps an apostrophe in the form the file wrote it', () => {
        expect(rewordText('use your browser&#x27;s generator', undefined, os)).toBe('use the app&#x27;s generator');
        expect(rewordText("use your browser's generator", undefined, os)).toBe("use the app's generator");
        expect(rewordText(`use your browser${ESCAPED_APOSTROPHE}s generator`, undefined, os)).toBe(`use the app${ESCAPED_APOSTROPHE}s generator`);
        // The camera's advice as markup writes it, with the apostrophe and the ampersand escaped.
        const asMarkup = MEDIA_REFUSED.replace('&', '&amp;').replace('’', '&#x27;');
        expect(asMarkup).toContain('&amp; Security');
        const expected = samples.find(([website]) => website === MEDIA_REFUSED)![1];
        expect(rewordText(asMarkup, undefined, os)).toBe(expected);
        expect(rewordText('use your browser&#39;s generator', undefined, os)).toBe('use the app&#39;s generator');
        expect(rewordText('use your browser&rsquo;s generator', undefined, os)).toBe('use the app&rsquo;s generator');
        const escaped = String.fromCharCode(92) + 'u0027';
        expect(rewordText(`use your browser${escaped}s generator`, undefined, os)).toBe(`use the app${escaped}s generator`);
        // A possessive in any of these forms keeps "browser" from being taken as the one that acts.
        expect(rewordText('in your browser&#39;s storage', undefined, os)).toBe('in the app&#39;s storage');
      });

      it('keeps the capital of a sentence’s first word', () => {
        expect(rewordText('This browser cannot encode AVIF images.', undefined, os)).toBe('This app cannot encode AVIF images.');
        expect(rewordText('In this browser only.', undefined, os)).toBe('On this computer only.');
        expect(rewordText('The browser (or your system settings) blocked access.', undefined, os)).toBe('The app (or your system settings) blocked access.');
      });

      it('brings in no character that markup, data or a script would have to escape', () => {
        // Rules whose own pattern is markup or script text mirror that text and are exempt; the
        // "<" of a lookbehind does not make a pattern markup.
        rules.forEach(({ from, to }, i) => {
          if (/[<"]/.test(from.source.replace(/\(\?<[=!]/g, ''))) return;
          if (typeof to === 'string') {
            expect(to, `rule #${i}`).toMatch(/^[^"\\<>&\n\r]*$/);
            return;
          }
          // A replacement that is worked out from what was found: tried on every place of the
          // samples the rule finds. It may hand on what it was given (an apostrophe written as
          // "&#39;") and must bring in nothing of its own.
          const worksOut = to;
          let tried = 0;
          for (const [website] of samples) {
            website.replace(new RegExp(from.source, 'g'), (...args: unknown[]) => {
              const match = args[0] as string;
              const position = args.findIndex((a, n) => n > 0 && typeof a === 'number');
              const after = worksOut(match, ...(args.slice(1, position) as string[]));
              const broughtIn = (after.match(/["\\<>&\n\r]/g) ?? []).filter((ch) => !match.includes(ch));
              expect(broughtIn, `rule #${i} on "${match}"`).toEqual([]);
              tried++;
              return after;
            });
          }
          expect(tried, `rule #${i}: no sample tries its replacement`).toBeGreaterThan(0);
        });
        for (const [website, desktop] of samples) {
          if (/[<"\\&]/.test(website)) continue;
          expect(desktop, website).toMatch(/^[^"\\<>&\r]*$/);
        }
      });

      it('names no other system’s programs or keys', () => {
        const others: Record<DesktopOs, RegExp> = {
          win32: /macOS|System Settings|Print to File|Save as PDF from/,
          darwin: /Windows(?! only)|Microsoft|Ctrl|Print to File/,
          linux: /Windows(?! only)|Microsoft|macOS|System Settings|Save as PDF from/,
        };
        for (const [website, desktop] of samples) {
          // Only what the rules write counts: a name the site itself uses is left as it is.
          if (others[os].test(website)) continue;
          expect(desktop, website).not.toMatch(others[os]);
        }
      });
    });
  }

  it('keeps the Mac key on a Mac and writes Ctrl on Windows and Linux', () => {
    const text = '<span aria-label="⌘ K"><kbd>⌘</kbd><kbd>K</kbd></span> Search with ⌘K. let o={mod:"⌘",shift:"⇧"}';
    expect(rewordText(text, undefined, 'darwin')).toBe(text);
    const pc = '<span aria-label="Ctrl K"><kbd>Ctrl</kbd><kbd>K</kbd></span> Search with Ctrl+K. let o={mod:"Ctrl",shift:"⇧"}';
    expect(rewordText(text, undefined, 'win32')).toBe(pc);
    expect(rewordText(text, undefined, 'linux')).toBe(pc);
  });

  it('words a text for the system the app runs on unless told another, and any other system like Linux', () => {
    const text = `${THEME} ${RECORD_SCREEN}.`;
    expect(rewordText(text)).toBe(rewordText(text, undefined, process.platform));
    expect(rewordText(text, undefined, 'freebsd')).toBe(rewordText(text, undefined, 'linux'));
    expect(wordingRules('freebsd')).toBe(wordingRules('linux'));
    // Each system has its own list, built once.
    expect(wordingRules('win32')).toBe(wordingRules('win32'));
    expect(wordingRules('darwin')).not.toBe(wordingRules('win32'));
  });

  it('knows from one quick test which texts need the rules', () => {
    for (const [website] of SAMPLES) expect(mayNeedRewording(website), website).toBe(true);
    expect(mayNeedRewording('function add(a, b) { return a + b; }')).toBe(false);
    expect(mayNeedRewording('Rotate, flip and straighten images')).toBe(false);
  });

  it('stays quick on a long run of digits and commas', () => {
    const text = '1,'.repeat(50_000) + ' tab';
    const started = performance.now();
    expect(rewordText(text, undefined, 'win32')).toBe(text);
    expect(performance.now() - started).toBeLessThan(500);
    // Runs of digits with more than one comma between them: every digit could be a start.
    const sparse = ',,1'.repeat(20_000) + ' online';
    const again = performance.now();
    expect(rewordText(sparse, undefined, 'win32')).toBe(sparse);
    expect(performance.now() - again).toBeLessThan(200);
    expect(rewordText('1,000+ free online tools and 12345 free online tools', undefined, 'win32')).toBe('1,000+ free tools and 12345 free tools');
  });

  it('gives a window title without the website’s additions', () => {
    expect(desktopTitle('Image Rotator | Free, No Upload | Jellykit')).toBe('Image Rotator');
    expect(desktopTitle('Thread Splitter | Free, No Sign-up | Jellykit')).toBe('Thread Splitter');
    expect(desktopTitle('X / Twitter Post Image (1600×900) | Free | Jellykit')).toBe('X / Twitter Post Image (1600×900)');
    // The site's own Settings page is not the app's Settings window.
    expect(desktopTitle('Settings | Jellykit')).toBe('Tool Settings');
    expect(desktopTitle('PDF Tools | Free, No Upload | Jellykit')).toBe('PDF Tools');
    expect(desktopTitle('Images Tools | Free, No Upload | Jellykit')).toBe('Image Tools');
    expect(desktopTitle('Files Tools | Free, No Upload | Jellykit')).toBe('File Tools');
    expect(desktopTitle('Utilities Tools | Free, No Upload | Jellykit')).toBe('Utilities');
    expect(desktopTitle('Free Online Photo Editor | Free, No Upload | Jellykit')).toBe('Photo Editor');
    expect(desktopTitle('Online PDF Editor: Edit PDFs Privately | Free | Jellykit')).toBe('PDF Editor: Edit PDFs Privately');
    expect(desktopTitle('Freelance Rate Calculator | Free, No Sign-up | Jellykit')).toBe('Freelance Rate Calculator');
    expect(desktopTitle('Jellykit: 540+ Free Online Tools, No Upload')).toBe('');
    expect(desktopTitle('')).toBe('');
    expect(desktopTitle('Saved copy marker page')).toBe('Saved copy marker page');
  });
});

// ---- page data ---------------------------------------------------------------------------

const utf8 = (s: string) => Buffer.from(s, 'utf8');
const textRow = (id: string, text: string) => `${id}:T${utf8(text).length.toString(16)},${text}`;

/** Reads a stream back into its rows, the way the site's code does. */
function rowsOf(stream: Buffer): string[] {
  const sized = new Set([...'TAOoUSsLlGgMmVb'].map((c) => c.charCodeAt(0)));
  const rows: string[] = [];
  let i = 0;
  while (i < stream.length) {
    const colon = stream.indexOf(58, i);
    if (colon < 0) throw new Error('no row id');
    if (sized.has(stream[colon + 1]!)) {
      const comma = stream.indexOf(44, colon);
      const end = comma + 1 + parseInt(stream.toString('latin1', colon + 2, comma), 16);
      if (end > stream.length) throw new Error('row longer than the stream');
      rows.push(stream.toString('utf8', i, end));
      i = end;
    } else {
      const end = stream.indexOf(10, colon);
      if (end < 0) throw new Error('row without end');
      rows.push(stream.toString('utf8', i, end + 1));
      i = end + 1;
    }
  }
  return rows;
}

describe('page data', () => {
  const ld = '{"@type":"FAQPage","text":"No. Image Rotator runs entirely in your browser on your own device, so your images aren’t uploaded."}';
  const stream = utf8(
    [
      '1:"$Sreact.fragment"\n',
      ':HL["/_next/static/css/a.css","style"]\n',
      '2:I[1234,["/_next/static/chunks/a.js"],"default"]\n',
      textRow('3', ld),
      '4:["$","p",null,{"children":"Runs in this browser · nothing uploaded"}]\n',
      '5:["$","li","Works offline after the first visit",{"children":"Works offline after the first visit"}]\n',
      '6:["$","p",null,{"children":"Rotate, flip and straighten images"}]\n',
    ].join(''),
  );

  it('rewords the rows and writes the new length in front of a text row', () => {
    const out = rewordFlight(stream)!;
    const rows = rowsOf(out);
    expect(rows).toHaveLength(7);
    expect(rows[0]).toBe('1:"$Sreact.fragment"\n');
    expect(rows[1]).toBe(':HL["/_next/static/css/a.css","style"]\n');
    const text = '{"@type":"FAQPage","text":"No. Image Rotator runs entirely on your own computer, so your images aren’t uploaded."}';
    expect(rows[3]).toBe(textRow('3', text));
    expect(rows[4]).toBe('4:["$","p",null,{"children":"Runs on this computer · nothing uploaded"}]\n');
    expect(rows[5]).toBe('5:["$","li","Works offline once the library is downloaded",{"children":"Works offline once the library is downloaded"}]\n');
    expect(rows[6]).toBe('6:["$","p",null,{"children":"Rotate, flip and straighten images"}]\n');
    // Every row that is data still reads as data.
    for (const row of [rows[4]!, rows[5]!, rows[6]!]) expect(() => JSON.parse(row.slice(row.indexOf(':') + 1))).not.toThrow();
  });

  it('hands back the same bytes when no row needs another word', () => {
    const plain = utf8('1:"$Sreact.fragment"\n2:["$","p",null,{"children":"Rotate images"}]\n' + textRow('3', 'Zwölf Boxkämpfer') + '4:null\n');
    expect(rewordFlight(plain)).toBe(plain);
    expect(rewordFlight(Buffer.alloc(0))).toEqual(Buffer.alloc(0));
  });

  it('does not look into rows of binary data', () => {
    const bytes = Buffer.concat([utf8('1:A14,'), utf8('in your browser\n1:xx'), utf8('2:["$","p",null,{"children":"in your browser"}]\n')]);
    const out = rewordFlight(bytes)!;
    expect(out.toString('utf8')).toBe('1:A14,in your browser\n1:xx2:["$","p",null,{"children":"on your computer"}]\n');
  });

  it('refuses bytes that are not a stream of rows', () => {
    expect(rewordFlight(utf8('<!DOCTYPE html><p>in your browser</p>'))).toBeNull();
    expect(rewordFlight(utf8('1:"in your browser"'))).toBeNull(); // a row without its end
    expect(rewordFlight(utf8('1:Tzz,in your browser\n'))).toBeNull(); // a text row without a length
    expect(rewordFlight(utf8('1:Tff,in your browser\n'))).toBeNull(); // longer than the stream
    expect(rewordFlight(utf8('tools in your browser\n'))).toBeNull(); // no row id
  });

  it('is not changed by a second pass', () => {
    const once = rewordFlight(stream)!;
    expect(rewordFlight(once)).toBe(once);
  });

  it('leaves a row alone whose bytes are not text, and says so', () => {
    const row = Buffer.concat([utf8('1:"'), Buffer.from([0xff]), utf8(' in your browser"\n2:["$","p",null,{"children":"in your browser"}]\n')]);
    let told = 0;
    const out = rewordFlight(row, () => told++)!.toString('latin1');
    expect(out).toContain(' in your browser"\n2:');
    expect(out).toContain('2:["$","p",null,{"children":"on your computer"}]');
    expect(told).toBe(1);
    // A row of bytes that are not text and need no other word is nothing to report.
    told = 0;
    rewordFlight(Buffer.concat([utf8('1:"'), Buffer.from([0xff]), utf8(' rotate"\n')]), () => told++);
    expect(told).toBe(0);
  });
});

// ---- pages -------------------------------------------------------------------------------

/** The stream as the site embeds it in a page. */
const embedded = (data: string) =>
  `<script>self.__next_f.push([1,${JSON.stringify(data).replace(/</g, String.fromCharCode(92) + 'u003c')}])</script>`;
const START = '<script>(self.__next_f=self.__next_f||[]).push([0])</script>';

function dataOf(html: string): string {
  let data = '';
  for (const m of html.matchAll(/<script>self\.__next_f\.push\(\[1,("[^"\\]*(?:\\.[^"\\]*)*")\]\)<\/script>/g)) data += JSON.parse(m[1]!) as string;
  return data;
}

describe('pages', () => {
  const data =
    '1:["$","p",null,{"children":"Runs in this browser · nothing uploaded"}]\n' +
    textRow('2', '{"text":"It’s processed in your browser. <b>Really</b>."}') +
    '3:["$","p",null,{"children":"Say \\"hello\\""}]\n';
  const page =
    '<!DOCTYPE html><html><head><title>Image Rotator | Free, No Upload | Jellykit</title>' +
    '<meta name="description" content="Rotate images. Free, no sign-up, runs in your browser."/></head>' +
    '<body><p>Runs in this browser · nothing uploaded</p><p>It&#x27;s read by your browser&#x27;s decoder.</p>' +
    START +
    embedded(data) +
    '</body></html>';

  it('rewords the markup and the data embedded in the page alike', () => {
    const out = rewordPage(page);
    expect(out).toContain('<p>Runs on this computer · nothing uploaded</p>');
    expect(out).toContain('<p>It&#x27;s read by the app&#x27;s decoder.</p>');
    expect(out).toContain('content="Rotate images. Free, no sign-up, runs on your computer."');
    expect(out).toContain(START);
    const rows = rowsOf(utf8(dataOf(out)));
    expect(rows).toEqual([
      '1:["$","p",null,{"children":"Runs on this computer · nothing uploaded"}]\n',
      textRow('2', '{"text":"It’s processed on your computer. <b>Really</b>."}'),
      '3:["$","p",null,{"children":"Say \\"hello\\""}]\n',
    ]);
    // What was escaped for a script inside markup still is.
    const script = out.slice(out.indexOf('self.__next_f.push([1,'));
    expect(script.slice(0, script.indexOf('</script>'))).not.toMatch(/<b>/);
    expect((out.match(/<script>/g) ?? []).length).toBe((page.match(/<script>/g) ?? []).length);
  });

  it('is not changed by a second pass', () => {
    const once = rewordPage(page);
    expect(rewordPage(once)).toBe(once);
  });

  it('collects data that the page embeds in several pieces', () => {
    const cut = 60;
    const split = page.replace(embedded(data), embedded(data.slice(0, cut)) + '<div hidden></div>' + embedded(data.slice(cut)));
    const out = rewordPage(split);
    expect(dataOf(out)).toBe(dataOf(rewordPage(page)));
    expect((out.match(/__next_f\.push\(\[1,/g) ?? []).length).toBe(2);
    expect(out).toContain('<div hidden></div>');
  });

  it('rewords a phrase that the page cuts in two pieces of data', () => {
    const cut = data.indexOf('this browser') + 4;
    const split = page.replace(embedded(data), embedded(data.slice(0, cut)) + embedded(data.slice(cut)));
    expect(dataOf(rewordPage(split))).toBe(dataOf(rewordPage(page)));
  });

  it('escapes what a script inside markup must not carry as it is', () => {
    const LINE = String.fromCharCode(0x2028);
    const odd = `1:["$","p",null,{"children":"Runs in this browser, a & b > c${LINE}d"}]\n`;
    const out = rewordPage(page.replace(embedded(data), embedded(odd)));
    const from = out.indexOf('self.__next_f.push([1,');
    const script = out.slice(from, out.indexOf('</script>', from));
    const escaped = (code: string) => String.fromCharCode(92) + 'u' + code;
    for (const code of ['0026', '003e', '2028']) expect(script, code).toContain(escaped(code));
    expect(script).not.toMatch(new RegExp('[<>&' + LINE + ']'));
    expect(dataOf(out)).toBe(odd.replace('in this browser', 'on this computer'));
  });

  it('reads a very long piece of data', () => {
    const long = `1:["$","p",null,{"children":"${'Rotate images. '.repeat(150_000)}Runs in this browser"}]\n`;
    const out = rewordPage(page.replace(embedded(data), embedded(long)));
    expect(dataOf(out)).toBe(long.replace('in this browser', 'on this computer'));
  });

  it('hands on a page untouched when its data cannot be read', () => {
    const broken = page.replace(embedded(data), embedded('this is not a stream of rows, in your browser'));
    expect(rewordPage(broken)).toBe(broken);
    const unknownKind = page.replace('</body>', '<script>self.__next_f.push([3,"aW4geW91ciBicm93c2Vy"])</script></body>');
    expect(rewordPage(unknownKind)).toBe(unknownKind);
    const otherShape = page.replace('</body>', '<script>self.__next_f.push([1,"4:null\\n"],0)</script></body>');
    expect(rewordPage(otherShape)).toBe(otherShape);
  });

  it('rewords a page that embeds no data', () => {
    expect(rewordPage('<html><body><p>Favorites are stored in this browser.</p></body></html>')).toBe(
      '<html><body><p>Favorites are stored on this computer.</p></body></html>',
    );
  });
});

// ---- which files -----------------------------------------------------------------------------

describe('files handed to the window', () => {
  it('rewords pages, page data and the site’s scripts, and nothing else', () => {
    expect(siteFileKind('/tools/image-rotate/', 'text/html')).toBe('page');
    expect(siteFileKind('/', 'text/html; charset=utf-8')).toBe('page');
    expect(siteFileKind('/tools/image-rotate/index.txt', 'text/plain')).toBe('data');
    expect(siteFileKind('/tools/image-rotate/__next.tools.$d$id.__PAGE__.txt', 'text/plain')).toBe('data');
    expect(siteFileKind('/__next._full.txt', 'text/plain')).toBe('data');
    expect(siteFileKind('/_next/static/chunks/a.js', 'text/javascript')).toBe('script');
    expect(siteFileKind('/_next/static/chunks/a.js', 'application/javascript')).toBe('script');
    expect(siteFileKind('/llms.txt', 'text/plain')).toBeNull();
    expect(siteFileKind('/robots.txt', 'text/plain')).toBeNull();
    expect(siteFileKind('/vendor/pdfjs/pdf.worker.min.mjs', 'text/javascript')).toBeNull();
    expect(siteFileKind('/_next/static/chunks/a.css', 'text/css')).toBeNull();
    expect(siteFileKind('/tools/missing/index.txt', 'text/html')).toBeNull();
    expect(siteFileKind('/logo.png', 'image/png')).toBeNull();
  });

  it('returns the same buffer when a file needs no other word', () => {
    const script = utf8('export const add = (a, b) => a + b;');
    expect(rewordSiteFile('script', script)).toBe(script);
    const notData = utf8('<p>in your browser</p>');
    expect(rewordSiteFile('data', notData)).toBe(notData);
    expect(rewordSiteFile('script', utf8('toast("Clipboard access was blocked by the browser")')).toString()).toBe('toast("Could not copy to the clipboard")');
  });

  it('remembers a reworded file by the hash of what the site delivered', () => {
    const files = new RewordedFiles(60);
    const body = utf8('toast("blocked by the browser")');
    const first = files.get('/_next/static/chunks/a.js', 'text/javascript', 'hash-a', body);
    expect(first.toString()).toBe('toast("blocked by the app")');
    expect(files.get('/_next/static/chunks/a.js', 'text/javascript', 'hash-a', utf8('something else'))).toBe(first);
    // A file of another kind is handed on as it is and not kept.
    const image = utf8('in your browser');
    expect(files.get('/logo.png', 'image/png', 'hash-b', image)).toBe(image);
    // Past the limit the least recently used file is dropped and reworded again when asked for.
    files.get('/_next/static/chunks/b.js', 'text/javascript', 'hash-c', utf8('toast("unsupported by this browser")'));
    files.get('/_next/static/chunks/c.js', 'text/javascript', 'hash-d', utf8('toast("too large for this browser")'));
    const again = files.get('/_next/static/chunks/a.js', 'text/javascript', 'hash-a', body);
    expect(again).not.toBe(first);
    expect(again.equals(first)).toBe(true);
  });

  it('remembers that a file needs no other word and hands on the buffer it was given', () => {
    const files = new RewordedFiles();
    const first = utf8('export const one = 1;');
    const second = utf8('export const one = 1;');
    expect(files.get('/_next/static/chunks/p.js', 'text/javascript', 'hash-p', first)).toBe(first);
    expect(files.get('/_next/static/chunks/p.js', 'text/javascript', 'hash-p', second)).toBe(second);
  });

  it('keeps the kinds of files apart, even for the same bytes', () => {
    const files = new RewordedFiles();
    // As a page its data cannot be read, so it is handed on as it is; as a script it is reworded.
    const body = utf8('<script>self.__next_f.push([3,"x"])</script><p>in your browser</p>');
    expect(files.get('/tools/a/', 'text/html', 'same-hash', body)).toBe(body);
    expect(files.get('/_next/static/chunks/a.js', 'text/javascript', 'same-hash', body).toString()).toContain('<p>on your computer</p>');
    expect(files.get('/tools/a/', 'text/html', 'same-hash', body)).toBe(body);
  });

  it('reports a page, data file or script it could not read, once for each, and nothing else', () => {
    const told: string[] = [];
    const files = new RewordedFiles(undefined, (key) => told.push(key));
    const badPage = utf8('<script>self.__next_f.push([3,"x"])</script><p>in your browser</p>');
    files.get('/tools/a/', 'text/html', 'h1', badPage);
    files.get('/tools/a/', 'text/html', 'h1', badPage);
    files.get('/tools/b/index.txt', 'text/plain', 'h2', utf8('not rows, in your browser'));
    files.get('/tools/c/', 'text/html', 'h3', utf8('<p>in your browser</p>'));
    files.get('/tools/d/index.txt', 'text/plain', 'h4', utf8('not rows and nothing to reword'));
    files.get('/_next/static/chunks/a.js', 'text/javascript', 'h5', utf8('toast("unsupported by this browser")'));
    // A script, and a single row of a data file, whose bytes are not text.
    const badScript = Buffer.concat([Buffer.from([0xff]), utf8('toast("unsupported by this browser")')]);
    expect(files.get('/_next/static/chunks/b.js', 'text/javascript', 'h6', badScript)).toBe(badScript);
    files.get('/tools/e/index.txt', 'text/plain', 'h7', Buffer.concat([utf8('1:"'), Buffer.from([0xff]), utf8(' in your browser"\n2:"in your browser"\n')]));
    expect(told).toEqual(['/tools/a/', '/tools/b/index.txt', '/_next/static/chunks/b.js', '/tools/e/index.txt']);
  });

  it('reports a file once, even after it was dropped from memory and asked for again', () => {
    const told: string[] = [];
    const files = new RewordedFiles(40, (key) => told.push(key));
    const bad = utf8('<script>self.__next_f.push([3,"x"])</script><p>in your browser</p>');
    files.get('/tools/a/', 'text/html', 'h1', bad);
    files.get('/_next/static/chunks/b.js', 'text/javascript', 'h2', utf8('toast("unsupported by this browser")'));
    files.get('/_next/static/chunks/c.js', 'text/javascript', 'h3', utf8('toast("too large for this browser")'));
    files.get('/tools/a/', 'text/html', 'h1', bad);
    expect(told).toEqual(['/tools/a/']);
  });

  it('reports a page whose data holds half of a character pair, and hands it on as it is', () => {
    const told: string[] = [];
    const files = new RewordedFiles(undefined, (key) => told.push(key));
    const half = String.fromCharCode(0xd800);
    const page = utf8('<p>in your browser</p>' + embedded(`1:["$","p",null,{"children":"${half} in your browser"}]` + '\n'));
    expect(files.get('/tools/a/', 'text/html', 'h1', page)).toBe(page);
    expect(told).toEqual(['/tools/a/']);
  });

  it('hands on a file the rules fail on as it is, and reports it', () => {
    const told: string[] = [];
    const files = new RewordedFiles(undefined, (key) => told.push(key));
    const body = Object.assign(utf8('toast("unsupported by this browser")'), {
      toString(): string {
        throw new Error('cannot be read');
      },
    });
    expect(files.get('/_next/static/chunks/a.js', 'text/javascript', 'h1', body)).toBe(body);
    expect(told).toEqual(['/_next/static/chunks/a.js']);
  });

  it('words pages, page data and scripts for the system it was made for', () => {
    const script = utf8('toast("Search with ⌘K. System follows your device.")');
    const onWindows = 'toast("Search with Ctrl+K. System follows Windows.")';
    const onMac = 'toast("Search with ⌘K. System follows macOS.")';
    const onLinux = 'toast("Search with Ctrl+K. System follows the desktop theme.")';
    expect(rewordSiteFile('script', script, undefined, 'win32').toString()).toBe(onWindows);
    expect(rewordSiteFile('script', script, undefined, 'darwin').toString()).toBe(onMac);
    expect(rewordSiteFile('script', script, undefined, 'linux').toString()).toBe(onLinux);
    // By default, the system the app runs on.
    expect(rewordSiteFile('script', script).toString()).toBe(rewordSiteFile('script', script, undefined, process.platform).toString());

    // One store of reworded files per system: what one keeps is never another system's words.
    const mac = new RewordedFiles(undefined, undefined, 'darwin');
    const windows = new RewordedFiles(undefined, undefined, 'win32');
    expect(mac.get('/_next/static/chunks/a.js', 'text/javascript', 'h1', script).toString()).toBe(onMac);
    expect(windows.get('/_next/static/chunks/a.js', 'text/javascript', 'h1', script).toString()).toBe(onWindows);
    expect(mac.get('/_next/static/chunks/a.js', 'text/javascript', 'h1', script).toString()).toBe(onMac);

    const data = '1:["$","p",null,{"children":"System follows your device."}]\n';
    expect(rewordFlight(utf8(data), undefined, 'darwin')!.toString()).toBe(data.replace('your device', 'macOS'));
    const page = '<p>Search with ⌘K</p>' + embedded(data);
    const macPage = rewordPage(page, 'darwin');
    expect(macPage).toContain('<p>Search with ⌘K</p>');
    expect(dataOf(macPage)).toBe(data.replace('your device', 'macOS'));
    const linuxPage = rewordPage(page, 'linux');
    expect(linuxPage).toContain('<p>Search with Ctrl+K</p>');
    expect(dataOf(linuxPage)).toBe(data.replace('your device', 'the desktop theme'));
  });

  it('hands on a file whose bytes are not text as it is', () => {
    const bad = Buffer.concat([Buffer.from([0xff, 0xfe]), utf8('toast("unsupported by this browser")')]);
    expect(rewordSiteFile('script', bad)).toBe(bad);
    // The sign for unreadable bytes may also stand in a text as itself: such a file is reworded.
    const sign = String.fromCharCode(0xfffd);
    expect(rewordSiteFile('script', utf8(`toast("${sign} unsupported by this browser")`)).toString()).toBe(`toast("${sign} unsupported by this app")`);
  });
});
