import { afterAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, closeDb, expectDenied, type TestUser } from './helpers';
import { seedRetail, seedWholesale, type DemoDb } from '../../src/lib/demo/seed';

// Live demo sandboxes: a throwaway login + one made-up business per visit, deleted when the visit ends.
afterAll(closeDb);

const service = { kind: 'service' } as const;
const enc = (v: unknown) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
/** The seed, run as the sandbox login itself (RLS and RPC checks apply, as in the app). */
const dbAs = (u: TestUser): DemoDb => ({
  async rpc<T>(fn: string, args: Record<string, unknown>) {
    const keys = Object.keys(args);
    const rows = await as<{ r: T }>(u, `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, keys.map((k) => enc(args[k])));
    return rows[0].r;
  },
  async select<T>(table: string, cols: string, eq: Record<string, unknown>) {
    const keys = Object.keys(eq);
    return as<T>(u, `select ${cols} from public.${table} where ${keys.map((k, i) => `${k} = $${i + 1}`).join(' and ')}`, keys.map((k) => eq[k])) as Promise<T[]>;
  },
  async insert<T>(table: string, rows: Record<string, unknown>[], cols: string) {
    const names = Object.keys(rows[0]);
    return as<T>(u, `insert into public.${table} (${names.join(', ')}) select ${names.join(', ')} from jsonb_populate_recordset(null::public.${table}, $1) returning ${cols}`, [JSON.stringify(rows)]) as Promise<T[]>;
  },
});
const today = () => new Date().toISOString().slice(0, 10);

/** What the server does: a login marked demo_sandbox in app metadata (service role only), then its business. */
async function demoLogin(name = 'demo-visitor') {
  const u = await createUser(name);
  await sys(`update auth.users set raw_app_meta_data = '{"demo_sandbox": true}' where id = $1`, [u.id]);
  return u;
}
async function sandbox(u: TestUser, type: 'retail' | 'wholesale' = 'retail', minutes = 120) {
  const [{ id }] = await as<{ id: string }>(service, `select public.demo_sandbox_create($1, $2::public.business_type, 'Demo Retail · Bella Beauty Supply', 'Main St. store', $3) as id`, [u.id, type, minutes]);
  return id;
}

describe('live demo sandboxes', () => {
  it('only the server can create, list, mark or delete sandboxes', async () => {
    const u = await demoLogin();
    for (const actor of [u, { kind: 'anon' } as const]) {
      await expectDenied(as(actor as never, `select public.demo_sandbox_create($1, 'retail', 'X', null, 60)`, [u.id]));
      await expectDenied(as(actor as never, `select public.demo_sandbox_delete($1)`, [u.id]));
      await expectDenied(as(actor as never, `select * from public.demo_sandbox_expired(10)`));
      await expectDenied(as(actor as never, `select * from public.demo_sandbox_files($1)`, [u.id]));
      await expectDenied(as(actor as never, `select public.demo_sandbox_mark_seeded($1)`, [u.id]));
    }
  });

  it('refuses a normal login, a second sandbox for the same login, and odd lengths', async () => {
    const real = await createUser('real-owner');
    await expectDenied(sandbox(real), /not a demo login/);
    const u = await demoLogin();
    await expectDenied(sandbox(u, 'retail', 1), /invalid sandbox length/);
    await expectDenied(sandbox(u, 'retail', 600), /invalid sandbox length/);
    await sandbox(u);
    await expectDenied(sandbox(u), /already has a business/);
  });

  it('a sandbox is a waived, writable demo business owned by the visitor, and fills with the demo records', async () => {
    const u = await demoLogin();
    const org = await sandbox(u, 'retail');
    const [o] = await sys<{ is_demo: boolean; expires: boolean; type: string }>(
      `select is_demo, sandbox_expires_at between now() + interval '119 minutes' and now() + interval '121 minutes' as expires, business_type::text as type from public.organizations where id = $1`, [org]);
    expect(o).toEqual({ is_demo: true, expires: true, type: 'retail' });
    expect((await sys<{ w: boolean }>(`select private.org_is_writable($1) as w`, [org]))[0].w).toBe(true);
    expect((await as<{ role: string }>(u, `select role::text as role from public.memberships where organization_id = $1 and user_id = $2`, [org, u.id]))[0].role).toBe('owner');
    // The visitor can read the end time of their own sandbox (to show it).
    expect((await as<{ s: string | null }>(u, `select sandbox_expires_at::text as s from public.organizations where id = $1`, [org]))[0].s).not.toBeNull();
    // ...but can't change it, or turn their business into a non-demo.
    await expectDenied(as(u, `update public.organizations set sandbox_expires_at = null where id = $1`, [org]));
    await expectDenied(as(u, `update public.organizations set is_demo = false where id = $1`, [org]));

    await seedRetail(dbAs(u), org, today());
    await as(service, `select public.demo_sandbox_mark_seeded($1)`, [org]);
    const [c] = await sys<{ days: number; bills: number; seeded: boolean }>(`select
      (select count(*)::int from public.sales_days where organization_id = $1) as days,
      (select count(*)::int from public.bills where organization_id = $1) as bills,
      (select demo_seeded_at is not null from public.organizations where id = $1) as seeded`, [org]);
    expect(c.days).toBeGreaterThan(30);
    expect(c).toMatchObject({ bills: 9, seeded: true });
  });

  it('a wholesale sandbox fills too', async () => {
    const u = await demoLogin();
    const org = await sandbox(u, 'wholesale');
    await seedWholesale(dbAs(u), org, today());
    expect((await sys<{ n: number }>(`select count(*)::int as n from public.customer_invoices where organization_id = $1`, [org]))[0].n).toBe(7);
    // ...and deletes cleanly (orders, invoices, payments, stock moves, ledger).
    expect((await as<{ ok: boolean }>(service, `select public.demo_sandbox_delete($1) as ok`, [u.id]))[0].ok).toBe(true);
    expect(await sys(`select 1 from public.organizations where id = $1`, [org])).toEqual([]);
    expect(await sys(`select 1 from public.journal_lines where organization_id = $1`, [org])).toEqual([]);
  });

  it('every NO ACTION link between business tables can be deferred (so a whole business can be deleted)', async () => {
    const bad = await sys<{ c: string }>(`select c.conrelid::regclass::text || '.' || c.conname as c
      from pg_constraint c join pg_namespace n on n.oid = c.connamespace
     where c.contype = 'f' and n.nspname = 'public' and c.confdeltype = 'a' and not c.condeferrable
       and c.confrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)`);
    expect(bad).toEqual([]);
    // Still checked immediately in normal statements.
    const [{ d }] = await sys<{ d: boolean }>(`select bool_or(condeferred) as d from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace`);
    expect(d).toBe(false);
  });

  it('a demo login cannot create a real business or invite anyone', async () => {
    const u = await demoLogin();
    const org = await sandbox(u);
    await expectDenied(as(u, `select public.create_organization('Real Biz', 'retail')`), /live demo can.t create a business/);
    await expectDenied(as(u, `select * from public.invite_member($1, 'friend@example.test', 'viewer')`, [org]), /inviting people is turned off/);
    // Even after its business is gone (row kept until the login is deleted).
    await as(service, `select public.demo_sandbox_delete($1)`, [u.id]);
    await expectDenied(as(u, `select public.create_organization('Real Biz', 'retail')`), /live demo can.t create a business/);
    // A login only flagged in app metadata (sandbox not made yet) is refused as well.
    const fresh = await demoLogin();
    await expectDenied(as(fresh, `select public.create_organization('Real Biz', 'retail')`), /live demo can.t create a business/);
  });

  it('normal businesses and invitations are unaffected', async () => {
    const owner = await createUser('normal-owner');
    const org = await createOrg(owner, 'Normal Co');
    const [inv] = await as<{ token: string }>(owner, `select token from public.invite_member($1, 'someone@example.test', 'viewer')`, [org]);
    expect(inv.token).toBeTruthy();
  });

  it('deleting removes the whole sandbox (ledger, sales, bills) and lets the login be deleted; files are listed first', async () => {
    const u = await demoLogin();
    const org = await sandbox(u);
    await seedRetail(dbAs(u), org, today());
    await sys(`insert into storage.objects (bucket_id, name) values ('org-logos', $1), ('invoices', $2), ('item-images', $3)`, [`${org}/logo`, `${org}/inv/a.pdf`, `${org}/item/x.png`]);
    const files = await as<{ bucket_id: string; name: string }>(service, `select * from public.demo_sandbox_files($1) order by bucket_id`, [u.id]);
    expect(files.map((f) => f.bucket_id)).toEqual(['invoices', 'item-images', 'org-logos']);

    expect((await as<{ ok: boolean }>(service, `select public.demo_sandbox_delete($1) as ok`, [u.id]))[0].ok).toBe(true);
    expect(await sys(`select 1 from public.organizations where id = $1`, [org])).toEqual([]);
    expect(await sys(`select 1 from public.journal_lines where organization_id = $1`, [org])).toEqual([]);
    expect(await sys(`select 1 from public.sales_days where organization_id = $1`, [org])).toEqual([]);
    await sys(`delete from auth.users where id = $1`, [u.id]); // what auth.admin.deleteUser does
    expect(await sys(`select 1 from private.demo_sandboxes where user_id = $1`, [u.id])).toEqual([]);
    await sys(`delete from storage.objects where name like $1`, [`${org}/%`]);
  });

  it('can never delete a real business, even one the login is a member of', async () => {
    const owner = await createUser('real-owner-2');
    const real = await createOrg(owner, 'Real Co');
    const u = await demoLogin();
    const org = await sandbox(u);
    // Point the sandbox row at a real business (simulating a bug elsewhere): delete must still refuse.
    await sys(`update private.demo_sandboxes set organization_id = $2 where user_id = $1`, [u.id, real]);
    await as(service, `select public.demo_sandbox_delete($1)`, [u.id]);
    expect(await sys(`select 1 from public.organizations where id = $1`, [real])).toHaveLength(1);
    // A normal login is never a sandbox.
    expect((await as<{ ok: boolean }>(service, `select public.demo_sandbox_delete($1) as ok`, [owner.id]))[0].ok).toBe(false);
    expect(await sys(`select 1 from public.organizations where id = $1`, [real])).toHaveLength(1);
    await sys(`update private.demo_sandboxes set organization_id = $2 where user_id = $1`, [u.id, org]);
  });

  it('lists ended sandboxes for cleanup, and a sandbox past its end is read-only', async () => {
    const u = await demoLogin();
    const org = await sandbox(u);
    await sys(`update private.demo_sandboxes set expires_at = now() - interval '1 minute' where user_id = $1`, [u.id]);
    await sys(`update public.feature_overrides set expires_at = now() - interval '1 minute' where organization_id = $1`, [org]);
    const ended = (await as<{ user_id: string }>(service, `select user_id from public.demo_sandbox_expired(500)`)).map((r) => r.user_id);
    expect(ended).toContain(u.id);
    expect((await sys<{ w: boolean }>(`select private.org_is_writable($1) as w`, [org]))[0].w).toBe(false);
  });

  it('#293: a sandbox leaves no audit rows, before or after it is deleted; real businesses keep theirs', async () => {
    for (const type of ['retail', 'wholesale'] as const) {
      const u = await demoLogin();
      const org = await sandbox(u, type);
      await (type === 'retail' ? seedRetail : seedWholesale)(dbAs(u), org, today());
      const count = async () => (await sys<{ n: number }>(`select count(*)::int as n from public.audit_logs where organization_id = $1`, [org]))[0].n;
      expect(await count()).toBe(0);
      await as(service, `select public.demo_sandbox_delete($1)`, [u.id]);
      await sys(`delete from auth.users where id = $1`, [u.id]);
      expect(await count()).toBe(0);
    }
    // A real business: rows are written, and still can't be deleted.
    const owner = await createUser('audited-owner');
    const real = await createOrg(owner, 'Audited Co');
    await as(owner, `select * from public.invite_member($1, 'audit@example.test', 'viewer')`, [real]);
    expect((await sys<{ n: number }>(`select count(*)::int as n from public.audit_logs where organization_id = $1`, [real]))[0].n).toBeGreaterThan(0);
    await expectDenied(sys(`delete from public.audit_logs where organization_id = $1`, [real]), /append-only/);
    // The purge flag is per transaction: a later statement writes real rows again.
    expect((await sys<{ s: string | null }>(`select nullif(current_setting('rn.demo_purge', true), '') as s`))[0].s).toBeNull();
  });

  it('sweeps a demo login whose sandbox was never made (server stopped between the two steps)', async () => {
    const u = await demoLogin('never-made');
    let ids = (await as<{ user_id: string }>(service, `select user_id from public.demo_sandbox_expired(500)`)).map((r) => r.user_id);
    expect(ids).not.toContain(u.id); // too new: may still be being made
    await sys(`update auth.users set created_at = now() - interval '11 minutes' where id = $1`, [u.id]);
    ids = (await as<{ user_id: string }>(service, `select user_id from public.demo_sandbox_expired(500)`)).map((r) => r.user_id);
    expect(ids).toContain(u.id);
    // A normal login is never listed, however old.
    const real = await createUser('old-real');
    await sys(`update auth.users set created_at = now() - interval '30 days' where id = $1`, [real.id]);
    ids = (await as<{ user_id: string }>(service, `select user_id from public.demo_sandbox_expired(500)`)).map((r) => r.user_id);
    expect(ids).not.toContain(real.id);
  });
});
