import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, expectDenied, closeDb, type TestUser } from './helpers';

// #182 / #202: sales reps can't read item or order cost through the API; order entry still works.
let owner: TestUser, mgr: TestUser, acct: TestUser, rep: TestUser, outsider: TestUser;
let org: string, item: string, order: string;
const j = (v: unknown) => JSON.stringify(v);
const one = async (u: TestUser, sql: string, args: unknown[]) => (await as<{ r: string }>(u, sql, args))[0].r;
const costs = async (u: TestUser, fn: 'item_costs' | 'order_costs') =>
  (await as<{ cost_cents: string }>(u, `select cost_cents from public.${fn}($1)`, [org])).map((r) => Number(r.cost_cents));

beforeAll(async () => {
  owner = await createUser('wcp-owner'); mgr = await createUser('wcp-mgr'); acct = await createUser('wcp-acct');
  rep = await createUser('wcp-rep'); outsider = await createUser('wcp-out');
  org = await createOrg(owner, 'Cost Privacy Wholesale', 'wholesale');
  await createOrg(outsider, 'Other Wholesale', 'wholesale');
  await addMember(owner, org, mgr, 'manager');
  await addMember(owner, org, acct, 'accountant');
  await addMember(owner, org, rep, 'sales_rep');
  const cust = await one(owner, `select public.save_customer($1, null, $2::jsonb) as r`, [org, j({ name: 'Corner Mart', terms: 30 })]);
  item = await one(owner, `select public.save_item($1, null, $2::jsonb) as r`, [org, j({ name: 'Braid', cost_cents: 250, price_cents: 400, qty: 100 })]);
  // The rep enters the order themselves: order entry must keep working without cost access.
  order = await one(rep, `select public.save_sales_order($1, null, $2::jsonb) as r`, [org, j({ customer_id: cust, lines: [{ item_id: item, qty: 2, price_cents: 400 }] })]);
});
afterAll(closeDb);

describe('item and order cost (#182, #202)', () => {
  it('a sales rep is refused cost on items, orders and order lines', async () => {
    await expectDenied(as(rep, `select cost_cents from public.items where organization_id = $1`, [org]));
    await expectDenied(as(rep, `select cost_cents from public.sales_orders where organization_id = $1`, [org]));
    await expectDenied(as(rep, `select cost_cents from public.sales_order_lines where organization_id = $1`, [org]));
    await expectDenied(as(rep, `select * from public.items where organization_id = $1`, [org]));
    expect(await costs(rep, 'item_costs')).toEqual([]);
    expect(await costs(rep, 'order_costs')).toEqual([]);
  });

  it('a sales rep still reads what order entry needs', async () => {
    const items = await as<{ name: string; price_cents: string; qty: string }>(rep, `select name, price_cents, qty from public.items where organization_id = $1`, [org]);
    expect(items.map((r) => [r.name, Number(r.price_cents), Number(r.qty)])).toEqual([['Braid', 400, 100]]);
    const o = await as<{ total_cents: string }>(rep, `select total_cents from public.sales_orders where id = $1`, [order]);
    expect(o.map((r) => Number(r.total_cents))).toEqual([800]);
    const l = await as<{ name: string; qty: string; price_cents: string }>(rep, `select name, qty, price_cents from public.sales_order_lines where order_id = $1`, [order]);
    expect(l.map((r) => [r.name, Number(r.qty), Number(r.price_cents)])).toEqual([['Braid', 2, 400]]);
  });

  it('the owner, a manager (inventory manage) and an accountant (profit view) get cost from the RPCs', async () => {
    for (const u of [owner, mgr, acct]) {
      expect(await costs(u, 'item_costs')).toEqual([250]);
      expect(await costs(u, 'order_costs')).toEqual([500]);
    }
  });

  it('cost never crosses businesses', async () => {
    expect(await as(outsider, `select * from public.item_costs($1)`, [org])).toEqual([]);
    expect(await as(outsider, `select * from public.order_costs($1)`, [org])).toEqual([]);
  });

  it('anon cannot call the cost functions', async () => {
    const [{ ok }] = await sys<{ ok: boolean }>(`select has_function_privilege('anon', 'public.item_costs(uuid)', 'execute') or has_function_privilege('anon', 'public.order_costs(uuid)', 'execute') as ok`);
    expect(ok).toBe(false);
  });
});
