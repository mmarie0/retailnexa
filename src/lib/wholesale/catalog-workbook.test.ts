import { describe, expect, it } from 'vitest';
import { centsToInput, parseDollarsToCents } from '@/lib/money';
import { readXlsxLite } from '@/lib/import/xlsx-lite';
import {
  CatalogFileError, ITEM_HEADERS, customerExportRows, isCatalogWorkbook, itemExportRows,
  parseCatalogWorkbook, previewCatalog, writeCatalogWorkbook, type CatalogCustomer, type CatalogItem,
} from './catalog-workbook';

const item = (over: Partial<CatalogItem> = {}): CatalogItem => ({
  id: '11111111-1111-4111-8111-111111111111', sku: 'BW-PB3X', upc: '077120300031', name: 'Braid 3X',
  brand: 'Outre', category: 'Hair', subcategory: null, vendor: 'Outre Inc', bin: 'A-12', unit: 'each',
  cost_cents: 1250, price_cents: 2350, case_pack: 12, qty: 50, is_active: true, reorder_at: 6, reorder_qty: 24,
  ...over,
});

const customer = (over: Partial<CatalogCustomer> = {}): CatalogCustomer => ({
  id: '22222222-2222-4222-8222-222222222222', name: 'Corner Mart', contact: 'Ann', email: 'ann@example.test',
  phone: null, address: null, ship_address: null, terms: 30, tier_id: '33333333-3333-4333-8333-333333333333',
  credit_limit_cents: 500000, tax_exempt: true, resale_cert: 'R-1', cert_expiry: '2027-01-01',
  auto_email: false, on_hold: false, notes: null, is_active: true, ...over,
});

describe('itemExportRows', () => {
  it('exports stable ids, dollars, and every catalog column', () => {
    const x = itemExportRows([item()], true);
    expect(x.headers).toEqual([...ITEM_HEADERS]);
    expect(x.rows[0]).toEqual([
      item().id, 'BW-PB3X', '077120300031', 'Braid 3X', 'Outre', 'Hair', '', 'Outre Inc', 'A-12', 'each',
      12.5, 23.5, 12, 50, 'yes', 6, 24,
    ]);
  });

  it('round-trips dollars to cents without drift', () => {
    for (const cents of [0, 1, 99, 100, 1250, 999999]) {
      expect(parseDollarsToCents(centsToInput(cents))).toBe(cents);
      const row = itemExportRows([item({ cost_cents: cents, price_cents: cents })], true).rows[0];
      expect(parseDollarsToCents(String(row[10]))).toBe(cents);
      expect(parseDollarsToCents(String(row[11]))).toBe(cents);
    }
  });

  it('neutralizes formula-looking names on export', () => {
    const x = itemExportRows([item({ name: '=1+1', vendor: '@SUM(A1)' })], true);
    expect(x.rows[0][3]).toBe("'=1+1");
    expect(x.rows[0][7]).toBe("'@SUM(A1)");
  });

  it('leaves cost out when the caller cannot see it', () => {
    expect(itemExportRows([item()], false).headers).not.toContain('cost');
  });
});

describe('parseCatalogWorkbook and previewCatalog', () => {
  const headers = [...ITEM_HEADERS];
  const current = [item(), item({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', sku: 'AFRO', upc: null, name: 'Afro pick', cost_cents: 50, price_cents: 100, qty: 8 })];

  it('matches by id, creates a blank-id row, and counts unchanged rows', () => {
    const parsed = parseCatalogWorkbook([{
      name: 'Items',
      rows: [
        headers,
        [item().id, 'BW-PB3X', '077120300031', 'Braid 3X', 'Outre', 'Hair', '', 'Outre Inc', 'A-12', 'each', '12.50', '23.50', '12', '50', 'yes', '6', '24'],
        ['', 'NEW-1', '', 'New comb', '', '', '', '', '', '', '1.00', '2.00', '', '3', 'yes', '', ''],
        [current[1].id, 'AFRO', '', 'Afro pick deluxe', '', '', '', '', '', '', '0.50', '1.00', '', '8', 'yes', '', ''],
      ],
    }]);
    expect(parsed.problems).toEqual([]);
    const preview = previewCatalog(parsed, current, []);
    expect(preview.items).toMatchObject({ update: 1, create: 1, unchanged: 1, missing: 0 });
    expect(preview.problems).toEqual([]);
  });

  it('matches a blank id by SKU and reports validation errors with row numbers', () => {
    const parsed = parseCatalogWorkbook([{
      name: 'Items',
      rows: [
        headers,
        ['', 'BW-PB3X', '077120300031', 'Braid 3X', '', '', '', '', '', '', '12.50', 'not-money', '', '', '', '', ''],
        ['not-a-uuid', '', '', 'Bad id', '', '', '', '', '', '', '', '1', '', '', '', '', ''],
        ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
      ],
    }]);
    expect(parsed.problems.map((p) => [p.line, p.message])).toEqual([
      [2, 'Price “{v0}” isn’t an amount'],
      [3, 'Id “{v0}” isn’t a valid product id'],
    ]);
  });

  it('rejects an id that is not in this business and never treats it as an update', () => {
    const foreign = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const parsed = parseCatalogWorkbook([{
      name: 'Items',
      rows: [headers, [foreign, 'X', '', 'Stolen', '', '', '', '', '', '', '1', '2', '', '', 'yes', '', '']],
    }]);
    const preview = previewCatalog(parsed, current, []);
    expect(preview.items.update).toBe(0);
    expect(preview.items.create).toBe(0);
    expect(preview.problems[0]).toMatchObject({ line: 2, message: 'That id is not a product in this business' });
  });

  it('does not treat omitted rows as deletes', () => {
    const parsed = parseCatalogWorkbook([{
      name: 'Items',
      rows: [headers, [item().id, 'BW-PB3X', '077120300031', 'Braid 3X', 'Outre', 'Hair', '', 'Outre Inc', 'A-12', 'each', '12.50', '24.00', '12', '50', 'yes', '6', '24']],
    }]);
    const preview = previewCatalog(parsed, current, []);
    expect(preview.items.missing).toBe(1);
    expect(preview.items.update).toBe(1);
  });

  it('strips the export apostrophe so a formula-looking name round-trips', () => {
    const exported = itemExportRows([item({ name: '=1+1' })], true);
    const parsed = parseCatalogWorkbook([{ name: 'Items', rows: [exported.headers, exported.rows[0].map((c) => (c == null ? '' : String(c)))] }]);
    expect(parsed.items[0].name).toBe('=1+1');
  });

  it('refuses a workbook with no Items sheet', () => {
    expect(() => parseCatalogWorkbook([{ name: 'Notes', rows: [['hello']] }])).toThrow(CatalogFileError);
  });
});

describe('customers sheet', () => {
  it('exports credit limits as dollars and previews an update by id', () => {
    const tiers = [{ id: '33333333-3333-4333-8333-333333333333', name: 'Gold', pct: 10, sort: 1 }];
    const x = customerExportRows([customer()], tiers);
    expect(x.rows[0][9]).toBe(5000);
    const parsed = parseCatalogWorkbook([
      { name: 'Items', rows: [[...ITEM_HEADERS]] },
      { name: 'Customers', rows: [x.headers, x.rows[0].map((c, i) => (i === 1 ? 'Corner Market' : c == null ? '' : String(c)))] },
    ], tiers);
    const preview = previewCatalog(parsed, [], [customer()]);
    expect(preview.customers).toMatchObject({ update: 1, create: 0, unchanged: 0 });
  });
});

describe('writeCatalogWorkbook', () => {
  it('writes Instructions, Items and Customers, and reads the same headings back', async () => {
    const buf = await writeCatalogWorkbook({
      orgName: 'Demo Wholesale', seeCost: true, items: [item({ name: '=Hack' })],
      customers: [customer()], tiers: [{ id: '33333333-3333-4333-8333-333333333333', name: 'Gold', pct: 10, sort: 1 }],
    });
    const sheets = await readXlsxLite(buf);
    expect(sheets.map((s) => s.name)).toEqual(['Instructions', 'Items', 'Customers', 'Price tiers']);
    expect(isCatalogWorkbook(sheets)).toBe(true);
    const items = sheets.find((s) => s.name === 'Items')!;
    expect(items.rows[0]).toEqual([...ITEM_HEADERS]);
    expect(items.rows[1][0]).toBe(item().id);
    expect(items.rows[1][3]).toBe("'=Hack");
    expect(items.rows[1][10]).toBe('12.5');
    const parsed = parseCatalogWorkbook(sheets, [{ id: '33333333-3333-4333-8333-333333333333', name: 'Gold', pct: 10, sort: 1 }]);
    expect(parsed.items[0]).toMatchObject({ id: item().id, name: '=Hack', cost_cents: 1250, price_cents: 2350 });
  });
});
