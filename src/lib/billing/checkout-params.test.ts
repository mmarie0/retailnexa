import { describe, expect, it } from 'vitest';
import { checkoutSessionParams, extraLocationUpdate, type CheckoutInput } from './checkout-params';

const prices = { plan: 'price_plan', extraLocation: 'price_extra', legacy: { retail: 'p_r', retailExtraLocation: 'p_rx', wholesale: 'p_w' } };
const base: CheckoutInput = {
  org: 'org_A', customer: 'cus_1', sel: { retail: true, wholesale: false, extraLocations: 0 },
  prices, trial: true, coupon: null, siteUrl: 'https://example.test', now: Date.UTC(2026, 11, 2, 12),
};

describe('Checkout for the one plan: 30 days free, then $99.99/month (#79)', () => {
  it('one price, quantity 1, a 30-day trial that cancels without a card, and the business type in metadata', () => {
    const p = checkoutSessionParams(base);
    expect(p.mode).toBe('subscription');
    expect(p.line_items).toEqual([{ price: 'price_plan', quantity: 1 }]);
    expect(p.payment_method_collection).toBe('always');
    expect(p.subscription_data).toEqual({
      metadata: { organization_id: 'org_A', business_type: 'retail' },
      trial_period_days: 30,
      trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
    });
    expect(p.metadata).toEqual({ organization_id: 'org_A', business_type: 'retail' });
    expect((p.custom_text?.submit as { message?: string } | undefined)?.message).toBe('You won’t be charged today. Your first payment of $99.99 plus any applicable tax is on January 1, 2027 unless you cancel before then.');
    expect(p.allow_promotion_codes).toBe(true);
    expect(p.discounts).toBeUndefined();
  });

  it('Wholesale and Both use the same plan price and record their business type', () => {
    for (const [sel, type] of [[{ retail: false, wholesale: true, extraLocations: 0 }, 'wholesale'], [{ retail: true, wholesale: true, extraLocations: 0 }, 'both']] as const) {
      const p = checkoutSessionParams({ ...base, sel });
      expect(p.line_items).toEqual([{ price: 'price_plan', quantity: 1 }]);
      expect(p.subscription_data?.metadata).toEqual({ organization_id: 'org_A', business_type: type });
      expect(p.subscription_data?.trial_period_days).toBe(30);
    }
  });

  it('each store after the first is a quantity on the $49.99 price, and the first-payment text includes it', () => {
    const p = checkoutSessionParams({ ...base, sel: { retail: true, wholesale: false, extraLocations: 2 } });
    expect(p.line_items).toEqual([{ price: 'price_plan', quantity: 1 }, { price: 'price_extra', quantity: 2 }]);
    expect((p.custom_text?.submit as { message?: string } | undefined)?.message).toContain('$199.97');
  });

  it('no trial when the owner already used theirs: no trial days and no "won’t be charged today" text', () => {
    const p = checkoutSessionParams({ ...base, trial: false });
    expect(p.subscription_data).toEqual({ metadata: { organization_id: 'org_A', business_type: 'retail' } });
    expect(p.custom_text).toBeUndefined();
    expect(p.line_items).toEqual([{ price: 'price_plan', quantity: 1 }]);
  });

  it('the partner coupon still applies, on the one plan, instead of promotion codes', () => {
    const p = checkoutSessionParams({ ...base, sel: { retail: false, wholesale: true, extraLocations: 0 }, coupon: 'coupon_partner' });
    expect(p.discounts).toEqual([{ coupon: 'coupon_partner' }]);
    expect(p.allow_promotion_codes).toBeUndefined();
    expect((p.custom_text?.submit as { message?: string } | undefined)?.message).toMatch(/with your partner discount/);
    expect(p.line_items).toEqual([{ price: 'price_plan', quantity: 1 }]);
  });

  it('refuses an empty selection', () => {
    expect(() => checkoutSessionParams({ ...base, sel: { retail: false, wholesale: false, extraLocations: 0 } })).toThrow();
  });
});

describe('extra store locations on an existing subscription', () => {
  const items = [
    { id: 'si_plan', priceId: 'price_plan', quantity: 1 },
    { id: 'si_extra', priceId: 'price_extra', quantity: 1 },
  ];
  it('adds the extra-location price when the plan has none yet', () => {
    const u = extraLocationUpdate([{ id: 'si_plan', priceId: 'price_plan', quantity: 1 }], 2, prices);
    expect(u).toEqual({ ok: true, unchanged: false, params: { items: [{ price: 'price_extra', quantity: 2 }], proration_behavior: 'create_prorations' } });
  });
  it('changes quantity, removes the add-on at zero, and no-ops when nothing changed', () => {
    expect(extraLocationUpdate(items, 3, prices)).toMatchObject({ ok: true, unchanged: false, params: { items: [{ id: 'si_extra', quantity: 3 }] } });
    expect(extraLocationUpdate(items, 0, prices)).toMatchObject({ ok: true, unchanged: false, params: { items: [{ id: 'si_extra', deleted: true }] } });
    expect(extraLocationUpdate(items, 1, prices)).toEqual({ ok: true, unchanged: true });
  });
  it('refuses a subscription that is not on the current plan price', () => {
    const u = extraLocationUpdate([{ id: 'si_old', priceId: 'p_r', quantity: 1 }], 1, prices);
    expect(u.ok).toBe(false);
    if (!u.ok) expect(u.message).toMatch(/older price/);
  });
});
