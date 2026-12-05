import { describe, expect, it } from 'vitest';
import { rewordPage } from '../../src/main/cache/desktop-pages';
import { APP_NAME } from '../../src/shared/constants';
import { desktopTitle, mayNeedRewording, rewordText } from '../../src/shared/desktop-wording';
import type { DesktopOs } from '../../src/shared/platform';
import { LANGUAGE_WORDING } from '../../src/shared/wording';
import type { BySystem } from '../../src/shared/wording/types';

/**
 * The desktop wording of the site's languages other than English (src/shared/wording/). The
 * phrases themselves were taken from the saved pages and checked against every saved file with
 * tests/e2e/check-wording.mjs; these tests hold each list to the rules of wording/types.ts.
 */

const SYSTEMS: readonly DesktopOs[] = ['win32', 'darwin', 'linux'];
/** What markup, page data or a script (also inside a template string) would have to escape. */
const ESCAPED = /["\\<>&'`\n\r]|\$\{/;
/** A phrase as a page writes it: {url} stands for the address of one of the site's pages. */
const asWritten = (phrase: string): string => phrase.split('{url}').join('https://jellykit.site/de/tools/pdf-merge/');
const wordsOn = (desktop: string | BySystem, os: DesktopOs): string | null => (typeof desktop === 'string' ? desktop : desktop[os]);
const hex = (ch: string, width: number): string => (ch.codePointAt(0) ?? 0).toString(16).padStart(width, '0');
/** A text as a minified script writes it inside a template string: U+0080 to U+00FF as \xNN, ’ and the joiners as \uNNNN. */
const asScript = (text: string): string =>
  [...text]
    .map((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      if (code >= 0x80 && code <= 0xff) return `\\x${hex(ch, 2)}`;
      if ('’\u200c\u200d\u202f'.includes(ch)) return `\\u${hex(ch, 4)}`;
      return ch;
    })
    .join('');
/** A text as markup may write it: entities for the apostrophe, the non-breaking space and the joiners. */
const asMarkup = (text: string): string =>
  text.replace(/’/g, '&#x27;').replace(/\u00a0/g, '&nbsp;').replace(/\u200c/g, '&zwnj;').replace(/\u200d/g, '&zwj;');
const WITHOUT_SPACES = new Set(['ja', 'zh']);

describe('the desktop wording of the site’s other languages', () => {
  it('has one list for each language, under its own code', () => {
    const codes = LANGUAGE_WORDING.map((l) => l.code);
    expect(codes).toEqual(['ar', 'bho', 'bn', 'de', 'es', 'fr', 'hi', 'id', 'ja', 'kn', 'ko', 'mai', 'nl', 'pl', 'pt', 'ru', 'ta', 'te', 'ur', 'vi', 'zh']);
    for (const language of LANGUAGE_WORDING) expect(language.phrases.length, language.code).toBeGreaterThan(0);
  });

  it('gives a phrase that several languages write alike the same words in each of them', () => {
    // A script holds every language's text side by side, so the app cannot tell such phrases apart.
    const first = new Map<string, { code: string; desktop: string | BySystem }>();
    for (const language of LANGUAGE_WORDING) {
      for (const [site, desktop] of language.phrases) {
        const earlier = first.get(site);
        if (!earlier) {
          first.set(site, { code: language.code, desktop });
          continue;
        }
        for (const os of SYSTEMS) {
          expect(wordsOn(desktop, os), `${site} in ${earlier.code} and ${language.code} on ${os}`).toBe(wordsOn(earlier.desktop, os));
        }
      }
    }
  });

  /** The rules, as "<code>:<place>", of the phrases that any language writes as `site`. */
  const rulesFor = (site: string): string[] =>
    LANGUAGE_WORDING.flatMap((l) => l.phrases.flatMap(([s], i) => (s === site ? [`${l.code}:${i}`] : [])));

  for (const language of LANGUAGE_WORDING) {
    describe(language.code, () => {
      const trigger = new RegExp(language.triggers.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'iu');

      it('writes phrases and words that markup, data and scripts can carry as they are', () => {
        for (const [site, desktop] of language.phrases) {
          expect(site, site).not.toMatch(ESCAPED);
          for (const os of SYSTEMS) {
            const words = wordsOn(desktop, os);
            expect(words, `${site} on ${os}`).not.toBe(undefined);
            if (words !== null) expect(words, site).not.toMatch(ESCAPED);
            if (words !== null) expect(words, site).not.toContain('{url}');
          }
        }
        for (const piece of [...(language.headline?.site ?? []), ...(language.headline?.desktop ?? [])]) expect(piece).not.toMatch(ESCAPED);
      });

      it('finds a trigger word in every phrase', () => {
        expect(language.triggers.length).toBeGreaterThan(0);
        for (const [site] of language.phrases) expect(trigger.test(site), site).toBe(true);
        for (const [site] of language.phrases) expect(mayNeedRewording(asWritten(site)), site).toBe(true);
        if (language.headline) expect(trigger.test(language.headline.site.join('')), 'headline').toBe(true);
      });

      for (const os of SYSTEMS) {
        it(`changes every phrase with its own words on ${os}, and a second pass changes nothing`, () => {
          language.phrases.forEach(([site, desktop], i) => {
            const words = wordsOn(desktop, os);
            const seen: Array<number | string> = [];
            const once = rewordText(asWritten(site), (rule) => seen.push(rule), os);
            // Its own rule, or that of a language that writes the phrase alike with the same words
            // (the test above holds those words equal).
            const alike = rulesFor(site);
            if (words === null) {
              expect(seen.filter((rule) => alike.includes(String(rule))), `${site} on ${os}`).toEqual([]);
              return;
            }
            expect(seen.some((rule) => alike.includes(String(rule))), `${site} on ${os}: ${seen.join(', ')}`).toBe(true);
            // Exactly the desktop words: no English rule or other phrase changes them afterwards.
            expect(once, `${site} on ${os}`).toBe(words);
            // No other phrase of another language lands on it.
            expect(seen.filter((rule) => typeof rule === 'string' && !rule.startsWith(`${language.code}:`) && !alike.includes(rule)), site).toEqual([]);
            expect(rewordText(once, undefined, os), site).toBe(once);
          });
        });
      }

      it('keeps an apostrophe-free text the same in markup and in a script', () => {
        // A phrase in a page's markup and in a script string comes out the same.
        for (const [site, desktop] of language.phrases) {
          const words = wordsOn(desktop, 'win32');
          if (words === null) continue;
          const markup = rewordText(`<p>${asWritten(site)}</p>`, undefined, 'win32');
          const script = rewordText(`x:"${asWritten(site)}"`, undefined, 'win32');
          expect(markup.slice(3, -4), site).toBe(script.slice(3, -1));
        }
      });

      it('changes a phrase alike when a script or markup writes its characters in escaped forms', () => {
        for (const [site, desktop] of language.phrases) {
          const words = wordsOn(desktop, 'win32');
          if (words === null) continue;
          const plain = asWritten(site);
          // A template string of a minified script: \xNN and \uNNNN, and a value put in after it.
          const value = '$' + '{v}';
          expect(rewordText(`x:\`${asScript(plain)} ${value}\``, undefined, 'win32'), site).toBe(`x:\`${words} ${value}\``);
          // After an escaped line break in a script or page data, the phrase still starts a word.
          expect(rewordText(`x:"Ok.\\n${plain}"`, undefined, 'win32'), site).toBe(`x:"Ok.\\n${words}"`);
          if (plain !== asMarkup(plain)) expect(rewordText(`<p>${asMarkup(plain)}</p>`, undefined, 'win32'), site).toBe(`<p>${words}</p>`);
        }
      });

      if (!WITHOUT_SPACES.has(language.code)) {
        it('changes only whole words', () => {
          language.phrases.forEach(([site, desktop], i) => {
            if (wordsOn(desktop, 'win32') === null) return;
            const plain = asWritten(site);
            const own = `${language.code}:${i}`;
            const rulesOn = (text: string): Array<number | string> => {
              const seen: Array<number | string> = [];
              rewordText(text, (rule) => seen.push(rule), 'win32');
              return seen;
            };
            // Inside a longer word the phrase's own rule does not apply.
            if (/[\p{L}\p{M}\p{N}]/u.test([...plain][0] ?? '')) expect(rulesOn(`<p>x${plain}</p>`), site).not.toContain(own);
            if (/[\p{L}\p{M}\p{N}]/u.test([...plain].at(-1) ?? '')) expect(rulesOn(`<p>${plain}x</p>`), site).not.toContain(own);
          });
        });
      }

      if (language.headline) {
        const { site, desktop } = language.headline;
        it('words the home page’s headline in the markup and in the script alike', () => {
          const markup = `<span class="t">${site[0]}<span class="mark mt-2 px-2">${site[1]}</span></span>`;
          expect(rewordPage(markup, 'win32')).toBe(`<span class="t">${desktop[0]}<span class="mark mt-2 px-2">${desktop[1]}</span></span>`);
          const script = `(0,s.jsx)("span",{children:[a({en:"Right in your ",${language.code}:"${site[0]}"}),(0,s.jsxs)("span",{className:"mark mt-2",children:a({en:"browser.",${language.code}:"${site[1]}"})})]})`;
          const expected = `(0,s.jsx)("span",{children:[a({en:"Right on your ",${language.code}:"${desktop[0]}"}),(0,s.jsxs)("span",{className:"mark mt-2",children:a({en:"desktop.",${language.code}:"${desktop[1]}"})})]})`;
          expect(rewordText(script, undefined, 'win32')).toBe(expected);
          expect(rewordText(expected, undefined, 'win32')).toBe(expected);
          // A longer key that ends in the language's code is not taken for it.
          const longer = `a({en:"Right in your ",x${language.code}:"${site[0]}"}),(0,s.jsxs)("span",{className:"mark",children:a({en:"browser.",x${language.code}:"${site[1]}"})`;
          expect(rewordText(longer, undefined, 'win32')).toContain(`x${language.code}:"${site[0]}"`);
        });
      }

      it('takes what the site adds to a page title off the name', () => {
        for (const extra of language.titleExtras ?? []) expect(desktopTitle(`Name${extra} | Jellykit`), extra).toBe('Name');
      });
    });
  }

  it('writes the app’s name as the app calls itself', () => {
    // The lists write the name out; change them too if the app is renamed.
    expect(APP_NAME).toBe('Jellykit Desktop');
  });

  it('gives no page name two different names in the app', () => {
    const names = new Map<string, string>();
    for (const language of LANGUAGE_WORDING) {
      for (const [site, app] of Object.entries(language.pageTitles ?? {})) {
        if (names.has(site)) expect(app, site).toBe(names.get(site));
        names.set(site, app);
      }
    }
  });

  it('leaves English texts the other languages’ phrases have nothing to do with', () => {
    for (const text of ['Rotate, flip and straighten images', 'Merge PDF files into one document.', 'Browser Mockup', 'Archive Browser']) {
      expect(rewordText(text, undefined, 'win32'), text).toBe(text);
    }
  });
});
