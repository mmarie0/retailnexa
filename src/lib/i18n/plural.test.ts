import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { AR_PLURALS, PLURAL_KEYS, makeT, tn } from './config';
import { plainT } from './testing';

// #221: counts use Arabic plural forms instead of an English "s" glued to a translated word.
describe('tn() plural-aware text', () => {
  it('every registered plural key has English one/other and all six Arabic forms', () => {
    const missing = PLURAL_KEYS.flatMap((k) => [k, ...AR_PLURALS.map((c) => `${k}|${c}`)]).filter((k) => !(k in AR));
    expect(missing).toEqual([]);
  });
  it('English: 1 day vs n days', () => {
    const t = makeT(null);
    expect(tn(t, 'en', 1, '1 day with sales', '{n} days with sales')).toBe('1 day with sales');
    expect(tn(t, 'en', 0, '1 day with sales', '{n} days with sales')).toBe('0 days with sales');
    expect(tn(t, 'en', 12, '1 day with sales', '{n} days with sales')).toBe('12 days with sales');
  });
  it('Arabic picks the form for the count and never shows a Latin "s"', () => {
    const t = plainT(makeT(AR));
    const f = (n: number) => tn(t, 'ar', n, '1 day with sales', '{n} days with sales');
    expect(f(1)).toBe('يوم واحد مع المبيعات');
    expect(f(2)).toBe('يومان مع المبيعات');
    expect(f(3)).toBe('3 أيام مع المبيعات');
    expect(f(11)).toBe('11 يومًا مع المبيعات');
    expect(f(0)).toBe('0 يوم مع المبيعات');
    for (const n of [0, 1, 2, 5, 11, 100]) expect(f(n)).not.toMatch(/[A-Za-z]/);
  });
  it('falls back to the English key when an Arabic form is missing', () => {
    const t = makeT({});
    expect(tn(t, 'ar', 4, '1 thing', '{n} things')).toBe('4 things');
  });
});
