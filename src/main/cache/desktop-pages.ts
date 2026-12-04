import { mayNeedRewording, rewordText } from '../../shared/desktop-wording';

/**
 * Hands the site's files to the window in the words of a desktop app.
 *
 * A text of the site can reach the window in three ways, and the site's code compares them
 * when it takes over a page: as markup in the page, as the page's data (embedded in the page
 * and, for moving between pages, in separate .txt files), and as text inside a script. All
 * three are reworded with the same rules (shared/desktop-wording.ts), so they still agree.
 * The saved copy on disk is never changed: rewording happens on the way to the window.
 *
 * The page data is a stream of rows. A row is "<id>:<json>\n", except that a text row writes
 * its length in bytes in front of the text: "<id>:T<hex length>,<text>". A reworded text row
 * gets its new length. If a stream does not look like that, nothing in it is touched: a page
 * whose data cannot be read is handed on exactly as the site delivered it. The scripts are
 * reworded all the same, so such a page would show the site's own wording in places; that is
 * reported (see RewordedFiles) and no page of the saved copy is such a page. The same holds
 * for a single row or a script whose bytes are not text.
 */

const COLON = 58;
const COMMA = 44;
const NEWLINE = 10;
const TEXT_ROW = 84; // "T"
/** Rows that carry their length; all but the text row hold binary data. */
const SIZED_ROWS = new Set([...'TAOoUSsLlGgMmVb'].map((c) => c.charCodeAt(0)));
/** What bytes that are not text turn into when they are read as text. */
const NOT_TEXT = String.fromCharCode(0xfffd);

const isHex = (b: number | undefined): boolean => b !== undefined && ((b >= 48 && b <= 57) || (b >= 97 && b <= 102));

/** True when the bytes are well-formed text, so that text made from them can be written back. */
function readsBack(bytes: Buffer, text: string): boolean {
  return !text.includes(NOT_TEXT) || Buffer.from(text, 'utf8').equals(bytes);
}

/** Reworded bytes, or null when nothing changes; `notText` is told of bytes that are not text but may need other words. */
function rewordBytes(bytes: Buffer, notText: (() => void) | undefined, platform: string): Buffer | null {
  const text = bytes.toString('utf8');
  if (!mayNeedRewording(text)) return null;
  if (!readsBack(bytes, text)) {
    notText?.();
    return null;
  }
  const out = rewordText(text, undefined, platform);
  return out === text ? null : Buffer.from(out, 'utf8');
}

/**
 * A stream of page data, reworded. Returns the same buffer when no row changed, and null when
 * the bytes are not a stream of rows. `notText` is called for a row that is left as it is
 * because its bytes are not text, although its wording may need changing. `platform` is the
 * system whose words are used (shared/desktop-wording.ts), by default the one the app runs on.
 */
export function rewordFlight(stream: Buffer, notText?: () => void, platform: string = process.platform): Buffer | null {
  const parts: Buffer[] = [];
  let changed = false;
  let i = 0;
  while (i < stream.length) {
    let j = i;
    while (isHex(stream[j])) j++;
    if (stream[j] !== COLON) return null;
    const tag = stream[j + 1];
    if (tag !== undefined && SIZED_ROWS.has(tag)) {
      let k = j + 2;
      while (isHex(stream[k])) k++;
      if (k === j + 2 || stream[k] !== COMMA) return null;
      const length = parseInt(stream.toString('latin1', j + 2, k), 16);
      const end = k + 1 + length;
      if (end > stream.length) return null;
      const body = tag === TEXT_ROW ? rewordBytes(stream.subarray(k + 1, end), notText, platform) : null;
      if (body) {
        parts.push(stream.subarray(i, j + 2), Buffer.from(body.length.toString(16) + ',', 'latin1'), body);
        changed = true;
      } else {
        parts.push(stream.subarray(i, end));
      }
      i = end;
      continue;
    }
    const newline = stream.indexOf(NEWLINE, j);
    if (newline < 0) return null;
    const row = stream.subarray(i, newline + 1);
    const reworded = rewordBytes(row, notText, platform);
    if (reworded) changed = true;
    parts.push(reworded ?? row);
    i = newline + 1;
  }
  return changed ? Buffer.concat(parts) : stream;
}

/**
 * The page's data as the site embeds it: a call with a piece of the stream as a string. The
 * string is matched run by run, so a long one costs no more than its length.
 */
const DATA_SCRIPT = /<script>self\.__next_f\.push\(\[1,("[^"\\]*(?:\\.[^"\\]*)*")\]\)<\/script>/g;
/** Every place where the page adds to its data, whatever it adds. */
const ANY_DATA_CALL = /__next_f(?:\|\|\[\]\))?\.push\(\[(\d+)/g;

/** Characters a string inside a script in markup must not carry as they are. */
const SCRIPT_UNSAFE = new RegExp('[<>&' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');

function scriptString(value: string): string {
  return JSON.stringify(value).replace(SCRIPT_UNSAFE, (c) => String.fromCharCode(92) + 'u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/** A page, reworded: its markup and the data embedded in it; null when its data cannot be read. */
function rewordReadablePage(html: string, platform: string): string | null {
  const scripts = [...html.matchAll(DATA_SCRIPT)];
  let other = 0;
  for (const call of html.matchAll(ANY_DATA_CALL)) if (call[1] !== '0' && call[1] !== '1') other++;
  const calls = [...html.matchAll(ANY_DATA_CALL)].filter((call) => call[1] === '1').length;
  if (other > 0 || calls !== scripts.length) return null;

  let data: string | null = null;
  if (scripts.length > 0) {
    let stream = '';
    try {
      for (const script of scripts) stream += JSON.parse(script[1]!) as string;
    } catch {
      return null;
    }
    const bytes = Buffer.from(stream, 'utf8');
    // A string that is not well-formed text would not survive the way to bytes and back.
    if (bytes.toString('utf8') !== stream) return null;
    const reworded = rewordFlight(bytes, undefined, platform);
    if (!reworded) return null;
    data = reworded === bytes ? null : reworded.toString('utf8');
  }

  let out = '';
  let at = 0;
  scripts.forEach((script, n) => {
    out += rewordText(html.slice(at, script.index), undefined, platform);
    if (data === null) out += script[0];
    else out += `<script>self.__next_f.push([1,${scriptString(n === 0 ? data : '')}])</script>`;
    at = script.index + script[0].length;
  });
  return out + rewordText(html.slice(at), undefined, platform);
}

/**
 * A page, reworded: its markup and the data embedded in it. Returns the page as it is when
 * its data is embedded in a way this does not know, or cannot be read.
 */
export function rewordPage(html: string, platform: string = process.platform): string {
  if (!mayNeedRewording(html)) return html;
  return rewordReadablePage(html, platform) ?? html;
}

export type SiteFileKind = 'page' | 'data' | 'script';

/** Which of the site's files carry text that is shown, by address and stored type. */
export function siteFileKind(key: string, contentType: string): SiteFileKind | null {
  const type = contentType.toLowerCase();
  if (key.endsWith('/') && type.startsWith('text/html')) return 'page';
  if (key.endsWith('.txt') && type.startsWith('text/plain') && /\/(index|__next\.[^/]*)\.txt$/.test(key)) return 'data';
  if (key.startsWith('/_next/static/') && /\.m?js$/.test(key) && /javascript/.test(type)) return 'script';
  return null;
}

/**
 * One of the site's files in the words of the desktop app; the same buffer when nothing
 * changes. `unreadable` is called once for a page, a data file or a script that is handed on
 * as the site delivered it, in whole or in one of its rows, because it could not be read,
 * although its wording may need changing. `platform` is the system whose words are used.
 */
export function rewordSiteFile(kind: SiteFileKind, body: Buffer, unreadable?: () => void, platform: string = process.platform): Buffer {
  if (kind === 'data') {
    let skipped = false;
    const out = rewordFlight(
      body,
      () => {
        skipped = true;
      },
      platform,
    );
    if (skipped || (!out && mayNeedRewording(body.toString('utf8')))) unreadable?.();
    return out ?? body;
  }
  const text = body.toString('utf8');
  if (!mayNeedRewording(text)) return body;
  if (!readsBack(body, text)) {
    unreadable?.();
    return body;
  }
  let out: string | null = text;
  if (kind === 'page') {
    out = rewordReadablePage(text, platform);
    if (out === null) unreadable?.();
  } else {
    out = rewordText(text, undefined, platform);
  }
  return out === null || out === text ? body : Buffer.from(out, 'utf8');
}

/**
 * Reworded files, remembered by the hash of what the site delivered: the scripts never change
 * and are asked for on every page. A file that needs no other word is remembered as such and
 * handed on as the very buffer it came in, so the caller can tell that nothing was changed.
 *
 * One instance words every file for one system, fixed when it is made, so what it keeps can
 * never be the words of another system.
 */
export class RewordedFiles {
  private readonly kept = new Map<string, Buffer | null>();
  private readonly reported = new Set<string>();
  private bytes = 0;

  /**
   * @param maxBytes how much reworded text is kept at most
   * @param unreadable told, once for each content, the address of a page, data file or script
   *   that could not be reworded and is handed on as the site delivered it
   * @param platform the system whose words are used, by default the one the app runs on
   */
  constructor(
    private readonly maxBytes = 48 * 1024 * 1024,
    private readonly unreadable?: (key: string) => void,
    private readonly platform: string = process.platform,
  ) {}

  get(key: string, contentType: string, hash: string, body: Buffer): Buffer {
    const kind = siteFileKind(key, contentType);
    if (!kind) return body;
    const id = kind + ':' + hash;
    const hit = this.kept.get(id);
    if (hit !== undefined) {
      // Most recently used last.
      this.kept.delete(id);
      this.kept.set(id, hit);
      return hit ?? body;
    }
    const report = (): void => {
      if (this.reported.has(id)) return;
      this.reported.add(id);
      this.unreadable?.(key);
    };
    let out = body;
    try {
      out = rewordSiteFile(kind, body, report, this.platform);
    } catch {
      // A file the rules fail on is handed on as the site delivered it, and reported.
      report();
    }
    const keep = out === body ? null : out;
    this.kept.set(id, keep);
    this.bytes += keep?.length ?? 0;
    for (const [oldest, value] of this.kept) {
      if (this.bytes <= this.maxBytes || oldest === id) break;
      this.kept.delete(oldest);
      this.bytes -= value?.length ?? 0;
    }
    return out;
  }
}
