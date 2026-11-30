import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, expectDenied, closeDb, type TestUser } from './helpers';

// Launch commission fixes: #192 visibility (owner all, rep own, others none), #193 inactive reps, #194 payout guards, profit hidden from reps.
let owner: TestUser, admin: TestUser, mgr: TestUser, acct: TestUser, viewer: TestUser, repA: TestUser, repB: TestUser;
let D = '';
let org: string, cust: string, cust2: string, item: string, rA: string, rB: string, rOld: string;
const j = (v: unknown) => JSON.stringify(v);
const one = async (u: TestUser, sql: string, args: unknown[]) => (await as<{ r: string }>(u, sql, args))[0].r;
const today = async () => (await sys<{ d: string }>(`select private.org_today($1)::text as d`, [org]))[0].d;
const summary = (u: TestUser) => as<{ name: string; rate_pct: string; invoiced_profit_cents: string | null; earned_cents: string; balance_cents: string }>(u,
  `select name, rate_pct, invoiced_profit_cents, earned_cents, balance_cents from public.rep_commission_summary($1, '2026-01-01'::date, $2::date)`, [org, D]);
const payout = (u: TestUser, rep: string, cents: number, key: string) =>
  as(u, `select public.record_commission_payout($1, $2, $5::date, $3::bigint, 'check', null, null, $4::uuid) as r`, [org, rep, cents, key, D]);

beforeAll(async () => {
  owner = await createUser('cv-owner'); admin = await createUser('cv-admin'); mgr = await createUser('cv-mgr'); acct = await createUser('cv-acct');
  viewer = await createUser('cv-viewer'); repA = await createUser('cv-repa'); repB = await createUser('cv-repb');
  org = await createOrg(owner, 'Visibility Wholesale', 'wholesale');
  await addMember(owner, org, admin, 'admin');
  await addMember(owner, org, mgr, 'manager');
  await addMember(owner, org, acct, 'accountant');
  await addMember(owner, org, viewer, 'viewer');
  await addMember(owner, org, repA, 'sales_rep');
  await addMember(owner, org, repB, 'sales_rep');
  cust = await one(owner, `select public.save_customer($1, null, $2::jsonb) as r`, [org, j({ name: 'Corner Mart', terms: 30 })]);
  cust2 = await one(owner, `select public.save_customer($1, null, $2::jsonb) as r`, [org, j({ name: 'Old Rep Shop', terms: 30 })]);
  item = await one(owner, `select public.save_item($1, null, $2::jsonb) as r`, [org, j({ name: 'Braid', cost_cents: 100, price_cents: 300, qty: 1000 })]);
  rA = await one(owner, `select public.save_sales_rep($1, null, $2::jsonb) as r`, [org, j({ name: 'Ana', user_id: repA.id, rate_pct: 10, basis: 'sales', earn_on: 'invoiced' })]);
  rB = await one(owner, `select public.save_sales_rep($1, null, $2::jsonb) as r`, [org, j({ name: 'Ben', user_id: repB.id, rate_pct: 20, basis: 'profit', earn_on: 'invoiced' })]);
  rOld = await one(owner, `select public.save_sales_rep($1, null, $2::jsonb) as r`, [org, j({ name: 'Olga', rate_pct: 50, basis: 'sales', earn_on: 'invoiced' })]);
  await as(owner, `select public.set_customer_rep($1, $2, $3)`, [org, cust, rB]);
  await as(owner, `select public.set_customer_rep($1, $2, $3)`, [org, cust2, rOld]);
  // Ana sells $30 and Ben's customer buys $60 (profit $40); both invoiced today.
  D = await today();
  const d = D;
  for (const [who, c, q] of [[repA, cust, 10], [owner, cust, 20]] as [TestUser, string, number][]) {
    const o = await one(who, `select public.save_sales_order($1, null, $2::jsonb) as r`, [org, j({ customer_id: c, lines: [{ item_id: item, qty: q, price_cents: 300 }] })]);
    await as(acct, `select public.invoice_order($1, $2, $3::date)`, [org, o, d]);
  }
});
afterAll(closeDb);

describe('commission visibility (#192) and profit (hidden from reps)', () => {
  it('the owner sees every rep with rates and profit', async () => {
    const rows = await summary(owner);
    expect(rows.map((r) => [r.name, Number(r.rate_pct), r.invoiced_profit_cents === null ? null : Number(r.invoiced_profit_cents), Number(r.earned_cents)]))
      .toEqual([['Ana', 10, 2000, 300], ['Ben', 20, 4000, 800], ['Olga', 50, 0, 0]]);
    expect((await as(owner, `select id from public.sales_rep_details($1)`, [org])).length).toBe(3);
  });

  it('a rep sees only their own commission and rate, and no profit', async () => {
    const a = await summary(repA);
    expect(a.map((r) => [r.name, Number(r.rate_pct), r.invoiced_profit_cents])).toEqual([['Ana', 10, null]]);
    const lines = await as<{ profit_cents: string | null; earned_cents: string }>(repA, `select profit_cents, earned_cents from public.rep_commission_lines($1, $2, '2026-01-01', $3::date)`, [org, rA, D]);
    expect(lines.map((l) => [l.profit_cents, Number(l.earned_cents)])).toEqual([[null, 300]]);
    expect(await as(repA, `select * from public.rep_commission_lines($1, $2, '2026-01-01', $3::date)`, [org, rB, D])).toEqual([]);
    expect((await as<{ name: string; rate_pct: string }>(repA, `select name, rate_pct from public.sales_rep_details($1)`, [org])).map((r) => r.name)).toEqual(['Ana']);
    expect((await as(repA, `select rep_id from public.sales_rep_terms where organization_id = $1`, [org])).every((x) => x.rep_id === rA)).toBe(true);
    expect((await summary(repB)).map((r) => r.name)).toEqual(['Ben']);
    // Direct reads of rates are refused (column grants); names are fine.
    await expectDenied(as(repA, `select rate_pct from public.sales_reps where organization_id = $1`, [org]));
  });

  it('admins, managers, accountants and viewers see no commission, rates, terms or payouts', async () => {
    for (const u of [admin, mgr, acct, viewer]) {
      expect(await summary(u)).toEqual([]);
      expect(await as(u, `select * from public.sales_rep_details($1)`, [org])).toEqual([]);
      expect(await as(u, `select * from public.rep_commission_lines($1, $2, '2026-01-01', $3::date)`, [org, rA, D])).toEqual([]);
      expect(await as(u, `select rep_id from public.sales_rep_terms where organization_id = $1`, [org])).toEqual([]);
      expect(await as(u, `select id from public.commission_payouts where organization_id = $1`, [org])).toEqual([]);
      await expectDenied(as(u, `select rate_pct from public.sales_reps where organization_id = $1`, [org]));
      await expectDenied(as(u, `select public.save_sales_rep($1, null, $2::jsonb)`, [org, j({ name: 'X' })]));
    }
    // Managers can still see rep names to pick one on an order.
    expect((await as<{ name: string }>(mgr, `select name from public.sales_reps where organization_id = $1 order by name`, [org])).map((r) => r.name)).toEqual(['Ana', 'Ben', 'Olga']);
    expect(await as(viewer, `select name from public.sales_reps where organization_id = $1`, [org])).toEqual([]);
  });

  it('the owner can grant a member full commission access', async () => {
    const [{ id }] = await sys<{ id: string }>(`select id from public.memberships where organization_id = $1 and user_id = $2`, [org, acct.id]);
    await sys(`insert into public.member_permission_overrides (membership_id, organization_id, permission, granted) values ($1, $2, 'commissions.manage', true)`, [id, org]);
    expect((await summary(acct)).map((r) => r.name)).toEqual(['Ana', 'Ben', 'Olga']);
    await sys(`delete from public.member_permission_overrides where membership_id = $1`, [id]);
    expect(await summary(acct)).toEqual([]);
  });
});

describe('inactive reps get no credit (#193)', () => {
  it('a new order and invoice for a customer whose rep is inactive credit no rep', async () => {
    await as(owner, `select public.save_sales_rep($1, $2, $3::jsonb)`, [org, rOld, j({ name: 'Olga', rate_pct: 50, basis: 'sales', earn_on: 'invoiced', active: false })]);
    const o = await one(owner, `select public.save_sales_order($1, null, $2::jsonb) as r`, [org, j({ customer_id: cust2, lines: [{ item_id: item, qty: 1, price_cents: 300 }] })]);
    expect((await sys(`select rep_id from public.sales_orders where id = $1`, [o]))[0].rep_id).toBeNull();
    const inv = await one(acct, `select public.invoice_order($1, $2, $3::date) as r`, [org, o, D]);
    expect((await sys(`select rep_id from public.customer_invoices where id = $1`, [inv]))[0].rep_id).toBeNull();
  });

  it('an inactive rep logged in doesn’t credit themselves either', async () => {
    await as(owner, `select public.save_sales_rep($1, $2, $3::jsonb)`, [org, rA, j({ name: 'Ana', user_id: repA.id, rate_pct: 10, basis: 'sales', earn_on: 'invoiced', active: false })]);
    const o = await one(repA, `select public.save_sales_order($1, null, $2::jsonb) as r`, [org, j({ customer_id: cust, lines: [{ item_id: item, qty: 1, price_cents: 300 }] })]);
    // Falls back to the customer's (active) rep, Ben.
    expect((await sys(`select rep_id from public.sales_orders where id = $1`, [o]))[0].rep_id).toBe(rB);
    await as(owner, `select public.save_sales_rep($1, $2, $3::jsonb)`, [org, rA, j({ name: 'Ana', user_id: repA.id, rate_pct: 10, basis: 'sales', earn_on: 'invoiced', active: true })]);
  });
});

describe('payout guards (#194)', () => {
  it('repeating the same submit records one payout', async () => {
    const key = randomUUID();
    await payout(owner, rA, 100, key);
    await payout(owner, rA, 100, key);
    expect((await sys(`select count(*)::int as n from public.commission_payouts where rep_id = $1 and voided_at is null`, [rA]))[0].n).toBe(1);
  });


  it('a payout above what the rep is owed is refused', async () => {
    // Ana earned 300c and has 100c paid: 200c owed.
    await expectDenied(payout(owner, rA, 201, randomUUID()), /more than this rep is owed \(\$2\.00\)/);
    await payout(owner, rA, 200, randomUUID());
    await expectDenied(payout(owner, rA, 1, randomUUID()), /more than this rep is owed/);
    expect(Number((await summary(owner)).find((r) => r.name === 'Ana')!.balance_cents)).toBe(0);
  });

  it('only the owner (or a granted member) records or voids payouts', async () => {
    for (const u of [admin, mgr, acct, repA]) await expectDenied(payout(u, rB, 1, randomUUID()));
    const [{ id }] = await sys<{ id: string }>(`select id from public.commission_payouts where rep_id = $1 order by created_at limit 1`, [rA]);
    await expectDenied(as(admin, `select public.void_commission_payout($1, $2, 'x')`, [org, id]));
    await expectDenied(payout(owner, rA, 1, null as unknown as string), /refresh/);
  });

  it('reps see only their own payouts', async () => {
    expect((await as(repA, `select rep_id from public.commission_payouts where organization_id = $1`, [org])).length).toBe(2);
    expect(await as(repB, `select rep_id from public.commission_payouts where organization_id = $1`, [org])).toEqual([]);
  });
});

describe('payout key reuse (#201)', () => {
  it('the same key for a different rep, amount, date or method is refused, not reported as done', async () => {
    const key = randomUUID();
    const before = (await sys<{ n: number }>(`select count(*)::int as n from public.commission_payouts where organization_id = $1`, [org]))[0].n;
    const used = /already used for another payout/;
    await payout(owner, rB, 1, key);
    await expectDenied(payout(owner, rA, 1, key), used);
    await expectDenied(payout(owner, rB, 2, key), used);
    await expectDenied(as(owner, `select public.record_commission_payout($1, $2, $3::date, 1::bigint, 'cash', null, null, $4::uuid)`, [org, rB, D, key]), used);
    await expectDenied(as(owner, `select public.record_commission_payout($1, $2, ($3::date - 1), 1::bigint, 'check', null, null, $4::uuid)`, [org, rB, D, key]), used);
    // The identical submit still returns the original payout, and only that one row exists.
    const [first] = await sys<{ id: string }>(`select id from public.commission_payouts where idempotency_key = $1`, [key]);
    expect((await payout(owner, rB, 1, key))[0]).toEqual({ r: first.id });
    expect((await sys(`select count(*)::int as n from public.commission_payouts where organization_id = $1`, [org]))[0].n).toBe(before + 1);
  });
});
