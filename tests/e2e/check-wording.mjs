// Checks the desktop wording of one of the site's languages against every saved file of it.
//   node tests/e2e/check-wording.mjs <lang> [--profile <profile>] [--all-languages]
//
// Loads src/shared/wording/<lang>.ts (or every language with --all-languages) through the
// app's own code, applies it to the saved pages, page data and scripts, and writes
// .e2e/lang-work/<lang>/report.md with:
//   - problems: a phrase that breaks a rule of wording/types.ts, a phrase that lands nowhere,
//     a phrase changed in a page's markup but in neither its data nor any script (the page
//     would show the site's words again once its code runs), a text that a second pass changes,
//     a phrase of another language that lands on this language's pages;
//   - every phrase with the texts it changes (as the window shows them: before, then after);
//   - the window titles;
//   - the texts that still hold a suspect word after rewording, with the number of pages.
// Suspect words: tests/e2e/wording-suspects/<lang>.txt (one per line, matched anywhere in a
// text, case ignored), else the language's triggers.
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isLanguageFolder, languageFolderOf } from './languages.mjs';
import { gunzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const lang = args[0];
if (!isLanguageFolder(lang ?? '') || lang === 'en') throw new Error('usage: node tests/e2e/check-wording.mjs <lang> [--profile <profile>] [--all-languages]');
const opt = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const profile = path.resolve(opt('--profile', path.join(root, '.e2e', 'all-langs', 'profile')));
const allLanguages = args.includes('--all-languages');
const ALL = readdirSync(path.join(root, 'src', 'shared', 'wording'))
  .map((f) => /^([a-z]{2,3})\.ts$/.exec(f)?.[1])
  .filter(Boolean)
  .sort();
const work = path.join(root, '.e2e', 'lang-work', lang);
mkdirSync(work, { recursive: true });

// ---- the app's code, with only this language's wording unless told otherwise ----
const loaded = allLanguages ? ALL : [lang];
const wordingFile = (l) => path.join(root, 'src', 'shared', 'wording', `${l}.ts`).replace(/\\/g, '/');
const bundle = path.join(work, allLanguages ? 'bundle-all.mjs' : 'bundle.mjs');
await build({
  stdin: {
    contents: "export * from './src/shared/desktop-wording.ts'; export { rewordPage, rewordFlight } from './src/main/cache/desktop-pages.ts'; export { LANGUAGE_WORDING } from './src/shared/wording/index.ts';",
    resolveDir: root,
    loader: 'ts',
  },
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  logLevel: 'error',
  plugins: [
    {
      name: 'only-these-languages',
      setup(b) {
        b.onResolve({ filter: /^\.\/(?:src\/shared\/)?wording(?:\/index(?:\.ts)?)?$/ }, () => ({ path: 'wording-index', namespace: 'languages' }));
        b.onLoad({ filter: /.*/, namespace: 'languages' }, () => ({
          contents: loaded.map((l) => `import { ${l} } from ${JSON.stringify(wordingFile(l))};`).join('\n') + `\nexport const LANGUAGE_WORDING = [${loaded.join(', ')}];\n`,
          loader: 'ts',
          resolveDir: root,
        }));
      },
    },
  ],
});
const app = await import(pathToFileURL(bundle).href + '?' + Date.now());
const language = app.LANGUAGE_WORDING.find((l) => l.code === lang);
if (!language) throw new Error(`no wording for ${lang}`);
const OS = ['win32', 'darwin', 'linux'];

// ---- the saved library ----
const lib = path.join(profile, 'offline-library');
const index = JSON.parse(readFileSync(path.join(lib, 'index.json'), 'utf8'));
function body(key) {
  const e = index.entries[key];
  if (!e?.h) return null;
  const raw = readFileSync(path.join(lib, 'blobs', e.h.slice(0, 2), e.h + (e.z ? '.gz' : '')));
  return e.z ? gunzipSync(raw) : raw;
}
const keys = Object.keys(index.entries);
const isPage = (k) => (index.entries[k].t ?? '').includes('text/html') && index.entries[k].s === 200 && k.endsWith('/');
const pageKeys = keys.filter((k) => isPage(k) && k.startsWith(`/${lang}/`));
const dataKeys = keys.filter((k) => k.startsWith(`/${lang}/`) && k.endsWith('.txt') && (index.entries[k].t ?? '').startsWith('text/plain'));
const scriptKeys = keys.filter((k) => k.startsWith('/_next/static/') && /\.m?js$/.test(k));
const englishPageKeys = keys.filter((k) => isPage(k) && languageFolderOf(k) === null);

const decode = (s) =>
  s
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&amp;/g, '&');
function pieces(html) {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/g, '\n')
    .replace(/<style[\s\S]*?<\/style>/g, '\n')
    .replace(/<svg[\s\S]*?<\/svg>/g, '\n')
    .replace(/<!-- -->/g, '⟨⟩');
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
  const attrs = [...cleaned.replace(/<head>[\s\S]*?<\/head>/, '').matchAll(/\b(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => decode(m[1]));
  const texts = cleaned
    .replace(/<head>[\s\S]*?<\/head>/, '\n')
    .split(/<[^>]*>/)
    .flatMap((s) => decode(s).split('⟨⟩'))
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return { title: decode(title), texts, attrs };
}
const markupOnly = (html) => html.replace(/<script[\s\S]*?<\/script>/g, ' ');
const DATA_SCRIPT = /<script>self\.__next_f\.push\(\[1,("[^"\\]*(?:\\.[^"\\]*)*")\]\)<\/script>/g;
function inlineData(html) {
  let s = '';
  for (const m of html.matchAll(DATA_SCRIPT)) {
    try {
      s += JSON.parse(m[1]);
    } catch {
      /* not readable */
    }
  }
  return s;
}

const problems = [];
const problem = (kind, text) => problems.push(`- **${kind}**: ${text}`);
const short = (s, at = 0, len = 0) => {
  const a = Math.max(0, at - 90);
  const b = Math.min(s.length, at + len + 90);
  return (a > 0 ? '…' : '') + s.slice(a, b).replace(/\s+/g, ' ') + (b < s.length ? '…' : '');
};

// ---- the language file itself ----
const FORBIDDEN = /["\\<>&'`\n\r]|\$\{/;
const ids = language.phrases.map((_p, i) => `${lang}:${i}`);
const triggerRe = language.triggers.length ? new RegExp(language.triggers.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'iu') : /(?!)/;
const sites = new Map();
/** Words of a phrase on each system. */
const wordsOf = (desktop) => (typeof desktop === 'string' ? { win32: desktop, darwin: desktop, linux: desktop } : desktop);
/**
 * For each phrase, its own rule and those of the loaded languages that write the same phrase
 * with the same words on every system: a script holds every language's text side by side, so
 * the app cannot tell such phrases apart, and either rule may be the one that changes them.
 */
const alike = language.phrases.map(([site, desktop], i) => {
  const own = wordsOf(desktop);
  const set = new Set([`${lang}:${i}`]);
  for (const other of app.LANGUAGE_WORDING) {
    if (other.code === lang) continue;
    other.phrases.forEach(([s2, d2], j) => {
      const w2 = wordsOf(d2);
      if (s2 === site && OS.every((os) => w2?.[os] === own?.[os])) set.add(`${other.code}:${j}`);
    });
  }
  return set;
});
const alikeIds = new Set(alike.flatMap((set) => [...set]));
language.phrases.forEach(([site, desktop], i) => {
  const where = `phrase #${i} "${site}"`;
  if (FORBIDDEN.test(site)) problem('character', `${where}: the phrase holds a character markup, data or scripts would escape`);
  if (!triggerRe.test(site)) problem('trigger', `${where}: holds none of the triggers`);
  if (sites.has(site)) problem('duplicate', `${where}: same phrase as #${sites.get(site)}`);
  sites.set(site, i);
  const words = typeof desktop === 'string' ? { win32: desktop, darwin: desktop, linux: desktop } : desktop;
  for (const os of OS) {
    const w = words?.[os];
    if (w === undefined) problem('systems', `${where}: no words for ${os} (use null to leave the phrase on that system)`);
    if (typeof w === 'string' && w.includes('{url}')) problem('address', `${where}: {url} may stand in a phrase, not in the desktop words`);
    if (typeof w === 'string' && FORBIDDEN.test(w)) problem('character', `${where}: the desktop words on ${os} hold a character markup, data or scripts would escape`);
    if (typeof w === 'string' && w === site) problem('unchanged', `${where}: the desktop words are the phrase itself`);
    if (w === null) continue;
    // Alone, the phrase must change into its words, and the words must not change again.
    const seen = [];
    const once = app.rewordText(site.split('{url}').join('https://jellykit.site/' + lang + '/tools/pdf-merge/'), (id) => seen.push(id), os);
    if (!seen.some((id) => alike[i].has(id))) problem('unreachable', `${where}: on ${os} the phrase alone is not changed by its own rule (${seen.join(', ') || 'no rule'}); a longer phrase or another rule takes it`);
    const twice = app.rewordText(once, undefined, os);
    if (twice !== once) problem('second pass', `${where}: on ${os} "${once}" becomes "${twice}"`);
  }
});
if (language.headline) {
  const { site, desktop } = language.headline;
  for (const s of [...site, ...desktop]) if (FORBIDDEN.test(s)) problem('character', `headline piece "${s}"`);
  if (!triggerRe.test(site.join(''))) problem('trigger', 'the headline holds none of the triggers');
}
for (const e of language.titleExtras ?? []) if (!/^\s*\S/.test(e)) problem('title', `title extra "${e}" is empty`);

// ---- landings in the texts the window shows ----
const landings = new Map(); // id -> Map(before -> {after, n, page})
const note = (id, before, after, page) => {
  let m = landings.get(id);
  if (!m) landings.set(id, (m = new Map()));
  const x = m.get(before) ?? { after, n: 0, page };
  x.n++;
  m.set(before, x);
};
// The English pages' texts, as the site writes them and as the app shows them: the tools
// themselves are in English on every language's pages, and the English rules word them.
const englishPieces = new Set();
for (const k of englishPageKeys) {
  const html = body(k).toString('utf8');
  for (const p of [pieces(html), pieces(app.rewordPage(html, 'win32'))]) for (const t of [...p.texts, ...p.attrs]) englishPieces.add(t);
}

// The language's tool names and descriptions and its interface strings, as the scripts hold them.
const scriptTexts = new Map();
for (const k of scriptKeys) scriptTexts.set(k, body(k).toString('utf8'));
const dictionary = new Map();
for (const t of scriptTexts.values()) {
  const at = t.indexOf(`${lang}:{"photo-editor":[`);
  if (at < 0) continue;
  const next = t.slice(at + 10).search(/\b[a-z]{2,3}:\{"photo-editor":\[/);
  const end = next < 0 ? t.length : at + 10 + next;
  for (const m of t.slice(at, end).matchAll(/"([a-z0-9-]+)":\["((?:[^"\\]|\\.)*)","((?:[^"\\]|\\.)*)"\]/g)) dictionary.set(m[1], [m[2], m[3]]);
}
const interfaceStrings = new Set();
for (const t of scriptTexts.values()) {
  for (const m of t.matchAll(/\{en:"(?:[^"\\]|\\.)*"(?:,[a-z]{2,3}:"(?:[^"\\]|\\.)*")+\}/g)) {
    const v = new RegExp(`[,{]${lang}:"((?:[^"\\\\]|\\\\.)*)"`).exec(m[0]);
    if (v) interfaceStrings.add(v[1]);
  }
}

const leftovers = new Map();
const suspectFile = path.join(root, 'tests', 'e2e', 'wording-suspects', `${lang}.txt`);
const suspectWords = existsSync(suspectFile)
  ? readFileSync(suspectFile, 'utf8')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  : language.triggers;
const suspect = suspectWords.length ? new RegExp(suspectWords.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'iu') : /(?!)/;
const titles = new Map();
const masks = new Map([...dictionary].map(([slug, [name, desc]]) => [slug, [[desc, '{desc}'], [name, '{tool}']]]));
const mask = (s, slug) => (masks.get(slug) ?? []).reduce((acc, [from, to]) => (from ? acc.split(from).join(to) : acc), s).replace(/https:\/\/jellykit\.site\/[^\s)]*/g, '{url}');

const ruleInMarkup = new Map(); // page -> Set(ids)
const ruleInData = new Map();
let pagesChanged = 0;
for (const k of pageKeys) {
  const html = body(k).toString('utf8');
  const slug = /^\/[a-z]{2,3}\/tools\/([a-z0-9-]+)\/$/.exec(k)?.[1];
  // The page as the window gets it, and a second pass over it.
  const out = app.rewordPage(html, 'win32');
  if (out !== html) pagesChanged++;
  if (app.rewordPage(out, 'win32') !== out) problem('second pass', `page ${k} changes again on a second pass`);
  // Which rules land in the markup and which in the page's data.
  const inMarkup = new Set();
  app.rewordText(
    markupOnly(html),
    (id, before, after) => {
      inMarkup.add(id);
      if (typeof id === 'string' && id.endsWith(':headline')) note(id, before.replace(/<[^>]*>/g, ''), after.replace(/<[^>]*>/g, ''), k);
    },
    'win32',
  );
  const inData = new Set();
  app.rewordText(inlineData(html), (id) => inData.add(id), 'win32');
  ruleInMarkup.set(k, inMarkup);
  ruleInData.set(k, inData);
  // Every text piece, as the site writes it and as the window shows it.
  const p = pieces(html);
  for (const t of [...new Set([...p.texts, ...p.attrs])]) {
    if (englishPieces.has(t)) continue;
    const seen = [];
    const after = app.rewordText(t, (id) => seen.push(id), 'win32');
    for (const id of new Set(seen)) note(id, mask(t, slug), mask(after, slug), k);
  }
  const shown = pieces(out);
  for (const t of [...new Set([...shown.texts, ...shown.attrs])]) {
    if (englishPieces.has(t) || !suspect.test(t)) continue;
    const m = mask(t, slug);
    const x = leftovers.get(m) ?? { n: 0, page: k };
    x.n++;
    leftovers.set(m, x);
  }
  const title = app.desktopTitle(app.rewordText(p.title, undefined, 'win32'));
  const mt = mask(title, slug);
  const tx = titles.get(mt) ?? { n: 0, site: mask(p.title, slug) };
  tx.n++;
  titles.set(mt, tx);
}
// Landings in the dictionary and the interface strings (shown by the scripts: search, lists).
for (const [slug, [name, desc]] of dictionary) {
  for (const t of [name, desc]) {
    const seen = [];
    const after = app.rewordText(t, (id) => seen.push(id), 'win32');
    for (const id of seen) note(id, `[tool ${slug}] ${t}`, after, 'script');
    if (suspect.test(after)) leftovers.set(`[tool ${slug}] ${after}`, { n: 1, page: 'script' });
  }
}
const headlinePieces = new Set(language.headline ? language.headline.site : []);
for (const t of interfaceStrings) {
  if (headlinePieces.has(t)) continue; // changed together with its other piece, see the headline above
  const seen = [];
  const after = app.rewordText(t, (id) => seen.push(id), 'win32');
  for (const id of seen) note(id, `[interface] ${t}`, after, 'script');
  if (suspect.test(after)) leftovers.set(`[interface] ${after}`, { n: 1, page: 'script' });
}

// Scripts and data files: which rules land there, and that a second pass changes nothing.
const ruleInScripts = new Set();
for (const [k, t] of scriptTexts) {
  const out = app.rewordText(t, (id) => ruleInScripts.add(id), 'win32');
  if (out !== t && app.rewordText(out, undefined, 'win32') !== out) problem('second pass', `script ${k} changes again on a second pass`);
}
for (const k of dataKeys) {
  const b = body(k);
  const out = app.rewordFlight(b, undefined, 'win32');
  if (!out) problem('data', `data file ${k} could not be read as page data`);
  else if (out !== b) {
    const again = app.rewordFlight(out, undefined, 'win32');
    if (again && again !== out && !again.equals(out)) problem('second pass', `data file ${k} changes again on a second pass`);
  }
}

// A phrase changed in a page's markup must also change where the page's code takes its text
// from: the page's data or a script. Otherwise the page shows the site's words again.
const risky = new Map();
for (const [k, inMarkup] of ruleInMarkup) {
  for (const id of inMarkup) {
    if (typeof id !== 'string' || ruleInData.get(k).has(id) || ruleInScripts.has(id)) continue;
    const x = risky.get(id) ?? [];
    x.push(k);
    risky.set(id, x);
  }
}
for (const [id, ks] of risky) problem('markup only', `${id} ${JSON.stringify(phraseOf(id))} is changed in the markup of ${ks.length} page(s) (e.g. ${ks[0]}) but in neither the page's data nor any script`);

function phraseOf(id) {
  if (typeof id !== 'string') return `English rule #${id}`;
  const [code, n] = id.split(':');
  if (n === 'headline') return 'headline';
  const l = app.LANGUAGE_WORDING.find((x) => x.code === code);
  return l?.phrases[Number(n)]?.[0] ?? id;
}

for (const id of ids) {
  const i = Number(id.split(':')[1]);
  const [, desktop] = language.phrases[i];
  const onWindows = typeof desktop === 'string' ? desktop : desktop?.win32;
  if (onWindows === null) continue; // left out on Windows; tried on the other systems below
  const lands = (x) => landings.has(x) || ruleInScripts.has(x) || [...ruleInData.values()].some((s) => s.has(x));
  if (![...alike[i]].some(lands)) problem('lands nowhere', `${id} "${language.phrases[i][0]}" changes no saved text`);
}
// Phrases left out on Windows: checked on the other systems.
for (const os of ['darwin', 'linux']) {
  const inScripts = new Set();
  for (const t of scriptTexts.values()) app.rewordText(t, (id) => inScripts.add(id), os);
  language.phrases.forEach(([site, desktop], i) => {
    if (typeof desktop === 'string' || desktop?.win32 !== null || desktop?.[os] === null) return;
    const id = `${lang}:${i}`;
    let found = [...alike[i]].some((x) => inScripts.has(x));
    for (const k of pageKeys) {
      if (found) break;
      app.rewordText(body(k).toString('utf8'), (x) => alike[i].has(x) && (found = true), os);
    }
    if (!found) problem('lands nowhere', `${id} "${site}" changes no saved text on ${os}`);
  });
}
if (language.headline && !landings.has(`${lang}:headline`) && !ruleInScripts.has(`${lang}:headline`)) problem('lands nowhere', 'the headline changes nothing');
if (language.headline) {
  const inScript = ruleInScripts.has(`${lang}:headline`);
  const inMarkup = [...ruleInMarkup.values()].some((s) => s.has(`${lang}:headline`));
  if (inScript !== inMarkup) problem('markup only', `the headline changes in the ${inMarkup ? 'markup' : 'script'} only`);
}

// Phrases of other languages, or English rules, that land on this language's texts.
const foreign = [...landings.keys()].filter((id) => typeof id !== 'string' || !id.startsWith(`${lang}:`));
for (const id of foreign) {
  if (typeof id === 'string' && !alikeIds.has(id)) problem('other language', `${id} ${JSON.stringify(phraseOf(id))} lands on ${lang} texts: ${[...landings.get(id).keys()].slice(0, 3).join(' / ')}`);
}

// ---- the report ----
let md = `# Desktop wording check: ${lang}\n\n`;
md += `Languages loaded: ${loaded.join(' ')}. Pages: ${pageKeys.length} (${pagesChanged} changed), data files: ${dataKeys.length}, scripts: ${scriptKeys.length}. Tool texts: ${dictionary.size}, interface strings: ${interfaceStrings.size}.\n`;
md += `Phrases: ${language.phrases.length}; landing: ${ids.filter((id) => landings.has(id) || ruleInScripts.has(id)).length}. Suspect words: ${suspectWords.join(', ')}.\n\n`;
md += `## Problems (${problems.length})\n\n${problems.join('\n') || 'None.'}\n\n`;
md += `## What each phrase changes (before, then after; {tool}, {desc} and {url} stand for the page's tool name, description and address)\n\n`;
const order = [`${lang}:headline`, ...ids, ...foreign.filter((id) => typeof id === 'string')];
for (const id of order) {
  const m = landings.get(id);
  if (!m) continue;
  const total = [...m.values()].reduce((s, x) => s + x.n, 0);
  md += `### ${id} ${id.endsWith('headline') ? '' : JSON.stringify(phraseOf(id))} (${m.size} distinct texts, ${total} times)\n\n`;
  for (const [before, x] of [...m].slice(0, 6)) md += `- ${before}\n  → ${x.after}\n`;
  if (m.size > 6) md += `- … ${m.size - 6} more\n`;
  md += '\n';
}
const english = [...landings.keys()].filter((id) => typeof id === 'number');
md += `## English rules that land on ${lang} texts (${english.length})\n\n`;
for (const id of english) {
  const m = landings.get(id);
  md += `### English rule #${id}\n\n`;
  for (const [before, x] of [...m].slice(0, 4)) md += `- ${before}\n  → ${x.after}\n`;
  md += '\n';
}
md += `## Window titles (desktop title ← site title, number of pages)\n\n`;
for (const [t, x] of [...titles].sort((a, b) => b[1].n - a[1].n)) md += `- (${x.n}) ${t || '(no name: the home page)'} ← ${x.site}\n`;
md += `\n## Texts that still hold a suspect word after rewording (${leftovers.size})\n\nEach must be the tool's own subject or something the desktop app also says; anything else needs a phrase.\n\n`;
for (const [t, x] of [...leftovers].sort((a, b) => b[1].n - a[1].n)) md += `- (${x.n}) ${t}   [${x.page}]\n`;
writeFileSync(path.join(work, 'report.md'), md);
console.log(`${lang}: ${language.phrases.length} phrases, ${problems.length} problems, ${leftovers.size} texts with a suspect word left, ${pagesChanged}/${pageKeys.length} pages changed. Report: ${path.relative(root, path.join(work, 'report.md'))}`);
for (const p of problems.slice(0, 15)) console.log(p);
if (problems.length > 15) console.log(`… ${problems.length - 15} more problems in the report`);
