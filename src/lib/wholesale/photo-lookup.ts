/**
 * One product's photo search (#242 audit Lows).
 *
 * The server records every UPCitemdb result by barcode (public catalogue data,
 * no business id, written only with the server key). Businesses can only copy
 * suggestions from that record for their own product's barcode, so nobody can
 * plant a link for the server to fetch. A recent record is reused instead of
 * calling UPCitemdb again, which saves the free plan's 100-a-day quota when
 * several businesses sell the same product.
 */
import type { LookupResult } from './upc-lookup';

/** Reuse a record with photos for 30 days, and a "no photo found" for 1 day. */
export const FOUND_FRESH_SECONDS = 30 * 24 * 3600;
export const NONE_FRESH_SECONDS = 24 * 3600;

export type Gate = { ok: true } | { ok: false; wait: number } | { ok: false; daily: true };

export interface PhotoLookupDeps {
  cached(upc: string): Promise<{ urls: string[]; ageSeconds: number } | null>;
  record(upc: string, urls: string[]): Promise<void>;
  /** Pacing for calls that actually reach UPCitemdb. */
  gate(): Promise<Gate>;
  lookup(upc: string): Promise<LookupResult>;
}

export type PhotoLookupOutcome =
  | { status: 'recorded'; found: boolean; cached: boolean }
  /** No usable digits: nothing to look up, no pace used; saving marks it "no photo found". */
  | { status: 'unusable' }
  | { status: 'wait'; wait: number }
  | { status: 'limit'; retryAt?: number }
  | { status: 'error' };

export function isFresh(c: { urls: string[]; ageSeconds: number }): boolean {
  return c.ageSeconds >= 0 && c.ageSeconds < (c.urls.length ? FOUND_FRESH_SECONDS : NONE_FRESH_SECONDS);
}

/** The barcode's digits without leading zeros, like private.upc_key(); '' when there are none. */
export const upcKey = (upc: string | null | undefined) => (upc ?? '').replace(/\D/g, '').replace(/^0+/, '');

export async function findPhotos(upc: string, d: PhotoLookupDeps): Promise<PhotoLookupOutcome> {
  if (!upcKey(upc)) return { status: 'unusable' };
  const c = await d.cached(upc);
  if (c && isFresh(c)) return { status: 'recorded', found: c.urls.length > 0, cached: true };
  const g = await d.gate();
  if (!g.ok) return 'wait' in g ? { status: 'wait', wait: g.wait } : { status: 'limit' };
  const res = await d.lookup(upc);
  if (res.status === 'limit') return { status: 'limit', retryAt: res.retryAt };
  if (res.status === 'error') return { status: 'error' };
  const urls = res.status === 'found' ? res.images : [];
  await d.record(upc, urls);
  return { status: 'recorded', found: urls.length > 0, cached: false };
}
