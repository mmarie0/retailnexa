import { isStripeConfigured } from '@/lib/env';

/**
 * Whether a customer can actually start a plan or a free trial here (#198): only when Stripe is configured.
 * Every promise about trials, cards and charges must follow this, so the app never promises what billing can't deliver.
 */
export function paymentsOpen(): boolean {
  return isStripeConfigured();
}

export { CLOSED_ACCESS, PAYMENTS_CLOSED } from './copy';
