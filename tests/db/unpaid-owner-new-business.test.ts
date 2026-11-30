import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, setSubscription, verifyMfa, closeDb, type TestUser } from './helpers';

// #199: another business only when every business you own is paid, trialing, in grace, or waived.
let sa: TestUser;
const UNPAID = /finish setting up billing for your other business/;
const create = (u: TestUser, name: string) => as<{ id: string }>(u, `select public.create_organization($1, 'retail'::public.business_type) as id`, [name]);
async function refused(u: TestUser, name: string) {
  const err = await create(u, name).then(() => null, (e: { message: string; detail?: string; code?: string }) => e);
  expect(err?.message).toMatch(UNPAID);
  expect(err?.code).toBe('55000');
  return err!.detail;
}

beforeAll(async () => {
  sa = await createUser('unpaid-sa');
  await verifyMfa(sa);
  await sys(`insert into public.platform_admins (user_id, role) values ($1, 'superadmin')`, [sa.id]);
});
afterAll(closeDb);

describe('creating another business (#199)', () => {
  it('the first business is always allowed; a second waits until the first is paid', async () => {
    const owner = await createUser('unpaid-owner');
    const first = await createOrg(owner, 'Unpaid Corner Shop', 'retail', { subscribe: false });
    // The refusal names the business that needs billing (shown on the onboarding form).
    expect(await refused(owner, 'Second Shop')).toBe('Unpaid Corner Shop');
    expect((await sys<{ n: number }>(`select count(*)::int as n from public.organizations where created_by = $1`, [owner.id]))[0].n).toBe(1);
    await setSubscription(first, 'trialing');
    await create(owner, 'Second Shop');
  });

  it('active and past-due-in-grace owners may add one; past grace, unpaid, canceled or incomplete may not', async () => {
    const owner = await createUser('unpaid-states');
    const first = await createOrg(owner, 'States Shop', 'retail', { subscribe: false });
    for (const status of ['unpaid', 'canceled', 'incomplete']) {
      await setSubscription(first, status);
      await refused(owner, `Blocked ${status}`);
    }
    await setSubscription(first, 'past_due', { pastDueSince: new Date(Date.now() - 10 * 864e5).toISOString() });
    await refused(owner, 'Blocked past grace');
    await setSubscription(first, 'past_due', { pastDueSince: new Date(Date.now() - 2 * 864e5).toISOString() });
    await create(owner, 'In grace');
    await setSubscription(first, 'active');
    // The new business itself has no plan yet, so a third one waits for it.
    await refused(owner, 'Third');
  });

  it('a business with a billing waiver counts as paid', async () => {
    const owner = await createUser('unpaid-waived');
    const first = await createOrg(owner, 'Waived Shop', 'retail', { subscribe: false });
    await refused(owner, 'Before waiver');
    await as({ ...sa, aal: 'aal2' }, `select public.admin_set_feature_override($1, 'billing.exempt', true, 'QA testing build', $2::timestamptz)`, [first, new Date(Date.now() + 7 * 864e5).toISOString()]);
    await create(owner, 'After waiver');
  });

  it('a closed business does not block, and platform admins are exempt', async () => {
    const owner = await createUser('unpaid-closed');
    const first = await createOrg(owner, 'Closed Shop', 'retail', { subscribe: false });
    await sys(`update public.organizations set status = 'closed' where id = $1`, [first]);
    await create(owner, 'Fresh start');

    // Platform admins (signed in with MFA, as the admin console requires) create demo accounts without a plan.
    const admin = { ...sa, aal: 'aal2' } as TestUser;
    await create(admin, 'Admin demo one');
    await create(admin, 'Admin demo two');
  });

  it('businesses where the user is only a member (not owner) do not count', async () => {
    const boss = await createUser('unpaid-boss'); const staff = await createUser('unpaid-staff');
    const shop = await createOrg(boss, 'Boss Shop', 'retail', { subscribe: false });
    await sys(`insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'manager')`, [shop, staff.id]);
    await create(staff, 'Staff own shop');
  });
});
