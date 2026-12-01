import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { ITEM_IMPORT_MAX_UNZIPPED, ItemXlsxTooLarge, ItemXlsxTooManyRows, readItemXlsx } from './item-xlsx';

const MB = 1024 * 1024;

const WORKBOOK = '<workbook xmlns:r="r"><sheets><sheet name="Products" sheetId="1" r:id="rId1"/></sheets></workbook>';
const RELS = '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';
const sheetXml = (rows: string[][]) => `<worksheet><sheetData>${rows.map((r, i) =>
  `<row r="${i + 1}">${r.map((v, j) => `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;

async function xlsx(sheet: string, extra: Record<string, string> = {}): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', WORKBOOK);
  zip.file('xl/_rels/workbook.xml.rels', RELS);
  zip.file('xl/worksheets/sheet1.xml', sheet);
  for (const [k, v] of Object.entries(extra)) zip.file(k, v);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });
}

/** Rewrites the declared uncompressed size of `name` (local header and central directory), like a forged zip. */
function forgeSize(buf: Uint8Array, name: string, size: number): Uint8Array {
  const out = buf.slice();
  const view = new DataView(out.buffer);
  const nameAt = (at: number, len: number) => new TextDecoder().decode(out.subarray(at, at + len));
  for (let i = 0; i + 46 <= out.length; i++) {
    const sig = view.getUint32(i, true);
    if (sig === 0x04034b50 && nameAt(i + 30, view.getUint16(i + 26, true)) === name) view.setUint32(i + 22, size, true);
    else if (sig === 0x02014b50 && nameAt(i + 46, view.getUint16(i + 28, true)) === name) view.setUint32(i + 24, size, true);
  }
  return out;
}

const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

describe('readItemXlsx: wholesale product import zip-bomb guard', () => {
  it('reads an ordinary product sheet', async () => {
    const buf = await xlsx(sheetXml([['Name', 'UPC', 'Price'], ['Tea', '012345678905', '4.99']]));
    expect(await readItemXlsx(ab(buf))).toEqual([['Name', 'UPC', 'Price'], ['Tea', '012345678905', '4.99']]);
  });

  it('refuses a crafted bomb that fits the 900 KB upload limit but inflates past 20 MB', async () => {
    // A padding part of zeros compresses about 1000:1, so 25 MB of it is ~25 KB on disk.
    const buf = await xlsx(sheetXml([['Name'], ['Tea']]), { 'xl/media/pad.bin': '\0'.repeat(25 * MB) });
    expect(buf.length).toBeLessThan(900 * 1024);
    await expect(readItemXlsx(ab(buf))).rejects.toBeInstanceOf(ItemXlsxTooLarge);
  });

  it('refuses the bomb even when its directory claims every part is tiny', async () => {
    const sheet = 'xl/worksheets/sheet1.xml';
    const forged = forgeSize(await xlsx('<worksheet>' + ' '.repeat(ITEM_IMPORT_MAX_UNZIPPED + MB) + '</worksheet>'), sheet, 100);
    expect((await JSZip.loadAsync(forged)).file(sheet)).toMatchObject({ _data: { uncompressedSize: 100 } }); // the directory lies
    expect(forged.length).toBeLessThan(900 * 1024);
    await expect(readItemXlsx(ab(forged))).rejects.toBeInstanceOf(ItemXlsxTooLarge);
  });

  it('fails closed on a forged zip under the limit and on garbage', async () => {
    const forged = forgeSize(await xlsx(sheetXml([['Name'], ['x'.repeat(50_000)]])), 'xl/worksheets/sheet1.xml', 10);
    await expect(readItemXlsx(ab(forged))).rejects.not.toBeInstanceOf(ItemXlsxTooLarge);
    await expect(readItemXlsx(ab(forged))).rejects.toThrow();
    await expect(readItemXlsx(ab(new TextEncoder().encode('PK\u0003\u0004 not a zip')))).rejects.toThrow();
  });

  it('says a sheet is over the row limit instead of calling it unreadable (#256 Low 1)', async () => {
    const rows = [['Name'], ...Array.from({ length: 6002 }, (_, i) => [`P${i}`])];
    const err = await readItemXlsx(ab(await xlsx(sheetXml(rows)))).catch((e) => e);
    expect(err).toBeInstanceOf(ItemXlsxTooManyRows);
    expect(err.maxRows).toBe(6000);
    // A sheet at the limit still reads.
    expect(await readItemXlsx(ab(await xlsx(sheetXml(rows.slice(0, 6000)))))).toHaveLength(6000);
  });

  it('is what importItems uses: the action never calls readXlsxLite directly', () => {
    const src = readFileSync(join(__dirname, '../../app/app/wholesale/actions.ts'), 'utf8');
    expect(src).toContain('readItemXlsx(');
    expect(src).not.toMatch(/readXlsxLite\s*\(/);
  });
});
