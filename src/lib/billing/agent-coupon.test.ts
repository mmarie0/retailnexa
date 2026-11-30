import { describe, expect, it } from 'vitest';
import { addAgentCoupon, applyKey, removalKey, removeAgentCoupon, type AgentCouponApplyDeps, type AgentCouponDeps, type CouponDiscount, type DiscountItem } from './agent-coupon';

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

describe('addAgentCoupon (keeps existing discounts)', () => {
  const applyFake = (discounts: CouponDiscount[]) => {
    const calls: { items?: DiscountItem[]; key?: string; id?: string } = {};
    const deps: AgentCouponApplyDeps = {
      discounts: async () => discounts,
      setDiscounts: async (id, items, key) => { calls.id = id; calls.items = items; calls.key = key; },
    };
    return { deps, calls };
  };
  it('keeps a customer’s other discount and appends the partner coupon', async () => {
    const { deps, calls } = applyFake([{ id: 'di_other', source: { coupon: { id: 'LAUNCH10' } } }, 'di_unexpanded']);
    expect(await addAgentCoupon(deps, 'sub_1', 'AGENT50', 120_000)).toBe('applied');
    expect(calls.id).toBe('sub_1');
    expect(calls.items).toEqual([{ discount: 'di_other' }, { discount: 'di_unexpanded' }, { coupon: 'AGENT50' }]);
    expect(calls.key).toBe(applyKey('sub_1', 'AGENT50', 120_000));
  });
  it('adds the coupon alone when there are no discounts', async () => {
    const { deps, calls } = applyFake([]);
    expect(await addAgentCoupon(deps, 'sub_1', 'AGENT50')).toBe('applied');
    expect(calls.items).toEqual([{ coupon: 'AGENT50' }]);
  });
  it('changes nothing when the partner coupon is already on the subscription', async () => {
    for (const existing of [{ id: 'di_p', source: { coupon: 'AGENT50' } }, { id: 'di_p', source: { coupon: { id: 'AGENT50' } } }]) {
      const { deps, calls } = applyFake([{ id: 'di_other', source: { coupon: 'LAUNCH10' } }, existing]);
      expect(await addAgentCoupon(deps, 'sub_1', 'AGENT50')).toBe('already_on_subscription');
      expect(calls.items).toBeUndefined();
    }
  });
});
