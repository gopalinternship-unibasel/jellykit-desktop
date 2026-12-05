import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeError, downloadNote, missingSummary, syncErrorNotice, toolsMayHaveChanged } from '../../src/renderer/lib/format';
import { createSaveQueue, patchFor, shouldCopyExternal, toForm, type FormField, type FormValues } from '../../src/renderer/lib/settings-form';
import { TOAST_ACTION_MS, TOAST_MS, toastLifetime } from '../../src/renderer/lib/toast';
import { parseCatalog } from '../../src/shared/catalog';
import { extractPageLinks, extractRefs, parseRouteTree, parseSitemap } from '../../src/shared/refs';
import { DEFAULT_SETTINGS, applySettingsPatch, isAccelerator, isSitePath, normalizeAccelerator, sanitizeSettings } from '../../src/shared/settings-schema';
import type { DownloadRecord, LibraryStatus } from '../../src/shared/types';
import {
  SITE_STYLE,
  SUPPORT_POPUP_CLOSED,
  SUPPORT_POPUP_STORAGE_KEY,
  homeForSitePath,
  isHiddenSitePath,
  isRemovedSitePath,
  languageName,
  isLanguageCode,
  languageOfPath,
  panelForSitePath,
  sortLanguages,
} from '../../src/shared/site-pages';
import { cacheKeyFor, classifyKey, isDocumentKey, routeOfKey, upstreamUrlFor } from '../../src/shared/urlkey';

describe('cacheKeyFor', () => {
  it('uses the decoded path and ignores the query string', () => {
    expect(cacheKeyFor('https://jellykit.site/tools/pdf-merge/?_rsc=abc')).toBe('/tools/pdf-merge/');
    expect(cacheKeyFor('https://jellykit.site/tools/x/__next.tools.%24d%24tool.__PAGE__.txt')).toBe('/tools/x/__next.tools.$d$tool.__PAGE__.txt');
  });

  it('rejects other origins and unsafe paths', () => {
    expect(cacheKeyFor('https://example.com/a.js')).toBeNull();
    expect(cacheKeyFor('http://jellykit.site/a.js')).toBeNull();
    expect(cacheKeyFor('https://jellykit.site/a/..%2f..%2fb')).toBeNull();
    // The URL parser itself resolves dot segments, so this one is simply a different, safe key.
    expect(cacheKeyFor('https://jellykit.site/a/%2e%2e/b')).toBe('/b');
    expect(cacheKeyFor('https://jellykit.site/a%5Cb')).toBeNull();
    expect(cacheKeyFor('not a url')).toBeNull();
  });

  it('round-trips through the upstream URL, encoding the dollar sign', () => {
    const key = '/tools/x/__next.tools.$d$tool.__PAGE__.txt';
    const url = upstreamUrlFor(key);
    expect(url).toBe('https://jellykit.site/tools/x/__next.tools.%24d%24tool.__PAGE__.txt');
    expect(cacheKeyFor(url)).toBe(key);
  });
});

describe('classifyKey and routes', () => {
  it('sorts keys into the three serving classes', () => {
    expect(classifyKey('/_next/static/chunks/abc.js')).toBe('immutable');
    expect(classifyKey('/vendor/pdfjs/cmaps/78-H.bcmap')).toBe('static');
    expect(classifyKey('/logo.png')).toBe('static');
    expect(classifyKey('/tools/pdf-merge/')).toBe('fresh');
    expect(classifyKey('/tools/pdf-merge/index.txt')).toBe('fresh');
    expect(classifyKey('/llms.txt')).toBe('fresh');
  });

  it('knows which route a key belongs to', () => {
    expect(isDocumentKey('/tools/a/')).toBe(true);
    expect(isDocumentKey('/tools/a/index.txt')).toBe(false);
    expect(routeOfKey('/tools/a/')).toBe('/tools/a/');
    expect(routeOfKey('/tools/a/index.txt')).toBe('/tools/a/');
    expect(routeOfKey('/tools/a/__next._tree.txt')).toBe('/tools/a/');
    expect(routeOfKey('/index.txt')).toBe('/');
    expect(routeOfKey('/_next/static/chunks/a.js')).toBeNull();
    expect(routeOfKey('/llms.txt')).toBeNull();
  });
});

describe('extractRefs', () => {
  it('finds absolute and relative build files in script text', () => {
    const js = `e.u=e=>"static/chunks/"+e+".js";import("/_next/static/chunks/abc123.js");x("static/media/font.p.woff2");y='/vendor/pdfjs/pdf.worker.min.mjs'`;
    const refs = extractRefs(js, '/_next/static/chunks/self.js', 'application/javascript');
    expect(refs).toContain('/_next/static/chunks/abc123.js');
    expect(refs).toContain('/_next/static/media/font.p.woff2');
    expect(refs).toContain('/vendor/pdfjs/pdf.worker.min.mjs');
  });

  it('resolves url() in stylesheets against the stylesheet', () => {
    const css = `@font-face{src:url(../media/inter.woff2) format("woff2")}.a{background:url("data:image/png;base64,AAAA")}.b{background:url('/logo.png')}`;
    const refs = extractRefs(css, '/_next/static/css/main.css', 'text/css');
    expect(refs).toContain('/_next/static/media/inter.woff2');
    expect(refs).toContain('/logo.png');
    expect(refs.some((r) => r.includes('data:'))).toBe(false);
  });

  it('follows absolute links to files but not to other pages', () => {
    const html = `<a href="https://jellykit.site/tools/other/">x</a><link href="https://jellykit.site/manifest.webmanifest"><script src="https://cdn.example.com/x.js"></script>`;
    const refs = extractRefs(html, '/', 'text/html');
    expect(refs).toContain('/manifest.webmanifest');
    expect(refs).not.toContain('/tools/other/');
    expect(refs.some((r) => r.includes('example'))).toBe(false);
  });

  it('never returns the file itself, source files or paths that climb out', () => {
    const text = `"/_next/static/chunks/self.js" "/src/app/page.tsx" "/a/../b.js"`;
    expect(extractRefs(text, '/_next/static/chunks/self.js', 'application/javascript')).toEqual([]);
  });
});

describe('extractPageLinks', () => {
  it('finds the pages a document links to, and only those', () => {
    const html = [
      '<a class="x" href="/career/">Careers</a>',
      '<a href="/tools/pdf-merge?from=home#top">Merge</a>',
      "<a href='https://jellykit.site/about'>About</a>",
      '<a href="/career/">again</a>',
      '<a href="#main">skip</a>',
      '<a href="https://example.com/jobs/">elsewhere</a>',
      '<a href="//example.com/x/">protocol-relative</a>',
      '<a href="/logo.png">a file</a>',
      '<a href="/_next/static/chunks/a.js">a build file</a>',
      '<a href="mailto:someone@example.com">mail</a>',
      '<link href="/styles/">not an anchor</link>',
    ].join('\n');
    expect(extractPageLinks(html).sort()).toEqual(['/about/', '/career/', '/tools/pdf-merge/']);
    expect(extractPageLinks('no links here')).toEqual([]);
  });
});

/**
 * What a browser would refuse in a style sheet's selectors: brackets that do not close, and a
 * ":has()" inside a ":has()". One such selector drops the whole rule it stands in.
 */
function selectorFaults(css: string): string[] {
  const faults: string[] = [];
  const open: string[] = [];
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '(') {
      const name = /:[\w-]+$/.exec(css.slice(Math.max(0, i - 24), i))?.[0] ?? '';
      if (name === ':has' && open.includes(':has')) faults.push('nested :has() at ' + i);
      open.push(name || '(');
    } else if (ch === ')') {
      if (!open.pop()) faults.push('")" without "(" at ' + i);
    } else if ((ch === '{' || ch === '}') && open.length) {
      faults.push('unclosed "(" before ' + i);
      open.length = 0;
    }
  }
  if (open.length) faults.push('unclosed "(" at the end');
  return faults;
}

describe('pages of the site that the app replaces', () => {
  it('answers Contact and Privacy with pages of the app, and nothing else', () => {
    expect(panelForSitePath('/contact/')).toBe('contact');
    expect(panelForSitePath('/privacy')).toBe('privacy');
    expect(panelForSitePath('/privacy/?from=settings#top')).toBe('privacy');
    for (const p of ['/', '/settings/', '/tools/privacy-policy-generator/', '/privacy/more/', '/contacts/', '']) expect(panelForSitePath(p)).toBeNull();
    // The same pages in another language, should the site add them.
    expect(panelForSitePath('/de/contact/')).toBe('contact');
    expect(panelForSitePath('/zh/privacy')).toBe('privacy');
    expect(panelForSitePath('/bho/contact/')).toBe('contact');
    expect(panelForSitePath('/mai/privacy/')).toBe('privacy');
    for (const p of ['/de/', '/de/tools/contact/', '/tools/de/contact/', '/pdf/contact/', '/xyz/contact/']) expect(panelForSitePath(p)).toBeNull();
  });

  it('leaves out the Career page, which holds only a sponsored listing', () => {
    for (const p of ['/career/', '/career', '/career/?ref=home#top', '/career/clave/']) expect(isRemovedSitePath(p)).toBe(true);
    for (const p of ['/', '/careers-page/', '/tools/career-planner/', '/images/', '']) expect(isRemovedSitePath(p)).toBe(false);
    expect(panelForSitePath('/career/')).toBeNull();
  });

  it('leaves out the Career page in each of the site’s other languages too, and goes to that language’s home page', () => {
    // Languages of December 2026 (two- and three-letter folders), and any two-letter folder the site may add later.
    for (const lang of ['zh', 'ja', 'es', 'fr', 'de', 'hi', 'ar', 'pt', 'ru', 'ta', 'te', 'ko', 'bn', 'bho', 'mai', 'xx']) {
      expect(isRemovedSitePath(`/${lang}/career/`)).toBe(true);
      expect(isRemovedSitePath(`/${lang}/career/x/`)).toBe(true);
      expect(isRemovedSitePath(`/${lang}/`)).toBe(false);
      expect(isRemovedSitePath(`/${lang}/tools/career-planner/`)).toBe(false);
      expect(homeForSitePath(`/${lang}/career/`)).toBe(`/${lang}/`);
    }
    expect(isRemovedSitePath('/tools/zh/career/')).toBe(false);
    expect(isRemovedSitePath('/pdf/career/')).toBe(false);
    expect(isRemovedSitePath('/xyz/career/')).toBe(false);
    expect(homeForSitePath('/career/')).toBe('/');
    expect(homeForSitePath('/pdf/x/')).toBe('/');
    expect(homeForSitePath('/bho/career/')).toBe('/bho/');
    expect(homeForSitePath('/%7Ah/career')).toBe('/zh/');
  });

  it('tells the language of a path: a two-letter first folder, a three-letter one that is a language code, or English at the root', () => {
    expect(languageOfPath('/')).toBe('en');
    expect(languageOfPath('/tools/pdf-merge/')).toBe('en');
    expect(languageOfPath('/pdf/')).toBe('en');
    expect(languageOfPath('/de/')).toBe('de');
    expect(languageOfPath('/de')).toBe('de');
    expect(languageOfPath('/ta/tools/pdf-merge/index.txt')).toBe('ta');
    expect(languageOfPath('/DE/')).toBe('en');
    expect(languageOfPath('/bho/')).toBe('bho');
    expect(languageOfPath('/mai/tools/pdf-merge/')).toBe('mai');
    for (const p of ['/pdf/x/', '/xyz/', '/tools/bho/', '/bhoo/', '/sponsors/a.png']) expect(languageOfPath(p)).toBe('en');
    expect(isLanguageCode('bho')).toBe(true);
    expect(isLanguageCode('pdf')).toBe(false);
    expect(isLanguageCode('en')).toBe(true);
    expect(languageName('bho')).toBe('Bhojpuri');
    expect(languageName('mai')).toBe('Maithili');
    expect(languageName('de')).toBe('German');
    expect(languageName('te')).toBe('Telugu');
    expect(sortLanguages(['zh', 'de', 'en', 'de'])).toEqual(['en', 'de', 'zh']);
  });

  it('recognises such a page however its address is written', () => {
    for (const p of ['/%63areer/', '/tools/../career/', '/./career', '/career/%20']) expect(isRemovedSitePath(p)).toBe(true);
    expect(panelForSitePath('/%70rivacy/')).toBe('privacy');
    expect(panelForSitePath('/tools/../contact')).toBe('contact');
    // An address that cannot be decoded is compared as written, without an error.
    expect(isRemovedSitePath('/%E0%A4%A/')).toBe(false);
    for (const p of ['/career/', '/contact/', '/privacy']) expect(isHiddenSitePath(p)).toBe(true);
    for (const p of ['/', '/settings/', '/images/', '/tools/privacy-policy-generator/']) expect(isHiddenSitePath(p)).toBe(false);
  });

  it('hides by address and by the site’s own markers, never by a name written into the app', () => {
    expect(SITE_STYLE).toContain('buymeacoffee.com');
    expect(SITE_STYLE).toContain('display: none !important');
    const parts = [
      'a[data-sponsor-link]',
      'a[rel~="sponsored" i]',
      'section[aria-label="Sponsor slots" i]',
      'a[href^="/" i][href*="/career/" i]',
      'a[href^="https://jellykit.site/" i][href*="/career/" i]',
    ];
    for (const part of parts) expect(SITE_STYLE).toContain(part);
    // The sponsor box carries its label in the page's language: German, Arabic and Chinese as examples.
    for (const label of ['Sponsorenplätze', 'مساحات الرعاية', '赞助位']) {
      expect(SITE_STYLE).toContain(`section[aria-label="${label}" i],\ndiv:has(> section[aria-label="${label}" i]),`);
      expect(SITE_STYLE).toContain(`section:has(> div > section[aria-label="${label}" i])`);
    }
    expect(SITE_STYLE).toContain('section[aria-label]:has(> p + div > a[href^="https://x.com/" i])');
    // The column and the top section's grid for a language whose label is not in the list.
    expect(SITE_STYLE).toContain('div:has(> section[aria-label] > p + div > a[href^="https://x.com/" i])');
    expect(SITE_STYLE).toContain('section:has(> div > section[aria-label] > p + div > a[href^="https://x.com/" i]),\n');
    // The owner's footer and feedback notes, by their link to X, without the e-mail link.
    expect(SITE_STYLE).toContain('p:has(> a[href^="https://x.com/" i])');
    // The home page of 5 December 2026: the block that holds a sponsor link, the sponsor column of
    // the top section with that section's grid, the offer of a slot with the owner's picture.
    for (const part of [
      'div:has(> a[data-sponsor-link])',
      'section > div:has(a[data-sponsor-link])',
      'section > div:has(a[rel~="sponsored" i])',
      'section > div:has(> div > a[data-sponsor-link])',
      'section > div:has(> div > div > a[data-sponsor-link])',
      'a[data-support-link]',
      'div:has(> span > a[href^="https://x.com/" i])',
      'img[src*="/x-avatar." i]',
      'div:has(> img[src*="/x-avatar." i])',
    ]) {
      expect(SITE_STYLE).toContain(part);
    }
    expect(SITE_STYLE).toMatch(/section:has\(> div > div > div > a\[data-sponsor-link\]\) \{\n {2}grid-template-columns/);
    expect(SITE_STYLE).not.toMatch(/abhinav/i);
    // The pop-up that asks for a donation, and the website's count of its users on the home page.
    for (const part of ['aside[aria-labelledby="support-popup-title" i]', 'aside[role="dialog" i]:has(a[href*="buymeacoffee.com" i])', 'div:has(+ h1) > span:has(> svg.lucide-users)']) {
      expect(SITE_STYLE).toContain(part);
    }
    // What the site's own code writes when the pop-up is closed, so that it never opens.
    expect(SUPPORT_POPUP_STORAGE_KEY).toBe('jellykit-support-popup');
    expect(JSON.parse(SUPPORT_POPUP_CLOSED)).toEqual({ state: 'closed' });
    // One rule that hides, one that takes the emptied column out of the home page's top section.
    expect(SITE_STYLE.split('{').length).toBe(3);
    expect(SITE_STYLE.split('}').length).toBe(3);
    expect(SITE_STYLE).not.toContain('undefined');
    expect(selectorFaults(SITE_STYLE)).toEqual([]);
  });

  it('would notice an unclosed bracket and a :has() inside a :has()', () => {
    expect(selectorFaults('div:has(> a):has(> b), :is(li, p):has(> a:only-child) { }')).toEqual([]);
    for (const bad of ['div:has(> p:has(> a)) { }', 'div:has(> :is(a, b):has(c)) { }', 'div:has(> a:not(.x) :has(b)) { }', 'div:has(> a { }', 'div) { }']) {
      expect(selectorFaults(bad).length).toBeGreaterThan(0);
    }
  });
});

describe('parseRouteTree and parseSitemap', () => {
  it('reads the build id and the per-segment files', () => {
    const tree = {
      buildId: 'BUILD1',
      tree: {
        name: '',
        param: null,
        slots: { children: { name: 'tools', param: null, slots: { children: { name: 'tool', param: { type: 'd', key: 'pdf-merge' }, slots: { children: { name: '__PAGE__', param: null, slots: null } } } } } },
      },
    };
    const out = parseRouteTree('0:' + JSON.stringify(tree) + '\n');
    expect(out.buildId).toBe('BUILD1');
    expect(out.segmentFiles).toEqual(['__next.tools.txt', '__next.tools.$d$tool.txt', '__next.tools.$d$tool.__PAGE__.txt']);
  });

  it('survives payloads it cannot read', () => {
    expect(parseRouteTree('garbage')).toEqual({ buildId: null, segmentFiles: [] });
    expect(parseRouteTree('0:{not json')).toEqual({ buildId: null, segmentFiles: [] });
  });

  it('lists the site routes once each, with a trailing slash', () => {
    const xml = `<urlset><url><loc>https://jellykit.site/</loc></url><url><loc>https://jellykit.site/tools/a</loc></url><url><loc>https://jellykit.site/tools/a/</loc></url><url><loc>https://other.site/x/</loc></url></urlset>`;
    expect(parseSitemap(xml)).toEqual(['/', '/tools/a/']);
  });
});

describe('parseCatalog', () => {
  const text = [
    '# Jellykit',
    '## About',
    '- [Home](https://jellykit.site/): not a tool',
    '## Tools',
    '### Images (2)',
    '- [Image Crop](https://jellykit.site/tools/image-crop/): Crop an image.',
    '- [Image Rotate](https://jellykit.site/tools/image-rotate/): Rotate an image.',
    '- [Image Crop](https://jellykit.site/tools/image-crop/): duplicate line',
    '### Privacy & Security (1)',
    '- [Hash](https://jellykit.site/tools/hash/): Hash text.',
    '- [Elsewhere](https://example.com/tools/zzz/): other site',
    '### Empty (0)',
    '## Links',
    '- [Not a tool](https://jellykit.site/tools/nope/): outside the tools section',
  ].join('\n');

  it('reads categories and tools from the tools section only', () => {
    const catalog = parseCatalog(text);
    expect(catalog.categories).toEqual([
      { slug: 'images', name: 'Images', count: 2 },
      { slug: 'security', name: 'Privacy & Security', count: 1 },
    ]);
    expect(catalog.tools.map((t) => t.id)).toEqual(['image-crop', 'image-rotate', 'hash']);
    expect(catalog.tools[0]).toEqual({ id: 'image-crop', name: 'Image Crop', description: 'Crop an image.', category: 'images', path: '/tools/image-crop/' });
  });
});

describe('settings', () => {
  it('fills in defaults and drops invalid values', () => {
    const s = sanitizeSettings({ offline: { autoSync: 'yes', workOffline: true }, appearance: { zoom: 99, shellTheme: 'pink' }, startup: { page: 'last', lastPath: 'https://evil.example/' }, junk: 1 });
    expect(s.offline).toEqual({ autoSync: true, workOffline: true });
    expect(s.appearance.shellTheme).toBe('match-site');
    expect(s.appearance.zoom).toBeLessThanOrEqual(3);
    expect(s.startup).toEqual({ page: 'last', lastPath: null });
    expect(Object.keys(s).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it('applies a partial change without touching the rest', () => {
    const next = applySettingsPatch(DEFAULT_SETTINGS, { offline: { workOffline: true }, shortcuts: { globalToggle: 'Ctrl+Alt+J' } });
    expect(next.offline).toEqual({ autoSync: true, workOffline: true });
    expect(next.shortcuts.globalToggle).toBe('Ctrl+Alt+J');
    expect(next.downloads).toEqual(DEFAULT_SETTINGS.downloads);
    expect(DEFAULT_SETTINGS.offline.workOffline).toBe(false);
  });

  it('accepts only site paths and real accelerators', () => {
    expect(isSitePath('/tools/pdf-merge/')).toBe(true);
    expect(isSitePath('//evil.example/')).toBe(false);
    expect(isSitePath('https://jellykit.site/')).toBe(false);
    expect(isSitePath('/a\\b')).toBe(false);
    expect(isAccelerator('Ctrl+Alt+J')).toBe(true);
    expect(isAccelerator('CommandOrControl+Shift+F5')).toBe(true);
    expect(isAccelerator('J')).toBe(false);
    expect(isAccelerator('Shift+J')).toBe(false);
    expect(isAccelerator('Ctrl+Alt+')).toBe(false);
    expect(isAccelerator('Hyper+J')).toBe(false);
  });
});

describe('shortcut text', () => {
  it('normalises case, spaces and modifier spelling', () => {
    expect(normalizeAccelerator('ctrl+alt+j')).toBe('Ctrl+Alt+J');
    expect(normalizeAccelerator('Ctrl + Alt + j')).toBe('Ctrl+Alt+J');
    expect(normalizeAccelerator('  CONTROL+shift+f5 ')).toBe('Control+Shift+F5');
    expect(normalizeAccelerator('cmdorctrl+pageup')).toBe('CmdOrCtrl+PageUp');
    expect(normalizeAccelerator('commandorcontrol+SPACE')).toBe('CommandOrControl+Space');
    expect(normalizeAccelerator('   ')).toBe('');
  });

  it('keeps what it does not know, so validation still fails', () => {
    expect(normalizeAccelerator('hyper+j')).toBe('hyper+J');
    expect(normalizeAccelerator('ctrl+')).toBe('Ctrl+');
    expect(normalizeAccelerator('+')).toBe('+');
    for (const bad of ['hyper+j', 'ctrl+', '+', 'shift+j', 'ctrl+esc', 'j']) expect(isAccelerator(normalizeAccelerator(bad))).toBe(false);
  });

  it('produces only text the validator and the sanitiser accept', () => {
    for (const typed of ['ctrl+alt+j', 'Ctrl + Alt + J', 'super+1', 'alt+shift+delete', 'ctrl+f24', 'control+tab']) {
      const normal = normalizeAccelerator(typed);
      expect(isAccelerator(normal)).toBe(true);
      expect(normalizeAccelerator(normal)).toBe(normal);
      expect(applySettingsPatch(DEFAULT_SETTINGS, { shortcuts: { globalToggle: normal } }).shortcuts.globalToggle).toBe(normal);
    }
  });

  it('stores a shortcut written in another case in its normal form', () => {
    expect(sanitizeSettings({ shortcuts: { globalToggle: 'ctrl + alt + j' } }).shortcuts.globalToggle).toBe('Ctrl+Alt+J');
    expect(sanitizeSettings({ shortcuts: { globalToggle: 'ctrl+' } }).shortcuts.globalToggle).toBeNull();
    const current = applySettingsPatch(DEFAULT_SETTINGS, { shortcuts: { globalToggle: 'Ctrl+Alt+J' } });
    expect(applySettingsPatch(current, { shortcuts: { globalToggle: 'nonsense' } }).shortcuts.globalToggle).toBe('Ctrl+Alt+J');
    expect(applySettingsPatch(current, { shortcuts: { globalToggle: null } }).shortcuts.globalToggle).toBeNull();
  });

  it('accepts the Mac modifier names on a Mac only', () => {
    expect(normalizeAccelerator('command+shift+j', 'darwin')).toBe('Command+Shift+J');
    expect(normalizeAccelerator('CMD + option + k', 'darwin')).toBe('Cmd+Option+K');
    expect(normalizeAccelerator('meta+alt+space', 'darwin')).toBe('Meta+Alt+Space');
    for (const typed of ['command+shift+j', 'cmd+option+k', 'meta+j', 'option+shift+f5', 'Control+Command+Space']) {
      const normal = normalizeAccelerator(typed, 'darwin');
      expect(isAccelerator(normal, 'darwin'), typed).toBe(true);
      expect(normalizeAccelerator(normal, 'darwin')).toBe(normal);
      expect(sanitizeSettings({ shortcuts: { globalToggle: typed } }, DEFAULT_SETTINGS, 'darwin').shortcuts.globalToggle).toBe(normal);
      // Windows and Linux keep the list of version 1.3. There Electron reads Command, Cmd and
      // Meta as the Windows or Super key and Option as Alt, which a PC user would not expect.
      for (const pc of ['win32', 'linux', undefined]) {
        expect(isAccelerator(normal, pc), `${typed} on ${pc}`).toBe(false);
        expect(isAccelerator(normalizeAccelerator(typed, pc), pc), `${typed} on ${pc}`).toBe(false);
        expect(sanitizeSettings({ shortcuts: { globalToggle: typed } }, DEFAULT_SETTINGS, pc).shortcuts.globalToggle).toBeNull();
      }
    }
    // AltGr is refused everywhere: the listeners of global shortcuts ignore it and would register
    // the bare key. The Windows list of version 1.3 is unchanged.
    for (const p of ['darwin', 'win32', 'linux']) expect(isAccelerator('AltGr+J', p)).toBe(false);
    for (const ok of ['Ctrl+Alt+J', 'Control+Shift+F5', 'Super+J', 'CmdOrCtrl+PageUp', 'CommandOrControl+Space']) {
      expect(isAccelerator(ok, 'win32'), ok).toBe(true);
      expect(isAccelerator(ok, 'darwin'), ok).toBe(true);
    }
    // A shortcut still needs a modifier other than Shift, and only the spellings Electron knows.
    expect(isAccelerator('Shift+J', 'darwin')).toBe(false);
    expect(isAccelerator('command+J', 'darwin')).toBe(false);
    expect(isAccelerator('Opt+J', 'darwin')).toBe(false);
    expect(isAccelerator('Windows+J', 'win32')).toBe(false);
  });

  it('writes the Mac names in Electron’s spelling on a Mac only, and elsewhere as version 1.3 did', () => {
    // What version 1.3 made of the text on Windows: only its own modifier names were rewritten.
    const asIn13: Array<[string, string]> = [
      ['cmd+j', 'cmd+J'],
      ['command+shift+j', 'command+Shift+J'],
      ['meta+alt+space', 'meta+Alt+Space'],
      ['option+shift+f5', 'option+Shift+F5'],
      ['ctrl + alt + j', 'Ctrl+Alt+J'],
      ['cmdorctrl+pageup', 'CmdOrCtrl+PageUp'],
      ['super+1', 'Super+1'],
      ['altgr+j', 'altgr+J'],
    ];
    for (const [typed, normal] of asIn13) {
      expect(normalizeAccelerator(typed, 'win32'), typed).toBe(normal);
      expect(normalizeAccelerator(typed, 'linux'), typed).toBe(normal);
      expect(normalizeAccelerator(typed), typed).toBe(normal);
    }
    expect(normalizeAccelerator('cmd+j', 'darwin')).toBe('Cmd+J');
    expect(normalizeAccelerator('option+shift+f5', 'darwin')).toBe('Option+Shift+F5');
    expect(normalizeAccelerator('altgr+j', 'darwin')).toBe('altgr+J');
  });
});

describe('clipboard permission', () => {
  it('defaults to ask, also for a settings file written before it existed', () => {
    expect(DEFAULT_SETTINGS.permissions.clipboard).toBe('ask');
    const old = { permissions: { camera: 'allow', microphone: 'deny' } };
    expect(sanitizeSettings(old).permissions).toEqual({ camera: 'allow', microphone: 'deny', clipboard: 'ask' });
    expect(sanitizeSettings({ permissions: { clipboard: 'sometimes' } }).permissions.clipboard).toBe('ask');
  });

  it('is changed by a patch like the other permissions', () => {
    const next = applySettingsPatch(DEFAULT_SETTINGS, { permissions: { clipboard: 'allow' } });
    expect(next.permissions).toEqual({ camera: 'ask', microphone: 'ask', clipboard: 'allow' });
    expect(applySettingsPatch(next, { permissions: { camera: 'deny' } }).permissions.clipboard).toBe('allow');
  });
});

describe('settings form', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const changed: FormValues = {
    askEachTime: true,
    autoSync: false,
    workOffline: true,
    startPage: 'recent',
    camera: 'deny',
    microphone: 'allow',
    clipboard: 'deny',
    shellTheme: 'light',
    globalToggle: 'Ctrl+Alt+J',
    siteAnalytics: false,
    devTools: true,
  };

  it('saves each field with a patch that touches that field only', () => {
    const before = toForm(DEFAULT_SETTINGS);
    for (const field of Object.keys(changed) as FormField[]) {
      const after = toForm(applySettingsPatch(DEFAULT_SETTINGS, patchFor(field, changed[field])));
      expect(after).toEqual({ ...before, [field]: changed[field] });
    }
  });

  it('saves an empty shortcut as no shortcut', () => {
    expect(patchFor('globalToggle', '')).toEqual({ shortcuts: { globalToggle: null } });
    const withShortcut = applySettingsPatch(DEFAULT_SETTINGS, { shortcuts: { globalToggle: 'Ctrl+Alt+J' } });
    expect(applySettingsPatch(withShortcut, patchFor('globalToggle', '')).shortcuts.globalToggle).toBeNull();
  });

  it('copies a value from outside only into a field that shows what was last saved', () => {
    expect(shouldCopyExternal(false, false, true)).toBe(true);
    // The person changed the field and the change is still waiting: theirs wins.
    expect(shouldCopyExternal(true, false, false)).toBe(false);
    expect(shouldCopyExternal('Ctrl+', 'Ctrl+Alt+J', 'Ctrl+Alt+K')).toBe(false);
    // Nothing new.
    expect(shouldCopyExternal('ask', 'ask', 'ask')).toBe(false);
  });

  it('waits for a pause, then saves every waiting field once with its latest value', () => {
    vi.useFakeTimers();
    const saves: Array<[FormField, unknown]> = [];
    const queue = createSaveQueue((field, value) => saves.push([field, value]), 200);
    queue.queue('camera', 'allow');
    queue.queue('camera', 'deny');
    vi.advanceTimersByTime(150);
    queue.queue('autoSync', false);
    vi.advanceTimersByTime(150);
    expect(saves).toEqual([]);
    vi.advanceTimersByTime(60);
    expect(saves).toEqual([
      ['camera', 'deny'],
      ['autoSync', false],
    ]);
  });

  it('saves a waiting change at once when flushed, for example as the window closes', () => {
    vi.useFakeTimers();
    const saves: Array<[FormField, unknown]> = [];
    const queue = createSaveQueue((field, value) => saves.push([field, value]), 200);
    queue.queue('workOffline', true);
    vi.advanceTimersByTime(50);
    queue.flush();
    expect(saves).toEqual([['workOffline', true]]);
    vi.advanceTimersByTime(500);
    queue.flush();
    expect(saves).toHaveLength(1);
  });
});

describe('interface texts', () => {
  const record = (over: Partial<DownloadRecord>): DownloadRecord => ({
    id: '1',
    filename: 'a.pdf',
    path: 'C:/a.pdf',
    mime: 'application/pdf',
    bytes: 0,
    receivedBytes: 0,
    state: 'progressing',
    startedAt: 1,
    finishedAt: null,
    sourcePath: '/tools/a/',
    ...over,
  });

  it('shows the received size, not 100%, while the total size is unknown', () => {
    expect(downloadNote(record({ bytes: 0, receivedBytes: 3 * 1024 * 1024 }))).toBe('Saving, 3.0 MB');
    expect(downloadNote(record({ bytes: 0, receivedBytes: 0 }))).toBe('Saving');
    expect(downloadNote(record({ bytes: 200, receivedBytes: 50 }))).toBe('Saving, 25%');
    expect(downloadNote(record({ state: 'completed', bytes: 10, receivedBytes: 10 }))).toBeNull();
    expect(downloadNote(record({ state: 'completed', exists: false }))).toBe('Moved or deleted');
  });

  it('says when the list of failed files was cut', () => {
    expect(missingSummary(1)).toBe('1 file could not be saved');
    expect(missingSummary(49)).toBe('49 files could not be saved');
    expect(missingSummary(50)).toBe('At least 50 files could not be saved; the first 50 are listed');
  });

  it('points at the connection only when there is none, and promises no retry', () => {
    expect(syncErrorNotice('the server answered 503', true)).toBe('The last download did not finish: the server answered 503. Try again.');
    expect(syncErrorNotice('fetch failed.', false)).toBe('The last download did not finish: fetch failed. Check the connection and try again.');
  });

  it('shows the message of a failed request without the wrapping Electron adds', () => {
    expect(describeError(new Error("Error invoking remote method 'settings:set': Error: disk full"))).toBe('disk full');
    expect(describeError(new Error('No space'))).toBe('No space');
    expect(describeError(undefined)).toBe('Something went wrong');
  });

  it('keeps errors until they are dismissed and gives a toast with an action more time', () => {
    expect(toastLifetime({ id: '1', kind: 'info', text: 'x' })).toBe(TOAST_MS);
    expect(toastLifetime({ id: '1', kind: 'error', text: 'x' })).toBeNull();
    expect(toastLifetime({ id: '1', kind: 'error', text: 'x', action: { label: 'Downloads', command: 'panel:downloads' } })).toBeNull();
    expect(toastLifetime({ id: '1', kind: 'download', text: 'x', action: { label: 'Show in folder', command: 'download:show', arg: '1' } })).toBe(TOAST_ACTION_MS);
    expect(TOAST_ACTION_MS).toBeGreaterThan(TOAST_MS);
  });

  it('reads the tool list again only when the saved flags can have changed much', () => {
    const at = (over: { complete?: boolean; files?: number; running?: boolean }) =>
      ({ complete: over.complete ?? false, files: over.files ?? 10, progress: { running: over.running ?? false } }) as unknown as LibraryStatus;
    const base = at({});
    const running = at({ running: true });
    expect(toolsMayHaveChanged(base, running)).toBe(true);
    expect(toolsMayHaveChanged(running, at({ running: true, files: 11 }))).toBe(false);
    expect(toolsMayHaveChanged(running, at({ running: true, files: 5 }))).toBe(true);
    expect(toolsMayHaveChanged(running, at({ running: false, files: 400, complete: true }))).toBe(true);
    expect(toolsMayHaveChanged(base, at({ files: 12 }))).toBe(true);
    expect(toolsMayHaveChanged(base, at({}))).toBe(false);
  });
});
