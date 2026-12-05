import { createHash } from 'node:crypto';
import { net, type Session } from 'electron';
import { PACK_MANIFEST_FILE, MAX_PACK_BYTES, SitePack, parseManifest, type PackManifest } from './cache/pack';

/**
 * Where the English pack is published: a release of the app's own repository that the workflow
 * .github/workflows/offline-pack.yml keeps up to date. Tests point the app at a pack of their
 * own with JELLYKIT_PACK_URL (the folder that holds pack-en.json); like JELLYKIT_USER_DATA,
 * setting it needs control of the user's environment already.
 */
export const PACK_BASE_URL = 'https://github.com/gopalinternship-unibasel/jellykit-desktop/releases/download/offline-pack';

export interface PackSource {
  /** Reads the description of the newest English pack. Network failures are thrown. */
  manifest(signal?: AbortSignal): Promise<PackManifest>;
  /**
   * Downloads the pack a manifest names and checks its size and SHA-256 sum. `onBytes` hears
   * how many bytes have arrived; `cancelled` is asked between pieces and `signal` aborts
   * immediately while waiting for the network.
   */
  download(manifest: PackManifest, onBytes: (received: number) => void, cancelled: () => boolean, signal?: AbortSignal): Promise<SitePack>;
}

const MANIFEST_TIMEOUT_MS = 20_000;
/** The pack download gives up when nothing has arrived for this long. */
const IDLE_TIMEOUT_MS = 60_000;

/** One GET, redirects followed (GitHub sends release files from another host), body kept in memory. */
function getBuffer(
  ses: Session,
  url: string,
  opts: { maxBytes: number; timeoutMs: number; idle?: boolean; onBytes?: (n: number) => void; cancelled?: () => boolean; signal?: AbortSignal },
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    if (opts.signal?.aborted || opts.cancelled?.()) {
      reject(new Error('cancelled'));
      return;
    }
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const onAbort = () => fail('cancelled');
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const request = net.request({
      url,
      method: 'GET',
      session: ses,
      redirect: 'follow',
      bypassCustomProtocolHandlers: true,
      cache: 'no-store',
      credentials: 'omit',
    });
    const fail = (message: string) =>
      finish(() => {
        request.abort();
        reject(new Error(message));
      });
    const arm = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fail(`Timed out after ${Math.round(opts.timeoutMs / 1000)} s`), opts.timeoutMs);
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    arm();
    request.on('response', (response) => {
      if (response.statusCode !== 200) {
        fail(response.statusCode === 404 ? 'GitHub has no English pack yet' : `GitHub answered with HTTP ${response.statusCode}`);
        return;
      }
      const chunks: Buffer[] = [];
      let received = 0;
      response.on('data', (chunk: Buffer) => {
        if (settled) return;
        if (opts.cancelled?.()) return fail('cancelled');
        received += chunk.length;
        if (received > opts.maxBytes) return fail('The file from GitHub is larger than expected');
        chunks.push(chunk);
        opts.onBytes?.(received);
        if (opts.idle) arm();
      });
      response.on('end', () => finish(() => resolve(Buffer.concat(chunks))));
      response.on('error', (e: Error) => finish(() => reject(e)));
      response.on('aborted', () => finish(() => reject(new Error('The download from GitHub was cut off'))));
    });
    request.on('error', (e) => finish(() => reject(e)));
    request.end();
  });
}

export function createPackSource(ses: Session, base: string = process.env.JELLYKIT_PACK_URL || PACK_BASE_URL): PackSource {
  const folder = base.replace(/\/+$/, '');
  return {
    async manifest(signal) {
      const raw = await getBuffer(ses, `${folder}/${PACK_MANIFEST_FILE}`, { maxBytes: 64 * 1024, timeoutMs: MANIFEST_TIMEOUT_MS, signal });
      let json: unknown;
      try {
        json = JSON.parse(raw.toString('utf8'));
      } catch {
        throw new Error('The English pack description on GitHub is not valid');
      }
      return parseManifest(json);
    },
    async download(manifest, onBytes, cancelled, signal) {
      const file = await getBuffer(ses, `${folder}/${manifest.file}`, {
        maxBytes: Math.min(manifest.size, MAX_PACK_BYTES),
        timeoutMs: IDLE_TIMEOUT_MS,
        idle: true,
        onBytes,
        cancelled,
        signal,
      });
      if (file.length !== manifest.size) throw new Error('The English pack from GitHub is incomplete');
      const sum = createHash('sha256').update(file).digest('hex');
      if (sum !== manifest.sha256) throw new Error('The English pack from GitHub does not match its checksum');
      const pack = await SitePack.decode(file);
      if (pack.buildId !== manifest.buildId) throw new Error('The English pack from GitHub is not the version its description names');
      return pack;
    },
  };
}
