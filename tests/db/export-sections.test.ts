import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, closeDb, type TestUser } from './helpers';
import { EXPORT_SECTIONS, COST_PERMS, COMMISSION_PERMS, allowedSection, type ExportSection } from '../../src/lib/export/sections';
import { ROLE_DEFAULTS, type MemberRole, type Permission } from '../../src/lib/auth/permissions';

// D5 (#79): the data export covers the whole business, stays inside the session org, and a role only gets the
// sections (and cost / commission fields) it can already see in the app.
let owner: TestUser, admin: TestUser, acct: TestUser, mgr: TestUser, viewer: TestUser, rep: TestUser, outsider: TestUser;
let org: string, other: string;
const mine = new Map<TestUser, string>();
const j = (v: unknown) => JSON.stringify(v);
const one = async (u: TestUser, sql: string, args: unknown[]) => (await as<{ r: string }>(u, sql, args))[0].r;
// The query the route sends through PostgREST for a section, as SQL.
const sectionSql = (s: ExportSection) => `select ${s.columns} from public.${s.table} where organization_id = $1 order by ${s.order.join(', ')}`;
const perms = (role: MemberRole, extra: Permission[] = []) => new Set<Permission>([...ROLE_DEFAULTS[role], ...extra]);

async function seed(u: TestUser, o: string, tag: string) {
  const cust = await one(u, `select public.save_customer($1, null, $2::jsonb) as r`, [o, j({ name: `${tag} Mart`, terms: 30 })]);
  const item = await one(u, `select public.save_item($1, null, $2::jsonb) as r`, [o, j({ name: `${tag} Braid`, cost_cents: 250, price_cents: 400, qty: 100 })]);
  const rep = await one(u, `select public.save_sales_rep($1, null, $2::jsonb) as r`, [o, j({ name: `${tag} Rep`, rate_pct: 10, basis: 'sales', earn_on: 'invoiced' })]);
  await as(u, `select public.set_customer_rep($1, $2, $3)`, [o, cust, rep]);
  const order = await one(u, `select public.save_sales_order($1, null, $2::jsonb) as r`, [o, j({ customer_id: cust, lines: [{ item_id: item, qty: 2, price_cents: 400 }] })]);
  const d = (await sys<{ d: string }>(`select private.org_today($1)::text as d`, [o]))[0].d;
  await as(u, `select public.invoice_order($1, $2, $3::date)`, [o, order, d]);
  await as(u, `select public.record_commission_payout($1, $2, $3::date, 80, 'check', null, null, gen_random_uuid()) as r`, [o, rep, d]);
  const emp = await one(u, `select public.save_employee($1, null, $2, 'Cashier', null, '2026-01-01', null, true, null, null, $3::jsonb) as r`,
    [o, `${tag} Staff`, j({ pay_type: 'hourly', rate_cents: 1500, weekly_hours: 20 })]);
  await as(u, `select public.add_advance($1, $2, '2026-11-03', 5000, 'Rent help') as r`, [o, emp]);
  await as(u, `select public.save_partners($1, $2::jsonb)`, [o, j([{ name: `${tag} Partner`, pct: 100 }])]);
  await as(u, `select public.set_bill_budget($1, null, 300000)`, [o]);
  await as(u, `select public.save_maintenance_task($1, null, $2::jsonb) as r`, [o, j({ name: `${tag} Filters`, every_n: 1, every_unit: 'months' })]);
}

beforeAll(async () => {
  owner = await createUser('ex-owner'); admin = await createUser('ex-admin'); acct = await createUser('ex-acct');
  mgr = await createUser('ex-mgr'); viewer = await createUser('ex-viewer'); rep = await createUser('ex-rep'); outsider = await createUser('ex-out');
  org = await createOrg(owner, 'Export Both', 'both');
  other = await createOrg(outsider, 'Export Other', 'both');
  mine.set(admin, await addMember(owner, org, admin, 'admin'));
  mine.set(acct, await addMember(owner, org, acct, 'accountant'));
  const mMgr = await addMember(owner, org, mgr, 'manager');
  const mViewer = await addMember(owner, org, viewer, 'viewer');
  mine.set(mgr, mMgr); mine.set(viewer, mViewer);
  await addMember(owner, org, rep, 'sales_rep');
  // The owner can let a manager or viewer export; that must not widen what else they see.
  await as(owner, `select public.set_member_permission($1, 'data.export', true)`, [mMgr]);
  await as(owner, `select public.set_member_permission($1, 'data.export', true)`, [mViewer]);
  await seed(owner, org, 'A');
  await seed(outsider, other, 'B');
});
afterAll(closeDb);

describe('export sections (D5)', () => {
  it('covers every tenant table except the ones left out on purpose', async () => {
    const tenant = (await sys<{ t: string }>(
      `select table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'organization_id'`)).map((r) => r.t);
    // Exported by the route's own queries (before D5).
    const older = ['organizations', 'locations', 'memberships', 'subscriptions', 'subscription_events', 'audit_logs', 'accounts', 'accounting_periods',
      'journal_entries', 'journal_lines', 'vendors', 'bills', 'bill_lines', 'bill_payments', 'sales_days', 'sales_day_categories', 'sales_import_batches',
      'bill_payment_voids', 'bank_import_batches', 'bank_lines', 'recurring_bills', 'sales_reps'];
    // Not the business's records: Stripe ids/checkout state, invite tokens, import bookkeeping, per-user layout and menu order, platform tables.
    const excluded = ['billing_accounts', 'invitations', 'import_keys', 'import_runs', 'overview_layouts', 'nav_preferences', 'feature_overrides',
      'support_access_grants', 'trial_claims'];
    const covered = new Set([...older, ...excluded, ...EXPORT_SECTIONS.map((s) => s.table)]);
    expect(tenant.filter((t) => !covered.has(t)).sort()).toEqual([]);
    expect(new Set(EXPORT_SECTIONS.map((s) => s.key)).size).toBe(EXPORT_SECTIONS.length);
  });

  it('the owner reads every section without a grant error, and only their own org', async () => {
    for (const s of EXPORT_SECTIONS) {
      expect(allowedSection(s, (p) => perms('owner').has(p)), s.key).toBe(true);
      await as(owner, sectionSql(s), [org]); // throws on a column that isn't granted
      // Another business's id gets nothing back, even though that business has rows.
      expect(await as(owner, sectionSql(s), [other]), `${s.key} leaks the other org`).toEqual([]);
    }
    for (const t of ['items', 'customers', 'sales_orders', 'customer_invoices', 'commission_payouts', 'employees', 'employee_pay', 'partners', 'bill_budgets', 'maintenance_tasks']) {
      const s = EXPORT_SECTIONS.find((x) => x.table === t)!;
      expect((await as(owner, sectionSql(s), [org])).length, t).toBeGreaterThan(0);
    }
    expect((await as(owner, `select * from public.item_costs($1)`, [other]))).toEqual([]);
    expect((await as(owner, `select * from public.sales_rep_details($1)`, [other]))).toEqual([]);
  });

  const cases: [string, () => TestUser, MemberRole, Permission[]][] = [
    ['admin', () => admin, 'admin', []],
    ['accountant', () => acct, 'accountant', []],
    ['manager allowed to export', () => mgr, 'manager', ['data.export']],
    ['viewer allowed to export', () => viewer, 'viewer', ['data.export']],
  ];
  for (const [label, user, role, extra] of cases) {
    it(`${label}: a section the role can't see is null, and the database gives it nothing anyway`, async () => {
      const has = (p: Permission) => perms(role, extra).has(p);
      for (const s of EXPORT_SECTIONS) {
        let rows: Record<string, unknown>[] = await as(user(), sectionSql(s), [org]).catch(() => []); // a refused column counts as nothing
        // Everyone may read their own membership's store list and permission overrides.
        if (s.table.startsWith('member_')) rows = rows.filter((r) => r.membership_id !== mine.get(user()));
        if (!allowedSection(s, has)) expect(rows, `${label} pulled ${s.key}`).toEqual([]);
        else {
          // Allowed sections must not hit a grant error, and must get what the owner gets (no store limits here),
          // so the gate never shows an empty list where the database would refuse.
          const got = await as(user(), sectionSql(s), [org]);
          expect(got.length, `${label} ${s.key}`).toBe((await as(owner, sectionSql(s), [org])).length);
        }
      }
      const costs = await as(user(), `select * from public.item_costs($1)`, [org]);
      expect(costs.length > 0, `${label} item cost`).toBe(allowedSection({ perms: COST_PERMS }, has));
      const reps = await as(user(), `select * from public.sales_rep_details($1)`, [org]);
      expect(reps, `${label} rep rates`).toEqual([]);
      expect(allowedSection({ perms: COMMISSION_PERMS }, has), `${label} commission gate`).toBe(false);
    });
  }

  it('payroll and partner sections are only for roles that already see them', () => {
    const key = (k: string) => EXPORT_SECTIONS.find((s) => s.key === k)!;
    const mgrHas = (p: Permission) => perms('manager', ['data.export']).has(p);
    for (const k of ['employee_pay', 'pay_runs', 'pay_run_lines', 'employee_advances', 'partners', 'distributions', 'profit_months'])
      expect(allowedSection(key(k), mgrHas), k).toBe(false);
    const acctHas = (p: Permission) => perms('accountant').has(p);
    for (const k of ['employee_pay', 'partners', 'customer_invoices', 'customer_invoice_lines']) expect(allowedSection(key(k), acctHas), k).toBe(true);
    for (const k of ['sales_rep_terms', 'commission_payouts', 'sales_orders']) expect(allowedSection(key(k), acctHas), k).toBe(false);
  });
});
