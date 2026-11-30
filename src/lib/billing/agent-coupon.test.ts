import { describe, expect, it } from 'vitest';
import { applyKey, removalKey, removeAgentCoupon, type AgentCouponDeps, type CouponDiscount } from './agent-coupon';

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

  it('remove → re-add → remove uses two different removal keys, so Stripe doesn’t replay the first (#218)', async () => {
    const first = fake({ stripe_subscription_id: 'sub_1', status: 'active' }, [{ id: 'di_A', source: { coupon: 'AGENT50' } }]);
    await removeAgentCoupon(first.deps, 'org', 'AGENT50');
    const second = fake({ stripe_subscription_id: 'sub_1', status: 'active' }, [{ id: 'di_B', source: { coupon: 'AGENT50' } }]);
    await removeAgentCoupon(second.deps, 'org', 'AGENT50');
    expect(first.calls.key).toBe(removalKey('sub_1', ['di_A']));
    expect(second.calls.key).not.toBe(first.calls.key);
  });
  it('apply keys dedupe a double-click but not a later re-apply (#218)', () => {
    const t = Date.UTC(2026, 11, 1, 12, 0, 5);
    expect(applyKey('sub_1', 'AGENT50', t)).toBe(applyKey('sub_1', 'AGENT50', t + 20_000));
    expect(applyKey('sub_1', 'AGENT50', t)).not.toBe(applyKey('sub_1', 'AGENT50', t + 5 * 60_000));
  });
});
