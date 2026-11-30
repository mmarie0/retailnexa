import { afterAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, expectDenied, closeDb } from './helpers';

afterAll(closeDb);

// #188: a demo is only "done" once its seed finished; only the owning superadmin can say so.
describe('demo seed status', () => {
  it('only the owning superadmin marks a demo seeded, and tenants cannot set it', async () => {
    const sa = await createUser('demo-seed-sa');
    await sys(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [sa.id]);
    await sys(`insert into public.platform_admins (user_id, role) values ($1, 'superadmin')`, [sa.id]);
    const saa = { ...sa, aal: 'aal2' as const };
    const owner = await createUser('demo-seed-owner');
    const org = await createOrg(owner, 'Real Shop', 'retail');
    const demo = await createOrg(sa, 'Demo Retail', 'retail');

    // Not a demo yet: refused.
    await expectDenied(as(saa, `select public.admin_mark_demo_seeded($1)`, [demo]), /not a demo/);
    await as(saa, `select public.admin_mark_demo($1)`, [demo]);
    expect((await sys(`select demo_seeded_at from public.organizations where id = $1`, [demo]))[0].demo_seeded_at).toBeNull();

    // A tenant owner can't mark anything; a superadmin can't mark a business they don't own.
    await expectDenied(as(owner, `select public.admin_mark_demo_seeded($1)`, [org]));
    await expectDenied(as(saa, `select public.admin_mark_demo_seeded($1)`, [org]), /own the demo/);
    await expectDenied(as(owner, `update public.organizations set demo_seeded_at = now() where id = $1`, [org]));

    await as(saa, `select public.admin_mark_demo_seeded($1)`, [demo]);
    expect((await sys(`select demo_seeded_at from public.organizations where id = $1`, [demo]))[0].demo_seeded_at).not.toBeNull();
    const audit = await sys(`select action from public.audit_logs where organization_id = $1 and action = 'organization.demo_seeded'`, [demo]);
    expect(audit).toHaveLength(1);
    expect((await sys(`select demo_seeded_at from public.organizations where id = $1`, [org]))[0].demo_seeded_at).toBeNull();
  });

  it('nobody but authenticated users may execute it', async () => {
    const rows = await sys<{ anon: boolean; pub: boolean }>(`select has_function_privilege('anon', 'public.admin_mark_demo_seeded(uuid)', 'execute') as anon,
      exists (select 1 from information_schema.routine_privileges where routine_name = 'admin_mark_demo_seeded' and grantee = 'PUBLIC') as pub`);
    expect(rows[0]).toEqual({ anon: false, pub: false });
  });
});
