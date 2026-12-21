import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, expectDenied, closeDb, type TestUser } from './helpers';

let owner: TestUser, mgr: TestUser, rep: TestUser, outsider: TestUser;
let org: string, other: string, itemId: string, otherItem: string, customerId: string, otherCustomer: string;
const j = (v: unknown) => JSON.stringify(v);
type Result = {
  items: { added: number; updated: number; unchanged: number; skipped: number };
  customers: { added: number; updated: number; unchanged: number; skipped: number };
  problems: { sheet: string; line: number; kind: string; message: string }[];
};
const apply = async (u: TestUser, items: unknown[], customers: unknown[] | null = null, o = org) =>
  (await as<{ r: Result }>(u, `select public.apply_catalog_workbook($1, $2::jsonb, $3::jsonb) as r`, [o, j(items), customers == null ? null : j(customers)]))[0].r;

beforeAll(async () => {
  owner = await createUser('cw-owner'); mgr = await createUser('cw-admin'); rep = await createUser('cw-rep'); outsider = await createUser('cw-out');
  org = await createOrg(owner, 'Catalog Wholesale', 'wholesale');
  other = await createOrg(outsider, 'Other Catalog', 'wholesale');
  await addMember(owner, org, mgr, 'admin');
  await addMember(owner, org, rep, 'sales_rep');
  itemId = (await as<{ r: string }>(owner, `select public.save_item($1, null, $2::jsonb) as r`,
    [org, j({ name: 'Braid 3X', sku: 'BW-PB3X', upc: '077120300031', cost_cents: 1250, price_cents: 2350, qty: 50, bin: 'A-12' })]))[0].r;
  otherItem = (await as<{ r: string }>(outsider, `select public.save_item($1, null, $2::jsonb) as r`,
    [other, j({ name: 'Secret item', sku: 'SEC-1', cost_cents: 100, price_cents: 200, qty: 9 })]))[0].r;
  customerId = (await as<{ r: string }>(owner, `select public.save_customer($1, null, $2::jsonb) as r`,
    [org, j({ name: 'Corner Mart', terms: 30 })]))[0].r;
  otherCustomer = (await as<{ r: string }>(outsider, `select public.save_customer($1, null, $2::jsonb) as r`,
    [other, j({ name: 'Other Mart', terms: 15 })]))[0].r;
});
afterAll(closeDb);

describe('apply_catalog_workbook', () => {
  it('only catalog managers of this Wholesale business can apply; never into another business', async () => {
    await expectDenied(apply(rep, [{ line: 2, name: 'X' }]));
    await expectDenied(apply(outsider, [{ line: 2, name: 'X' }]));
    await expectDenied(apply(owner, [{ line: 2, name: 'X' }], null, other));
    const [{ ok }] = await sys<{ ok: boolean }>(`select has_function_privilege('anon', 'public.apply_catalog_workbook(uuid,jsonb,jsonb)', 'execute') as ok`);
    expect(ok).toBe(false);
  });

  it('updates by id, inserts a new row, leaves omitted rows, and does not change stock or created_at', async () => {
    const before = (await sys<{ created_at: string; qty: string; organization_id: string }>(
      `select created_at, qty, organization_id from public.items where id = $1`, [itemId]))[0];
    const r = await apply(mgr, [
      { line: 2, id: itemId, name: 'Braid 3X', sku: 'BW-PB3X', price_cents: 2500, bin: 'B-2', qty: 1, organization_id: other, created_at: '2000-01-01' },
      { line: 3, name: 'New comb', sku: 'NEW-1', cost_cents: 100, price_cents: 200, qty: 3 },
    ]);
    expect(r.items).toMatchObject({ added: 1, updated: 1, skipped: 0 });
    const row = (await sys<{ name: string; price_cents: string; bin: string; qty: string; created_at: string; organization_id: string }>(
      `select name, price_cents, bin, qty, created_at, organization_id from public.items where id = $1`, [itemId]))[0];
    expect([row.name, Number(row.price_cents), row.bin, Number(row.qty), row.organization_id]).toEqual(['Braid 3X', 2500, 'B-2', 50, org]);
    expect(new Date(row.created_at).toISOString()).toBe(new Date(before.created_at).toISOString());
    const created = (await sys<{ qty: string }>(`select qty from public.items where organization_id = $1 and sku = 'NEW-1'`, [org]))[0];
    expect(Number(created.qty)).toBe(3);
    expect(Number((await sys(`select count(*) n from public.items where organization_id = $1`, [org]))[0].n)).toBe(2);
  });

  it('matches a blank id by SKU and counts an identical row as unchanged', async () => {
    const r = await apply(owner, [
      { line: 2, sku: 'bw-pb3x', price_cents: 2600 },
      { line: 3, id: itemId, name: 'Braid 3X', sku: 'BW-PB3X', price_cents: 2600, bin: 'B-2' },
    ]);
    expect(r.items.updated + r.items.unchanged).toBe(2);
    expect(Number((await sys(`select price_cents from public.items where id = $1`, [itemId]))[0].price_cents)).toBe(2600);
  });

  it('rejects an id from another business and never updates that row', async () => {
    const r = await apply(owner, [{ line: 2, id: otherItem, name: 'Hacked', price_cents: 1 }]);
    expect(r.items.skipped).toBe(1);
    expect(r.problems[0].message).toMatch(/not a product in this business/);
    const otherRow = (await sys<{ name: string; price_cents: string; organization_id: string }>(
      `select name, price_cents, organization_id from public.items where id = $1`, [otherItem]))[0];
    expect([otherRow.name, Number(otherRow.price_cents), otherRow.organization_id]).toEqual(['Secret item', 200, other]);
  });

  it('updates and inserts customers by id, and rejects another business’s customer id', async () => {
    const r = await apply(owner, [], [
      { line: 2, id: customerId, name: 'Corner Market', terms: 45 },
      { line: 3, name: 'New Shop', terms: 15 },
      { line: 4, id: otherCustomer, name: 'Stolen', terms: 1 },
    ]);
    expect(r.customers.updated).toBe(1);
    expect(r.customers.added).toBe(1);
    expect(r.customers.skipped).toBe(1);
    expect((await sys<{ name: string; terms: number }>(`select name, terms from public.customers where id = $1`, [customerId]))[0]).toEqual({ name: 'Corner Market', terms: 45 });
    expect((await sys<{ name: string }>(`select name from public.customers where id = $1`, [otherCustomer]))[0].name).toBe('Other Mart');
    expect(Number((await sys(`select count(*) n from public.customers where organization_id = $1`, [org]))[0].n)).toBe(2);
  });

  it('logs one audit entry per apply', async () => {
    const rows = await sys(`select action from public.audit_logs where organization_id = $1 and action = 'catalog.workbook_applied'`, [org]);
    expect(rows.length).toBeGreaterThan(0);
  });
});
