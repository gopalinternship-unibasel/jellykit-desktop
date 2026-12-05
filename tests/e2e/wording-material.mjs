// Builds, for each language of a saved library, the material a translator needs to word the
// site's texts for the desktop app: interface strings next to their English original and the
// app's English wording, tool descriptions, and the distinct text pieces of every page.
//   node tests/e2e/wording-material.mjs <profile> <out-dir> [<lang>...]
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { languageFolderOf } from './languages.mjs';
import { gunzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const [profile, outDir, ...only] = process.argv.slice(2);
const lib = path.join(path.resolve(profile), 'offline-library');
const index = JSON.parse(readFileSync(path.join(lib, 'index.json'), 'utf8'));
mkdirSync(outDir, { recursive: true });

mkdirSync(path.join(root, '.e2e'), { recursive: true });
const bundle = path.join(root, '.e2e', 'wording-bundle.mjs');
await build({ entryPoints: [path.join(root, 'src/shared/desktop-wording.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'warning' });
const { rewordText } = await import(pathToFileURL(bundle).href + '?' + Date.now());
const desk = (s) => rewordText(s, undefined, 'win32');

function body(key) {
  const e = index.entries[key];
  if (!e?.h) return null;
  const file = path.join(lib, 'blobs', e.h.slice(0, 2), e.h + (e.z ? '.gz' : ''));
  const raw = readFileSync(file);
  return (e.z ? gunzipSync(raw) : raw).toString('utf8');
}
const keys = Object.keys(index.entries);
const chunks = keys.filter((k) => k.startsWith('/_next/static/chunks/') && k.endsWith('.js'));
const chunkText = new Map(chunks.map((k) => [k, body(k) ?? '']));

// ---- interface strings: d({en:"...",zh:"...",...}) ----
const objects = [];
for (const [k, t] of chunkText) {
  for (const m of t.matchAll(/\b[\w$]+\(\{en:"((?:[^"\\]|\\.)*)"((?:,[a-z]{2,3}:"(?:[^"\\]|\\.)*")+)\}\)/g)) {
    const values = { en: m[1] };
    for (const v of m[2].matchAll(/([a-z]{2,3}):"((?:[^"\\]|\\.)*)"/g)) values[v[1]] = v[2];
    objects.push({ chunk: k, values });
  }
}

// ---- tool names and descriptions ----
const english = new Map();
for (const t of chunkText.values()) {
  for (const m of t.matchAll(/\{id:"([a-z0-9-]+)",name:"((?:[^"\\]|\\.)*)",(?:title:"(?:[^"\\]|\\.)*",)?description:"((?:[^"\\]|\\.)*)"/g)) english.set(m[1], [m[2], m[3]]);
}
const dictionaries = {};
for (const t of chunkText.values()) {
  const starts = [...t.matchAll(/\b([a-z]{2,3}):\{"photo-editor":\[/g)].map((m) => [m[1], m.index]);
  starts.forEach(([lang, at], n) => {
    const end = n + 1 < starts.length ? starts[n + 1][1] : t.length;
    const map = new Map();
    const re = /"([a-z0-9-]+)":\["((?:[^"\\]|\\.)*)","((?:[^"\\]|\\.)*)"\]/g;
    re.lastIndex = at;
    let e;
    while ((e = re.exec(t)) && e.index < end) map.set(e[1], [e[2], e[3]]);
    dictionaries[lang] = map;
  });
}

// ---- page text pieces ----
const decode = (s) =>
  s
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
function pieces(html) {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/g, '\n')
    .replace(/<style[\s\S]*?<\/style>/g, '\n')
    .replace(/<svg[\s\S]*?<\/svg>/g, '\n')
    .replace(/<!-- -->/g, '⟨⟩');
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
  const attrs = [...cleaned.matchAll(/\b(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => decode(m[1]));
  const texts = cleaned
    .replace(/<title>[^<]*<\/title>/, '\n')
    .split(/<[^>]*>/)
    .map((s) => decode(s).replace(/\s+/g, ' ').trim())
    .filter((s) => s && s !== '⟨⟩');
  return { title: decode(title), texts, attrs };
}

const langs = only.length ? only : [...new Set(index.meta.routes.map((r) => languageFolderOf(r)).filter(Boolean))];
const SAMPLE_TOOLS = ['pdf-merge', 'http-client', 'screen-recorder', 'browser-info', 'json-formatter', 'image-resize', 'pdf-to-word'];
const SAMPLE_PAGES = ['', 'pdf/', 'developer/', ...SAMPLE_TOOLS.map((t) => `tools/${t}/`)];

function pageSection(prefix, rel) {
  const key = `${prefix}/${rel}`;
  const html = body(key);
  if (!html) return `(no page ${key})\n`;
  const p = pieces(html);
  return `title: ${p.title}\n` + p.texts.map((t) => `- ${t}`).join('\n') + '\n' + (p.attrs.length ? `attributes: ${[...new Set(p.attrs)].join(' | ')}\n` : '');
}

// Every text piece of the English pages: the tools themselves are in English in every language,
// and the app's English rules already word them; they are left out of the lists below.
const englishPieces = new Set();
for (const k of keys) {
  if (languageFolderOf(k) !== null || !(index.entries[k].t ?? '').includes('text/html') || index.entries[k].s !== 200) continue;
  const html = body(k);
  if (!html) continue;
  const p = pieces(html);
  for (const t of [...p.texts, ...p.attrs]) englishPieces.add(t);
}
const isEnglishPiece = (t) => englishPieces.has(t) || englishPieces.has(t.replace(/\{url\}/g, ''));

for (const lang of langs) {
  let md = `# Material for ${lang}\n\n`;
  md += `## A. Interface strings (one object per string, all languages)\n\nColumns: English | the app's English wording (if changed) | ${lang}\n\n`;
  const seenObj = new Set();
  for (const o of objects) {
    const v = o.values[lang];
    if (v === undefined) continue;
    const id = o.values.en + '\u0000' + v;
    if (seenObj.has(id)) continue;
    seenObj.add(id);
    const d = desk(o.values.en);
    md += `- EN: ${o.values.en}${d !== o.values.en ? `\n  EN-APP: ${d}` : ''}\n  ${lang.toUpperCase()}: ${v}\n`;
  }
  md += `\n## B. Tool descriptions whose English text the app rewords, or that name the browser, a device, a tab or the web\n\n`;
  const dict = dictionaries[lang];
  if (dict) {
    for (const [slug, [name, desc]] of dict) {
      const en = english.get(slug);
      if (!en) {
        md += `- ${slug}\n  EN: (not found)\n  ${lang.toUpperCase()}: ${name} :: ${desc}\n`;
        continue;
      }
      const dEn = desk(en[1]);
      const dName = desk(en[0]);
      const interesting = dEn !== en[1] || dName !== en[0] || /brows|device|\btabs?\b|online|web|upload|install|offline|internet/i.test(en[0] + ' ' + en[1]);
      if (!interesting) continue;
      md += `- ${slug}\n  EN: ${en[0]} :: ${en[1]}\n${dEn !== en[1] || dName !== en[0] ? `  EN-APP: ${dName} :: ${dEn}\n` : ''}  ${lang.toUpperCase()}: ${name} :: ${desc}\n`;
    }
  } else md += '(no dictionary found)\n';

  md += `\n## C. Sample pages, English (as the site says it, then as the app shows it) and ${lang}\n\n`;
  md += 'In page text, ⟨⟩ marks a break between two pieces of text: a phrase the app changes can never span it.\n\n';
  const dictTexts = new Set(dict ? [...dict.values()].flat() : []);
  for (const rel of SAMPLE_PAGES) {
    const enHtml = body(`/${rel}`);
    md += `### /${rel}\n\n`;
    if (enHtml) {
      const enDesk = pieces(desk(enHtml));
      const enOrig = pieces(enHtml);
      const changed = enOrig.texts.map((t, i) => (enDesk.texts[i] !== undefined && enDesk.texts[i] !== t ? `- ${t}\n  APP: ${enDesk.texts[i]}` : null)).filter(Boolean);
      md += `#### English: title, then the pieces the app changes (site, then app)\n\ntitle: ${enOrig.title}\n${changed.join('\n') || '(none)'}\n\n`;
      // The English page's own text in order, without tool names, for finding the ${lang} counterparts.
      const enMain = enOrig.texts.filter((t) => t.length > 25);
      md += `#### English: its longer pieces in page order\n\n${enMain.map((t) => `- ${t}`).join('\n')}\n\n`;
    }
    const html = body(`/${lang}/${rel}`);
    if (html) {
      const p = pieces(html);
      const own = p.texts.filter((t) => !englishPieces.has(t) && !dictTexts.has(t));
      md += `#### ${lang}: title, then its own pieces in page order (tool names, tool descriptions and English pieces left out)\n\ntitle: ${p.title}\n${own.map((t) => `- ${t}`).join('\n')}\n`;
      const attrs = [...new Set(p.attrs.filter((t) => !englishPieces.has(t)))];
      if (attrs.length) md += `attributes: ${attrs.join(' | ')}\n`;
      md += '\n';
    } else md += `(no page /${lang}/${rel})\n\n`;
  }

  // Distinct pieces over every page of the language, with the page's tool name and description
  // masked, so the templates show once.
  const counts = new Map();
  const titles = new Map();
  for (const k of keys) {
    if (!k.startsWith(`/${lang}/`) || !(index.entries[k].t ?? '').includes('text/html') || index.entries[k].s !== 200) continue;
    const html = body(k);
    if (!html) continue;
    const p = pieces(html);
    const slug = /^\/[a-z]{2,3}\/tools\/([a-z0-9-]+)\/$/.exec(k)?.[1];
    const masks = [];
    if (slug && dict?.get(slug)) masks.push([dict.get(slug)[1], '{desc}'], [dict.get(slug)[0], '{tool}']);
    const mask = (s) => masks.reduce((acc, [from, to]) => (from ? acc.split(from).join(to) : acc), s).replace(/https:\/\/jellykit\.site\/[^\s)]*/g, '{url}');
    for (const t of [...p.texts, ...p.attrs]) {
      if (englishPieces.has(t)) continue;
      const m = mask(t);
      const c = counts.get(m) ?? { n: 0, page: k };
      c.n++;
      counts.set(m, c);
    }
    const mt = mask(p.title);
    titles.set(mt, (titles.get(mt) ?? 0) + 1);
  }
  md += `\n## D. Every distinct text piece on the ${lang} pages that appears on 3 or more pages (templates), with how many pages show it\n\n`;
  for (const [t, c] of [...counts].filter(([, c]) => c.n >= 3).sort((a, b) => b[1].n - a[1].n)) md += `- (${c.n}) ${t}\n`;
  md += `\n## E. Page titles (window titles), masked\n\n`;
  for (const [t, n] of [...titles].sort((a, b) => b[1] - a[1]).slice(0, 40)) md += `- (${n}) ${t}\n`;
  md += `\n## F. Distinct text pieces on 1 or 2 pages only (tool-specific texts), all of them\n\n`;
  for (const [t, c] of [...counts].filter(([, c]) => c.n < 3)) md += `- ${t}   [${c.page}]\n`;
  writeFileSync(path.join(outDir, `${lang}.md`), md);
  console.log(`${lang}: ${md.length} chars, ${counts.size} distinct pieces, dictionary ${dict?.size ?? 0}`);
}
console.log(`interface objects: ${objects.length}; English tools: ${english.size}; dictionaries: ${Object.keys(dictionaries).join(' ')}`);
