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
import { isIP } from 'node:net';

export type LookupResult =
  | { status: 'found'; images: string[]; title: string | null }
  | { status: 'none' }
  | { status: 'limit' }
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
/** An IP address on the public internet (not private, loopback, link-local, metadata). */
export function isPublicIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224);
  }
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return isPublicIp(v.slice(7));
    return !(v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || v.startsWith('ff'));
  }
  return false;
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
  if (res.status === 429) return { status: 'limit' };
  if (res.status === 404 || res.status === 400) return { status: 'none' };
  if (!res.ok) return { status: 'error' };
  let body: unknown;
  try { body = await res.json(); } catch { return { status: 'error' }; }
  const { images, title } = pickImages(body);
  return images.length ? { status: 'found', images, title } : { status: 'none' };
}

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
export class PhotoFetchError extends Error {}

/**
 * Downloads an approved suggestion: https on a public host only (checked again
 * after each redirect, up to 3), JPEG/PNG/WebP, at most 3 MB, 10 seconds.
 */
export async function fetchPhoto(raw: string, f: Fetch = fetch, resolve: (h: string) => Promise<string[]> = defaultResolve):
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
    const ext = TYPES[type];
    if (!ext) throw new PhotoFetchError('That link isn’t a JPEG, PNG or WebP photo.');
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_PHOTO_BYTES) throw new PhotoFetchError('That photo is over 3 MB.');
    const bytes = await readCapped(res, MAX_PHOTO_BYTES);
    if (!bytes) throw new PhotoFetchError('That photo is over 3 MB.');
    return { bytes, type, ext };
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
