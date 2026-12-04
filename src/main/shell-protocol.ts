import { protocol } from 'electron';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { SHELL_HOST, SHELL_SCHEME } from '../shared/constants';
import type { AppContext } from './context';
import { resolveShellFile } from './shell-path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json; charset=utf-8',
};

/**
 * The shell's own pages load nothing from the network and run no inline script. Images may
 * be data URLs because screen-capture thumbnails arrive that way.
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Must run before the app is ready. */
export function registerShellScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SHELL_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/** Serves the built interface (toolbar, library, settings) from the app's own files. */
export function serveShell(ctx: AppContext): void {
  ctx.shellSession.protocol.handle(SHELL_SCHEME, async (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
    const file = resolveShellFile(ctx.rendererDir, request.url);
    if (!file) return new Response('Not found', { status: 404 });
    try {
      const body = await readFile(file);
      const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
      return new Response(request.method === 'HEAD' ? null : new Uint8Array(body), {
        status: 200,
        headers: {
          'content-type': type,
          'content-security-policy': CSP,
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-cache',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  // The interface never needs the network, a device or a pop-up.
  ctx.shellSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ctx.shellSession.setPermissionCheckHandler(() => false);
  ctx.shellSession.webRequest.onBeforeRequest((details, callback) => {
    const ok = details.url.startsWith(`${SHELL_SCHEME}://${SHELL_HOST}/`) || details.url.startsWith('devtools://') || details.url.startsWith('data:') || details.url.startsWith('blob:');
    callback({ cancel: !ok });
  });
}
