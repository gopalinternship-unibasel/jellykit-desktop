// Writes out/THIRD_PARTY_NOTICES.txt: the name, version, licence and full licence text of every
// package of other authors whose code or files the build puts into out/. The installers ship the
// file next to the app's resources (package.json, build.extraResources), because the bundles
// themselves keep no licence comments.
//
// The list comes from the bundlers, not from package.json: scripts/build.mjs hands over the
// files each bundle took in (esbuild's metafile for the main process and the preloads, the
// module graph of the Vite build for the interface), and every file inside node_modules counts
// for the package it belongs to. Electron is not bundled (it runs the app) and has licence files
// of its own.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const NODE_MODULES = '/node_modules/';

// The helper functions esbuild writes at the top of a bundle that turns CommonJS into ES
// modules or back. They are esbuild's code, so esbuild is listed when a bundle has them.
const ESBUILD_HELPERS = /^var __(create|defProp|getOwnPropNames|commonJS|esm|toESM|toCommonJS|export|require) = /m;

/**
 * The package folder a bundled file belongs to, or null for a file of the app itself.
 * Accepts absolute paths, paths relative to `base`, either kind of slash, Vite's query suffixes
 * (file.css?inline) and the "\0name/..." ids of helper modules a bundler adds by itself (rolldown's
 * runtime is "\0rolldown/runtime.js"), which count for the package of that name in node_modules.
 */
export function packageFolderOf(file, base) {
  let id = String(file).split('?')[0].replace(/\\/g, '/');
  if (id.startsWith('\0')) {
    const name = /^\0+((?:@[^/]+\/)?[^/]+)\//.exec(id)?.[1];
    if (!name) return null;
    const dir = path.join(base, 'node_modules', name);
    return existsSync(path.join(dir, 'package.json')) ? dir : null;
  }
  if (/^[<(]/.test(id)) return null; // esbuild's own inputs, such as "<define:...>" or "(disabled):..."
  if (!path.isAbsolute(id)) id = path.resolve(base, id).replace(/\\/g, '/');
  const at = id.lastIndexOf(NODE_MODULES);
  if (at < 0) return null;
  const rest = id.slice(at + NODE_MODULES.length).split('/');
  const name = rest[0]?.startsWith('@') ? `${rest[0]}/${rest[1] ?? ''}` : rest[0];
  if (!name || name.endsWith('/')) return null;
  return path.resolve(id.slice(0, at + NODE_MODULES.length) + name);
}

/** The files an esbuild bundle took in, as absolute paths, from its metafile. */
export function esbuildInputs(metafile, absWorkingDir) {
  const files = [];
  for (const output of Object.values(metafile?.outputs ?? {})) {
    for (const [input, info] of Object.entries(output.inputs ?? {})) {
      if (info.bytesInOutput > 0 && !/^[<(]/.test(input)) files.push(path.resolve(absWorkingDir, input));
    }
  }
  return files;
}

/** esbuild's own package, when the bundle in `outfile` starts with esbuild's helper functions. */
export function esbuildHelperFiles(outfile, base) {
  try {
    if (ESBUILD_HELPERS.test(readFileSync(outfile, 'utf8').slice(0, 20000))) return [path.join(base, 'node_modules', 'esbuild', 'package.json')];
  } catch {
    /* no bundle there: nothing to add */
  }
  return [];
}

/**
 * A Vite plugin that adds to `files` every module whose code ends up in the build (modules that
 * tree shaking removed completely are left out), every style sheet (its rules go into the CSS
 * file) and the source of every file Vite copies as it is (fonts, pictures).
 */
export function bundledFilesPlugin(files) {
  let viteRoot = process.cwd();
  return {
    name: 'jellykit-bundled-files',
    apply: 'build',
    configResolved(config) {
      viteRoot = config.root;
    },
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk') {
          for (const [id, info] of Object.entries(item.modules ?? {})) {
            if ((info?.renderedLength ?? 1) > 0 || /\.(css|scss|sass|less|styl)(\?|$)/i.test(id)) files.push(id);
          }
        } else {
          const sources = item.originalFileNames ?? (item.originalFileName ? [item.originalFileName] : []);
          for (const source of sources) files.push(path.resolve(viteRoot, source));
        }
      }
    },
  };
}

const LICENCE_FILE = /^(licen[cs]e|copying|notice)([-_.][\w.-]*)?$/i;

function licenceId(pkg) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l?.type ?? l).filter(Boolean).join(' OR ');
  return 'not stated';
}

function sourceUrl(pkg) {
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  if (repo) {
    const url = repo
      .replace(/^git\+/, '')
      .replace(/^git:\/\//, 'https://')
      .replace(/^github:/, 'https://github.com/')
      .replace(/\.git$/, '');
    return /^[\w.-]+\/[\w.-]+$/.test(url) ? `https://github.com/${url}` : url;
  }
  return typeof pkg.homepage === 'string' ? pkg.homepage : '';
}

/** The packages behind a list of bundled files, sorted by name: name, version, licence, texts. */
export function packagesOf(files, base) {
  const byKey = new Map();
  for (const file of files) {
    const dir = packageFolderOf(file, base);
    if (!dir || byKey.has(dir)) continue;
    let pkg;
    try {
      pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
    } catch {
      continue;
    }
    const texts = readdirSync(dir)
      .filter((name) => LICENCE_FILE.test(name) && statSync(path.join(dir, name)).isFile())
      .sort()
      .map((name) => ({ name, text: readFileSync(path.join(dir, name), 'utf8').replace(/\r\n?/g, '\n').replace(/\s+$/, '') }));
    byKey.set(dir, { name: pkg.name ?? path.basename(dir), version: pkg.version ?? '', licence: licenceId(pkg), source: sourceUrl(pkg), texts });
  }
  // The same package in one version, found in two folders, is listed once.
  const unique = new Map();
  for (const p of byKey.values()) unique.set(`${p.name}@${p.version}`, p);
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'));
}

/** Splits a paragraph into lines of at most `width` characters, at spaces. */
function wrap(text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

/** Writes the notices file and returns the packages listed in it. */
export function writeThirdPartyNotices({ base, files, outFile }) {
  const app = JSON.parse(readFileSync(path.join(base, 'package.json'), 'utf8'));
  const packages = packagesOf(files, base);
  const rule = '='.repeat(78);
  const width = Math.max(...packages.map((p) => `${p.name} ${p.version}`.length), 10);
  const product = app.productName ?? app.name;
  const intro =
    `${product} is under the ${app.license} licence. It includes code and fonts from the packages listed below, ` +
    'each under its own licence; the full text of each licence follows the list. Electron, on which the app runs, ' +
    'and the Chromium and Node.js parts it contains come with licence files of their own and are not listed here.';
  const lines = [
    `${product} ${app.version}`,
    'Third-party software notices',
    '',
    ...wrap(intro, 78),
    '',
    `Packages (${packages.length}):`,
    ...packages.map((p) => `  ${`${p.name} ${p.version}`.padEnd(width)}  ${p.licence}`),
  ];
  for (const p of packages) {
    lines.push('', rule, `${p.name} ${p.version}`, `Licence: ${p.licence}`);
    if (p.source) lines.push(`Source: ${p.source}`);
    if (!p.texts.length) {
      lines.push('', `The package includes no licence file; its package.json names the licence ${p.licence}.`);
      continue;
    }
    for (const t of p.texts) lines.push('', `--- ${t.name} ---`, '', t.text);
  }
  writeFileSync(outFile, lines.join('\n') + '\n');
  return packages;
}
