import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { SITE_ORIGIN } from '../../shared/constants';
import { cacheKeyFor, upstreamUrlFor } from '../../shared/urlkey';
import { replayHeaders, type UpstreamResult } from './fetcher';
import type { CacheStore } from './store';

const gunzipAsync = promisify(gunzip);
const gzipAsync = promisify(gzip);

/**
 * The English pack: every file of the site's English pages in one file, made by a GitHub
 * workflow (.github/workflows/offline-pack.yml, scripts/site-pack.mjs) and attached to a release
 * of the app's own repository. The app takes its first English copy from it instead of from the
 * site.
 *
 * Two files are published: a small manifest (PACK_MANIFEST_FILE) that names the site build, the
 * pack file and its SHA-256 sum, and the pack file itself. The pack is gzip-compressed and holds
 *   "JKPACK1\n", the length of the header as a 4-byte big-endian number, the header (JSON), and
 *   then the bodies one after the other.
 * Identical bodies are stored once.
 */

export const PACK_FORMAT = 1;
export const PACK_MANIFEST_FILE = 'pack-en.json';
export const packFileName = (buildId: string): string => `pack-en-${buildId}.bin`;

const MAGIC = Buffer.from('JKPACK1\n', 'latin1');
const BUILD_ID = /^[A-Za-z0-9_-]{1,100}$/;
const PACK_FILE = /^pack-en-[A-Za-z0-9_-]{1,100}\.bin$/;
/** Largest pack the app accepts (the English pack was about 7 MB in December 2026). */
export const MAX_PACK_BYTES = 300 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 1024 * 1024 * 1024;

/** One saved answer of the site. */
export interface PackEntry {
  key: string;
  status: number;
  contentType: string;
  etag: string | null;
  /** Redirect target, a path of the site. */
  location: string | null;
  /** Response headers worth replaying (see replayHeaders in fetcher.ts). */
  headers: Record<string, string> | null;
  body: Buffer;
}

/** [key, status, content type, etag or "", location or "", headers or null, body index or -1] */
type HeaderEntry = [string, number, string, string, string, Record<string, string> | null, number];

interface PackHeader {
  format: number;
  buildId: string;
  languages: string[];
  createdAt: string;
  entries: HeaderEntry[];
  /** [offset, length] of each body, counted from the start of the body area. */
  bodies: Array<[number, number]>;
}

export interface PackManifest {
  format: number;
  /** The language the pack holds. */
  language: 'en';
  /** The site build the pack was made from. */
  buildId: string;
  /** When the pack was made (ISO 8601). */
  createdAt: string;
  /** File name of the pack next to the manifest. */
  file: string;
  /** Size of the pack file in bytes, and its SHA-256 sum (hex). */
  size: number;
  sha256: string;
  /** Number of saved answers, pages, and bytes of all bodies before compression. */
  entries: number;
  routes: number;
  bytes: number;
}

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && !/[\r\n\0]/.test(v);

/** A key the store could have made from a request for a page of the site. */
export function isValidKey(key: unknown): key is string {
  if (typeof key !== 'string' || !key.startsWith('/') || key.length > 2048) return false;
  return cacheKeyFor(upstreamUrlFor(key)) === key;
}

/** A redirect target the saved copy may replay: a path of the site. */
function isValidLocation(loc: unknown): loc is string {
  if (!isText(loc, 2048) || !loc.startsWith('/') || loc.startsWith('//')) return false;
  try {
    return new URL(loc, SITE_ORIGIN).origin === SITE_ORIGIN;
  } catch {
    return false;
  }
}

/** Reads and checks a manifest. Throws when it is not one this version of the app can use. */
export function parseManifest(value: unknown): PackManifest {
  const m = value as Partial<PackManifest> | null;
  if (!m || typeof m !== 'object') throw new Error('The pack description is not an object');
  if (m.format !== PACK_FORMAT) throw new Error(`The pack has format ${String(m.format)}, this app reads format ${PACK_FORMAT}`);
  if (m.language !== 'en') throw new Error('The pack is not the English pack');
  if (typeof m.buildId !== 'string' || !BUILD_ID.test(m.buildId)) throw new Error('The pack names no site version');
  if (typeof m.file !== 'string' || !PACK_FILE.test(m.file)) throw new Error('The pack file name is not valid');
  if (!Number.isSafeInteger(m.size) || m.size! <= 0 || m.size! > MAX_PACK_BYTES) throw new Error('The pack size is not valid');
  if (typeof m.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(m.sha256)) throw new Error('The pack checksum is not valid');
  if (typeof m.createdAt !== 'string' || Number.isNaN(Date.parse(m.createdAt))) throw new Error('The pack date is not valid');
  return {
    format: m.format,
    language: 'en',
    buildId: m.buildId,
    createdAt: m.createdAt,
    file: m.file,
    size: m.size!,
    sha256: m.sha256,
    entries: Number.isSafeInteger(m.entries) ? m.entries! : 0,
    routes: Number.isSafeInteger(m.routes) ? m.routes! : 0,
    bytes: Number.isSafeInteger(m.bytes) ? m.bytes! : 0,
  };
}

/** Every answer saved in a store (its saved copy, not the staging area), for encodePack. */
export async function storeEntries(store: CacheStore): Promise<PackEntry[]> {
  const out: PackEntry[] = [];
  for (const key of store.keys().sort()) {
    const hit = await store.read(key);
    if (!hit) throw new Error(`The saved file for ${key} could not be read`);
    const e = hit.entry;
    out.push({ key, status: e.s, contentType: e.t, etag: e.e ?? null, location: e.loc ?? null, headers: e.hd ?? null, body: hit.body });
  }
  return out;
}

/** Writes a pack (gzip-compressed). Used by the workflow that makes the pack, and by tests. */
export async function encodePack(info: { buildId: string; languages: string[]; createdAt: string }, entries: PackEntry[]): Promise<Buffer> {
  const bodies: Buffer[] = [];
  const offsets: Array<[number, number]> = [];
  const byContent = new Map<string, number>();
  let offset = 0;
  const rows: HeaderEntry[] = [];
  for (const e of entries) {
    const redirect = e.status >= 300 && e.status < 400;
    let index = -1;
    if (!redirect) {
      const id = createHash('sha256').update(e.body).digest('hex');
      const known = byContent.get(id);
      if (known !== undefined) index = known;
      else {
        index = bodies.length;
        byContent.set(id, index);
        bodies.push(e.body);
        offsets.push([offset, e.body.length]);
        offset += e.body.length;
      }
    }
    rows.push([e.key, e.status, e.contentType, e.etag ?? '', e.location ?? '', e.headers && Object.keys(e.headers).length ? e.headers : null, index]);
  }
  const header: PackHeader = { format: PACK_FORMAT, buildId: info.buildId, languages: info.languages, createdAt: info.createdAt, entries: rows, bodies: offsets };
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(json.length);
  return gzipAsync(Buffer.concat([MAGIC, length, json, ...bodies]), { level: 9 });
}

interface Row {
  status: number;
  contentType: string;
  etag: string | null;
  location: string | null;
  headers: Record<string, string> | null;
  body: Buffer;
}

/** A pack read into memory. Every entry has been checked when decode() returns. */
export class SitePack {
  private constructor(
    readonly buildId: string,
    readonly languages: string[],
    readonly createdAt: string,
    private readonly rows: Map<string, Row>,
  ) {}

  /** Unpacks and checks a pack file. Throws when anything in it is not as it should be. */
  static async decode(file: Buffer): Promise<SitePack> {
    let raw: Buffer;
    try {
      raw = await gunzipAsync(file, { maxOutputLength: MAX_UNPACKED_BYTES });
    } catch {
      throw new Error('The pack file is damaged (it does not unpack)');
    }
    if (raw.length < MAGIC.length + 4 || !raw.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('The file is not a pack');
    const headerLength = raw.readUInt32BE(MAGIC.length);
    const headerStart = MAGIC.length + 4;
    if (headerStart + headerLength > raw.length) throw new Error('The pack file is cut short');
    let header: PackHeader;
    try {
      header = JSON.parse(raw.subarray(headerStart, headerStart + headerLength).toString('utf8')) as PackHeader;
    } catch {
      throw new Error('The pack header is damaged');
    }
    if (!header || header.format !== PACK_FORMAT) throw new Error('The pack has a format this app does not read');
    if (typeof header.buildId !== 'string' || !BUILD_ID.test(header.buildId)) throw new Error('The pack names no site version');
    if (!Array.isArray(header.entries) || !Array.isArray(header.bodies)) throw new Error('The pack header is incomplete');
    const area = raw.subarray(headerStart + headerLength);
    const bodies: Buffer[] = header.bodies.map((b, i) => {
      if (!Array.isArray(b) || !Number.isSafeInteger(b[0]) || !Number.isSafeInteger(b[1]) || b[0] < 0 || b[1] < 0 || b[0] + b[1] > area.length) {
        throw new Error(`The pack body ${i} lies outside the file`);
      }
      return area.subarray(b[0], b[0] + b[1]);
    });
    const rows = new Map<string, Row>();
    for (const e of header.entries) {
      if (!Array.isArray(e) || e.length !== 7) throw new Error('A pack entry is damaged');
      const [key, status, contentType, etag, location, headers, index] = e;
      if (!isValidKey(key)) throw new Error(`The pack holds a file name that is not valid: ${String(key).slice(0, 80)}`);
      if (rows.has(key)) throw new Error(`The pack holds ${key} twice`);
      const redirect = status >= 300 && status < 400;
      if (!(status === 200 || status === 404 || redirect) || !Number.isInteger(status)) throw new Error(`The pack holds an answer the app does not store for ${key}`);
      if (!isText(contentType, 200) || !isText(etag, 300)) throw new Error(`The pack holds a header that is not valid for ${key}`);
      if (redirect ? !isValidLocation(location) : location !== '') throw new Error(`The pack holds a redirect that is not valid for ${key}`);
      if (headers !== null && (typeof headers !== 'object' || Array.isArray(headers))) throw new Error(`The pack holds headers that are not valid for ${key}`);
      const kept = headers ? replayHeaders(headers) : null;
      if (kept && Object.values(kept).some((v) => !isText(v, 8192))) throw new Error(`The pack holds a header that is not valid for ${key}`);
      let body: Buffer = Buffer.alloc(0);
      if (!redirect) {
        if (!Number.isInteger(index) || index < 0 || index >= bodies.length) throw new Error(`The pack has no body for ${key}`);
        body = bodies[index]!;
      } else if (index !== -1) throw new Error(`The pack holds a body for the redirect ${key}`);
      rows.set(key, {
        status,
        contentType,
        etag: etag || null,
        location: redirect ? location : null,
        headers: kept && Object.keys(kept).length ? kept : null,
        body,
      });
    }
    if (rows.size === 0) throw new Error('The pack is empty');
    const languages = Array.isArray(header.languages) ? header.languages.filter((l) => typeof l === 'string') : [];
    return new SitePack(header.buildId, languages, typeof header.createdAt === 'string' ? header.createdAt : '', rows);
  }

  get size(): number {
    return this.rows.size;
  }

  has(key: string): boolean {
    return this.rows.has(key);
  }

  keys(): string[] {
    return [...this.rows.keys()];
  }

  /** The saved answer for a key, in the shape of an answer from the site, or null. */
  answer(key: string): UpstreamResult | null {
    const row = this.rows.get(key);
    if (!row) return null;
    if (row.location !== null) return { status: row.status, headers: {}, body: Buffer.alloc(0), redirectTo: SITE_ORIGIN + row.location };
    const headers: Record<string, string> = { ...(row.headers ?? {}), 'content-type': row.contentType };
    if (row.etag) headers['etag'] = row.etag;
    return { status: row.status, headers, body: row.body, redirectTo: null };
  }
}
