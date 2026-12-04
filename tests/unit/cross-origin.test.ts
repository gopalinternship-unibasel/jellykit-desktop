import { describe, expect, it } from 'vitest';
import { CrossOriginBlocked, createCrossOriginGuard, initiatorOf, isEmbeddable, planFor } from '../../src/main/cross-origin';

const TRUSTED = new Set(['analytics.jellykit.site']);
const PAGE = 'https://jellykit.site/tools/http-client/';

function facts(url: string, init: { method?: string; headers?: Record<string, string>; referrer?: string } = {}) {
  return { url, method: init.method ?? 'GET', headers: new Headers(init.headers), referrer: init.referrer ?? PAGE };
}

describe('planFor', () => {
  it('leaves the site and its own hosts alone', () => {
    expect(planFor(facts('https://jellykit.site/api', { method: 'POST' }), TRUSTED)).toBe('direct');
    expect(planFor(facts('https://analytics.jellykit.site/api/send', { method: 'POST' }), TRUSTED)).toBe('direct');
  });

  it('treats another subdomain of the site as another origin', () => {
    expect(planFor(facts('https://files.jellykit.site/x'), TRUSTED)).toBe('cors-then-embed');
  });

  it('leaves a frame of another origin alone when it talks to its own server', () => {
    expect(planFor(facts('https://player.example/data.json', { referrer: 'https://player.example/embed' }), TRUSTED)).toBe('direct');
    expect(planFor(facts('https://other.example/data.json', { referrer: 'https://player.example/embed' }), TRUSTED)).toBe('cors-then-embed');
  });

  it('requires permission from the server for requests that change something', () => {
    expect(planFor(facts('https://api.example/items', { method: 'POST' }), TRUSTED)).toBe('cors');
    expect(planFor(facts('https://api.example/items/1', { method: 'DELETE' }), TRUSTED)).toBe('cors');
  });

  it('requires permission when the page itself asked for a cross-origin read', () => {
    expect(planFor(facts('https://cdn.example/a.png', { headers: { accept: 'image/avif,image/*', origin: 'https://jellykit.site' } }), TRUSTED)).toBe('cors');
  });

  it('loads pictures, style sheets and media as an element would', () => {
    expect(planFor(facts('https://cdn.example/a.png', { headers: { accept: 'image/avif,image/webp,image/*,*/*;q=0.8' } }), TRUSTED)).toBe('embed');
    expect(planFor(facts('https://cdn.example/a.css', { headers: { accept: 'text/css,*/*;q=0.1' } }), TRUSTED)).toBe('embed');
    expect(planFor(facts('https://cdn.example/a.mp4', { headers: { accept: '*/*', range: 'bytes=0-' } }), TRUSTED)).toBe('embed');
  });

  it('cannot tell fetch() from a script element, so it tries the strict way first', () => {
    expect(planFor(facts('https://api.example/data', { headers: { accept: '*/*' } }), TRUSTED)).toBe('cors-then-embed');
    expect(planFor(facts('https://api.example/data', { method: 'HEAD' }), TRUSTED)).toBe('cors-then-embed');
  });

  it('takes a request without a referrer to come from the site', () => {
    expect(planFor(facts('https://jellykit.site.evil.example/', { referrer: '' }), TRUSTED)).toBe('cors-then-embed');
    expect(initiatorOf(facts('https://api.example/', { referrer: '' }))).toBe('https://jellykit.site');
    expect(initiatorOf(facts('https://api.example/', { referrer: 'about:client' }))).toBe('https://jellykit.site');
    expect(initiatorOf(facts('https://api.example/', { referrer: 'https://player.example/embed?x=1' }))).toBe('https://player.example');
  });
});

describe('isEmbeddable', () => {
  const answer = (type: string | null, status = 200) => ({ status, headers: new Headers(type ? { 'content-type': type } : {}) });

  it('accepts what elements show or run', () => {
    for (const type of ['image/png', 'image/svg+xml', 'video/mp4', 'audio/mpeg', 'font/woff2', 'text/css; charset=utf-8', 'text/javascript', 'Application/JavaScript', 'application/font-woff']) {
      expect(isEmbeddable(answer(type)), type).toBe(true);
    }
  });

  it('refuses documents and data', () => {
    for (const type of ['text/html; charset=utf-8', 'application/json', 'text/plain', 'application/xml', 'application/pdf', 'application/octet-stream', null]) {
      expect(isEmbeddable(answer(type)), String(type)).toBe(false);
    }
  });

  it('accepts answers that have no body', () => {
    expect(isEmbeddable(answer(null, 204))).toBe(true);
    expect(isEmbeddable(answer(null, 304))).toBe(true);
  });
});

describe('the guard', () => {
  type Sent = { url: string; origin: string | null; credentials: string | undefined; mode: string | undefined; cookie: string | null };

  /** A network in which only "open.example" allows other origins to read its answers. */
  function setup(bodies: Record<string, { type: string; status?: number }>) {
    const sent: Sent[] = [];
    const blocked: string[] = [];
    const guard = createCrossOriginGuard({
      trustedHosts: TRUSTED,
      onBlocked: (target, reason) => blocked.push(`${target.host}: ${reason}`),
      send: async (request, init) => {
        const headers = new Headers(init?.headers ?? request.headers);
        const url = new URL(request.url);
        sent.push({ url: request.url, origin: headers.get('origin'), credentials: init?.credentials, mode: init?.mode, cookie: headers.get('cookie') });
        const corsMode = headers.has('origin');
        // Chromium rejects a cross-origin read the server did not allow.
        if (corsMode && url.host !== 'open.example') throw new Error('net::ERR_FAILED');
        const body = bodies[url.pathname] ?? { type: 'text/html' };
        return new Response(body.status === 204 ? null : 'body', { status: body.status ?? 200, headers: { 'content-type': body.type } });
      },
    });
    const request = (url: string, init: { method?: string; headers?: Record<string, string>; referrer?: string } = {}) =>
      guard(new Request(url, { method: init.method, headers: init.headers, referrer: init.referrer ?? PAGE }));
    return { sent, blocked, request };
  }

  it('passes the site’s own requests on untouched', async () => {
    const { sent, request } = setup({});
    await request('https://jellykit.site/api/save', { method: 'POST' });
    await request('https://analytics.jellykit.site/script.js');
    expect(sent.map((s) => [s.origin, s.credentials, s.mode])).toEqual([
      [null, undefined, undefined],
      [null, undefined, undefined],
    ]);
  });

  it('lets the page read a server that allows it, with the page’s origin and without cookies', async () => {
    const { sent, blocked, request } = setup({ '/data': { type: 'application/json' } });
    const response = await request('https://open.example/data');
    expect(response.status).toBe(200);
    expect(sent).toEqual([{ url: 'https://open.example/data', origin: 'https://jellykit.site', credentials: 'omit', mode: undefined, cookie: null }]);
    expect(blocked).toEqual([]);
  });

  it('does not hand a document or data from a server that does not allow it to the page', async () => {
    const { sent, blocked, request } = setup({ '/intranet': { type: 'text/html' }, '/api': { type: 'application/json' } });
    await expect(request('https://closed.example/intranet')).rejects.toBeInstanceOf(CrossOriginBlocked);
    await expect(request('https://closed.example/api')).rejects.toBeInstanceOf(CrossOriginBlocked);
    // First the strict way, then once as an element would load it; never with cookies.
    expect(sent.map((s) => [s.origin, s.credentials, s.mode])).toEqual([
      ['https://jellykit.site', 'omit', undefined],
      [null, 'omit', 'no-cors'],
      ['https://jellykit.site', 'omit', undefined],
      [null, 'omit', 'no-cors'],
    ]);
    expect(blocked).toHaveLength(2);
  });

  it('still loads a script or picture from a server without that permission', async () => {
    const { sent, request } = setup({ '/lib.js': { type: 'text/javascript' }, '/logo.png': { type: 'image/png' } });
    expect((await request('https://closed.example/lib.js')).status).toBe(200);
    expect((await request('https://closed.example/logo.png', { headers: { accept: 'image/avif,image/*' } })).status).toBe(200);
    // The picture is asked for once only.
    expect(sent.filter((s) => s.url.endsWith('/logo.png'))).toEqual([{ url: 'https://closed.example/logo.png', origin: null, credentials: 'omit', mode: 'no-cors', cookie: null }]);
  });

  it('does not accept a document where a picture was asked for', async () => {
    const { request } = setup({ '/secret': { type: 'text/html' } });
    await expect(request('https://closed.example/secret', { headers: { accept: 'image/*' } })).rejects.toBeInstanceOf(CrossOriginBlocked);
  });

  it('does not repeat a request that changes something', async () => {
    const { sent, blocked, request } = setup({});
    await expect(request('https://closed.example/items', { method: 'POST' })).rejects.toThrow('net::ERR_FAILED');
    expect(sent).toHaveLength(1);
    expect(blocked).toHaveLength(1);
  });

  it('uses the frame’s origin for a request made inside a frame of another origin', async () => {
    const { sent, request } = setup({ '/data': { type: 'application/json' } });
    await request('https://open.example/data', { referrer: 'https://player.example/embed' });
    expect(sent[0]!.origin).toBe('https://player.example');
  });
});
