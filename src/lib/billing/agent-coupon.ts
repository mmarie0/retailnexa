/**
 * Take the partner (sales agent) coupon off an account's Stripe subscription (#185).
 * Used when an agent is deactivated or their discount account is cleared or moved, so at most
 * one live subscription per agent carries the 50% coupon. Other discounts on the subscription stay.
 * Pure: Stripe and the database are passed in, so it's unit-tested with fakes.
 */
export type CouponDiscount = string | { id: string; source?: { coupon?: string | { id: string } | null } | null };

export interface AgentCouponDeps {
  /** The account's subscription row, read server-side after the admin check. */
  subscriptionFor(org: string): Promise<{ stripe_subscription_id: string | null; status: string } | null>;
  /** The subscription's discounts, expanded. */
  discounts(subscriptionId: string): Promise<CouponDiscount[]>;
  /** Replace the subscription's discounts with these existing ones. */
  keepDiscounts(subscriptionId: string, keep: string[], idempotencyKey: string): Promise<void>;
  audit(org: string, subscriptionId: string): Promise<void>;
}

export type CouponRemoval = 'removed' | 'not_on_subscription' | 'no_subscription';

const couponOf = (d: CouponDiscount) => {
  if (typeof d === 'string') return null;
  const c = d.source?.coupon;
  return typeof c === 'string' ? c : c?.id ?? null;
};

export const removalKey = (subscriptionId: string, removedDiscountIds: string[]) => `agent-discount-removed:${subscriptionId}:${[...removedDiscountIds].sort().join(',')}`;

/** Apply key: one per minute, so a double-click is deduped but a later re-apply (after a removal) really happens (#218). */
export const applyKey = (subscriptionId: string, coupon: string, now = Date.now()) => `agent-discount:${subscriptionId}:${coupon}:${Math.floor(now / 60_000)}`;

export async function removeAgentCoupon(deps: AgentCouponDeps, org: string, coupon: string): Promise<CouponRemoval> {
  const sub = await deps.subscriptionFor(org);
  if (!sub?.stripe_subscription_id || ['canceled', 'incomplete_expired'].includes(sub.status)) return 'no_subscription';
  const id = sub.stripe_subscription_id;
  const all = await deps.discounts(id);
  const keep = all.filter((d) => couponOf(d) !== coupon).map((d) => (typeof d === 'string' ? d : d.id));
  const removed = all.filter((d) => typeof d !== 'string' && couponOf(d) === coupon).map((d) => (d as { id: string }).id);
  if (!removed.length) return 'not_on_subscription';
  // Keyed by the discount ids being removed (#218): a re-added coupon is a new discount with a new id,
  // so a later removal is a new request and Stripe doesn't replay the old one.
  await deps.keepDiscounts(id, keep, removalKey(id, removed));
  await deps.audit(org, id);
  return 'removed';
}

/** One entry of a subscription's `discounts` list in a Stripe update: an existing discount kept, or a coupon added. */
export type DiscountItem = { discount: string } | { coupon: string };

export interface AgentCouponApplyDeps {
  /** The subscription's discounts, expanded. */
  discounts(subscriptionId: string): Promise<CouponDiscount[]>;
  /** Set the subscription's discounts to exactly these. */
  setDiscounts(subscriptionId: string, items: DiscountItem[], idempotencyKey: string): Promise<void>;
}

export type CouponApply = 'applied' | 'already_on_subscription';

/**
 * Add the partner coupon to a live subscription, keeping every discount already on it.
 * Stripe's `discounts` replaces the whole list, so the existing ones are sent back with it.
 * Does nothing when the coupon is already there.
 */
export async function addAgentCoupon(deps: AgentCouponApplyDeps, subscriptionId: string, coupon: string, now = Date.now()): Promise<CouponApply> {
  const all = await deps.discounts(subscriptionId);
  if (all.some((d) => couponOf(d) === coupon)) return 'already_on_subscription';
  const keep: DiscountItem[] = all.map((d) => ({ discount: typeof d === 'string' ? d : d.id }));
  await deps.setDiscounts(subscriptionId, [...keep, { coupon }], applyKey(subscriptionId, coupon, now));
  return 'applied';
}
