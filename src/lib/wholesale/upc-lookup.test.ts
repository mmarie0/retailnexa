import { describe, expect, it, vi } from 'vitest';
import { PhotoFetchError, fetchPhoto, isPublicHostname, isPublicIp, lookupUpc, pickImages } from './upc-lookup';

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
  it.each(['8.8.8.8', '151.101.1.1', '2606:4700::1111'])('%s is public', (ip) => expect(isPublicIp(ip)).toBe(true));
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
    expect(await lookupUpc('077120300031', (async () => json(404, {})) as unknown as typeof fetch, undefined)).toEqual({ status: 'none' });
    expect(await lookupUpc('077120300031', (async () => json(500, {})) as unknown as typeof fetch, undefined)).toEqual({ status: 'error' });
    expect(await lookupUpc('077120300031', (async () => { throw new Error('x'); }) as unknown as typeof fetch, undefined)).toEqual({ status: 'error' });
    expect(await lookupUpc('12', (async () => json(200, {})) as unknown as typeof fetch, undefined)).toEqual({ status: 'none' });
  });
});

describe('fetchPhoto', () => {
  const pub = async () => ['151.101.1.1'];
  const img = (type: string, size = 10, extra: Record<string, string> = {}) =>
    new Response(new Uint8Array(size), { status: 200, headers: { 'content-type': type, ...extra } });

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
});
