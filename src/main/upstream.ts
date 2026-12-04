import { net, type Session } from 'electron';
import type { UpstreamFetch, UpstreamResult } from './cache/fetcher';

/**
 * GET against the real site through Chromium's network stack. Redirects are reported, not
 * followed, so the window sees the same redirects a browser would. Chromium's own HTTP cache
 * is bypassed because the shell keeps its own copy.
 */
export function createUpstream(ses: Session): UpstreamFetch {
  return (url, opts) =>
    new Promise<UpstreamResult>((resolve, reject) => {
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn();
      };
      const request = net.request({
        url,
        method: 'GET',
        session: ses,
        redirect: 'manual',
        bypassCustomProtocolHandlers: true,
        cache: 'no-store',
        credentials: 'omit',
      });
      const timer = setTimeout(() => {
        finish(() => reject(new Error(`Timed out after ${opts.timeoutMs} ms`)));
        request.abort();
      }, opts.timeoutMs);

      for (const [k, v] of Object.entries(opts.headers ?? {})) request.setHeader(k, v);

      request.on('redirect', (statusCode, _method, redirectUrl) => {
        finish(() => resolve({ status: statusCode, headers: {}, body: Buffer.alloc(0), redirectTo: redirectUrl }));
        request.abort();
      });
      request.on('response', (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(response.headers)) {
            headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
          }
          finish(() => resolve({ status: response.statusCode, headers, body: Buffer.concat(chunks), redirectTo: null }));
        });
        response.on('error', (e: Error) => finish(() => reject(e)));
        response.on('aborted', () => finish(() => reject(new Error('Response aborted'))));
      });
      request.on('error', (e) => finish(() => reject(e)));
      request.on('abort', () => finish(() => reject(new Error('Request aborted'))));
      request.end();
    });
}
