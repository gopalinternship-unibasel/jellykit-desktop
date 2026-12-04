import { SITE_ORIGIN } from '../shared/constants';

/**
 * The cross-origin check for requests the site view makes to other hosts.
 *
 * Every https request of the site session is answered by the main process (that is what
 * makes the offline copy possible). A request to another host is passed on to the network
 * from there, and a request made by the main process is not subject to the browser's
 * cross-origin rules: without this module a script on the page could read any https address
 * this computer can reach, and the session's cookies would be sent along.
 *
 * Electron's own fetch enforces the rules again, preflight included, as soon as the request
 * carries an Origin header (measured in the running app, Electron 45). So the check itself is
 * left to Chromium. What is decided here is only how a request is sent:
 *
 *  - direct: the site's own hosts, and a frame talking to its own origin. Unchanged.
 *  - cors: sent with the page's origin and without cookies. The answer comes back only if the
 *    other server allows this origin to read it, exactly as for fetch() in a browser.
 *  - embed: sent as an image, style sheet, script or media element would load it, without
 *    cookies, and accepted only when the answer is of such a type. A page may show these
 *    from anywhere, but must not get documents or data this way.
 *
 * The handler cannot see what kind of request the page made (fetch or an element), so a GET
 * that fails the cors attempt is tried once more as an embed.
 */

export type CrossOriginPlan = 'direct' | 'cors' | 'cors-then-embed' | 'embed';

/** Sends a request to the network; the init overrides fields of the request. */
export type CrossOriginSend = (request: Request, init?: RequestInit) => Promise<Response>;

export interface CrossOriginOptions {
  /** Hosts that belong to the site (its page-view counter) and are answered without the check. */
  trustedHosts: ReadonlySet<string>;
  send: CrossOriginSend;
  /** Called when an answer was withheld from the page. */
  onBlocked?: (target: URL, reason: string) => void;
}

interface RequestFacts {
  url: string;
  method: string;
  headers: Headers;
  referrer: string;
}

function originOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

/**
 * The origin of the document that made the request. The page cannot forge a referrer that
 * points to another origin, only shorten or drop it; without one the request is taken to
 * come from the site itself.
 */
export function initiatorOf(request: RequestFacts): string {
  return originOf(request.headers.get('origin')) ?? originOf(request.referrer) ?? SITE_ORIGIN;
}

export function planFor(request: RequestFacts, trustedHosts: ReadonlySet<string>): CrossOriginPlan {
  let target: URL;
  try {
    target = new URL(request.url);
  } catch {
    return 'cors';
  }
  if (target.origin === SITE_ORIGIN || trustedHosts.has(target.host)) return 'direct';
  // A frame from another origin talking to its own server.
  if ((originOf(request.referrer) ?? SITE_ORIGIN) === target.origin) return 'direct';
  // The browser adds an Origin header itself when the page asked for a cross-origin read
  // (the crossorigin attribute) and on requests that change something.
  if (request.headers.has('origin')) return 'cors';
  if (request.method !== 'GET' && request.method !== 'HEAD') return 'cors';
  const accept = (request.headers.get('accept') ?? '').toLowerCase();
  if (/^(image|audio|video)\//.test(accept) || accept.startsWith('text/css') || request.headers.has('range')) return 'embed';
  return 'cors-then-embed';
}

const SCRIPT_TYPES = new Set([
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'text/ecmascript',
  'application/ecmascript',
  'text/jscript',
]);
const FONT_TYPES = new Set(['application/vnd.ms-fontobject', 'application/x-font-ttf', 'application/x-font-woff', 'application/font-woff', 'application/font-woff2', 'application/font-sfnt']);
const BODILESS = new Set([101, 204, 205, 304]);

/** True for answers a page may use from any origin without being able to read them as data. */
export function isEmbeddable(response: { status: number; headers: Headers }): boolean {
  if (BODILESS.has(response.status)) return true;
  const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!type) return false;
  return /^(image|audio|video|font)\//.test(type) || type === 'text/css' || type === 'text/vtt' || SCRIPT_TYPES.has(type) || FONT_TYPES.has(type);
}

export class CrossOriginBlocked extends Error {
  constructor(target: URL) {
    super(`The answer from ${target.origin} may not be read by this page (cross-origin check).`);
    this.name = 'CrossOriginBlocked';
  }
}

export function createCrossOriginGuard(options: CrossOriginOptions): (request: Request) => Promise<Response> {
  const { trustedHosts, send, onBlocked } = options;

  return async (request) => {
    const plan = planFor(request, trustedHosts);
    if (plan === 'direct') return send(request);

    const target = new URL(request.url);

    if (plan !== 'embed') {
      const headers = new Headers(request.headers);
      headers.set('origin', initiatorOf(request));
      try {
        return await send(request, { headers, credentials: 'omit' });
      } catch (error) {
        if (plan === 'cors') {
          onBlocked?.(target, 'the server does not allow this page to read the answer');
          throw error;
        }
        // A GET that no server-side permission covers: it may still be a script, style sheet
        // or picture that an element loads. Tried once more below.
      }
    }

    const headers = new Headers(request.headers);
    headers.delete('origin');
    const response = await send(request, { headers, credentials: 'omit', mode: 'no-cors' });
    if (isEmbeddable(response)) return response;
    void response.body?.cancel().catch(() => undefined);
    onBlocked?.(target, 'the answer is a document or data, which a page may not read from another origin');
    throw new CrossOriginBlocked(target);
  };
}
