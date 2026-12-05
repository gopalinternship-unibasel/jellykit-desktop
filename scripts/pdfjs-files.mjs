// pdf.js loads character maps, fonts and decoders by a name it computes at run time, so the
// offline copy cannot discover them by reading the site's code. The list comes from the same
// pdf.js version the site ships. Used by scripts/build.mjs (for the app) and by
// scripts/site-pack.mjs (for the English pack), so that both save the same files.
import { readdirSync } from 'node:fs';
import path from 'node:path';

export function pdfjsFileList(root) {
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
