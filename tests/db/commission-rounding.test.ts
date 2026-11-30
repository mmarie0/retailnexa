import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, closeDb, type TestUser } from './helpers';

// #195: "as paid" commission must add up to the invoice-level commission once the invoice is paid.
let owner: TestUser, acct: TestUser;
let org: string, cust: string, D: string;
const j = (v: unknown) => JSON.stringify(v);
const one = async (u: TestUser, sql: string, args: unknown[]) => (await as<{ r: string }>(u, sql, args))[0].r;

async function invoice(rate: number, priceCents: number): Promise<{ inv: string; rep: string }> {
  const rep = await one(owner, `select public.save_sales_rep($1, null, $2::jsonb) as r`, [org, j({ name: `Rep ${rate}-${priceCents}`, rate_pct: rate, basis: 'sales', earn_on: 'paid' })]);
  const inv = await one(acct, `select public.create_customer_invoice($1, $2::jsonb) as r`, [org, j({ customer_id: cust, invoice_date: D, terms: 30, lines: [{ name: 'Goods', qty: 1, price_cents: priceCents }] })]);
  await sys(`update public.customer_invoices set rep_id = $2 where id = $1`, [inv, rep]);
  return { inv, rep };
}
const pay = (inv: string, cents: number) => as(acct, `select public.record_customer_payment($1, $2, $3::date, $4::bigint, 'check', null, null, null)`, [org, inv, D, cents]);
const events = (rep: string) => sys<{ earned: number; sales: number }>(`select earned_cents::int as earned, sales_cents::int as sales from private.commission_events($1, $2::date) where rep_id = $3 order by earned_cents`, [org, D, rep]);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

beforeAll(async () => {
  owner = await createUser('round-owner'); acct = await createUser('round-acct');
  org = await createOrg(owner, 'Rounding Wholesale', 'wholesale');
  await addMember(owner, org, acct, 'accountant');
  cust = await one(owner, `select public.save_customer($1, null, $2::jsonb) as r`, [org, j({ name: 'Exempt Shop', terms: 30, tax_exempt: true })]);
  D = (await sys<{ d: string }>(`select private.org_today($1)::text as d`, [org]))[0].d;
});
afterAll(closeDb);

describe('as-paid commission rounding (#195)', () => {
  it('three payments on $1.00 at 50% add up to 50¢, not 51¢', async () => {
    const { inv, rep } = await invoice(50, 100);
    for (const c of [33, 33, 34]) await pay(inv, c);
    const ev = await events(rep);
    expect(sum(ev.map((e) => e.earned))).toBe(50);
    expect(sum(ev.map((e) => e.sales))).toBe(100);
  });

  it('QA case: 3 × $33.33 and 1¢ on $100.00 at 7.5% sums to the invoice-level $7.50', async () => {
    const { inv, rep } = await invoice(7.5, 10000);
    for (const c of [3333, 3333, 3333]) await pay(inv, c);
    // Not fully paid yet: never more than the invoice-level commission.
    expect(sum((await events(rep)).map((e) => e.earned))).toBeLessThanOrEqual(750);
    await pay(inv, 1);
    expect(sum((await events(rep)).map((e) => e.earned))).toBe(750);
  });

  it('many uneven payments still reconcile exactly', async () => {
    const { inv, rep } = await invoice(12.5, 9999);
    for (const c of [1, 7, 333, 1000, 2500, 3000, 3158]) await pay(inv, c);
    const ev = await events(rep);
    expect(ev).toHaveLength(7);
    expect(sum(ev.map((e) => e.earned))).toBe(Math.round(9999 * 0.125));
  });
});
