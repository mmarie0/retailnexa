import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, closeDb, type TestUser } from './helpers';

// #200: audit_logs rows for reps, rep terms and payouts carry rates, contacts, notes and amounts.
// Only a commission admin (owner, or a member granted commissions.manage) may read them.
let owner: TestUser, admin: TestUser, acct: TestUser, mgr: TestUser, rep: TestUser;
let org: string;
const j = (v: unknown) => JSON.stringify(v);
const one = async (u: TestUser, sql: string, args: unknown[]) => (await as<{ r: string }>(u, sql, args))[0].r;
const COMMISSION = ['commission_payouts', 'sales_rep_terms', 'sales_reps'];
const auditTypes = async (u: TestUser) =>
  [...new Set((await as<{ target_type: string }>(u, `select target_type from public.audit_logs where organization_id = $1`, [org])).map((r) => r.target_type))].sort();
const commissionRows = (u: TestUser) =>
  as<{ metadata: unknown }>(u, `select metadata from public.audit_logs where organization_id = $1 and target_type = any($2)`, [org, COMMISSION]);

beforeAll(async () => {
  owner = await createUser('cap-owner'); admin = await createUser('cap-admin'); acct = await createUser('cap-acct');
  mgr = await createUser('cap-mgr'); rep = await createUser('cap-rep');
  org = await createOrg(owner, 'Audit Privacy Wholesale', 'wholesale');
  await addMember(owner, org, admin, 'admin');
  await addMember(owner, org, acct, 'accountant');
  await addMember(owner, org, mgr, 'manager');
  await addMember(owner, org, rep, 'sales_rep');
  const r = await one(owner, `select public.save_sales_rep($1, null, $2::jsonb) as r`, [org,
    j({ name: 'Ana', user_id: rep.id, email: 'ana@example.com', phone: '555-0100', notes: 'secret note', rate_pct: 12.5, basis: 'sales', earn_on: 'invoiced' })]);
  // A rate change (update + new terms row) and a payout against a real balance.
  await as(owner, `select public.save_sales_rep($1, $2, $3::jsonb)`, [org, r,
    j({ name: 'Ana', user_id: rep.id, email: 'ana@example.com', phone: '555-0100', notes: 'secret note', rate_pct: 15, basis: 'sales', earn_on: 'invoiced' })]);
  const cust = await one(owner, `select public.save_customer($1, null, $2::jsonb) as r`, [org, j({ name: 'Corner Mart', terms: 30 })]);
  await as(owner, `select public.set_customer_rep($1, $2, $3)`, [org, cust, r]);
  const item = await one(owner, `select public.save_item($1, null, $2::jsonb) as r`, [org, j({ name: 'Braid', cost_cents: 100, price_cents: 300, qty: 100 })]);
  const o = await one(owner, `select public.save_sales_order($1, null, $2::jsonb) as r`, [org, j({ customer_id: cust, lines: [{ item_id: item, qty: 10, price_cents: 300 }] })]);
  const d = (await sys<{ d: string }>(`select private.org_today($1)::text as d`, [org]))[0].d;
  await as(owner, `select public.invoice_order($1, $2, $3::date)`, [org, o, d]);
  await as(owner, `select public.record_commission_payout($1, $2, $3::date, 100::bigint, 'check', 'ref-1', 'paid early', gen_random_uuid())`, [org, r, d]);
});
afterAll(closeDb);

describe('commission rows in the audit log (#200)', () => {
  it('the owner sees rep, terms and payout history', async () => {
    expect(await auditTypes(owner)).toEqual(expect.arrayContaining(COMMISSION));
    const text = JSON.stringify(await commissionRows(owner));
    expect(text).toContain('secret note');
    expect(text).toContain('ana@example.com');
  });

  it('admins and accountants keep the rest of the audit log but get no commission rows', async () => {
    for (const u of [admin, acct]) {
      const types = await auditTypes(u);
      expect(types).toEqual(expect.arrayContaining(['customers', 'items']));
      expect(types.filter((t) => COMMISSION.includes(t))).toEqual([]);
      expect(await commissionRows(u)).toEqual([]);
      // Nothing about the rep leaks through any other row they can read either.
      const all = JSON.stringify(await as(u, `select metadata from public.audit_logs where organization_id = $1`, [org]));
      for (const secret of ['secret note', 'ana@example.com', '555-0100', 'paid early', 'rate_pct']) expect(all).not.toContain(secret);
    }
  });

  it('managers read no commission audit rows', async () => {
    expect(await commissionRows(mgr)).toEqual([]);
  });

  it('the rep reads the history of their own terms and payouts, but not the rep record with its notes (#79 follow-up)', async () => {
    const types = [...new Set((await as<{ target_type: string }>(rep, `select target_type from public.audit_logs where organization_id = $1`, [org])).map((r) => r.target_type))].sort();
    expect(types).toEqual(['commission_payouts', 'sales_rep_terms']);
    const text = JSON.stringify(await commissionRows(rep));
    expect(text).toContain('paid early');
    expect(text).not.toContain('secret note');
    // Another rep's rows stay hidden: a second rep with their own payout sees only their own.
    const other = await createUser('cap-rep2');
    await addMember(owner, org, other, 'sales_rep');
    const r2 = await one(owner, `select public.save_sales_rep($1, null, $2::jsonb) as r`, [org, j({ name: 'Bo', user_id: other.id, rate_pct: 5, basis: 'sales', earn_on: 'invoiced' })]);
    const mine = await as<{ target_id: string }>(other, `select target_id from public.audit_logs where organization_id = $1`, [org]);
    expect(mine.length).toBe(1);
    expect((await sys<{ rep_id: string }>(`select rep_id from public.sales_rep_terms where id = $1`, [mine[0].target_id]))[0].rep_id).toBe(r2);
    expect(JSON.stringify(await commissionRows(other))).not.toContain('paid early');
  });

  it('a member the owner grants commissions.manage sees them', async () => {
    const [{ id }] = await sys<{ id: string }>(`select id from public.memberships where organization_id = $1 and user_id = $2`, [org, acct.id]);
    await sys(`insert into public.member_permission_overrides (membership_id, organization_id, permission, granted) values ($1, $2, 'commissions.manage', true)`, [id, org]);
    expect((await auditTypes(acct)).filter((t) => COMMISSION.includes(t))).toEqual(COMMISSION);
    await sys(`delete from public.member_permission_overrides where membership_id = $1`, [id]);
    expect(await commissionRows(acct)).toEqual([]);
  });
});
