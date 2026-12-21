/**
 * Plan catalog shown on the pricing page and used to build Stripe Checkout.
 *
 * Owner's pricing decision (Dec 12, 2026): 30 days free, then $99.99/month for
 * Retail, Wholesale or Both. The base plan includes 1 store location. Each
 * additional store location is $49.99/month. Stripe is the source of truth for
 * what is charged: keep PLAN_MONTHLY_CENTS equal to STRIPE_PRICE_PLAN and
 * EXTRA_LOCATION_CENTS equal to STRIPE_PRICE_EXTRA_LOCATION. Both stay test-mode
 * until the owner turns live billing on (#240).
 */
export const TRIAL_DAYS = 30;

/** The one plan's monthly price, in cents. */
export const PLAN_MONTHLY_CENTS = 9999;

/** Each store location after the first, in cents. */
export const EXTRA_LOCATION_CENTS = 4999;

/** Active store locations included in the base plan, before paid extras. */
export const INCLUDED_STORES = 1;

/** Checkout and the billing form refuse more than this many paid extras (50 stores total). */
export const MAX_EXTRA_LOCATIONS = 49;

export type ProductKey = 'retail' | 'wholesale';

/** What the plan includes for each kind of business. There is one base price for any of them. */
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
const EXTRA_LOCATION_LINE = '$49.99/month per additional store location';

export const SHIPPED_PLAN_FEATURES = new Set([
  '1 store location included',
  EXTRA_LOCATION_LINE,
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
      '1 store location included',
      EXTRA_LOCATION_LINE,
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
      '1 store location included',
      EXTRA_LOCATION_LINE,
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
  /** Store locations beyond the one included in the base plan. */
  extraLocations: number;
}

export function clampExtraLocations(n: number): number {
  const raw = Math.floor(Number(n));
  if (!Number.isFinite(raw)) return 0;
  return Math.min(Math.max(raw, 0), MAX_EXTRA_LOCATIONS);
}

/** Total store locations from a query param (the included one plus paid extras), clamped. */
export function storeCountFromParam(raw: string | string[] | undefined): number {
  const s = Array.isArray(raw) ? raw[0] : raw;
  const n = Math.floor(Number(s));
  if (!Number.isFinite(n)) return INCLUDED_STORES;
  return INCLUDED_STORES + clampExtraLocations(n - INCLUDED_STORES);
}

export function normalizeSelection(input: Partial<PlanSelection>): PlanSelection {
  const retail = !!input.retail;
  const wholesale = !!input.wholesale;
  const extraLocations = retail || wholesale ? clampExtraLocations(input.extraLocations ?? 0) : 0;
  return { retail, wholesale, extraLocations };
}

/** The monthly price: the one plan, plus each store location after the first. Nothing when neither product is chosen. */
export function monthlyTotalCents(sel: PlanSelection): number {
  if (!sel.retail && !sel.wholesale) return 0;
  return PLAN_MONTHLY_CENTS + sel.extraLocations * EXTRA_LOCATION_CENTS;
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
  /** STRIPE_PRICE_EXTRA_LOCATION: $49.99/month, quantity = store locations after the first. */
  extraLocation: string;
  /**
   * Optional: the price IDs from before the one-plan change (STRIPE_PRICE_RETAIL,
   * _RETAIL_EXTRA_LOCATION, _WHOLESALE), only so a subscription started on them still syncs.
   */
  legacy?: { retail?: string; retailExtraLocation?: string; wholesale?: string };
}

/** Checkout sells the one plan once, plus one unit of the extra-location price per store after the first. */
export function checkoutLineItems(sel: PlanSelection, prices: PriceIds) {
  if (!sel.retail && !sel.wholesale) throw new Error('Choose at least one product');
  const items = [{ price: prices.plan, quantity: 1 }];
  if (sel.extraLocations > 0) items.push({ price: prices.extraLocation, quantity: sel.extraLocations });
  return items;
}

/** What the one plan grants, for any business type. The included store is 1 + extra_locations in the database. */
const PLAN_PRODUCTS: readonly ProductKey[] = ['retail', 'wholesale'];

/**
 * Maps a Stripe subscription back to products and extra store locations.
 *  - The one plan grants Retail and Wholesale, whatever business type was picked
 *    (metadata.business_type is a record and drives the partner coupon). Store
 *    locations beyond the included one come only from the extra-location price's quantity.
 *  - A subscription on the old per-product prices keeps mapping as before.
 */
export function productsFromSubscription(
  items: { priceId: string; quantity: number }[],
  prices: PriceIds,
) {
  const products = new Set<ProductKey>();
  let extraLocations = 0;
  if (items.some((it) => it.priceId === prices.plan)) {
    for (const it of items) {
      if (it.priceId === prices.extraLocation) extraLocations += it.quantity;
    }
    return { products: [...PLAN_PRODUCTS], extraLocations };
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
