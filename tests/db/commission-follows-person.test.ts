import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, closeDb, type TestUser } from './helpers';

// Commission follows the person, not the role (PM on #79): a manager who also sells sees their own
// commission, rate and payouts, and nobody else's. Without a rep record a manager still sees none.
let owner: TestUser, mgr: TestUser, mgr2: TestUser, repA: TestUser;
let org: string, rMgr: string, rA: string, D: string;
const j = (v: unknown) => JSON.stringify(v);
const one = async (u: TestUser, sql: string, args: unknown[]) => (await as<{ r: string }>(u, sql, args))[0].r;
const summary = (u: TestUser) => as<{ rep_id: string; name: string; invoiced_profit_cents: string | null; earned_cents: string }>(u,
  `select rep_id, name, invoiced_profit_cents, earned_cents from public.rep_commission_summary($1, '2026-01-01'::date, $2::date)`, [org, D]);
const perms = async (u: TestUser) => (await as<{ p: string[] }>(u, `select public.my_permissions($1) as p`, [org]))[0].p;

beforeAll(async () => {
  owner = await createUser('cfp-owner'); mgr = await createUser('cfp-mgr'); mgr2 = await createUser('cfp-mgr2'); repA = await createUser('cfp-repa');
  org = await createOrg(owner, 'Follows Person Wholesale', 'wholesale');
  await addMember(owner, org, mgr, 'manager');
  await addMember(owner, org, mgr2, 'manager');
  await addMember(owner, org, repA, 'sales_rep');
  rMgr = await one(owner, `select public.save_sales_rep($1, null, $2::jsonb) as r`, [org, j({ name: 'Maya (manager)', user_id: mgr.id, rate_pct: 10, basis: 'sales', earn_on: 'invoiced', notes: 'mgr private note' })]);
  rA = await one(owner, `select public.save_sales_rep($1, null, $2::jsonb) as r`, [org, j({ name: 'Ana', user_id: repA.id, rate_pct: 20, basis: 'sales', earn_on: 'invoiced' })]);
  const item = await one(owner, `select public.save_item($1, null, $2::jsonb) as r`, [org, j({ name: 'Braid', cost_cents: 100, price_cents: 300, qty: 1000 })]);
  D = (await sys<{ d: string }>(`select private.org_today($1)::text as d`, [org]))[0].d;
  for (const [rep, n] of [[rMgr, 'Shop M'], [rA, 'Shop A']] as const) {
    const c = await one(owner, `select public.save_customer($1, null, $2::jsonb) as r`, [org, j({ name: n, terms: 30 })]);
    await as(owner, `select public.set_customer_rep($1, $2, $3)`, [org, c, rep]);
    const o = await one(owner, `select public.save_sales_order($1, null, $2::jsonb) as r`, [org, j({ customer_id: c, lines: [{ item_id: item, qty: 10, price_cents: 300 }] })]);
    await as(owner, `select public.invoice_order($1, $2, $3::date)`, [org, o, D]);
  }
  await as(owner, `select public.record_commission_payout($1, $2, $3::date, 100::bigint, 'check', null, 'mgr payout', gen_random_uuid())`, [org, rMgr, D]);
  await as(owner, `select public.record_commission_payout($1, $2, $3::date, 200::bigint, 'check', null, 'ana payout', gen_random_uuid())`, [org, rA, D]);
});
afterAll(closeDb);

describe('commission follows the person', () => {
  it('a manager who sells sees their own commission, with no profit, and nobody else’s', async () => {
    const rows = await summary(mgr);
    expect(rows.map((r) => [r.name, Number(r.earned_cents), r.invoiced_profit_cents])).toEqual([['Maya (manager)', 300, null]]);
    expect((await as(mgr, `select * from public.rep_commission_lines($1, $2, '2026-01-01'::date, $3::date)`, [org, rMgr, D])).length).toBe(1);
    expect(await as(mgr, `select * from public.rep_commission_lines($1, $2, '2026-01-01'::date, $3::date)`, [org, rA, D])).toEqual([]);
    const details = await as<{ id: string; notes: string | null }>(mgr, `select id, notes from public.sales_rep_details($1)`, [org]);
    expect(details).toEqual([{ id: rMgr, notes: null }]);
    const pays = await as<{ note: string }>(mgr, `select note from public.commission_payouts where organization_id = $1`, [org]);
    expect(pays.map((p) => p.note)).toEqual(['mgr payout']);
    expect((await as(mgr, `select rep_id from public.sales_rep_terms where organization_id = $1`, [org])).map((r) => r.rep_id)).toEqual([rMgr]);
  });

  it('the app sees commissions.view for anyone with an active rep record, and only them', async () => {
    expect(await perms(mgr)).toContain('commissions.view');
    expect(await perms(mgr)).not.toContain('commissions.manage');
    expect(await perms(mgr2)).not.toContain('commissions.view');
    expect(await perms(repA)).toContain('commissions.view');
  });

  it('a manager with no rep record still sees no commission', async () => {
    expect(await summary(mgr2)).toEqual([]);
    expect(await as(mgr2, `select id from public.sales_rep_details($1)`, [org])).toEqual([]);
    expect(await as(mgr2, `select id from public.commission_payouts where organization_id = $1`, [org])).toEqual([]);
  });

  it('a deactivated rep record or a removed membership turns it off', async () => {
    await sys(`update public.sales_reps set is_active = false where id = $1`, [rMgr]);
    expect(await summary(mgr)).toEqual([]);
    expect(await perms(mgr)).not.toContain('commissions.view');
    await sys(`update public.sales_reps set is_active = true where id = $1`, [rMgr]);
    await sys(`update public.memberships set status = 'disabled' where organization_id = $1 and user_id = $2`, [org, mgr.id]);
    expect(await summary(mgr)).toEqual([]);
    await sys(`update public.memberships set status = 'active' where organization_id = $1 and user_id = $2`, [org, mgr.id]);
    expect((await summary(mgr)).length).toBe(1);
  });

  it('an explicit "View commissions" deny on the Team page still turns it off (#211)', async () => {
    const [{ id }] = await sys<{ id: string }>(`select id from public.memberships where organization_id = $1 and user_id = $2`, [org, mgr.id]);
    await sys(`insert into public.member_permission_overrides (membership_id, organization_id, permission, granted) values ($1, $2, 'commissions.view', false)`, [id, org]);
    expect(await summary(mgr)).toEqual([]);
    expect(await perms(mgr)).not.toContain('commissions.view');
    expect(await as(mgr, `select id from public.commission_payouts where organization_id = $1`, [org])).toEqual([]);
    expect(await as(mgr, `select id from public.audit_logs where organization_id = $1 and target_type in ('sales_rep_terms', 'commission_payouts')`, [org])).toEqual([]);
    await sys(`delete from public.member_permission_overrides where membership_id = $1`, [id]);
    expect((await summary(mgr)).length).toBe(1);
  });

  it('the owner still sees every rep', async () => {
    expect((await summary(owner)).map((r) => r.name).sort()).toEqual(['Ana', 'Maya (manager)']);
  });
});
