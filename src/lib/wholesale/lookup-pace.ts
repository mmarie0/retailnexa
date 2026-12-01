/**
 * Pacing for the product photo search (#238 L3). UPCitemdb's free plan allows
 * 6 lookups a minute and 100 a day, and asking again after a 429 pushes the
 * reset further out. So the page asks for one lookup at a time, at most one
 * every 12 seconds (5 a minute), the server refuses anything faster per
 * business, and after a 429 the page waits for the reset only if it is close.
 */
export const LOOKUPS_PER_MINUTE = 5;
export const LOOKUP_GAP_MS = 12_000;
/**
 * Downloads of suggested photos (previews and approvals) per business per 10
 * minutes, and product spreadsheet downloads (#238 L5). Generous for a person
 * reviewing a page of suggestions; stops a script hammering other sites.
 */
export const PHOTO_FETCHES_PER_10_MIN = 600;
export const SHEET_DOWNLOADS_PER_10_MIN = 30;
/** After a 429, keep going on our own only if the limit resets within this long. */
export const MAX_AUTO_WAIT_MS = 90_000;

export interface PaceInput {
  ok: boolean;
  looked?: number;
  left?: number;
  limit?: boolean;
  /** Unix ms when UPCitemdb said its limit resets. */
  retryAt?: number;
  /** Seconds the server asked the page to wait (our own per-business pacing). */
  wait?: number;
}

/** Milliseconds to wait before the next lookup, or null to stop. */
export function nextWait(r: PaceInput, now: number, startedAt: number): number | null {
  if (r.wait && r.wait > 0) return Math.max(r.wait * 1000, LOOKUP_GAP_MS);
  if (r.limit) {
    if (!r.retryAt) return null;
    const until = r.retryAt - now;
    return until <= MAX_AUTO_WAIT_MS ? Math.max(until, LOOKUP_GAP_MS) + 1000 : null;
  }
  if (!r.ok || !r.left || !r.looked) return null;
  return Math.max(0, startedAt + LOOKUP_GAP_MS - now);
}
