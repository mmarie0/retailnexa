import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, expectDenied, closeDb, type TestUser } from './helpers';
import { subscriptionPayload } from '@/lib/billing/webhook';
import { INCLUDED_STORES } from '@/lib/billing/plans';

// #79 one plan: $99.99/month grants Retail and Wholesale. Store locations are 1 included
// plus the quantity on the $49.99 extra-location price.
const service = { kind: 'service' as const };
const prices = { plan: 'price_plan', extraLocation: 'price_extra' };
const NOW = new Date('2026-12-02T12:00:00Z');
const planSub = (id: string, businessType: string, extra = 0) => ({
  id, object: 'subscription', customer: `cus_${id}`, status: 'trialing', metadata: { organization_id: 'x', business_type: businessType },
  trial_start: 1796212800, trial_end: 1798804800, cancel_at_period_end: false, cancel_at: null, canceled_at: null, ended_at: null,
  items: { object: 'list', data: [
    { price: { id: 'price_plan' }, quantity: 1, current_period_start: 1796212800, current_period_end: 1798804800 },
    ...(extra > 0 ? [{ price: { id: 'price_extra' }, quantity: extra, current_period_start: 1796212800, current_period_end: 1798804800 }] : []),
  ] },
}) as unknown as Stripe.Subscription;

let owner: TestUser;
const sync = (org: string, sub: Stripe.Subscription) =>
  as<{ r: string }>(service, `select public.sync_subscription($1, $2::jsonb, $3) as r`, [org, JSON.stringify(subscriptionPayload(sub, prices, NOW)), `evt_${sub.id}`]);
const addStore = (org: string, name: string) => as(owner, `insert into public.locations (organization_id, name, kind) values ($1, $2, 'store')`, [org, name]);
const activeStores = async (org: string) =>
  Number((await sys<{ n: string }>(`select count(*) as n from public.locations where organization_id = $1 and kind = 'store' and is_active`, [org]))[0].n);
const subRow = (org: string) => sys<{ products: string[]; extra_locations: number; price_ids: string[] }>(
  `select products, extra_locations, price_ids from public.subscriptions where organization_id = $1`, [org]);

beforeAll(async () => { owner = await createUser('one-plan-owner'); });
afterAll(closeDb);

const LIMIT = /49\.99 dollars a month/;

describe('one $99.99 plan, $49.99 per extra store (#79)', () => {
  it('Retail on the plan includes 1 store; a second store needs the paid add-on', async () => {
    const org = await createOrg(owner, 'One Plan Retail', 'retail', { subscribe: false });
    expect((await sync(org, planSub('sub_op_r', 'retail')))[0].r).toBe('synced');
    expect((await subRow(org))[0]).toEqual({ products: ['retail', 'wholesale'], extra_locations: 0, price_ids: ['price_plan'] });
    expect(await activeStores(org)).toBe(INCLUDED_STORES);
    await expectDenied(addStore(org, 'Second store'), LIMIT);
  });

  it('two paid extra locations allow three stores, and the fourth is refused', async () => {
    const org = await createOrg(owner, 'One Plan Extras', 'retail', { subscribe: false });
    expect((await sync(org, planSub('sub_op_x', 'retail', 2)))[0].r).toBe('synced');
    expect((await subRow(org))[0]).toMatchObject({ products: ['retail', 'wholesale'], extra_locations: 2, price_ids: ['price_plan', 'price_extra'] });
    await addStore(org, 'Store 2');
    await addStore(org, 'Store 3');
    expect(await activeStores(org)).toBe(3);
    await expectDenied(addStore(org, 'Store 4'), LIMIT);
  });

  it('Wholesale or Both on the plan get the same products and the one included store', async () => {
    const w = await createOrg(owner, 'One Plan Wholesale', 'wholesale', { subscribe: false });
    expect((await sync(w, planSub('sub_op_w', 'wholesale')))[0].r).toBe('synced');
    expect((await subRow(w))[0]).toMatchObject({ products: ['retail', 'wholesale'], extra_locations: 0 });
    await addStore(w, 'First shop');
    expect(await activeStores(w)).toBe(1);
    await expectDenied(addStore(w, 'Second shop'), LIMIT);
    const b = await createOrg(owner, 'One Plan Both', 'both', { subscribe: false });
    expect((await sync(b, planSub('sub_op_b', 'both', 1)))[0].r).toBe('synced');
    expect((await subRow(b))[0]).toMatchObject({ products: ['retail', 'wholesale'], extra_locations: 1 });
    await addStore(b, 'Second shop');
    expect(await activeStores(b)).toBe(2);
    await expectDenied(addStore(b, 'Third shop'), LIMIT);
  });
});
