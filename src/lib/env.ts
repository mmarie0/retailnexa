import 'server-only';

/**
 * Server-only environment access: secret keys, Stripe and cron settings, plus
 * everything from the client-safe module. Importing this from a client
 * component fails the build (#19); client code uses '@/lib/env-public'.
 */
export * from './env-public';
import { ConfigError } from './env-public';

function read(names: string[]) {
  const values: Record<string, string> = {};
  const missing: string[] = [];
  for (const n of names) {
    const v = process.env[n];
    if (v && v.trim()) values[n] = v.trim();
    else missing.push(n);
  }
  return { values, missing };
}

export function supabaseSecretKeyOrNull(): string | null {
  return process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;
}

export function supabaseServiceKey(): string {
  const key = supabaseSecretKeyOrNull();
  if (!key) throw new ConfigError(['SUPABASE_SECRET_KEY']);
  return key;
}

/**
 * Billing is open only when all of these are set (#198). STRIPE_PRICE_PLAN is the
 * $99.99/month plan and STRIPE_PRICE_EXTRA_LOCATION is $49.99/month per store after
 * the first (Dec 12, 2026). The old per-product price IDs are no longer required;
 * if still set, they're only used to sync a subscription started on them.
 * Keys stay in test mode until the owner turns live billing on (#240).
 */
const stripeKeys = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_PRICE_PLAN',
  'STRIPE_PRICE_EXTRA_LOCATION',
];

const optional = (n: string) => process.env[n]?.trim() || undefined;

export function isStripeConfigured() {
  return read(stripeKeys).missing.length === 0;
}

export function stripeEnv() {
  const { values, missing } = read(stripeKeys);
  if (missing.length) throw new ConfigError(missing);
  if (!/^(sk|rk)_(test|live)_/.test(values.STRIPE_SECRET_KEY)) throw new ConfigError(['STRIPE_SECRET_KEY (must start with sk_ or rk_)']);
  return {
    secretKey: values.STRIPE_SECRET_KEY,
    webhookSecret: values.STRIPE_WEBHOOK_SECRET,
    prices: {
      plan: values.STRIPE_PRICE_PLAN,
      extraLocation: values.STRIPE_PRICE_EXTRA_LOCATION,
      legacy: {
        retail: optional('STRIPE_PRICE_RETAIL'),
        retailExtraLocation: optional('STRIPE_PRICE_RETAIL_EXTRA_LOCATION'),
        wholesale: optional('STRIPE_PRICE_WHOLESALE'),
      },
    },
  };
}

/**
 * Stripe coupon for a sales agent's one wholesale account (50% off). Created by
 * the owner in Stripe and set here; until then the discount can't be applied.
 * With one plan it must apply to the RetailNexa plan and the extra-location
 * product (no product restriction, or both products), not only the old Wholesale product.
 */
export function agentCouponId(): string | null {
  return process.env.STRIPE_COUPON_AGENT_WHOLESALE?.trim() || null;
}

export function cronSecret(): string | null {
  return process.env.CRON_SECRET?.trim() || null;
}
