import { makeT, type Dict, type Locale, type T } from './config';

const byLocale = new Map<Locale, { dict: Dict | null; t: T }>();

/**
 * One t() per language for the life of the page (#250). The server sends the dictionary
 * as a prop, so after every router.refresh() it arrives as a new object with the same
 * words. Rebuilding t() for it would re-run every effect that lists t, such as the 2FA
 * setup. A dictionary with different words (a new deploy, a dev edit) still gets a new t().
 */
export function stableT(locale: Locale, dict: Dict | null): T {
  const hit = byLocale.get(locale);
  if (hit && (hit.dict === dict || sameWords(hit.dict, dict))) return hit.t;
  const t = makeT(dict);
  byLocale.set(locale, { dict, t });
  return t;
}

function sameWords(a: Dict | null, b: Dict | null) {
  if (a === null || b === null) return a === b;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}
