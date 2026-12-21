import { describe, expect, it } from 'vitest';
import { EXPORT_COLUMNS, ImportFileError, exportRows, fieldFor, isBarcode, parseItemSheet, toRpcRow, upcKey } from './item-import';

describe('fieldFor: heading names people use', () => {
  it.each([
    ['UPC', 'upc'], ['UPC Code', 'upc'], ['Barcode', 'upc'], ['Name', 'name'], ['Item Name', 'name'], ['Description', 'name'],
    ['Cost', 'cost'], ['Unit Cost', 'cost'], ['Price', 'price'], ['Wholesale Price', 'price'], ['Item #', 'sku'], ['Item Number', 'sku'],
    ['Item No.', 'sku'], ['SKU', 'sku'], ['Vendor', 'vendor'], ['Supplier', 'vendor'], ['Brand Name', 'brand'], ['Brand', 'brand'],
  ])('%s → %s', (h, f) => expect(fieldFor(h)).toBe(f));
  it('ignores headings it doesn’t know', () => expect(fieldFor('Notes')).toBeNull());
});

describe('upcKey and isBarcode', () => {
  it('matches a barcode however it was typed or scanned', () => {
    expect(upcKey('0 77120 30003 1')).toBe('77120300031');
    expect(upcKey('077120300031')).toBe(upcKey('0077120300031')); // UPC-A and its EAN-13 form
    expect(upcKey('')).toBeNull();
    expect(upcKey('000')).toBeNull();
  });
  it('tells a scan from a word search', () => {
    expect(isBarcode('077120300031')).toBe(true);
    expect(isBarcode('0 77120 30003 1')).toBe(true);
    expect(isBarcode('braid')).toBe(false);
    expect(isBarcode('12')).toBe(false);
  });
});

describe('parseItemSheet', () => {
  const head = ['UPC', 'Name', 'Cost', 'Price', 'Item #', 'Vendor', 'Brand Name'];

  it('reads the requested columns; blank cells are left out so updates keep what’s there', () => {
    const p = parseItemSheet([head, ['077120300031', 'Braid 3X', '$1.20', '2.35', 'BW-PB3X', 'Outre Inc', 'Outre'], ['066019100104', '', '', '22', '', '', '']]);
    expect(p.problems).toEqual([]);
    expect(p.columns).toEqual(['upc', 'name', 'cost', 'price', 'sku', 'vendor', 'brand']);
    expect(p.rows[0]).toEqual({ line: 2, upc: '077120300031', name: 'Braid 3X', cost_cents: 120, price_cents: 235, sku: 'BW-PB3X', vendor: 'Outre Inc', brand: 'Outre' });
    expect(toRpcRow(p.rows[1])).toEqual({ line: 3, upc: '066019100104', price_cents: 2200 });
  });

  it('finds the heading row below a title and skips blank rows', () => {
    const p = parseItemSheet([['My products'], [], ['Name', 'Price'], ['', ''], ['Comb', '1']]);
    expect(p.rows).toEqual([{ line: 5, name: 'Comb', price_cents: 100 }]);
  });

  it('reports bad rows by line and keeps the rest', () => {
    const p = parseItemSheet([head,
      ['7.71203E+11', 'A', '', '', '', '', ''],
      ['12AB', 'B', '', '', '', '', ''],
      ['123', 'C', '', '', '', '', ''],
      ['077120300031', 'D', 'abc', '', '', '', ''],
      ['', '', '', '5', '', 'V', ''],
      ['077120300031', 'E', '', '', '', '', ''],
      ['0077120300031', 'F', '', '', '', '', ''],
    ]);
    expect(p.problems.map((x) => [x.line, x.message])).toEqual([
      [2, 'Excel turned the UPC into a number like 7.7E+11. Format the UPC column as Text and type it again'],
      [3, 'UPC “{v0}” should be digits only'],
      [4, 'UPC “{v0}” should be 6 to 14 digits'],
      [5, 'Cost “{v0}” isn’t an amount'],
      [6, 'Needs a UPC, item number or name'],
      [8, 'Same UPC as row {v0}'],
    ]);
    expect(p.problems[5].vars).toEqual({ v0: 7 });
    expect(p.rows.map((r) => r.name)).toEqual(['E']);
  });

  it('accepts a UPC Excel saved as a number', () => {
    expect(parseItemSheet([['UPC', 'Name'], ['771203000310.0', 'X']]).rows[0].upc).toBe('771203000310');
  });

  it('lists columns it will ignore; first column wins when a heading repeats', () => {
    const p = parseItemSheet([['Name', 'Notes', 'Price', 'Sell Price'], ['A', 'n', '1', '9']]);
    expect(p.ignored).toEqual(['Notes', 'Sell Price']);
    expect(p.rows[0].price_cents).toBe(100);
  });

  it('refuses a file with no recognizable headings or too many rows', () => {
    expect(() => parseItemSheet([['a', 'b'], ['1', '2']])).toThrow(ImportFileError);
    const big = [['Name', 'Price'], ...Array.from({ length: 5001 }, (_, i) => [`P${i}`, '1'])];
    expect(() => parseItemSheet(big)).toThrow(/Import up to/);
  });
});

describe('exportRows', () => {
  const items = [
    { upc: '077120300031', name: 'Braid', cost_cents: 120, price_cents: 235, sku: 'B1', vendor: 'V', brand: 'Outre', category: 'Hair', subcategory: null },
    { upc: null, name: 'Afro pick', cost_cents: 50, price_cents: 100, sku: null, vendor: null, brand: null, category: null, subcategory: null },
  ];
  it('exports every column, A–Z, in dollars, and reads back the same headings', () => {
    const x = exportRows(items, true);
    expect(x.headers).toEqual(EXPORT_COLUMNS.map((c) => c.header));
    expect(x.rows[0]).toEqual([null, 'Afro pick', 0.5, 1, null, null, null, null, null]);
    expect(x.rows[1].slice(0, 4)).toEqual(['077120300031', 'Braid', 1.2, 2.35]);
    const back = parseItemSheet([x.headers, ...x.rows.map((r) => r.map((c) => (c == null ? '' : String(c))))]);
    expect(back.rows[1]).toMatchObject({ upc: '077120300031', name: 'Braid', cost_cents: 120, price_cents: 235, sku: 'B1', brand: 'Outre', category: 'Hair' });
  });
  it('leaves cost out for people who can’t see it', () => {
    expect(exportRows(items, false).headers).not.toContain('Cost');
  });
  it('neutralizes formula-looking product names', () => {
    const x = exportRows([{ ...items[0], name: '=1+1' }], true);
    expect(x.rows[0][1]).toBe("'=1+1");
  });
});
