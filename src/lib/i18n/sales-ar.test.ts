import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { makeT, tn } from './config';
import { plainT } from './testing';
import { SALES_FIELDS } from '../sales/import';
import { SHEET_ERRORS } from '@/app/app/sales/history/upload';
import { IMPORTER_ERRORS } from '@/app/app/sales/import/importer';

/** #221 batch 8: the Sales pages (daily, months & history, categories, add sales). */
describe('Arabic: Sales', () => {
  it('labels from lookup tables, browser-side errors and the sales actions’ messages have Arabic', () => {
    const src = ['src/app/app/sales/actions.ts', 'src/app/app/sales/history/actions.ts'].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    const fromAction = [...src.matchAll(/fail\('([^']+)'/g), ...src.matchAll(/ok\('([^']+)'/g), ...src.matchAll(/: '([A-Z][^']+)' \}/g), ...src.matchAll(/message: '([^']+)'/g),
      ...src.matchAll(/errors: \['([^']+)'\]/g), ...src.matchAll(/(?:min|max)\(\d+, '([^']+)'\)/g), ...src.matchAll(/\? '([a-z][^']+)' :/g)].map((m) => m[1]);
    expect(fromAction.length).toBeGreaterThanOrEqual(15);
    const keys = [...fromAction, ...SALES_FIELDS.map((f) => f.label), ...SHEET_ERRORS, ...IMPORTER_ERRORS,
      // SOURCE on the daily page, MONTH_FIELDS on Months & history, money() labels on Add sales.
      'Entered', 'Imported', 'Vela POS', 'Sales', 'Gross (optional)', 'Tax', 'Cash', 'Card', 'Store card', 'Points / discounts',
      'Gross sales (excl. tax)', 'Discounts / returns', 'Sales tax', 'Store credit / gift card', 'No sales in that range', 'No sales recorded yet',
      'Reading…', 'Upload monthly reports', 'Upload category report', 'Your account is read-only right now, so changes can’t be saved. Check the billing page.'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('counts read naturally in Arabic and stay plain English otherwise', () => {
    const t = plainT(makeT(AR)), en = makeT(null);
    expect(tn(t, 'ar', 2, 'Import {n} day', 'Import {n} days')).toBe('استيراد يومين');
    expect(tn(t, 'ar', 11, 'Recorded {n} day', 'Recorded {n} days')).toBe('تم تسجيل 11 يومًا');
    expect(tn(en, 'en', 1, 'Saved {n} month.', 'Saved {n} months.')).toBe('Saved 1 month.');
    expect(tn(en, 'en', 3, '{n} days ready.', '{n} days ready.')).toBe('3 days ready.');
  });
  it('no Sales page builds English month names or plural endings in code', () => {
    for (const f of ['src/app/app/sales/page.tsx', 'src/app/app/sales/categories/page.tsx', 'src/app/app/sales/history/page.tsx', 'src/app/app/sales/history/upload.tsx', 'src/app/app/sales/import/importer.tsx']) {
      const s = fs.readFileSync(f, 'utf8');
      expect(s, f).not.toMatch(/'en-US', \{[^}]*month/);
      expect(s, f).not.toMatch(/=== 1 \? '' : 's'/);
      expect(s, f).not.toContain("'Jan', 'Feb'");
    }
  });
});

/** #221 batch 9: Profit by month, its tabs and the Year-end report. */
describe('Arabic: Profit', () => {
  it('tabs, Excel sheet names, chosen-in-code text and the profit-month actions’ messages have Arabic', async () => {
    const { TABS } = await import('@/app/app/profit/tabs');
    const src = fs.readFileSync('src/app/app/profit/actions.ts', 'utf8');
    const fromAction = [...src.matchAll(/fail\('([^']+)'/g), ...src.matchAll(/ok\(cents === null \? '([^']+)' : '([^']+)'\)/g), ...src.matchAll(/: '([A-Z][^']+)' \}/g)].flatMap((m) => m.slice(1));
    fromAction.push(...[...src.matchAll(/ok\('([^']+)'\)/g), ...src.matchAll(/getT\(\)\)\('([^']+)'/g)].map((m) => m[1]));
    expect(fromAction.length).toBeGreaterThanOrEqual(20);
    const yearEnd = fs.readFileSync('src/app/app/profit/year-end/page.tsx', 'utf8');
    const sheets = [...yearEnd.matchAll(/&& '([^']+)'/g), ...yearEnd.matchAll(/^\s+'([^']+)',$/gm)].map((m) => m[1]);
    expect(sheets.length).toBe(6);
    const keys = [...TABS.map((x) => x.label), ...fromAction, ...sheets, 'Some parts are left out because you can’t see bills or payroll.', 'Some parts are left out because you can’t see bills.',
      'Some parts are left out because you can’t see payroll.', '{v0} is projected: sales on pace and payroll as scheduled.', '{v0} is entered by hand.', 'Saved {n} months.|few'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('report figures and partner payment methods have Arabic', async () => {
    const { FIGURES } = await import('@/app/app/profit/report/page');
    const { PAY_METHOD } = await import('../profit/partners');
    expect([...FIGURES, ...Object.values(PAY_METHOD)].filter((k) => !(k in AR))).toEqual([]);
  });
  it('Profit pages build no English month names in code', () => {
    for (const f of ['src/app/app/profit/page.tsx', 'src/app/app/profit/year-end/page.tsx', 'src/app/app/profit/report/page.tsx']) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/'en-US'/);
  });
});
