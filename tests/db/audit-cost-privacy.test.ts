import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, closeDb, type TestUser } from './helpers';

// PM follow-up on #79: audit rows for wholesale items, orders and invoices carry cost_cents. A member with
// audit.view but no cost permission (private.ws_cost_visible) must not read cost there.
let owner: TestUser, acct: TestUser, viewer: TestUser;
let org: string, item: string;
const j = (v: unknown) => JSON.stringify(v);
const one = async (u: TestUser, sql: string, args: unknown[]) => (await as<{ r: string }>(u, sql, args))[0].r;
const rows = (u: TestUser) => as<{ target_type: string; action: string; metadata: unknown }>(u,
  `select target_type, action, metadata from public.audit_logs where organization_id = $1 and target_type in ('items', 'sales_orders', 'customer_invoices') order by id`, [org]);

beforeAll(async () => {
  owner = await createUser('acp-owner'); acct = await createUser('acp-acct'); viewer = await createUser('acp-viewer');
  org = await createOrg(owner, 'Audit Cost Wholesale', 'wholesale');
  await addMember(owner, org, acct, 'accountant');
  await addMember(owner, org, viewer, 'viewer');
  // The owner gives the viewer the audit log, but nothing that shows cost.
  const [{ id }] = await sys<{ id: string }>(`select id from public.memberships where organization_id = $1 and user_id = $2`, [org, viewer.id]);
  await sys(`insert into public.member_permission_overrides (membership_id, organization_id, permission, granted) values ($1, $2, 'audit.view', true)`, [id, org]);
  item = await one(owner, `select public.save_item($1, null, $2::jsonb) as r`, [org, j({ name: 'Braid', cost_cents: 123457, price_cents: 300, qty: 100 })]);
  const cust = await one(owner, `select public.save_customer($1, null, $2::jsonb) as r`, [org, j({ name: 'Corner Mart', terms: 30 })]);
  const o = await one(owner, `select public.save_sales_order($1, null, $2::jsonb) as r`, [org, j({ customer_id: cust, lines: [{ item_id: item, qty: 2, price_cents: 300 }] })]);
  const d = (await sys<{ d: string }>(`select private.org_today($1)::text as d`, [org]))[0].d;
  await as(owner, `select public.invoice_order($1, $2, $3::date)`, [org, o, d]);
  // A price-only change: history without cost.
  await sys(`update public.items set price_cents = 350 where id = $1`, [item]);
});
afterAll(closeDb);

describe('cost in the audit log', () => {
  it('the test viewer has audit.view and no cost permission', async () => {
    const p = (await as<{ p: string[] }>(viewer, `select public.my_permissions($1) as p`, [org]))[0].p;
    expect(p).toContain('audit.view');
    expect((await as<{ v: boolean }>(viewer, `select private.ws_cost_visible($1) as v`, [org]))[0].v).toBe(false);
  });

  it('the owner and the accountant see item, order and invoice history with cost', async () => {
    for (const u of [owner, acct]) {
      const r = await rows(u);
      expect(new Set(r.map((x) => x.target_type))).toEqual(new Set(['items', 'sales_orders', 'customer_invoices']));
      expect(JSON.stringify(r)).toContain('123457');
    }
  });

  it('a member without cost permission sees no cost anywhere in the audit log, but keeps cost-free history', async () => {
    const r = await rows(viewer);
    expect(r.map((x) => x.action)).toContain('items.update');
    expect(JSON.stringify(r)).not.toContain('cost_cents');
    const all = JSON.stringify(await as(viewer, `select metadata from public.audit_logs where organization_id = $1`, [org]));
    expect(all).not.toContain('123457');
    // A cost change is hidden too.
    await sys(`update public.items set cost_cents = 999 where id = $1`, [item]);
    expect(JSON.stringify(await rows(viewer))).not.toContain('cost_cents');
    expect(JSON.stringify(await rows(owner))).toContain('"to": 999'.replace(': ', ':'));
  });
});
