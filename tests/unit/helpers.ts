import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { UpstreamFetch } from '../../src/main/cache/fetcher';

export interface FakeFile {
  body: string;
  type?: string;
  status?: number;
  etag?: string;
  redirectTo?: string;
  /** Further response headers (lower-case names). */
  headers?: Record<string, string>;
}

/** An in-memory stand-in for the real site. */
export function fakeSite(files: Record<string, FakeFile>) {
  const calls: Array<{ key: string; headers: Record<string, string> }> = [];
  let down = false;
  let delayMs = 0;
  const upstream: UpstreamFetch = async (url, opts) => {
    const key = decodeURIComponent(new URL(url).pathname);
    calls.push({ key, headers: opts.headers ?? {} });
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (down) throw new Error('net::ERR_INTERNET_DISCONNECTED');
    const f = files[key];
    if (!f) return { status: 404, headers: { 'content-type': 'text/html' }, body: Buffer.from('not found'), redirectTo: null };
    if (f.redirectTo) return { status: 307, headers: {}, body: Buffer.alloc(0), redirectTo: f.redirectTo };
    if (f.etag && opts.headers?.['if-none-match'] === f.etag) {
      return { status: 304, headers: {}, body: Buffer.alloc(0), redirectTo: null };
    }
    const headers: Record<string, string> = { ...f.headers, 'content-type': f.type ?? 'text/plain' };
    if (f.etag) headers.etag = f.etag;
    return { status: f.status ?? 200, headers, body: Buffer.from(f.body), redirectTo: null };
  };
  return {
    upstream,
    calls,
    files,
    setDown: (v: boolean) => {
      down = v;
    },
    setDelay: (ms: number) => {
      delayMs = ms;
    },
    keysRequested: () => calls.map((c) => c.key),
  };
}

export function tempDir(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), 'jellykit-test-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A clock that moves forward on every reading, so "older than" comparisons are exact. */
export function tickingClock(start = 1_000_000): () => number {
  let t = start;
  return () => (t += 10);
}

export const site = (p: string) => `https://jellykit.site${p}`;
