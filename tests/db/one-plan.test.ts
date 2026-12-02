import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, expectDenied, closeDb, type TestUser } from './helpers';
import { subscriptionPayload } from '@/lib/billing/webhook';
import { INCLUDED_STORES } from '@/lib/billing/plans';

// #79 one plan: the webhook's payload for the $99.99 plan, stored by sync_subscription, gives the store limit and products.
const service = { kind: 'service' as const };
const prices = { plan: 'price_plan' };
const NOW = new Date('2026-12-02T12:00:00Z');
const planSub = (id: string, businessType: string) => ({
  id, object: 'subscription', customer: `cus_${id}`, status: 'trialing', metadata: { organization_id: 'x', business_type: businessType },
  trial_start: 1796212800, trial_end: 1798804800, cancel_at_period_end: false, cancel_at: null, canceled_at: null, ended_at: null,
  items: { object: 'list', data: [{ price: { id: 'price_plan' }, quantity: 1, current_period_start: 1796212800, current_period_end: 1798804800 }] },
}) as unknown as Stripe.Subscription;

let owner: TestUser;
const sync = (org: string, sub: Stripe.Subscription) =>
  as<{ r: string }>(service, `select public.sync_subscription($1, $2::jsonb, $3) as r`, [org, JSON.stringify(subscriptionPayload(sub, prices, NOW)), `evt_${sub.id}`]);
const addStore = (org: string, name: string) => as(owner, `insert into public.locations (organization_id, name, kind) values ($1, $2, 'store')`, [org, name]);
const activeStores = async (org: string) =>
  Number((await sys<{ n: string }>(`select count(*) as n from public.locations where organization_id = $1 and kind = 'store' and is_active`, [org]))[0].n);

beforeAll(async () => { owner = await createUser('one-plan-owner'); });
afterAll(closeDb);

describe('one $99.99 plan (#79)', () => {
  it(`Retail on the plan: Retail and Wholesale, up to ${INCLUDED_STORES} stores, no more`, async () => {
    const org = await createOrg(owner, 'One Plan Retail', 'retail', { subscribe: false });
    expect((await sync(org, planSub('sub_op_r', 'retail')))[0].r).toBe('synced');
    const [s] = await sys<{ products: string[]; extra_locations: number; price_ids: string[] }>(`select products, extra_locations, price_ids from public.subscriptions where organization_id = $1`, [org]);
    expect(s).toEqual({ products: ['retail', 'wholesale'], extra_locations: INCLUDED_STORES - 1, price_ids: ['price_plan'] });
    for (let i = await activeStores(org); i < INCLUDED_STORES; i++) await addStore(org, `Store ${i + 1}`);
    expect(await activeStores(org)).toBe(INCLUDED_STORES);
    // #241 audit L2: the message no longer points to a billing-page action that doesn't exist.
    await expectDenied(addStore(org, 'One too many'), /used all the store locations your plan includes; deactivate one you no longer use, or contact support/);
  });

  it('Wholesale or Both on the plan: the same products and stores as Retail (#241 audit L1)', async () => {
    const w = await createOrg(owner, 'One Plan Wholesale', 'wholesale', { subscribe: false });
    expect((await sync(w, planSub('sub_op_w', 'wholesale')))[0].r).toBe('synced');
    expect((await sys<{ products: string[]; extra_locations: number }>(`select products, extra_locations from public.subscriptions where organization_id = $1`, [w]))[0])
      .toEqual({ products: ['retail', 'wholesale'], extra_locations: INCLUDED_STORES - 1 });
    // A Wholesale-only business that opens a shop later can add it without changing plans.
    await addStore(w, 'First shop');
    expect(await activeStores(w)).toBe(1);
    const b = await createOrg(owner, 'One Plan Both', 'both', { subscribe: false });
    expect((await sync(b, planSub('sub_op_b', 'both')))[0].r).toBe('synced');
    expect((await sys<{ products: string[]; extra_locations: number }>(`select products, extra_locations from public.subscriptions where organization_id = $1`, [b]))[0])
      .toEqual({ products: ['retail', 'wholesale'], extra_locations: INCLUDED_STORES - 1 });
  });
});
