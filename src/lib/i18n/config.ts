/**
 * Languages. English text is the key: t('Create order') looks up the Arabic
 * and falls back to the English when a phrase isn't translated yet. A unit
 * test (i18n.test.ts) fails if a t('…') phrase in the code has no Arabic.
 */
export const LOCALES = ['en', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];
export const LANG_COOKIE = 'rn_lang';
export const isLocale = (v: unknown): v is Locale => LOCALES.includes(v as Locale);
export const dirOf = (l: Locale) => (l === 'ar' ? 'rtl' : 'ltr');
/** BCP 47 tag for dates and month names: Arabic words with Western digits, as in the app shell (#221). */
export const dateLocale = (l: Locale) => (l === 'ar' ? 'ar-u-nu-latn' : 'en-US');
/** Weekday name in a date locale (dow 0 = Sunday; 2026-11-01 is a Sunday) (#221). */
export const weekdayName = (loc: string, dow: number, weekday: 'long' | 'short' = 'long') =>
  new Date(Date.UTC(2026, 10, 1 + dow)).toLocaleDateString(loc, { timeZone: 'UTC', weekday });
export const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', ar: 'العربية' };

export type Vars = Record<string, string | number>;
export type Dict = Record<string, string>;
export type T = (text: string, vars?: Vars) => string;

/** Unicode first-strong isolate and its closing mark (U+2068, U+2069). */
export const FSI = '\u2068';
export const PDI = '\u2069';

/**
 * Build t() for a dictionary: lookup, then fill {name} placeholders.
 * In a translated (Arabic) sentence each filled-in value is wrapped in
 * FSI…PDI, so an amount (-$12.00), a range or a date keeps its own direction
 * inside right-to-left text instead of the minus or the order flipping
 * (#244 audit Low; the same thing Fluent's `useIsolating` does). English
 * output, and any text with no translation, is unchanged.
 */
export function makeT(dict: Dict | null): T {
  return (text, vars) => {
    const hit = dict?.[text];
    let out = hit || text;
    if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(hit ? `${FSI}${v}${PDI}` : String(v));
    return out;
  };
}

/** Plural categories Arabic uses (Intl.PluralRules('ar')); English uses one/other. */
export const AR_PLURALS = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;

/**
 * Plural-aware t() (#221). `one` and `other` are the English keys, with {n}
 * for the count. Arabic has six plural forms, so ar.ts holds one entry per
 * form under `${other}|${category}` (e.g. '{n} days with sales|two').
 * Register every `other` key in PLURAL_KEYS so a test checks all forms exist.
 */
export function tn(t: T, l: Locale, n: number, one: string, other: string): string {
  if (l === 'ar') {
    const key = `${other}|${new Intl.PluralRules('ar').select(n)}`;
    const out = t(key, { n });
    if (out !== key.split('{n}').join(String(n))) return out;
  }
  return t(n === 1 ? one : other, { n });
}

/** Every `other` key passed to tn(): each needs all AR_PLURALS forms in ar.ts. */
export const PLURAL_KEYS = ['{n} days with sales', '{n} items due', '{n} orders due', '{n} bills due', '{n} items', '{n} orders', '{n} bills', '{n} lines', '{n} recurring bills are due.', '{n} invoices', '{n} vendors', 'Imported {n} lines', 'Import {n} lines', '{n} days apart', 'Outstanding {n} days', 'net sales on {n} days', '{n} categories', '{n} daily reports', 'Saved {n} months.', 'Saved {n} categories.', '{n} lines skipped.', 'Vela Sales Summary: {n} days ready, recorded as the whole store (“All registers”).', 'Import {n} days', '{n} days ready.', '{n} rows have problems and won’t be imported.', 'Recorded {n} days', 'Recorded {n} days and posted them to the books.', '{n} months', '{n} distributions', '{n} days', '{n} employees', '{n} people', 'Copied {n} shifts from last week.', 'Pay run saved for {n} employees. Open Paystubs to print them.', 'Net {n}', '{n} files', '{n} days overdue', 'Every {n} days', 'Every {n} weeks', 'Every {n} months', 'Every {n} years', '{n} times'] as const;

/** Keeps an amount like "$0.00" or "(12.50)" in one left-to-right piece inside Arabic text (Unicode LRI…PDI, the text form of <bdi dir="ltr">). */
export const ltr = (s: string) => `\u2066${s}\u2069`;
