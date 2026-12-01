import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { checkInflatedSize } from './zip-guard';

const MB = 1024 * 1024;

async function zipOf(files: Record<string, string>): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const [name, text] of Object.entries(files)) zip.file(name, text);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Rewrites every declared uncompressed size (local headers and central directory) to `size`, like a forged zip. */
function forgeSizes(buf: Uint8Array, size: number): Uint8Array {
  const out = buf.slice();
  const view = new DataView(out.buffer);
  for (let i = 0; i + 4 <= out.length; i++) {
    const sig = view.getUint32(i, true);
    if (sig === 0x04034b50) view.setUint32(i + 22, size, true); // local file header
    else if (sig === 0x02014b50) view.setUint32(i + 24, size, true); // central directory
  }
  return out;
}

async function declaredTotal(buf: Uint8Array): Promise<number> {
  const zip = await JSZip.loadAsync(buf);
  let n = 0;
  zip.forEach((_p, e) => { n += (e as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0; });
  return n;
}

describe('checkInflatedSize (#129)', () => {
  it('passes a small workbook and counts its real size', async () => {
    const buf = await zipOf({ 'xl/workbook.xml': '<workbook/>', 'xl/worksheets/sheet1.xml': 'x'.repeat(1000) });
    const r = await checkInflatedSize(buf, MB);
    expect(r).toEqual({ ok: true, bytes: 1011 });
  });

  it('refuses a zip that really inflates past the limit', async () => {
    const buf = await zipOf({ 'a.xml': '0'.repeat(3 * MB) });
    expect(buf.length).toBeLessThan(64 * 1024); // tiny on disk
    expect(await checkInflatedSize(buf, MB)).toEqual({ ok: false, reason: 'too-large' });
  });

  it('counts across entries, not just one', async () => {
    const buf = await zipOf({ 'a.xml': '0'.repeat(0.6 * MB), 'b.xml': '1'.repeat(0.6 * MB) });
    expect(await checkInflatedSize(buf, MB)).toEqual({ ok: false, reason: 'too-large' });
  });

  it('ignores forged small sizes in the zip directory and still refuses', async () => {
    const forged = forgeSizes(await zipOf({ 'xl/worksheets/sheet1.xml': '0'.repeat(5 * MB) }), 1000);
    expect(await declaredTotal(forged)).toBe(1000); // the old guard would have passed this
    expect(await checkInflatedSize(forged, MB)).toEqual({ ok: false, reason: 'too-large' });
  });

  it('calls a forged zip under the limit unreadable instead of passing it', async () => {
    const forged = forgeSizes(await zipOf({ 'a.xml': '0'.repeat(200 * 1024) }), 10);
    expect(await checkInflatedSize(forged, MB)).toEqual({ ok: false, reason: 'unreadable' });
  });

  it('calls a file that is not a zip unreadable', async () => {
    expect(await checkInflatedSize(new TextEncoder().encode('PK not really a zip'), MB)).toEqual({ ok: false, reason: 'unreadable' });
  });
});
