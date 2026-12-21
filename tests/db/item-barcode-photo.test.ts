import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, setSubscription, expectDenied, closeDb, type TestUser } from './helpers';

let owner: TestUser, rep: TestUser, manager: TestUser, outsider: TestUser, retailOwner: TestUser;
let org: string, otherOrg: string, retailOrg: string;
let item: string, item2: string, otherItem: string;

const call = <T = Record<string, unknown>>(u: TestUser, fn: string, args: unknown[], casts: string[]) =>
  as<T>(u, `select public.${fn}(${casts.map((c, i) => `$${i + 1}::${c}`).join(', ')}) as r`, args);
const one = async (u: TestUser, fn: string, args: unknown[], casts: string[]) => (await call<{ r: string }>(u, fn, args, casts))[0].r;
const j = (v: unknown) => JSON.stringify(v);
const photo = (o: string, i: string, n: string) => `${o}/${i}/00000000-0000-4000-8000-${n}.jpg`;
const put = (u: TestUser, name: string) => as(u, `insert into storage.objects (bucket_id, name) values ('item-images', $1)`, [name]);
const del = (u: TestUser, name: string) => as(u, `delete from storage.objects where bucket_id = 'item-images' and name = $1 returning name`, [name]);

beforeAll(async () => {
  owner = await createUser('bc-owner');
  rep = await createUser('bc-rep');
  manager = await createUser('bc-mgr');
  outsider = await createUser('bc-out');
  retailOwner = await createUser('bc-retail');
  org = await createOrg(owner, 'Barcode Wholesale', 'wholesale');
  otherOrg = await createOrg(outsider, 'Other Wholesale', 'wholesale');
  retailOrg = await createOrg(retailOwner, 'Barcode Retail', 'retail');
  await addMember(owner, org, rep, 'sales_rep');
  await addMember(owner, org, manager, 'manager');
  item = await one(owner, 'save_item', [org, null, j({ name: 'Braid', upc: '077120300031', cost_cents: 100, price_cents: 200 })], ['uuid', 'uuid', 'jsonb']);
  item2 = await one(owner, 'save_item', [org, null, j({ name: 'Oil', cost_cents: 100, price_cents: 200 })], ['uuid', 'uuid', 'jsonb']);
  otherItem = await one(outsider, 'save_item', [otherOrg, null, j({ name: 'Other', cost_cents: 100, price_cents: 200 })], ['uuid', 'uuid', 'jsonb']);
});
afterAll(closeDb);

describe('item barcode photos', () => {
  it('grants barcode_image_path to signed-in users and still hides cost', async () => {
    const [priv] = await sys<{ barcode: boolean; cost: boolean; anon: boolean }>(`
      select has_column_privilege('authenticated', 'public.items', 'barcode_image_path', 'SELECT') as barcode,
             has_column_privilege('authenticated', 'public.items', 'cost_cents', 'SELECT') as cost,
             has_column_privilege('anon', 'public.items', 'barcode_image_path', 'SELECT') as anon`);
    expect(priv).toEqual({ barcode: true, cost: false, anon: false });
    expect(await as(owner, `select barcode_image_path from public.items where id = $1`, [item])).toEqual([{ barcode_image_path: null }]);
    expect(await as(rep, `select barcode_image_path from public.items where id = $1`, [item])).toEqual([{ barcode_image_path: null }]);
    expect(await as(outsider, `select barcode_image_path from public.items where id = $1`, [item])).toEqual([]);
    await expectDenied(as(owner, `update public.items set barcode_image_path = $1 where id = $2`, [photo(org, item, '000000000001'), item]));
  });

  it('stores a barcode photo and confirmed UPC only for a catalog manager of that item', async () => {
    const path = photo(org, item, '000000000011');
    await expectDenied(call(owner, 'set_item_barcode_image', [org, item, path, null], ['uuid', 'uuid', 'text', 'text']), /upload the photo first/);
    await put(owner, path);
    await expectDenied(call(rep, 'set_item_barcode_image', [org, item, path, '077120300031'], ['uuid', 'uuid', 'text', 'text']));
    await expectDenied(call(manager, 'set_item_barcode_image', [org, item, path, '077120300031'], ['uuid', 'uuid', 'text', 'text']));
    await expectDenied(call(outsider, 'set_item_barcode_image', [org, item, path, null], ['uuid', 'uuid', 'text', 'text']));
    await expectDenied(call(owner, 'set_item_barcode_image', [org, item2, path, null], ['uuid', 'uuid', 'text', 'text']), /upload the photo first/);
    await expectDenied(call(owner, 'set_item_barcode_image', [otherOrg, otherItem, path, null], ['uuid', 'uuid', 'text', 'text']));
    await expectDenied(as({ kind: 'anon' }, `select public.set_item_barcode_image($1, $2, $3, null)`, [org, item, path]));
    await call(owner, 'set_item_barcode_image', [org, item, path, '0 77120 30003 1'], ['uuid', 'uuid', 'text', 'text']);
    expect((await sys(`select barcode_image_path, upc from public.items where id = $1`, [item]))[0]).toEqual({ barcode_image_path: path, upc: '077120300031' });
    await expectDenied(call(owner, 'set_item_barcode_image', [org, item, path, 'abc'], ['uuid', 'uuid', 'text', 'text']), /UPC needs digits/);
    await expectDenied(call(owner, 'set_item_barcode_image', [org, item, path, '123'], ['uuid', 'uuid', 'text', 'text']), /UPC needs digits/);
    // A null UPC leaves the saved code alone.
    await call(owner, 'set_item_barcode_image', [org, item, path, null], ['uuid', 'uuid', 'text', 'text']);
    expect((await sys<{ upc: string }>(`select upc from public.items where id = $1`, [item]))[0].upc).toBe('077120300031');
  });

  it('will not delete a barcode photo while the item still uses it, and frees it after replace, clear or item delete', async () => {
    const path = photo(org, item, '000000000011');
    expect(await del(rep, path)).toEqual([]);
    expect(await del(owner, path)).toEqual([]);
    expect(await del(outsider, path)).toEqual([]);

    const next = photo(org, item, '000000000012');
    await put(owner, next);
    await call(owner, 'set_item_barcode_image', [org, item, next, null], ['uuid', 'uuid', 'text', 'text']);
    expect(await del(owner, next)).toEqual([]);
    expect(await del(owner, path)).toEqual([{ name: path }]);

    // The product photo and the barcode photo are protected separately.
    const product = photo(org, item, '000000000013');
    await put(owner, product);
    await call(owner, 'set_item_image', [org, item, product], ['uuid', 'uuid', 'text']);
    expect(await del(owner, product)).toEqual([]);
    await call(owner, 'set_item_image', [org, item, null], ['uuid', 'uuid', 'text']);
    expect(await del(owner, product)).toEqual([{ name: product }]);
    expect(await del(owner, next)).toEqual([]);

    await call(owner, 'set_item_barcode_image', [org, item, null, null], ['uuid', 'uuid', 'text', 'text']);
    expect(await del(owner, next)).toEqual([{ name: next }]);

    const kept = photo(org, item2, '000000000014');
    await put(owner, kept);
    await call(owner, 'set_item_barcode_image', [org, item2, kept, '123456'], ['uuid', 'uuid', 'text', 'text']);
    expect(await one(owner, 'delete_item', [org, item2], ['uuid', 'uuid'])).toBe('deleted');
    expect(await del(owner, kept)).toEqual([{ name: kept }]);
  });

  it('keeps the barcode photo when an item with history is only made inactive', async () => {
    const spare = await one(owner, 'save_item', [org, null, j({ name: 'Held', upc: '222222', cost_cents: 100, price_cents: 200, qty: 5 })], ['uuid', 'uuid', 'jsonb']);
    const path = photo(org, spare, '000000000015');
    await put(owner, path);
    await call(owner, 'set_item_barcode_image', [org, spare, path, null], ['uuid', 'uuid', 'text', 'text']);
    const cust = await one(owner, 'save_customer', [org, null, j({ name: 'Corner' })], ['uuid', 'uuid', 'jsonb']);
    await call(owner, 'save_sales_order', [org, null, j({ customer_id: cust, lines: [{ item_id: spare, qty: 1, price_cents: 200 }] })], ['uuid', 'uuid', 'jsonb']);
    expect(await one(owner, 'delete_item', [org, spare], ['uuid', 'uuid'])).toBe('inactive');
    expect(await del(owner, path)).toEqual([]);
    expect((await sys<{ barcode_image_path: string; is_active: boolean }>(`select barcode_image_path, is_active from public.items where id = $1`, [spare]))[0])
      .toEqual({ barcode_image_path: path, is_active: false });
  });

  it('a read-only business and a retail business cannot set a barcode photo', async () => {
    const path = photo(org, item, '000000000016');
    await put(owner, path);
    await setSubscription(org, 'canceled', { products: ['wholesale'] });
    await expectDenied(call(owner, 'set_item_barcode_image', [org, item, path, null], ['uuid', 'uuid', 'text', 'text']));
    await setSubscription(org, 'active', { products: ['wholesale'] });
    await expectDenied(call(retailOwner, 'set_item_barcode_image', [retailOrg, item, path, null], ['uuid', 'uuid', 'text', 'text']), /Wholesale accounts|permission denied/);
  });

  it('rejects a barcode path that is not this item’s own file', async () => {
    await expectDenied(
      sys(`update public.items set barcode_image_path = 'not-a-path' where id = $1`, [item]),
      /barcode_image_path|check constraint/i,
    );
  });
});
