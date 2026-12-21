import type Stripe from 'stripe';
import { checkoutLineItems, clampExtraLocations, formatMoney, monthlyTotalCents, selectionBusinessType, TRIAL_DAYS, type PlanSelection, type PriceIds } from './plans';

export interface CheckoutInput {
  org: string;
  customer: string;
  sel: PlanSelection;
  prices: PriceIds;
  /** This owner's one free trial applies to this checkout. */
  trial: boolean;
  /** The partner coupon, when this is a sales agent's discounted account. */
  coupon: string | null;
  siteUrl: string;
  now?: number;
}

/**
 * The Stripe Checkout Session for the one plan (#79): one price, quantity 1, a TRIAL_DAYS-day trial
 * when the owner still has theirs, and the business type in the subscription's metadata so the
 * webhook can set its products. Pure, so the parameters are unit-tested.
 */
export function checkoutSessionParams(i: CheckoutInput): Stripe.Checkout.SessionCreateParams {
  const businessType = selectionBusinessType(i.sel);
  const firstCharge = new Date((i.now ?? Date.now()) + TRIAL_DAYS * 86_400_000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  return {
    mode: 'subscription',
    customer: i.customer,
    client_reference_id: i.org,
    line_items: checkoutLineItems(i.sel, i.prices),
    payment_method_collection: 'always',
    subscription_data: {
      metadata: { organization_id: i.org, business_type: businessType },
      ...(i.trial ? { trial_period_days: TRIAL_DAYS, trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } } : {}),
    },
    metadata: { organization_id: i.org, business_type: businessType },
    customer_update: { address: 'auto', name: 'auto' },
    billing_address_collection: 'auto',
    // Stripe allows either a fixed discount or customer-entered promotion codes, not both.
    ...(i.coupon ? { discounts: [{ coupon: i.coupon }] } : { allow_promotion_codes: true }),
    ...(i.trial ? { custom_text: { submit: { message: i.coupon
      ? `You won’t be charged today. Your first payment, with your partner discount, plus any applicable tax is on ${firstCharge} unless you cancel before then.`
      : `You won’t be charged today. Your first payment of ${formatMoney(monthlyTotalCents(i.sel))} plus any applicable tax is on ${firstCharge} unless you cancel before then.` } } } : {}),
    success_url: `${i.siteUrl}/app/billing/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${i.siteUrl}/app/billing?checkout=canceled`,
  };
}

export const EXTRA_LOCATION_OLDER_PRICE = 'This subscription is on an older price. Contact RetailNexa support to change its store locations.';

export type ExtraLocationUpdate =
  | { ok: true; unchanged: true }
  | { ok: true; unchanged: false; params: Stripe.SubscriptionUpdateParams }
  | { ok: false; message: string };

/**
 * Stripe subscription update that sets the extra-location price's quantity.
 * Prorations land on the next invoice (`create_prorations`), so a trial stays at $0 today
 * and an active plan picks up the difference on its next invoice. Returns unchanged when
 * the subscription already has that quantity. Refuses a subscription that is not on the
 * current plan price (an old per-product subscription).
 */
export function extraLocationUpdate(
  items: { id: string; priceId: string; quantity: number }[],
  extraLocations: number,
  prices: PriceIds,
): ExtraLocationUpdate {
  const extra = clampExtraLocations(extraLocations);
  const plan = items.find((i) => i.priceId === prices.plan);
  if (!plan) return { ok: false, message: EXTRA_LOCATION_OLDER_PRICE };
  const addOn = items.find((i) => i.priceId === prices.extraLocation);
  const current = addOn?.quantity ?? 0;
  if (current === extra && (plan.quantity ?? 1) === 1) return { ok: true, unchanged: true };
  const next: Stripe.SubscriptionUpdateParams.Item[] = [];
  if ((plan.quantity ?? 1) !== 1) next.push({ id: plan.id, quantity: 1 });
  if (extra > 0) {
    if (addOn) next.push({ id: addOn.id, quantity: extra });
    else next.push({ price: prices.extraLocation, quantity: extra });
  } else if (addOn) {
    next.push({ id: addOn.id, deleted: true });
  }
  if (next.length === 0) return { ok: true, unchanged: true };
  return { ok: true, unchanged: false, params: { items: next, proration_behavior: 'create_prorations' } };
}
