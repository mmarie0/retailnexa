import { describe, expect, it } from 'vitest';
import { computeAccess, entitlements, type SubscriptionStatus } from './access';
import { checkoutLineItems, INCLUDED_STORES, monthlyTotalCents, normalizeSelection, PLAN_MONTHLY_CENTS, PLANS, productsFromSubscription, selectionBusinessType, SHIPPED_PLAN_FEATURES, TRIAL_DAYS } from './plans';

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

describe('plans: 30 days free, then $99.99/month, one plan (#79)', () => {
  it('the trial is 30 days', () => {
    expect(TRIAL_DAYS).toBe(30);
  });
  it('Retail, Wholesale and Both each cost 9999 cents a month; nothing chosen costs nothing', () => {
    expect(PLAN_MONTHLY_CENTS).toBe(9999);
    for (const sel of [{ retail: true }, { wholesale: true }, { retail: true, wholesale: true }]) {
      expect(monthlyTotalCents(normalizeSelection(sel))).toBe(9999);
    }
    expect(monthlyTotalCents(normalizeSelection({}))).toBe(0);
  });
  it('checkout sells the one plan once, whatever the business type', () => {
    const prices = { plan: 'price_plan', legacy: { retail: 'p_r', retailExtraLocation: 'p_rx', wholesale: 'p_w' } };
    for (const sel of [{ retail: true, wholesale: false }, { retail: false, wholesale: true }, { retail: true, wholesale: true }]) {
      expect(checkoutLineItems(sel, prices)).toEqual([{ price: 'price_plan', quantity: 1 }]);
    }
    expect(() => checkoutLineItems({ retail: false, wholesale: false }, prices)).toThrow();
    expect(selectionBusinessType({ retail: true, wholesale: false })).toBe('retail');
    expect(selectionBusinessType({ retail: false, wholesale: true })).toBe('wholesale');
    expect(selectionBusinessType({ retail: true, wholesale: true })).toBe('both');
    expect(() => selectionBusinessType({ retail: false, wholesale: false })).toThrow();
  });
  it('maps the plan back to products from the business type in metadata; Retail gets the included stores', () => {
    const prices = { plan: 'price_plan' };
    const items = [{ priceId: 'price_plan', quantity: 1 }];
    expect(productsFromSubscription(items, { business_type: 'retail' }, prices)).toEqual({ products: ['retail'], extraLocations: INCLUDED_STORES - 1 });
    expect(productsFromSubscription(items, { business_type: 'wholesale' }, prices)).toEqual({ products: ['wholesale'], extraLocations: 0 });
    expect(productsFromSubscription(items, { business_type: 'both' }, prices)).toEqual({ products: ['retail', 'wholesale'], extraLocations: INCLUDED_STORES - 1 });
    // Made by hand in Stripe without the metadata: same price, so both are granted.
    expect(productsFromSubscription(items, {}, prices).products).toEqual(['retail', 'wholesale']);
    expect(productsFromSubscription(items, { business_type: 'nope' }, prices).products).toEqual(['retail', 'wholesale']);
  });
  it('a subscription on the old per-product prices still maps when those IDs are set, and maps to nothing when not', () => {
    const old = [{ priceId: 'p_r', quantity: 1 }, { priceId: 'p_rx', quantity: 3 }, { priceId: 'p_w', quantity: 1 }];
    expect(productsFromSubscription(old, {}, { plan: 'price_plan', legacy: { retail: 'p_r', retailExtraLocation: 'p_rx', wholesale: 'p_w' } }))
      .toEqual({ products: ['retail', 'wholesale'], extraLocations: 3 });
    expect(productsFromSubscription(old, {}, { plan: 'price_plan' })).toEqual({ products: [], extraLocations: 0 });
  });
  it('the plan list says how many stores are included, matching INCLUDED_STORES', () => {
    const line = `Up to ${INCLUDED_STORES} store locations included`;
    expect(PLANS.retail.includes).toContain(line);
    expect(SHIPPED_PLAN_FEATURES.has(line)).toBe(true);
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
