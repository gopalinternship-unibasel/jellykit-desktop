import path from 'node:path';
import { SHELL_HOST, SHELL_ORIGIN, SHELL_SCHEME } from '../shared/constants';

/**
 * URL of a shell page. The resolved theme travels in the query string, so the page can set
 * its colours before the first paint instead of waiting for the navigation state over IPC.
 * The route stays in the hash; it may carry its own query, for example "picker?request=…".
 */
export function shellUrl(route: string, theme: 'light' | 'dark'): string {
  return `${SHELL_ORIGIN}/index.html?theme=${theme}#/${route}`;
}

/** Maps an app://shell URL to a file below the renderer folder, or null when it escapes it. */
export function resolveShellFile(rendererDir: string, rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${SHELL_SCHEME}:` || url.host !== SHELL_HOST) return null;
  let rel: string;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (rel === '/' || rel === '') rel = '/index.html';
  if (rel.includes('\0') || rel.includes('\\')) return null;
  const root = path.resolve(rendererDir);
  const file = path.resolve(root, '.' + rel);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  return file;
}
