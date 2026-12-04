// Builds the app: the pdf.js file list, the main process, the two preloads, the interface and
// the third-party notices (out/THIRD_PARTY_NOTICES.txt, see scripts/third-party-notices.mjs).
//   node scripts/build.mjs            everything
//   node scripts/build.mjs --no-ui    skip the interface (vite) build; the notices are then left as they are
import { build } from 'esbuild';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundledFilesPlugin, esbuildHelperFiles, esbuildInputs, writeThirdPartyNotices } from './third-party-notices.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipUi = process.argv.includes('--no-ui');

// pdf.js loads character maps, fonts and decoders by a name it computes at run time, so the
// offline library cannot discover them by reading the site's code. The list comes from the
// same pdf.js version the site ships.
function pdfjsFileList() {
  const base = path.join(root, 'node_modules', 'pdfjs-dist');
  const out = [];
  for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
    for (const name of readdirSync(path.join(base, dir)).sort()) {
      if (/^LICENSE/i.test(name)) continue;
      out.push(`${dir}/${name}`);
    }
  }
  return out;
}

mkdirSync(path.join(root, 'src', 'generated'), { recursive: true });
const pdfFiles = pdfjsFileList();
writeFileSync(path.join(root, 'src', 'generated', 'pdfjs-files.json'), JSON.stringify(pdfFiles, null, 1) + '\n');
console.log(`pdf.js file list: ${pdfFiles.length} files`);

rmSync(path.join(root, 'out', 'main'), { recursive: true, force: true });
rmSync(path.join(root, 'out', 'preload'), { recursive: true, force: true });

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'info',
  absWorkingDir: root,
  // The list of files each bundle took in, for the third-party notices.
  metafile: true,
};

// The files of other packages that end up in out/, collected from every bundle.
const bundled = [];
for (const [entry, outfile] of [
  ['src/main/index.ts', 'out/main/index.cjs'],
  ['src/preload/shell.ts', 'out/preload/shell.cjs'],
  ['src/preload/site.ts', 'out/preload/site.cjs'],
]) {
  const result = await build({ ...common, entryPoints: [entry], outfile });
  bundled.push(...esbuildInputs(result.metafile, root), ...esbuildHelperFiles(path.join(root, outfile), root));
}

if (!skipUi) {
  // The interface is built in this process with Vite's own build function (the same one the
  // vite command runs, with vite.config.ts as it is), so that a small plugin can list the files
  // of other packages that end up in it. vite.config.ts names its folders relative to the
  // working folder, which is therefore the project's root.
  const { build: viteBuild } = await import('vite');
  process.chdir(root);
  await viteBuild({ configFile: path.join(root, 'vite.config.ts'), plugins: [bundledFilesPlugin(bundled)] });

  const notices = path.join(root, 'out', 'THIRD_PARTY_NOTICES.txt');
  const packages = writeThirdPartyNotices({ base: root, files: bundled, outFile: notices });
  console.log(`third-party notices: ${packages.length} packages in ${path.relative(root, notices)}`);
} else {
  console.log('third-party notices: left as they are (--no-ui builds no interface, whose packages they list)');
}
