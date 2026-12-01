import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from '@/lib/i18n/ar';
import { TYPES } from './form';

/** QA S3 on #249: the business-type cards on onboarding were English in Arabic, because the loop variable shadowed t. */
describe('onboarding business-type cards', () => {
  it('every label and description has Arabic', () => {
    expect(TYPES.flatMap((x) => [x.label, x.body]).filter((k) => !(k in AR))).toEqual([]);
  });
  it('they are shown through t(), and the loop variable no longer hides t', () => {
    const src = fs.readFileSync('src/app/onboarding/form.tsx', 'utf8');
    expect(src).not.toMatch(/TYPES\.map\(\(t\)/);
    expect(src).toContain('{t(type.label)}');
    expect(src).toContain('{t(type.body)}');
  });
});
