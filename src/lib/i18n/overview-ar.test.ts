import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { RANGES } from '@/lib/dashboard/overview';
import { ROLE_LABELS } from '@/lib/auth/permissions';

// #221: Overview text that is built in code (so the t('…') scan can't see it) still needs Arabic.
describe('Overview in Arabic (#221)', () => {
  it('every date-range chip and role name has Arabic', () => {
    const keys = [...RANGES.map(([, label]) => label), ...Object.values(ROLE_LABELS)];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('Overview dates and month names follow the language, not a fixed en-US', () => {
    for (const f of ['src/app/app/page.tsx', 'src/app/app/_dashboard/range-view.tsx', 'src/app/app/_dashboard/trend-chart.tsx', 'src/app/app/_dashboard/daily-sales-chart.tsx'])
      expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/'en-US'/);
  });
});
