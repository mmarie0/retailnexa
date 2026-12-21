import { describe, expect, it } from 'vitest';
import { computeAccess, entitlements, type SubscriptionStatus } from './access';
import { checkoutLineItems, EXTRA_LOCATION_CENTS, formatMoney, INCLUDED_STORES, monthlyTotalCents, normalizeSelection, PLAN_MONTHLY_CENTS, PLANS, productsFromSubscription, selectionBusinessType, SHIPPED_PLAN_FEATURES, TRIAL_DAYS } from './plans';

const now = new Date('2026-11-09T12:00:00Z');
const day = 86_400_000;
const sub = (status: SubscriptionStatus, over = {}) => ({
  status, currentPeriodEnd: new Date(now.getTime() + 20 * day), trialEnd: null as Date | null, cancelAtPeriodEnd: false, ...over,
});

describe('computeAccess', () => {
  it('requires billing before first use', () => {
    expect(computeAccess({ orgStatus: 'active', subscription: null, now }).state).toBe('billing_only');
  });
  it('gives full access during trial and counts days left', () => {
    const a = computeAccess({ orgStatus: 'active', subscription: sub('trialing', { trialEnd: new Date(now.getTime() + 2.5 * day) }), now });
    expect(a).toMatchObject({ state: 'full', canWrite: true, trialDaysLeft: 3 });
  });
  it('gives a grace period after a failed payment, then read-only', () => {
    // Stripe has already advanced the period end ~30 days ahead; grace must still expire.
    const ahead = new Date(now.getTime() + 27 * day);
    const inGrace = computeAccess({ orgStatus: 'active', subscription: sub('past_due', { currentPeriodEnd: ahead, pastDueSince: new Date(now.getTime() - 3 * day) }), now });
    expect(inGrace).toMatchObject({ state: 'grace', canWrite: true });
    const late = computeAccess({ orgStatus: 'active', subscription: sub('past_due', { currentPeriodEnd: ahead, pastDueSince: new Date(now.getTime() - 8 * day) }), now });
    expect(late).toMatchObject({ state: 'read_only', canWrite: false, canUseApp: true, canExport: true });
  });
  it('keeps canceled accounts readable and exportable (never destroyed)', () => {
    expect(computeAccess({ orgStatus: 'active', subscription: sub('canceled'), now })).toMatchObject({ state: 'read_only', canExport: true, canWrite: false });
  });
  it('org suspension overrides an active subscription but still allows export', () => {
    expect(computeAccess({ orgStatus: 'suspended', subscription: sub('active'), now })).toMatchObject({ state: 'suspended', canUseApp: false, canExport: true });
    expect(computeAccess({ orgStatus: 'closed', subscription: sub('active'), now })).toMatchObject({ canExport: false });
  });
  it('warns when cancellation is scheduled', () => {
    expect(computeAccess({ orgStatus: 'active', subscription: sub('active', { cancelAtPeriodEnd: true }), now }).notice?.tone).toBe('warning');
  });
});

describe('entitlements', () => {
  it('adds products and applies unexpired overrides only', () => {
    const e = entitlements(['retail'], [
      { feature: 'wholesale', enabled: true, expiresAt: new Date(now.getTime() + day) },
      { feature: 'ai', enabled: true, expiresAt: new Date(now.getTime() - day) },
    ], now);
    expect([...e].sort()).toEqual(['retail', 'wholesale']);
  });
});

const prices = { plan: 'price_plan', extraLocation: 'price_extra', legacy: { retail: 'p_r', retailExtraLocation: 'p_rx', wholesale: 'p_w' } };

describe('plans: 30 days free, then $99.99/month, plus $49.99 per extra store (#79)', () => {
  it('the trial is 30 days', () => {
    expect(TRIAL_DAYS).toBe(30);
  });
  it('Retail, Wholesale and Both cost 9999 cents, plus 4999 cents per store after the first', () => {
    expect(PLAN_MONTHLY_CENTS).toBe(9999);
    expect(EXTRA_LOCATION_CENTS).toBe(4999);
    expect(INCLUDED_STORES).toBe(1);
    for (const sel of [{ retail: true }, { wholesale: true }, { retail: true, wholesale: true }]) {
      expect(monthlyTotalCents(normalizeSelection(sel))).toBe(9999);
      expect(monthlyTotalCents(normalizeSelection({ ...sel, extraLocations: 2 }))).toBe(9999 + 2 * 4999);
    }
    expect(monthlyTotalCents(normalizeSelection({}))).toBe(0);
    expect(monthlyTotalCents(normalizeSelection({ extraLocations: 4 }))).toBe(0);
  });
  it('checkout sells the one plan once, plus the extra-location price for each store after the first', () => {
    for (const sel of [{ retail: true, wholesale: false }, { retail: false, wholesale: true }, { retail: true, wholesale: true }]) {
      expect(checkoutLineItems(normalizeSelection(sel), prices)).toEqual([{ price: 'price_plan', quantity: 1 }]);
      expect(checkoutLineItems(normalizeSelection({ ...sel, extraLocations: 3 }), prices)).toEqual([
        { price: 'price_plan', quantity: 1 },
        { price: 'price_extra', quantity: 3 },
      ]);
    }
    expect(() => checkoutLineItems({ retail: false, wholesale: false, extraLocations: 0 }, prices)).toThrow();
    expect(selectionBusinessType({ retail: true, wholesale: false, extraLocations: 0 })).toBe('retail');
    expect(selectionBusinessType({ retail: false, wholesale: true, extraLocations: 0 })).toBe('wholesale');
    expect(selectionBusinessType({ retail: true, wholesale: true, extraLocations: 0 })).toBe('both');
    expect(() => selectionBusinessType({ retail: false, wholesale: false, extraLocations: 0 })).toThrow();
  });
  it('the one plan grants Retail and Wholesale; extra locations come only from the add-on quantity', () => {
    expect(productsFromSubscription([{ priceId: 'price_plan', quantity: 1 }], prices))
      .toEqual({ products: ['retail', 'wholesale'], extraLocations: 0 });
    expect(productsFromSubscription([{ priceId: 'price_plan', quantity: 1 }, { priceId: 'price_extra', quantity: 2 }], prices))
      .toEqual({ products: ['retail', 'wholesale'], extraLocations: 2 });
  });
  it('a subscription on the old per-product prices still maps when those IDs are set, and maps to nothing when not', () => {
    const old = [{ priceId: 'p_r', quantity: 1 }, { priceId: 'p_rx', quantity: 3 }, { priceId: 'p_w', quantity: 1 }];
    expect(productsFromSubscription(old, prices)).toEqual({ products: ['retail', 'wholesale'], extraLocations: 3 });
    expect(productsFromSubscription(old, { plan: 'price_plan', extraLocation: 'price_extra' })).toEqual({ products: [], extraLocations: 0 });
  });
  it('the plan list states 1 included store and the $49.99 add-on', () => {
    const included = '1 store location included';
    const extra = `${formatMoney(EXTRA_LOCATION_CENTS)}/month per additional store location`;
    expect(extra).toBe('$49.99/month per additional store location');
    for (const plan of [PLANS.retail, PLANS.wholesale]) {
      expect(plan.includes).toContain(included);
      expect(plan.includes).toContain(extra);
    }
    expect(SHIPPED_PLAN_FEATURES.has(included)).toBe(true);
    expect(SHIPPED_PLAN_FEATURES.has(extra)).toBe(true);
  });
});

describe('billing waiver (#32)', () => {
  const now = new Date('2026-11-10T12:00:00Z');
  const later = new Date('2026-11-24T00:00:00Z');
  it('gives full access to a pre-trial org while the waiver runs', () => {
    const a = computeAccess({ orgStatus: 'active', subscription: null, now, billingWaivedUntil: later });
    expect(a.canWrite).toBe(true);
    expect(a.notice?.message).toMatch(/waived .* until Nov 24, 2026/);
  });
  it('is ignored once expired, and never overrides suspension or closure', () => {
    expect(computeAccess({ orgStatus: 'active', subscription: null, now, billingWaivedUntil: new Date('2026-11-01') }).canWrite).toBe(false);
    expect(computeAccess({ orgStatus: 'suspended', subscription: null, now, billingWaivedUntil: later }).canWrite).toBe(false);
    expect(computeAccess({ orgStatus: 'closed', subscription: null, now, billingWaivedUntil: later }).state).toBe('closed');
  });
  it('does not change a healthy subscription', () => {
    const a = computeAccess({ orgStatus: 'active', subscription: { status: 'active', currentPeriodEnd: null, trialEnd: null, cancelAtPeriodEnd: false }, now, billingWaivedUntil: later });
    expect(a.notice).toBeNull();
  });
});

describe('pricing checklist only promises shipped features (#100)', () => {
  it('every plan entry is shipped or says coming soon', async () => {
    const { PLANS, SHIPPED_PLAN_FEATURES } = await import('./plans');
    for (const p of Object.values(PLANS)) {
      for (const i of p.includes) expect(SHIPPED_PLAN_FEATURES.has(i) || i.endsWith('(coming soon)'), i).toBe(true);
    }
  });
});
