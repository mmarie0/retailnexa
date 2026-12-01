/**
 * Plan catalog shown on the pricing page and used to build Stripe Checkout.
 *
 * Amounts mirror the prices configured in Stripe (Stripe is the source of truth
 * for what is charged). They were carried over from the RetailNexa Online
 * Reporting prototype and must be confirmed by the owner before launch — see
 * docs/PROJECT_STATUS.md. Keep these in sync with the Stripe Price objects
 * referenced by STRIPE_PRICE_* env vars.
 */
export const TRIAL_DAYS = 7;

export type ProductKey = 'retail' | 'wholesale';

export interface PlanDef {
  key: ProductKey;
  name: string;
  monthlyCents: number;
  extraLocationCents: number | null;
  summary: string;
  includes: string[];
}

/**
 * Plan checklist entries that are built today. Anything else in `includes` must
 * end with "(coming soon)" (#100); a unit test enforces it. Update both, and
 * docs/FEATURE_PARITY.md, when a feature ships.
 */
export const SHIPPED_PLAN_FEATURES = new Set([
  'First store location included',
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
    monthlyCents: 12999,
    extraLocationCents: 9999,
    summary: 'For stores: sales, bills, vendors, bank, staff schedules and payroll records, profit and bookkeeping.',
    includes: [
      'First store location included',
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
    monthlyCents: 14999,
    extraLocationCents: null,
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
  /** Additional retail locations beyond the first (retail only). */
  extraLocations: number;
}

export const MAX_EXTRA_LOCATIONS = 49;

export function normalizeSelection(input: Partial<PlanSelection>): PlanSelection {
  const retail = !!input.retail;
  const wholesale = !!input.wholesale;
  const raw = Math.floor(Number(input.extraLocations ?? 0));
  const extraLocations = retail && Number.isFinite(raw) ? Math.min(Math.max(raw, 0), MAX_EXTRA_LOCATIONS) : 0;
  return { retail, wholesale, extraLocations };
}

export function monthlyTotalCents(sel: PlanSelection): number {
  let total = 0;
  if (sel.retail) total += PLANS.retail.monthlyCents + sel.extraLocations * (PLANS.retail.extraLocationCents ?? 0);
  if (sel.wholesale) total += PLANS.wholesale.monthlyCents;
  return total;
}

export function selectionProducts(sel: PlanSelection): ProductKey[] {
  return (['retail', 'wholesale'] as const).filter((k) => sel[k]);
}

export interface PriceIds {
  retail: string;
  retailExtraLocation: string;
  wholesale: string;
}

export function checkoutLineItems(sel: PlanSelection, prices: PriceIds) {
  if (!sel.retail && !sel.wholesale) throw new Error('Choose at least one product');
  const items: { price: string; quantity: number }[] = [];
  if (sel.retail) {
    items.push({ price: prices.retail, quantity: 1 });
    if (sel.extraLocations > 0) items.push({ price: prices.retailExtraLocation, quantity: sel.extraLocations });
  }
  if (sel.wholesale) items.push({ price: prices.wholesale, quantity: 1 });
  return items;
}

/** Maps Stripe price IDs on a subscription back to products and extra locations. */
export function productsFromPrices(items: { priceId: string; quantity: number }[], prices: PriceIds) {
  const products = new Set<ProductKey>();
  let extraLocations = 0;
  for (const it of items) {
    if (it.priceId === prices.retail) products.add('retail');
    else if (it.priceId === prices.wholesale) products.add('wholesale');
    else if (it.priceId === prices.retailExtraLocation) {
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
