import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { PAY_METHOD_LABEL } from '../staff/payroll';

/** #221 batch 10: Staff pages. */
describe('Arabic: Staff', () => {
  it('paystubs: pay methods and labels chosen in code have Arabic', () => {
    const keys = [...Object.values(PAY_METHOD_LABEL), 'Hide employer taxes', 'Show employer taxes', 'All', 'Paystubs', 'Employee', 'Voided'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('paystub pages build no English dates in code', () => {
    for (const f of ['src/app/app/staff/stubs/page.tsx', 'src/app/app/staff/stubs/[id]/page.tsx', 'src/app/app/staff/labor/page.tsx']) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/'en-US'/);
  });
  it('labor %: the target marker sits at the inline start, so it mirrors in Arabic', () => {
    const src = fs.readFileSync('src/app/app/staff/labor/page.tsx', 'utf8');
    expect(src).toContain('insetInlineStart: `calc(');
    expect(src).not.toMatch(/style=\{\{ left:/);
  });
});
