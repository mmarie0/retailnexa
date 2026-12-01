import { afterAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, closeDb } from './helpers';

// Launch checklist (#79): the onboarding happy path for each business type, as the onboarding
// form calls it (create_organization as the signed-in person, nothing else). Billing state is
// covered elsewhere (#199, trial claims), so this only checks what onboarding itself sets up.
afterAll(closeDb);

const TYPES = [
  { type: 'retail', kind: 'store' },
  { type: 'wholesale', kind: 'warehouse' },
  { type: 'both', kind: 'store' },
] as const;

describe('onboarding: a new business of each type (#79)', () => {
  for (const { type, kind } of TYPES) {
    it(`${type}: owner membership, a first ${kind}, an audit entry, and only the owner can see it`, async () => {
      const owner = await createUser(`onboard-${type}`);
      const [{ id }] = await as<{ id: string }>(owner,
        `select public.create_organization($1, $2::public.business_type, $3, 'America/Chicago') as id`,
        [`  ${type} Test Co  `, type, `Main ${kind}`]);

      // What the owner reads back through RLS, as the app does right after onboarding.
      const orgs = await as<{ id: string; name: string; business_type: string; timezone: string }>(owner,
        `select id, name, business_type, timezone from public.organizations`);
      expect(orgs).toEqual([{ id, name: `${type} Test Co`, business_type: type, timezone: 'America/Chicago' }]);

      const members = await sys<{ user_id: string; role: string; status: string }>(
        `select user_id, role, status from public.memberships where organization_id = $1`, [id]);
      expect(members).toEqual([{ user_id: owner.id, role: 'owner', status: 'active' }]);

      const locs = await as<{ name: string; kind: string; timezone: string }>(owner,
        `select name, kind, timezone from public.locations where organization_id = $1`, [id]);
      expect(locs).toEqual([{ name: `Main ${kind}`, kind, timezone: 'America/Chicago' }]);

      const audit = await sys<{ actor_user_id: string; metadata: { business_type: string } }>(
        `select actor_user_id, metadata from public.audit_logs where organization_id = $1 and action = 'organization.created'`, [id]);
      expect(audit).toEqual([{ actor_user_id: owner.id, metadata: { business_type: type } }]);

      // Another signed-in person sees nothing of it.
      const other = await createUser(`onboard-${type}-other`);
      const seen = await as(other, `select id from public.organizations where id = $1`, [id]);
      expect(seen).toEqual([]);
    });
  }

  it('the first location takes the business name when none is given', async () => {
    const owner = await createUser('onboard-default-loc');
    const [{ id }] = await as<{ id: string }>(owner, `select public.create_organization('Corner Depot', 'wholesale'::public.business_type) as id`);
    const locs = await as<{ name: string; kind: string; timezone: string }>(owner, `select name, kind, timezone from public.locations where organization_id = $1`, [id]);
    expect(locs).toEqual([{ name: 'Corner Depot', kind: 'warehouse', timezone: 'America/New_York' }]);
  });
});
