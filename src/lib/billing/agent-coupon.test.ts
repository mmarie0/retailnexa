import { describe, expect, it } from 'vitest';
import { removeAgentCoupon, type AgentCouponDeps, type CouponDiscount } from './agent-coupon';

function fake(sub: { stripe_subscription_id: string | null; status: string } | null, discounts: CouponDiscount[]) {
  const calls: { keep?: string[]; key?: string; audited?: string } = {};
  const deps: AgentCouponDeps = {
    subscriptionFor: async () => sub,
    discounts: async () => discounts,
    keepDiscounts: async (_id, keep, key) => { calls.keep = keep; calls.key = key; },
    audit: async (_org, id) => { calls.audited = id; },
  };
  return { deps, calls };
}

describe('removeAgentCoupon (#185)', () => {
  it('removes only the partner coupon and keeps other discounts', async () => {
    const { deps, calls } = fake({ stripe_subscription_id: 'sub_1', status: 'active' }, [
      { id: 'di_partner', source: { coupon: 'AGENT50' } },
      { id: 'di_other', source: { coupon: { id: 'LAUNCH10' } } },
    ]);
    expect(await removeAgentCoupon(deps, 'org', 'AGENT50')).toBe('removed');
    expect(calls.keep).toEqual(['di_other']);
    expect(calls.key).toContain('sub_1');
    expect(calls.audited).toBe('sub_1');
  });
  it('recognises an expanded coupon object too', async () => {
    const { deps, calls } = fake({ stripe_subscription_id: 'sub_1', status: 'trialing' }, [{ id: 'di_p', source: { coupon: { id: 'AGENT50' } } }]);
    expect(await removeAgentCoupon(deps, 'org', 'AGENT50')).toBe('removed');
    expect(calls.keep).toEqual([]);
  });
  it('changes nothing when the coupon isn’t there', async () => {
    const { deps, calls } = fake({ stripe_subscription_id: 'sub_1', status: 'active' }, [{ id: 'di_other', source: { coupon: 'LAUNCH10' } }]);
    expect(await removeAgentCoupon(deps, 'org', 'AGENT50')).toBe('not_on_subscription');
    expect(calls.keep).toBeUndefined();
    expect(calls.audited).toBeUndefined();
  });
  it('skips accounts without a live subscription', async () => {
    expect(await removeAgentCoupon(fake(null, []).deps, 'org', 'AGENT50')).toBe('no_subscription');
    expect(await removeAgentCoupon(fake({ stripe_subscription_id: null, status: 'active' }, []).deps, 'org', 'AGENT50')).toBe('no_subscription');
    expect(await removeAgentCoupon(fake({ stripe_subscription_id: 'sub_1', status: 'canceled' }, [{ id: 'd', source: { coupon: 'AGENT50' } }]).deps, 'org', 'AGENT50')).toBe('no_subscription');
  });
});
