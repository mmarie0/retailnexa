import { describe, expect, it } from 'vitest';
import { ROLE_DEFAULTS } from '@/lib/auth/permissions';
import { applyOrder, cleanOrder, moveKey, visibleAreas } from './nav';

describe('#231 side menu order', () => {
  it('keeps only known section keys, once each', () => {
    expect(cleanOrder(['sales', 'bills', 'sales', 'nope', 7, null, 'home'])).toEqual(['sales', 'bills', 'home']);
    expect(cleanOrder('sales')).toEqual([]);
    expect(cleanOrder(null)).toEqual([]);
  });

  it('puts saved sections first and appends the rest in the default order', () => {
    const items = [{ key: 'home' }, { key: 'bills' }, { key: 'sales' }, { key: 'staff' }, { key: 'books' }];
    expect(applyOrder(items, ['staff', 'home']).map((i) => i.key)).toEqual(['staff', 'home', 'bills', 'sales', 'books']);
    expect(applyOrder(items, null).map((i) => i.key)).toEqual(['home', 'bills', 'sales', 'staff', 'books']);
    expect(applyOrder(items, ['bogus', 'books']).map((i) => i.key)).toEqual(['books', 'home', 'bills', 'sales', 'staff']);
  });

  it('never shows a section the person may not see, whatever the saved order says', () => {
    const employee = (p: string) => (ROLE_DEFAULTS.employee as readonly string[]).includes(p);
    const areas = visibleAreas(employee, 'retail').filter((a) => a.pages.length > 0);
    const shown = applyOrder(areas, ['business', 'books', 'selling', 'sales']).map((a) => a.key);
    expect(shown.sort()).toEqual(areas.map((a) => a.key).sort());
    expect(shown).not.toContain('selling');
    // Pages inside a section are untouched (still filtered by permission).
    expect(applyOrder(areas, ['sales']).find((a) => a.key === 'sales')?.pages).toEqual(areas.find((a) => a.key === 'sales')?.pages);
  });

  it('moves a section up or down one place for keyboard users', () => {
    const keys = ['home', 'bills', 'sales'];
    expect(moveKey(keys, 'sales', -1)).toEqual(['home', 'sales', 'bills']);
    expect(moveKey(keys, 'home', 1)).toEqual(['bills', 'home', 'sales']);
    expect(moveKey(keys, 'home', -1)).toBe(keys);
    expect(moveKey(keys, 'sales', 1)).toBe(keys);
    expect(moveKey(keys, 'missing', 1)).toBe(keys);
  });
});
