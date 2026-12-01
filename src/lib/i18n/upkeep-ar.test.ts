import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { makeT } from './config';
import { plainT } from './testing';
import { EVERY_LABELS, EVERY_N, TEMPLATES, everyText } from '@/lib/upkeep';
import { PILL, UNITS } from '@/app/app/upkeep/page';

describe('Upkeep in Arabic (#221)', () => {
  const t = plainT(makeT(AR));
  it('suggested tasks, their areas, statuses, units and "every" labels have Arabic', () => {
    const keys = [...TEMPLATES.flatMap((x) => [x.name, x.area]), ...Object.values(PILL).map(([, l]) => l), ...Object.values(UNITS), ...EVERY_LABELS];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('says how often in Arabic with the right plural form, and stays the same in English', () => {
    expect(everyText({ every_n: 1, every_unit: 'months' }, t, 'ar')).toBe('كل شهر');
    expect(everyText({ every_n: 2, every_unit: 'weeks' }, t, 'ar')).toBe('كل أسبوعين');
    expect(everyText({ every_n: 3, every_unit: 'months' }, t, 'ar')).toBe('كل 3 أشهر');
    expect(everyText({ every_n: 12, every_unit: 'days' }, t, 'ar')).toBe('كل 12 يومًا');
    expect(everyText({ every_n: 3, every_unit: 'months' })).toBe('Every 3 months');
    expect(everyText({ every_n: 1, every_unit: 'years' })).toBe('Every year');
    expect(Object.values(EVERY_N).every((k) => k in AR)).toBe(true);
  });
  it('every Upkeep action message has Arabic, and a suggested task is saved under its name in the page language', () => {
    const src = fs.readFileSync('src/app/app/upkeep/actions.ts', 'utf8');
    const fromAction = [...[...src.matchAll(/(?:fail|ok|min\(1,)\s*\(?'([^']+)'/g), ...src.matchAll(/: '([A-Z][^']+)' \}/g)].map((m) => m[1]),
      ...[...src.matchAll(/\? '([A-Z][^']+)' : '([A-Z][^']+)'/g)].flatMap((m) => [m[1], m[2]])];
    expect(fromAction).toEqual(expect.arrayContaining(['Task added.', 'Marked done.', 'Name the task', 'Enter an amount']));
    expect(fromAction.filter((k) => !(k in AR))).toEqual([]);
    expect(src).toContain('name = tr(t.name)');
    expect(src).not.toMatch(/ok\(`Added \$\{/);
  });
});
