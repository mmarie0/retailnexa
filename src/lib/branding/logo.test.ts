import { describe, expect, it } from 'vitest';
import { LOGO_MAX_BYTES, checkLogo, logoPath, logoSizeProblem, logoSrc, sniffLogoType } from './logo';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
const JPG = [0xff, 0xd8, 0xff, 0xe0, 0, 16];
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50];
const u8 = (a: number[]) => new Uint8Array(a);
const text = (s: string) => new TextEncoder().encode(s);

describe('#230 logo file check', () => {
  it('knows PNG, JPEG and WebP by their first bytes', () => {
    expect(sniffLogoType(u8(PNG))).toBe('image/png');
    expect(sniffLogoType(u8(JPG))).toBe('image/jpeg');
    expect(sniffLogoType(u8(WEBP))).toBe('image/webp');
  });

  it('refuses SVG, HTML, GIF, a RIFF that is not WebP and truncated headers', () => {
    expect(sniffLogoType(text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(sniffLogoType(text('<!doctype html><script>x</script>'))).toBeNull();
    expect(sniffLogoType(text('GIF89a......'))).toBeNull();
    expect(sniffLogoType(u8([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]))).toBeNull(); // WAV
    expect(sniffLogoType(u8(PNG.slice(0, 7)))).toBeNull();
    expect(sniffLogoType(u8([0xff, 0xd8]))).toBeNull();
  });

  it('checks empty, oversized and wrong-type files with a plain message', () => {
    expect(checkLogo(u8([]))).toEqual({ ok: false, message: 'Choose a logo file.' });
    const big = new Uint8Array(LOGO_MAX_BYTES + 1); big.set(PNG);
    expect(checkLogo(big)).toEqual({ ok: false, message: 'The logo can be up to 1 MB.' });
    const max = new Uint8Array(LOGO_MAX_BYTES); max.set(PNG);
    expect(checkLogo(max)).toEqual({ ok: true, type: 'image/png' });
    expect(checkLogo(text('<svg/>'))).toEqual({ ok: false, message: 'Use a PNG, JPG or WebP image.' });
  });

  it('stores at a fixed path and versions the header URL by the change time', () => {
    const org = '7d3c1f6e-1111-4222-8333-944455556666';
    expect(logoPath(org)).toBe(`${org}/logo`);
    expect(logoSrc(org, null)).toBeNull();
    expect(logoSrc(org, 'not a date')).toBeNull();
    expect(logoSrc(org, '2026-11-30T23:30:00Z')).toBe(`/app/logo?o=${org}&v=${Date.parse('2026-11-30T23:30:00Z')}`);
  });
});

describe('logo size before upload (#251 Low)', () => {
  it('the browser check refuses only files over 1 MB, with the same message as the server', () => {
    expect(logoSizeProblem(LOGO_MAX_BYTES)).toBeNull();
    expect(logoSizeProblem(1)).toBeNull();
    expect(logoSizeProblem(LOGO_MAX_BYTES + 1)).toBe('The logo can be up to 1 MB.');
    expect(checkLogo(new Uint8Array(LOGO_MAX_BYTES + 1))).toEqual({ ok: false, message: logoSizeProblem(LOGO_MAX_BYTES + 1) });
  });

  it('Server Actions accept a full 1 MB logo plus the form overhead', async () => {
    const { default: config } = await import('../../../next.config');
    const limit = config.experimental?.serverActions?.bodySizeLimit;
    const m = /^(\d+(?:\.\d+)?)\s*mb$/i.exec(String(limit));
    expect(m).not.toBeNull();
    const bytes = Number(m![1]) * 1024 * 1024;
    expect(bytes).toBeGreaterThanOrEqual(LOGO_MAX_BYTES + 64 * 1024);
    expect(bytes).toBeLessThanOrEqual(4 * 1024 * 1024); // stays under Vercel's 4.5 MB request cap
  });
});
