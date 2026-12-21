import { describe, expect, it } from 'vitest';
import { acceptedBarcode, firstAcceptedBarcode, fittedSize, itemPhotoPath, matchCatalogUpc, upcConflicts } from './item-photo';

const org = '11111111-1111-4111-8111-111111111111';
const item = '22222222-2222-4222-8222-222222222222';
const file = '33333333-3333-4333-8333-333333333333';

describe('itemPhotoPath', () => {
  it('accepts this item’s own jpeg, png or webp path', () => {
    expect(itemPhotoPath(org, item, `${org}/${item}/${file}.jpg`)).toBe(true);
    expect(itemPhotoPath(org, item, `${org}/${item}/${file}.png`)).toBe(true);
    expect(itemPhotoPath(org, item, `${org}/${item}/${file}.webp`)).toBe(true);
  });

  it('rejects another business, another item, traversal and a non-image name', () => {
    const other = '44444444-4444-4444-8444-444444444444';
    expect(itemPhotoPath(org, item, `${other}/${item}/${file}.jpg`)).toBe(false);
    expect(itemPhotoPath(org, item, `${org}/${other}/${file}.jpg`)).toBe(false);
    expect(itemPhotoPath(org, item, `${org}/${item}/../${file}.jpg`)).toBe(false);
    expect(itemPhotoPath(org, item, `${org}/${item}/${file}.exe`)).toBe(false);
    expect(itemPhotoPath(org, item, `${org}/${item}/photo.jpg`)).toBe(false);
  });
});

describe('fittedSize', () => {
  it('leaves a photo that already fits and scales a large one to the long edge', () => {
    expect(fittedSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fittedSize(4000, 2000, 2000)).toEqual({ width: 2000, height: 1000 });
    expect(fittedSize(1000, 4000, 2000)).toEqual({ width: 500, height: 2000 });
  });
});

describe('acceptedBarcode', () => {
  it('keeps 6 to 14 digits and drops spaces and dashes', () => {
    expect(acceptedBarcode('0 77120 30003 1')).toBe('077120300031');
    expect(acceptedBarcode('077120-300031')).toBe('077120300031');
    expect(acceptedBarcode('123456')).toBe('123456');
  });

  it('rejects short codes, long codes, letters and links', () => {
    expect(acceptedBarcode('12345')).toBeNull();
    expect(acceptedBarcode('123456789012345')).toBeNull();
    expect(acceptedBarcode('https://example.test/077120300031')).toBeNull();
    expect(acceptedBarcode('ABC123456')).toBeNull();
    expect(acceptedBarcode('')).toBeNull();
    expect(acceptedBarcode(null)).toBeNull();
  });
});

describe('firstAcceptedBarcode', () => {
  it('skips links and short codes and keeps the first real barcode', () => {
    expect(firstAcceptedBarcode(['https://example.test', '123', '0 77120 30003 1', '111111'])).toBe('077120300031');
    expect(firstAcceptedBarcode(['nope', null, ''])).toBeNull();
  });
});

describe('upcConflicts', () => {
  const items = [
    { id: 'a', name: 'Braid', upc: '077120300031' },
    { id: 'b', name: 'Oil', upc: '77120300031' },
    { id: 'c', name: 'Comb', upc: null },
  ];

  it('finds another product with the same UPC, including the EAN form', () => {
    expect(upcConflicts(items, '0 77120 30003 1', 'c').map((i) => i.name)).toEqual(['Braid', 'Oil']);
  });

  it('ignores the item being edited and blank codes', () => {
    expect(upcConflicts(items, '077120300031', 'a').map((i) => i.id)).toEqual(['b']);
    expect(upcConflicts(items, '', null)).toEqual([]);
    expect(upcConflicts(items, '000', null)).toEqual([]);
  });
});

describe('matchCatalogUpc', () => {
  const items = [
    { id: 'a', name: 'Braid', upc: '077120300031', image: 'https://img.test/a' },
    { id: 'b', name: 'Oil', upc: '111111', image: null },
  ];

  it('matches UPC-A and its EAN-13 form to the same product', () => {
    expect(matchCatalogUpc(items, '77120300031')).toEqual({ ok: true, item: items[0], code: '77120300031' });
    expect(matchCatalogUpc(items, '0077120300031')).toEqual({ ok: true, item: items[0], code: '0077120300031' });
  });

  it('reports a miss, a duplicate and a value that is not a barcode', () => {
    expect(matchCatalogUpc(items, '999999')).toEqual({ ok: false, reason: 'none', code: '999999' });
    expect(matchCatalogUpc([...items, { id: 'c', name: 'Twin', upc: '111111', image: null }], '111111')).toEqual({ ok: false, reason: 'many', code: '111111' });
    expect(matchCatalogUpc(items, 'shampoo')).toEqual({ ok: false, reason: 'not-barcode', code: 'shampoo' });
  });
});
