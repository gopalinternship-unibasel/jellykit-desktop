// Makes the English pack that the app downloads from GitHub on its first start (see
// src/main/cache/pack.ts and .github/workflows/offline-pack.yml).
//   node scripts/site-pack.mjs --out <folder>         save the English pages and write the pack
//   node scripts/site-pack.mjs --live-build           print the build the site runs now
// The pack code is the app's own (src/pack/make-pack.ts), bundled here for plain Node.
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pdfjsFileList } from './pdfjs-files.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const liveOnly = args.includes('--live-build');
if (!liveOnly && (outIndex < 0 || !args[outIndex + 1])) {
  console.error('usage: node scripts/site-pack.mjs --out <folder> | --live-build');
  process.exit(2);
}

const bundle = path.join(root, 'out', 'site-pack', 'make-pack.mjs');
await build({
  entryPoints: [path.join(root, 'src', 'pack', 'make-pack.ts')],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  logLevel: 'warning',
});
const { liveBuildId, makePack } = await import(pathToFileURL(bundle).href);

if (liveOnly) {
  console.log((await liveBuildId()) ?? '');
} else {
  await makePack({ out: path.resolve(args[outIndex + 1]), pdfjsFiles: pdfjsFileList(root) });
}
