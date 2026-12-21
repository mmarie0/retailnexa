/**
 * Wholesale item photos and barcode matching. Pure helpers used by the
 * inventory forms, the order scanner, and the server actions.
 */
import { upcKey } from './item-import';

export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
export const PHOTO_MAX_EDGE = 2048;

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ITEM_PHOTO_PATH = new RegExp(`^${UUID}/${UUID}/${UUID}\\.(jpg|png|webp)$`);

/** True when the storage path is this business's file for this item. */
export function itemPhotoPath(org: string, itemId: string, path: string): boolean {
  return path.startsWith(`${org}/${itemId}/`) && ITEM_PHOTO_PATH.test(path);
}

/** Longest edge capped; smaller photos keep their size. */
export function fittedSize(width: number, height: number, maxEdge = PHOTO_MAX_EDGE): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const edge = Math.max(w, h);
  if (edge <= maxEdge) return { width: w, height: h };
  const scale = maxEdge / edge;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** First value that is a usable barcode, in the order the decoder returned them. */
export function firstAcceptedBarcode(values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const code = acceptedBarcode(value);
    if (code) return code;
  }
  return null;
}

/**
 * A scanned or typed barcode we will store or match: 6 to 14 digits.
 * Spaces and dashes are ignored. Anything else (a web link, a short code) is rejected.
 */
export function acceptedBarcode(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/[\s-]/g, '');
  return /^\d{6,14}$/.test(digits) ? digits : null;
}

export interface UpcSibling { id: string; name: string; upc: string | null }

/** Other products in the same business whose UPC matches, ignoring leading zeros. */
export function upcConflicts(items: UpcSibling[], upc: string, exceptId?: string | null): UpcSibling[] {
  const key = upcKey(upc);
  if (!key) return [];
  return items.filter((item) => item.id !== exceptId && upcKey(item.upc) === key);
}

export interface ScanItem { id: string; name: string; upc: string | null; image: string | null }

export type ScanMatch =
  | { ok: true; item: ScanItem; code: string }
  | { ok: false; reason: 'not-barcode' | 'none' | 'many'; code: string };

/** One exact UPC match adds the product. Leading zeros do not matter. */
export function matchCatalogUpc(items: ScanItem[], raw: string): ScanMatch {
  const code = acceptedBarcode(raw);
  if (!code) return { ok: false, reason: 'not-barcode', code: raw.trim() };
  const key = upcKey(code);
  const hits = items.filter((item) => upcKey(item.upc) === key);
  if (hits.length === 1) return { ok: true, item: hits[0], code };
  if (hits.length === 0) return { ok: false, reason: 'none', code };
  return { ok: false, reason: 'many', code };
}
