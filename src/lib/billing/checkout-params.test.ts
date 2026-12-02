import { describe, expect, it } from 'vitest';
import { checkoutSessionParams, type CheckoutInput } from './checkout-params';

const base: CheckoutInput = {
  org: 'org_A', customer: 'cus_1', sel: { retail: true, wholesale: false },
  prices: { plan: 'price_plan', legacy: { retail: 'p_r', retailExtraLocation: 'p_rx', wholesale: 'p_w' } },
  trial: true, coupon: null, siteUrl: 'https://example.test', now: Date.UTC(2026, 11, 2, 12),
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

  it('Wholesale and Both use the same single price and record their business type', () => {
    for (const [sel, type] of [[{ retail: false, wholesale: true }, 'wholesale'], [{ retail: true, wholesale: true }, 'both']] as const) {
      const p = checkoutSessionParams({ ...base, sel });
      expect(p.line_items).toEqual([{ price: 'price_plan', quantity: 1 }]);
      expect(p.subscription_data?.metadata).toEqual({ organization_id: 'org_A', business_type: type });
      expect(p.subscription_data?.trial_period_days).toBe(30);
    }
  });

  it('no trial when the owner already used theirs: no trial days and no "won’t be charged today" text', () => {
    const p = checkoutSessionParams({ ...base, trial: false });
    expect(p.subscription_data).toEqual({ metadata: { organization_id: 'org_A', business_type: 'retail' } });
    expect(p.custom_text).toBeUndefined();
    expect(p.line_items).toEqual([{ price: 'price_plan', quantity: 1 }]);
  });

  it('the partner coupon still applies, on the one plan, instead of promotion codes', () => {
    const p = checkoutSessionParams({ ...base, sel: { retail: false, wholesale: true }, coupon: 'coupon_partner' });
    expect(p.discounts).toEqual([{ coupon: 'coupon_partner' }]);
    expect(p.allow_promotion_codes).toBeUndefined();
    expect((p.custom_text?.submit as { message?: string } | undefined)?.message).toMatch(/with your partner discount/);
    expect(p.line_items).toEqual([{ price: 'price_plan', quantity: 1 }]);
  });

  it('refuses an empty selection', () => {
    expect(() => checkoutSessionParams({ ...base, sel: { retail: false, wholesale: false } })).toThrow();
  });
});
