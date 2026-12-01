/**
 * Plan catalog shown on the pricing page and used to build Stripe Checkout.
 *
 * Owner's pricing decision (Nov 30, 2026, #79): the first month is free, then
 * $99.99/month. One plan for Retail, Wholesale or Both; it replaces the old
 * one-week trial and the per-product tiers. Stripe is the source of truth for what
 * is charged: keep PLAN_MONTHLY_CENTS equal to the Stripe Price in
 * STRIPE_PRICE_PLAN.
 */
export const TRIAL_DAYS = 30;

/** The one plan's monthly price, in cents. */
export const PLAN_MONTHLY_CENTS = 9999;

/**
 * Store locations the plan includes, with no separate per-location charge (default chosen for
 * "one plan"; the owner can bring back a per-location charge). Equal to the old 49-extra cap.
 * The database enforces it through subscriptions.extra_locations (= INCLUDED_STORES - 1).
 */
export const INCLUDED_STORES = 50;

export type ProductKey = 'retail' | 'wholesale';

/** What the plan includes for each kind of business. There is one price for any of them. */
export interface PlanDef {
  key: ProductKey;
  name: string;
  summary: string;
  includes: string[];
}

/**
 * Plan checklist entries that are built today. Anything else in `includes` must
 * end with "(coming soon)" (#100); a unit test enforces it. Update both, and
 * docs/FEATURE_PARITY.md, when a feature ships.
 */
export const SHIPPED_PLAN_FEATURES = new Set([
  'Up to 50 store locations included',
  'One warehouse location included',
  'Daily sales and register reports',
  'Bills, vendors and recurring bills',
  'Bank reconciliation and cash flow',
  'Double-entry bookkeeping and reports',
  'Monthly sales report and sales history',
  'Staff schedules, payroll records and labor %',
  'Profit by month, partners and year-end report',
  'Products, stock adjustments and reorder alerts',
  'Customer price tiers, payment terms and credit limits',
  'Orders and quotes with case packs, pick lists and invoicing',
  'Sales rep logins and commissions',
]);

export const PLANS: Record<ProductKey, PlanDef> = {
  retail: {
    key: 'retail',
    name: 'Retail',
    summary: 'For stores: sales, bills, vendors, bank, staff schedules and payroll records, profit and bookkeeping.',
    includes: [
      'Up to 50 store locations included',
      'Daily sales and register reports',
      'Bills, vendors and recurring bills',
      'Bank reconciliation and cash flow',
      'Monthly sales report and sales history',
      'Staff schedules, payroll records and labor %',
      'Profit by month, partners and year-end report',
      'Double-entry bookkeeping and reports',
      'Time clock and tasks with photo proof (coming soon)',
    ],
  },
  wholesale: {
    key: 'wholesale',
    name: 'Wholesale',
    summary: 'For distributors: products and stock, customer pricing and credit, orders and invoicing, sales reps and commissions, and bookkeeping. A customer ordering portal is coming soon.',
    includes: [
      'One warehouse location included',
      'Products, stock adjustments and reorder alerts',
      'Customer price tiers, payment terms and credit limits',
      'Orders and quotes with case packs, pick lists and invoicing',
      'Sales rep logins and commissions',
      'Double-entry bookkeeping and reports',
      'Barcode labels (coming soon)',
      'Vendor price-increase alerts (coming soon)',
      'Branded ordering portal for your customers (coming soon)',
      'Packing, partial shipments and returns (coming soon)',
    ],
  },
};

export interface PlanSelection {
  retail: boolean;
  wholesale: boolean;
}

export function normalizeSelection(input: Partial<PlanSelection>): PlanSelection {
  return { retail: !!input.retail, wholesale: !!input.wholesale };
}

/** The monthly price: the one plan for Retail, Wholesale or Both, nothing when neither is chosen. */
export function monthlyTotalCents(sel: PlanSelection): number {
  return sel.retail || sel.wholesale ? PLAN_MONTHLY_CENTS : 0;
}

export function selectionProducts(sel: PlanSelection): ProductKey[] {
  return (['retail', 'wholesale'] as const).filter((k) => sel[k]);
}

export type BusinessType = 'retail' | 'wholesale' | 'both';

/** The business type recorded on the Stripe subscription's metadata at checkout. */
export function selectionBusinessType(sel: PlanSelection): BusinessType {
  if (!sel.retail && !sel.wholesale) throw new Error('Choose at least one product');
  return sel.retail && sel.wholesale ? 'both' : sel.retail ? 'retail' : 'wholesale';
}

export interface PriceIds {
  /** STRIPE_PRICE_PLAN: the $99.99/month price. */
  plan: string;
  /**
   * Optional: the price IDs from before the one-plan change (STRIPE_PRICE_RETAIL,
   * _RETAIL_EXTRA_LOCATION, _WHOLESALE), only so a subscription started on them still syncs.
   */
  legacy?: { retail?: string; retailExtraLocation?: string; wholesale?: string };
}

/** Checkout always sells the one plan, once. The business type goes in the subscription's metadata. */
export function checkoutLineItems(sel: PlanSelection, prices: PriceIds) {
  if (!sel.retail && !sel.wholesale) throw new Error('Choose at least one product');
  return [{ price: prices.plan, quantity: 1 }];
}

const PRODUCTS_FOR: Record<BusinessType, ProductKey[]> = { retail: ['retail'], wholesale: ['wholesale'], both: ['retail', 'wholesale'] };

/**
 * Maps a Stripe subscription back to products and extra store locations.
 *  - The one plan: products come from metadata.business_type set at checkout. If it's missing or
 *    unknown (say, a subscription made by hand in Stripe), both are granted: the price is the same.
 *    Retail gets INCLUDED_STORES store locations.
 *  - A subscription on the old per-product prices keeps mapping as before.
 */
export function productsFromSubscription(
  items: { priceId: string; quantity: number }[],
  metadata: Record<string, string> | null | undefined,
  prices: PriceIds,
) {
  const products = new Set<ProductKey>();
  let extraLocations = 0;
  if (items.some((it) => it.priceId === prices.plan)) {
    const type = metadata?.business_type as BusinessType | undefined;
    for (const p of (type && PRODUCTS_FOR[type]) || PRODUCTS_FOR.both) products.add(p);
    if (products.has('retail')) extraLocations = INCLUDED_STORES - 1;
    return { products: [...products].sort(), extraLocations };
  }
  const legacy = prices.legacy ?? {};
  for (const it of items) {
    if (legacy.retail && it.priceId === legacy.retail) products.add('retail');
    else if (legacy.wholesale && it.priceId === legacy.wholesale) products.add('wholesale');
    else if (legacy.retailExtraLocation && it.priceId === legacy.retailExtraLocation) {
      products.add('retail');
      extraLocations += it.quantity;
    }
  }
  return { products: [...products].sort(), extraLocations };
}

/**
 * $1,234.56. A negative amount starts with an invisible left-to-right mark
 * (U+200E) so it reads -$12.00, not $12.00-, in Arabic (right-to-left) text
 * (#244 audit Low). Positive amounts are unchanged, so prices used in copy
 * and as translation keys stay the same. Display only: never parse this back.
 */
export function formatMoney(cents: number, currency = 'USD'): string {
  // Negative zero (e.g. -(0) from a sum) would print as "-$0.00" with no mark, which reads "$0.00-" in Arabic (QA S2 on #247).
  if (cents === 0) cents = 0;
  const s = new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
  return cents < 0 ? `\u200e${s}` : s;
}
