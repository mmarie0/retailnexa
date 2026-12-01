import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { AR_PLURALS, makeT, tn } from './config';
import { plainT } from './testing';
import { US_TIMEZONES } from '../timezones';
import { BUSINESS_TYPE } from '@/app/app/settings/page';
import { KIND } from '@/app/app/settings/locations/page';
import { GROUPS } from '@/app/app/settings/storage/page';

/** #221 batch 12: Settings → profile, locations, storage, support access, export. */
describe('Arabic: Settings', () => {
  it('labels chosen in code (business type, location kind, time zones, storage rows) have Arabic', () => {
    const keys = [...Object.values(BUSINESS_TYPE), ...Object.values(KIND), ...US_TIMEZONES.map(([, l]) => l),
      ...GROUPS.flatMap((g) => [g.title, ...g.rows.map(([, l]) => l)])];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('every settings action message has Arabic, including the ones that carry a value', () => {
    const src = fs.readFileSync('src/app/app/settings/actions.ts', 'utf8');
    const msgs = [...src.matchAll(/(?:fail|ok|getT\(\)\))\('([^']+)'/g)].map((m) => m[1]);
    expect(msgs.length).toBeGreaterThanOrEqual(14);
    expect(msgs.filter((k) => !(k in AR))).toEqual([]);
    expect(src).not.toMatch(/ok\(`/);
    expect(src).not.toMatch(/message: `/);
  });
  it('the invoice-file count uses Arabic plural forms', () => {
    const t = plainT(makeT(AR));
    for (const c of AR_PLURALS) expect(`{n} files|${c}` in AR, c).toBe(true);
    expect(tn(t, 'ar', 2, '1 file', '{n} files')).toBe('ملفان');
    expect(tn(t, 'ar', 5, '1 file', '{n} files')).toBe('5 ملفات');
    expect(tn(makeT(null), 'en', 1, '1 file', '{n} files')).toBe('1 file');
  });
  it('storage counts and support-access times follow the page language, not a fixed en-US', () => {
    for (const f of ['src/app/app/settings/storage/page.tsx', 'src/app/app/settings/support-access/page.tsx'])
      expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/toLocaleString\((?:'en-US')?\)/);
  });
});
