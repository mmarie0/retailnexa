import { describe, expect, it, vi } from 'vitest';
import { PhotoFetchError, fetchPhoto, guardedLookup, isPublicHostname, isPublicIp, lookupUpc, pickImages, sniffImage } from './upc-lookup';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('pickImages', () => {
  it('keeps https links on public hosts, upgrades http, drops duplicates and junk, caps at 6', () => {
    const body = { items: [{ title: 'Outre X-Pression Braid', images: [
      'http://img.example.com/a.jpg', 'https://img.example.com/a.jpg', 'https://10.0.0.1/b.jpg', 'https://localhost/c.jpg',
      'javascript:alert(1)', 42, 'https://cdn.shop.com/1.jpg', 'https://cdn.shop.com/2.jpg', 'https://cdn.shop.com/3.jpg',
      'https://cdn.shop.com/4.jpg', 'https://cdn.shop.com/5.jpg', 'https://cdn.shop.com/6.jpg'] }] };
    const r = pickImages(body);
    expect(r.title).toBe('Outre X-Pression Braid');
    expect(r.images).toEqual(['https://img.example.com/a.jpg', 'https://cdn.shop.com/1.jpg', 'https://cdn.shop.com/2.jpg', 'https://cdn.shop.com/3.jpg', 'https://cdn.shop.com/4.jpg', 'https://cdn.shop.com/5.jpg']);
  });
  it('copes with odd bodies', () => {
    expect(pickImages(null).images).toEqual([]);
    expect(pickImages({ items: 'x' }).images).toEqual([]);
  });
});

describe('host and address checks', () => {
  it.each(['localhost', 'printer.local', 'db.internal', '127.0.0.1', '[::1]', 'intranet'])('%s is not public', (h) => expect(isPublicHostname(h)).toBe(false));
  it('allows ordinary hosts', () => expect(isPublicHostname('images.example.com')).toBe(true));
  it.each(['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1'])('%s is private', (ip) => expect(isPublicIp(ip)).toBe(false));
  it.each(['8.8.8.8', '151.101.1.1', '2606:4700::1111', '::ffff:8.8.8.8', '2a00:1450:4001:80b::2004'])('%s is public', (ip) => expect(isPublicIp(ip)).toBe(true));
  // #238 L1: NAT64, 6to4, IPv4-compatible, site-local, discard, documentation, Teredo, hex-mapped private, TEST-NETs.
  it.each(['64:ff9b::a00:1', '64:ff9b:1::a00:1', '2002:a00:1::', '::10.0.0.1', '::a00:1', 'fec0::1', '100::1', '2001:db8::1', '3fff::1', '2001::1',
    '::ffff:a00:1', '::ffff:127.0.0.1', '::', 'fe80::1%eth0', '198.51.100.7', '203.0.113.9', '192.88.99.1', '255.255.255.255', 'not-an-ip'])(
    '%s is not public', (ip) => expect(isPublicIp(ip)).toBe(false));
});

describe('lookupUpc', () => {
  it('uses the free plan without a key and returns photos', async () => {
    const f = vi.fn(async (_u: string) => json(200, { items: [{ title: 'T', images: ['https://cdn.shop.com/1.jpg'] }] }));
    expect(await lookupUpc('0 77120 30003 1', f as unknown as typeof fetch, undefined)).toEqual({ status: 'found', images: ['https://cdn.shop.com/1.jpg'], title: 'T' });
    expect(f.mock.calls[0][0]).toBe('https://api.upcitemdb.com/prod/trial/lookup?upc=077120300031');
  });
  it('sends the paid key in headers when set', async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => json(200, { items: [] }));
    expect(await lookupUpc('077120300031', f as unknown as typeof fetch, 'k')).toEqual({ status: 'none' });
    expect(f.mock.calls[0][0]).toContain('/prod/v1/lookup');
    expect((f.mock.calls[0][1]?.headers as Record<string, string>).user_key).toBe('k');
  });
  it('reports limits, misses and failures', async () => {
    expect(await lookupUpc('077120300031', (async () => json(429, {})) as unknown as typeof fetch, undefined)).toEqual({ status: 'limit' });
    const r429 = new Response('{}', { status: 429, headers: { 'x-ratelimit-reset': '1764600000' } });
    expect(await lookupUpc('077120300031', (async () => r429) as unknown as typeof fetch, undefined)).toEqual({ status: 'limit', retryAt: 1764600000000 });
    expect(await lookupUpc('077120300031', (async () => json(404, {})) as unknown as typeof fetch, undefined)).toEqual({ status: 'none' });
    expect(await lookupUpc('077120300031', (async () => json(500, {})) as unknown as typeof fetch, undefined)).toEqual({ status: 'error' });
    expect(await lookupUpc('077120300031', (async () => { throw new Error('x'); }) as unknown as typeof fetch, undefined)).toEqual({ status: 'error' });
    expect(await lookupUpc('12', (async () => json(200, {})) as unknown as typeof fetch, undefined)).toEqual({ status: 'none' });
  });
});

describe('fetchPhoto', () => {
  const pub = async () => ['151.101.1.1'];
  const JPEG = [0xff, 0xd8, 0xff, 0xe0], PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const img = (type: string, size = 10, extra: Record<string, string> = {}, head: number[] = JPEG) => {
    const b = new Uint8Array(size); b.set(head.slice(0, size));
    return new Response(b, { status: 200, headers: { 'content-type': type, ...extra } });
  };

  it('downloads a public JPEG/PNG/WebP', async () => {
    const r = await fetchPhoto('https://cdn.shop.com/1.jpg', (async () => img('image/jpeg')) as unknown as typeof fetch, pub);
    expect(r.ext).toBe('jpg');
    expect(r.bytes.length).toBe(10);
  });
  it('refuses private networks, other schemes and ports, before fetching', async () => {
    const f = vi.fn();
    for (const u of ['http://cdn.shop.com/1.jpg', 'https://cdn.shop.com:8443/1.jpg', 'https://user:pw@cdn.shop.com/1.jpg', 'https://169.254.169.254/x', 'file:///etc/passwd']) {
      await expect(fetchPhoto(u, f as unknown as typeof fetch, pub)).rejects.toBeInstanceOf(PhotoFetchError);
    }
    await expect(fetchPhoto('https://sneaky.example.com/1.jpg', f as unknown as typeof fetch, async () => ['10.0.0.5'])).rejects.toBeInstanceOf(PhotoFetchError);
    expect(f).not.toHaveBeenCalled();
  });
  it('checks each redirect again', async () => {
    const f = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://localhost/x.jpg' } }));
    await expect(fetchPhoto('https://cdn.shop.com/1.jpg', f as unknown as typeof fetch, pub)).rejects.toBeInstanceOf(PhotoFetchError);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('refuses other file types and photos over 3 MB', async () => {
    await expect(fetchPhoto('https://cdn.shop.com/1', (async () => img('text/html')) as unknown as typeof fetch, pub)).rejects.toThrow(/JPEG, PNG or WebP/);
    await expect(fetchPhoto('https://cdn.shop.com/1', (async () => img('image/png', 3 * 1024 * 1024 + 1)) as unknown as typeof fetch, pub)).rejects.toThrow(/3 MB/);
  });
  it('a body that breaks off or times out mid-download is a photo error, not a crash (#243)', async () => {
    const broken = () => {
      let sent = false;
      const body = new ReadableStream<Uint8Array>({
        pull(c) { if (!sent) { sent = true; c.enqueue(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])); } else c.error(new Error('aborted')); },
      });
      return new Response(body, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    };
    const err = await fetchPhoto('https://cdn.shop.com/1', (async () => broken()) as unknown as typeof fetch, pub).catch((e) => e);
    expect(err).toBeInstanceOf(PhotoFetchError);
    expect(err.message).toMatch(/didn’t load/);
    const timeout = () => new Response(new ReadableStream<Uint8Array>({
      pull(c) { c.error(new DOMException('The operation was aborted due to timeout', 'TimeoutError')); },
    }), { status: 200, headers: { 'content-type': 'image/png' } });
    await expect(fetchPhoto('https://cdn.shop.com/1', (async () => timeout()) as unknown as typeof fetch, pub)).rejects.toBeInstanceOf(PhotoFetchError);
  });
  it('trusts the first bytes, not the Content-Type (#238 L2)', async () => {
    await expect(fetchPhoto('https://cdn.shop.com/1', (async () => img('image/png', 10, {}, [0x3c, 0x73, 0x76, 0x67])) as unknown as typeof fetch, pub)).rejects.toThrow(/JPEG, PNG or WebP/);
    const r = await fetchPhoto('https://cdn.shop.com/1', (async () => img('image/jpeg', 10, {}, PNG)) as unknown as typeof fetch, pub);
    expect([r.type, r.ext]).toEqual(['image/png', 'png']);
  });
});

describe('sniffImage', () => {
  it('knows JPEG, PNG and WebP by their signatures', () => {
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xdb]))).toBe('image/jpeg');
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffImage(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffImage(new TextEncoder().encode('<svg xmlns='))).toBeNull();
    expect(sniffImage(new TextEncoder().encode('GIF89a'))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});

describe('guardedLookup', () => {
  const run = (host: string, all: boolean) => new Promise<{ err: NodeJS.ErrnoException | null; addr?: unknown }>((done) =>
    guardedLookup(host, { all }, (err, addr) => done({ err, addr })));
  it('refuses a name that resolves to a private address, so the socket never connects there', async () => {
    const r = await run('localhost', false);
    expect(r.err?.code).toBe('EBLOCKED');
    expect((await run('localhost', true)).err?.code).toBe('EBLOCKED');
  });
});
