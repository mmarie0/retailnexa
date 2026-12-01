import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, expectDenied, closeDb, type TestUser } from './helpers';

// Wholesale product import (add / update / both), UPC matching, and photo suggestion review.
let owner: TestUser, mgr: TestUser, rep: TestUser, outsider: TestUser;
let org: string, other: string, retail: string, braid: string;
const j = (v: unknown) => JSON.stringify(v);
type Result = { added: number; updated: number; skipped: number; problems: { line: number; kind: string; message: string }[] };
const imp = async (u: TestUser, mode: string, rows: unknown[], o = org) =>
  (await as<{ r: Result }>(u, `select public.import_items($1, $2, $3::jsonb) as r`, [o, mode, j(rows)]))[0].r;
const item = async (where: string, args: unknown[]) =>
  (await sys<{ id: string; name: string; upc: string | null; sku: string | null; cost_cents: string; price_cents: string; vendor: string | null; brand: string | null; qty: string; image_review: string | null }>(
    `select id, name, upc, sku, cost_cents, price_cents, vendor, brand, qty, image_review from public.items where organization_id = $1 and ${where}`, [org, ...args]))[0];

beforeAll(async () => {
  owner = await createUser('imp-owner'); mgr = await createUser('imp-admin'); rep = await createUser('imp-rep'); outsider = await createUser('imp-out');
  org = await createOrg(owner, 'Import Wholesale', 'wholesale');
  other = await createOrg(outsider, 'Other Wholesale', 'wholesale');
  retail = await createOrg(owner, 'Import Retail', 'retail');
  await addMember(owner, org, mgr, 'admin');
  await addMember(owner, org, rep, 'sales_rep');
  braid = (await as<{ r: string }>(owner, `select public.save_item($1, null, $2::jsonb) as r`,
    [org, j({ name: 'Braid 3X', upc: '0 77120 30003 1', sku: 'BW-PB3X', cost_cents: 100, price_cents: 200, qty: 50 })]))[0].r;
});
afterAll(closeDb);

describe('import_items', () => {
  it('only catalog managers of a Wholesale business can import; never into another business', async () => {
    await expectDenied(imp(rep, 'both', [{ line: 2, name: 'X' }]));
    await expectDenied(imp(outsider, 'both', [{ line: 2, name: 'X' }]));
    await expectDenied(imp(owner, 'both', [{ line: 2, name: 'X' }], other));
    await expectDenied(imp(owner, 'both', [{ line: 2, name: 'X' }], retail), /Wholesale accounts/);
    await expectDenied(imp(owner, 'replace', [{ line: 2, name: 'X' }]), /add, update or both/);
    await expectDenied(imp(owner, 'both', []), /1 to 5,000/);
  });

  it('add only: new products go in, existing ones (matched by UPC in any form) are left alone', async () => {
    const r = await imp(mgr, 'add', [
      { line: 2, upc: '077120300031', name: 'Renamed', price_cents: 999 },
      { line: 3, upc: '066019100104', name: 'Body Wave 10"', cost_cents: 1200, price_cents: 2200, sku: 'SS-BW10', vendor: 'Sensationnel Inc', brand: 'Sensationnel' },
      { line: 4, name: 'Afro pick', price_cents: 100 },
    ]);
    expect([r.added, r.updated, r.skipped]).toEqual([2, 0, 1]);
    expect(r.problems).toEqual([{ line: 2, kind: 'skipped', message: 'already in your products' }]);
    const b = await item('id = $2', [braid]);
    expect([b.name, Number(b.price_cents)]).toEqual(['Braid 3X', 200]);
    const bw = await item(`sku = 'SS-BW10'`, []);
    expect([bw.upc, Number(bw.cost_cents), Number(bw.price_cents), bw.vendor, bw.brand, Number(bw.qty)]).toEqual(['066019100104', 1200, 2200, 'Sensationnel Inc', 'Sensationnel', 0]);
    // Products with a UPC and no photo are queued for a photo search; ones without a UPC aren't.
    expect(bw.image_review).toBe('pending');
    expect((await item(`name = 'Afro pick'`, [])).image_review).toBeNull();
  });

  it('update only: overwrites the columns given, keeps blanks and stock; nothing new is added', async () => {
    const r = await imp(owner, 'update', [
      { line: 2, upc: '0077120300031', price_cents: 250, brand: 'Outre' },  // EAN-13 form of the same barcode
      { line: 3, sku: 'ss-bw10', cost_cents: 1300 },                         // matched by item number, any case
      { line: 4, upc: '999999999993', name: 'Not here' },
    ]);
    expect([r.added, r.updated, r.skipped]).toEqual([0, 2, 1]);
    expect(r.problems[0]).toMatchObject({ line: 4, kind: 'skipped' });
    const b = await item('id = $2', [braid]);
    expect([b.name, b.sku, Number(b.cost_cents), Number(b.price_cents), b.brand, Number(b.qty)]).toEqual(['Braid 3X', 'BW-PB3X', 100, 250, 'Outre', 50]);
    // The file's item number (lower case) overwrites the saved one, as asked.
    expect(Number((await item(`sku = 'ss-bw10'`, [])).cost_cents)).toBe(1300);
    expect(Number((await sys(`select count(*) n from public.items where organization_id = $1`, [org]))[0].n)).toBe(3);
  });

  it('both: adds and updates in one file; a bad row is reported and the rest still go in', async () => {
    const r = await imp(owner, 'both', [
      { line: 2, upc: '077120300031', price_cents: 260 },
      { line: 3, upc: '081234500182', name: 'Silky Wave 18"', price_cents: 795, sku: 'CL-SW18' },
      { line: 4, upc: '081234510143', price_cents: 1850 },                    // new but no name
      { line: 5, upc: '081234500229', name: 'Dup SKU', sku: 'bw-pb3x' },      // item number of a product with another UPC
      { line: 8, name: 'Dup SKU 2', sku: 'ss-bw10', upc: '' },                // no usable UPC → reported
      { line: 6, upc: '12AB34567', name: 'Letters' },
      { line: 7, upc: '081234500236', name: 'Neg', price_cents: -1 },
    ]);
    expect([r.added, r.updated, r.skipped]).toEqual([1, 1, 5]);
    expect(r.problems.map((p) => [p.line, p.message]).sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([
      [4, 'new products need a name'], [5, 'this item number belongs to a product with a different UPC'],
      [6, 'the UPC can only have digits'], [7, 'price must be zero or more'], [8, 'the UPC needs digits'],
    ]);
    expect(Number((await item('id = $2', [braid])).price_cents)).toBe(260);
    expect((await item(`sku = 'CL-SW18'`, [])).name).toBe('Silky Wave 18"');
  });

  it('a new product whose item number is already used is reported, not merged', async () => {
    const r = await imp(owner, 'add', [{ line: 2, name: 'Clash', upc: '081234500991', sku: 'CL-SW18' }]);
    expect(r.problems).toEqual([{ line: 2, kind: 'error', message: 'this item number belongs to a product with a different UPC' }]);
    const r2 = await imp(owner, 'add', [{ line: 2, name: 'No UPC clash', sku: 'cl-sw18' }]);
    expect(r2.problems).toEqual([{ line: 2, kind: 'skipped', message: 'already in your products' }]);
  });

  it('refuses to guess when two products share a UPC', async () => {
    await as(owner, `select public.save_item($1, null, $2::jsonb)`, [org, j({ name: 'Twin A', upc: '555000111222' })]);
    await as(owner, `select public.save_item($1, null, $2::jsonb)`, [org, j({ name: 'Twin B', upc: '0555000111222' })]);
    const r = await imp(owner, 'both', [{ line: 2, upc: '555000111222', price_cents: 1 }]);
    expect([r.updated, r.skipped]).toEqual([0, 1]);
    expect(r.problems[0].message).toMatch(/more than one/);
  });

  it('logs one audit entry per import', async () => {
    const rows = await sys<{ metadata: { mode: string; added: number } }>(
      `select metadata from public.audit_logs where organization_id = $1 and action = 'items.imported' order by created_at`, [org]);
    expect(rows.map((x) => x.metadata.mode)).toEqual(['add', 'update', 'both', 'add', 'add', 'both']);
  });

  it('a bad line number on one row does not abort the import (#238 L4)', async () => {
    const r = await imp(owner, 'add', [
      { line: 'zz', name: 'Edge comb', upc: '012300000014' },
      { line: '99999999999', name: 'Rat tail comb' },
      'not a row',
      { line: 5, name: 'Duck clips' },
    ]);
    expect([r.added, r.skipped]).toEqual([3, 1]);
    expect(r.problems).toEqual([{ line: 0, kind: 'error', message: 'new products need a name' }]);
    expect((await item(`name = 'Edge comb'`, [])).upc).toBe('012300000014');
  });
});

describe('photo suggestions', () => {
  let bw: string;
  beforeAll(async () => { bw = (await item(`lower(sku) = 'ss-bw10'`, [])).id; });

  const service = { kind: 'service' as const };
  const record = (upc: string, urls: string[]) => as(service, `select public.record_upc_lookup($1, $2)`, [upc, urls]);

  it('only the server records lookups; users can neither write nor read them (#242 L1)', async () => {
    for (const u of [owner, mgr, rep, outsider]) {
      await expectDenied(as(u, `select public.record_upc_lookup($1, $2)`, ['066019100104', ['https://evil.example/x.jpg']]));
      await expectDenied(as(u, `select * from public.get_upc_lookup($1)`, ['066019100104']));
      await expectDenied(as(u, `select * from private.upc_lookups`));
    }
    await expectDenied(as({ kind: 'anon' }, `select public.record_upc_lookup($1, $2)`, ['066019100104', []]));
    // The old form that took URLs from the caller is gone.
    await expect(as(owner, `select public.save_image_suggestions($1, $2, $3)`, [org, bw, ['https://any.example/x.jpg']])).rejects.toThrow(/does not exist/);
    await expect(record('066019100104', ['http://cdn.example.com/a.jpg'])).rejects.toThrow(/https/);
    await expect(record('066019100104', ['https://x.com/"onerror'])).rejects.toThrow(/https/);
    await expect(record('066019100104', Array(7).fill('https://a.com/x.jpg'))).rejects.toThrow(/at most 6/);
    await expect(record('no digits', [])).rejects.toThrow(/needs digits/);
  });

  it('catalog managers copy the server’s lookup for the item’s own barcode; nobody else can', async () => {
    await expectDenied(as(owner, `select public.save_image_suggestions($1, $2)`, [org, bw]), /not been looked up/);
    await record('0 66019 10010 4', ['https://cdn.example.com/a.jpg', 'https://cdn.example.com/b.jpg']);
    const [hit] = await as<{ urls: string[]; age_seconds: string }>(service, `select * from public.get_upc_lookup($1)`, ['066019100104']);
    expect(hit.urls).toHaveLength(2);
    expect(Number(hit.age_seconds)).toBeLessThan(60);
    await expectDenied(as(rep, `select public.save_image_suggestions($1, $2)`, [org, bw]));
    await expectDenied(as(outsider, `select public.save_image_suggestions($1, $2)`, [other, bw]), /not found|permission/);
    await as(mgr, `select public.save_image_suggestions($1, $2)`, [org, bw]);
    const r = (await as<{ image_review: string; image_suggestions: string[] }>(owner, `select image_review, image_suggestions from public.items where id = $1`, [bw]))[0];
    expect(r).toEqual({ image_review: 'ready', image_suggestions: ['https://cdn.example.com/a.jpg', 'https://cdn.example.com/b.jpg'] });
    // Same barcode in EAN-13 form; an empty lookup means "no photo found".
    await record('0077120300031', []);
    await as(owner, `select public.save_image_suggestions($1, $2)`, [org, braid]);
    expect((await item('id = $2', [braid])).image_review).toBe('none');
  });

  it('a barcode with no usable digits is marked "no photo found", so the search moves on (#245 blocker)', async () => {
    const ids: string[] = [];
    for (const upc of ['N/A', '000000', '-']) {
      ids.push((await as<{ r: string }>(owner, `select public.save_item($1, null, $2::jsonb) as r`, [org, j({ name: `No barcode ${upc}`, upc })]))[0].r);
    }
    await sys(`update public.items set image_review = 'pending' where id = any($1::uuid[])`, [ids]);
    for (const id of ids) await as(mgr, `select public.save_image_suggestions($1, $2)`, [org, id]);
    const rows = await sys<{ image_review: string; image_suggestions: string[] | null }>(`select image_review, image_suggestions from public.items where id = any($1::uuid[])`, [ids]);
    expect(rows).toEqual(ids.map(() => ({ image_review: 'none', image_suggestions: null })));
    // Still only for catalog managers of that business.
    await expectDenied(as(rep, `select public.save_image_suggestions($1, $2)`, [org, ids[0]]));
    await expectDenied(as(outsider, `select public.save_image_suggestions($1, $2)`, [other, ids[0]]), /not found|permission/);
  });

  it('skip and search again', async () => {
    await expectDenied(as(owner, `select public.set_image_review($1, $2, 'ready')`, [org, braid]), /skip or look again/);
    await as(owner, `select public.set_image_review($1, $2, 'pending')`, [org, braid]);
    expect((await item('id = $2', [braid])).image_review).toBe('pending');
    await as(owner, `select public.set_image_review($1, $2, 'done')`, [org, braid]);
    expect((await item('id = $2', [braid])).image_review).toBe('done');
  });

  it('queues older products with a UPC and no photo', async () => {
    await sys(`update public.items set image_review = null where organization_id = $1 and name like 'Twin%'`, [org]);
    await expectDenied(as(rep, `select public.queue_photo_lookups($1)`, [org]));
    const n = (await as<{ n: number }>(owner, `select public.queue_photo_lookups($1) as n`, [org]))[0].n;
    expect(n).toBe(2);
  });

  it('setting a photo closes the review and clears suggestions', async () => {
    const path = `${org}/${bw}/${'0'.repeat(8)}-0000-0000-0000-000000000000.jpg`;
    await sys(`insert into storage.objects (bucket_id, name) values ('item-images', $1)`, [path]);
    await as(owner, `select public.set_item_image($1, $2, $3)`, [org, bw, path]);
    const r = (await sys<{ image_path: string; image_review: string; image_suggestions: string[] | null }>(`select image_path, image_review, image_suggestions from public.items where id = $1`, [bw]))[0];
    expect(r).toEqual({ image_path: path, image_review: 'done', image_suggestions: null });
  });

  it('sales reps can read review status columns but still not cost', async () => {
    await as(rep, `select image_review, image_suggestions from public.items where organization_id = $1`, [org]);
    await expectDenied(as(rep, `select cost_cents from public.items where organization_id = $1`, [org]));
  });
});
