/**
 * Product photo suggestions by barcode, from UPCitemdb.
 *
 * Without UPCITEMDB_KEY this uses UPCitemdb's free plan (about 100 lookups a
 * day per server address, slow bursts). A paid key (owner decision: it costs
 * money) goes only in Vercel's environment settings, never in code.
 *
 * Photos are suggestions: the owner approves one before it's copied into the
 * business's private photo storage.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { lookup as dnsLookupCb, type LookupAddress } from 'node:dns';
import https from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';

export type LookupResult =
  | { status: 'found'; images: string[]; title: string | null }
  | { status: 'none' }
  | { status: 'limit'; retryAt?: number }
  | { status: 'error' };

const MAX_SUGGESTIONS = 6;

/** Keeps https photo links only, without duplicates, at most 6. */
export function pickImages(body: unknown): { images: string[]; title: string | null } {
  const items = (body as { items?: { title?: unknown; images?: unknown }[] } | null)?.items;
  const out: string[] = [];
  let title: string | null = null;
  for (const it of Array.isArray(items) ? items : []) {
    if (!title && typeof it.title === 'string') title = it.title.slice(0, 160);
    for (const u of Array.isArray(it.images) ? it.images : []) {
      if (typeof u !== 'string' || u.length > 1000) continue;
      let url: URL;
      try { url = new URL(u.trim().replace(/^http:\/\//i, 'https://')); } catch { continue; }
      if (url.protocol !== 'https:' || !isPublicHostname(url.hostname)) continue;
      const s = url.toString();
      if (!/^https:\/\/[^\s"'<>]+$/.test(s) || out.includes(s)) continue;
      out.push(s);
      if (out.length === MAX_SUGGESTIONS) return { images: out, title };
    }
  }
  return { images: out, title };
}

/** Rejects addresses and names that point inside a network. */
export function isPublicHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h.includes('.') || isIP(h)) return false;
  return !/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/.test(h);
}
/**
 * An IP address on the public internet. IPv4: not private, loopback, link-local
 * (metadata), shared, benchmarking, documentation, 6to4 relay or multicast.
 * IPv6: only global unicast (2000::/3), minus Teredo/IETF (2001::/23),
 * documentation (2001:db8::/32, 3fff::/20) and 6to4 (2002::/16); so NAT64,
 * IPv4-compatible, discard, site-local, unique-local and link-local are all
 * refused. IPv4-mapped addresses are judged by their IPv4 part (#238 L1).
 */
export function isPublicIp(ip: string): boolean {
  const addr = ip.split('%')[0];
  if (isIP(addr) === 4) {
    const [a, b, c] = addr.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 192 && b === 88 && c === 99) || (a === 198 && (b === 18 || b === 19))
      || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) || a >= 224);
  }
  if (isIP(addr) !== 6) return false;
  const v = v6Bytes(addr);
  if (!v) return false;
  if (v.slice(0, 10).every((x) => x === 0) && v[10] === 0xff && v[11] === 0xff) return isPublicIp(v.slice(12).join('.'));
  if ((v[0] & 0xe0) !== 0x20) return false;
  if (v[0] === 0x20 && v[1] === 0x01 && v[2] < 0x02) return false;
  if (v[0] === 0x20 && v[1] === 0x01 && v[2] === 0x0d && v[3] === 0xb8) return false;
  if (v[0] === 0x20 && v[1] === 0x02) return false;
  if (v[0] === 0x3f && v[1] === 0xff && v[2] < 0x10) return false;
  return true;
}

/** The 16 bytes of an IPv6 address (with "::" and a trailing dotted IPv4 part), or null. */
function v6Bytes(ip: string): number[] | null {
  let s = ip.toLowerCase();
  const dotted = s.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const n = dotted.slice(1).map(Number);
    if (n.some((x) => x > 255)) return null;
    s = s.slice(0, -dotted[0].length) + ((n[0] << 8) | n[1]).toString(16) + ':' + ((n[2] << 8) | n[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0) return null;
  const groups = [...head, ...Array<string>(fill).fill('0'), ...tail];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.flatMap((g) => { const n = parseInt(g, 16); return [n >> 8, n & 0xff]; });
}

type Fetch = typeof fetch;

export async function lookupUpc(upc: string, f: Fetch = fetch, key = process.env.UPCITEMDB_KEY): Promise<LookupResult> {
  const digits = upc.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 14) return { status: 'none' };
  const url = `https://api.upcitemdb.com/prod/${key ? 'v1' : 'trial'}/lookup?upc=${digits}`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (key) { headers.user_key = key; headers.key_type = '3scale'; }
  let res: Response;
  try {
    res = await f(url, { headers, signal: AbortSignal.timeout(8000), cache: 'no-store' });
  } catch { return { status: 'error' }; }
  if (res.status === 429) return limitResult(res.headers.get('x-ratelimit-reset'));
  if (res.status === 404 || res.status === 400) return { status: 'none' };
  if (!res.ok) return { status: 'error' };
  let body: unknown;
  try { body = await res.json(); } catch { return { status: 'error' }; }
  const { images, title } = pickImages(body);
  return images.length ? { status: 'found', images, title } : { status: 'none' };
}

/** A 429, with when to try again if UPCitemdb said (X-RateLimit-Reset is a Unix time in seconds). */
function limitResult(reset: string | null): LookupResult {
  const at = Number(reset);
  return Number.isFinite(at) && at > 1_000_000_000 ? { status: 'limit', retryAt: at * 1000 } : { status: 'limit' };
}

/** What the first bytes say the file is: JPEG, PNG or WebP, else null (#238 L2). */
export function sniffImage(b: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return 'image/png';
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
export class PhotoFetchError extends Error {}

/**
 * Downloads an approved suggestion: https on a public host only (checked again
 * after each redirect, up to 3), JPEG/PNG/WebP by its first bytes, at most 3 MB,
 * 10 seconds. The default fetch connects only to the address it checked.
 */
export async function fetchPhoto(raw: string, f: Fetch = pinnedFetch, resolve: (h: string) => Promise<string[]> = defaultResolve):
  Promise<{ bytes: Uint8Array; type: string; ext: string }> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new PhotoFetchError('That photo link isn’t valid.'); }
  for (let hop = 0; hop < 4; hop++) {
    if (url.protocol !== 'https:' || (url.port && url.port !== '443') || url.username || url.password || !isPublicHostname(url.hostname)) {
      throw new PhotoFetchError('That photo can’t be copied. Download it and upload it yourself.');
    }
    const ips = await resolve(url.hostname).catch(() => []);
    if (!ips.length || !ips.every(isPublicIp)) throw new PhotoFetchError('That photo can’t be copied. Download it and upload it yourself.');
    let res: Response;
    try {
      res = await f(url.toString(), { redirect: 'manual', signal: AbortSignal.timeout(10_000), cache: 'no-store', headers: { Accept: 'image/jpeg,image/png,image/webp' } });
    } catch { throw new PhotoFetchError('That photo didn’t load. Try another one.'); }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location');
      if (!next) break;
      try { url = new URL(next, url); } catch { break; }
      continue;
    }
    if (!res.ok) throw new PhotoFetchError('That photo didn’t load. Try another one.');
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!TYPES[type]) throw new PhotoFetchError('That link isn’t a JPEG, PNG or WebP photo.');
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_PHOTO_BYTES) throw new PhotoFetchError('That photo is over 3 MB.');
    let bytes: Uint8Array | null;
    // A timeout or a dropped connection while the body arrives is a failed download, not a crash (#243).
    try { bytes = await readCapped(res, MAX_PHOTO_BYTES); } catch { throw new PhotoFetchError('That photo didn’t load. Try another one.'); }
    if (!bytes) throw new PhotoFetchError('That photo is over 3 MB.');
    const real = sniffImage(bytes);
    if (!real) throw new PhotoFetchError('That link isn’t a JPEG, PNG or WebP photo.');
    return { bytes, type: real, ext: TYPES[real] };
  }
  throw new PhotoFetchError('That photo didn’t load. Try another one.');
}

async function defaultResolve(host: string): Promise<string[]> {
  return (await dnsLookup(host, { all: true })).map((a) => a.address);
}
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  if (!res.body) { const b = new Uint8Array(await res.arrayBuffer()); return b.length > max ? null : b; }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { await reader.cancel(); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/**
 * DNS lookup for photo downloads: every address must be public, and the socket
 * connects to the address checked here, so a second DNS answer can't swap in a
 * private one between the check and the connection (#238 L1, DNS rebinding).
 */
export function guardedLookup(
  hostname: string,
  options: { all?: boolean },
  callback: (err: NodeJS.ErrnoException | null, address?: string | LookupAddress[], family?: number) => void,
): void {
  dnsLookupCb(hostname, { all: true }, (err, list) => {
    if (err) return callback(err);
    if (!list.length || !list.every((a) => isPublicIp(a.address))) {
      return callback(Object.assign(new Error('That address is not public.'), { code: 'EBLOCKED' }));
    }
    if (options?.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

/**
 * A minimal GET-only fetch over node:https whose DNS step is `lookup`
 * (guardedLookup by default), with no connection reuse. `ca` is for tests only.
 */
export function makePinnedFetch(lookup: typeof guardedLookup = guardedLookup, ca?: string): Fetch {
  return (input, init) => new Promise((resolve, reject) => {
    const req = https.request(String(input), {
      method: 'GET', agent: false, lookup: lookup as never, ...(ca ? { ca } : {}),
      headers: init?.headers as Record<string, string> | undefined, signal: init?.signal ?? undefined,
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status < 200 || status > 599) { res.resume(); return reject(new Error('Unexpected status')); }
      const headers = new Headers();
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      const noBody = status === 204 || status === 205 || (status >= 300 && status < 400);
      if (noBody) res.resume();
      resolve(new Response(noBody ? null : (Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>), { status, headers }));
    });
    req.on('error', reject);
    req.end();
  });
}
const pinnedFetch = makePinnedFetch();
