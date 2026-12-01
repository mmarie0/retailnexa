import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { makeT } from './config';
import { PLANS } from '@/lib/billing/plans';
import { CLOSED_ACCESS, PAYMENTS_CLOSED } from '@/lib/billing/copy';
import { pricingFaq, pricingLead } from '@/content/pricing-faq';

describe('Pricing in Arabic (#221, batch 13)', () => {
  it('every plan name, summary and included item has Arabic, including the honest wholesale wording (#79)', () => {
    const keys = Object.values(PLANS).flatMap((p) => [p.name, p.summary, ...p.includes]);
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
    expect(Object.keys(AR).filter((k) => k.startsWith('For distributors: bookkeeping today'))).toEqual([]);
  });
  it('items still coming soon say so in Arabic too', () => {
    const soon = Object.values(PLANS).flatMap((p) => p.includes).filter((i) => i.endsWith('(coming soon)'));
    expect(soon.length).toBeGreaterThan(0);
    expect(soon.filter((i) => !AR[i].endsWith('(قريبًا)'))).toEqual([]);
  });
  it('the billing questions and opening line are fully Arabic, open or closed', () => {
    const t = makeT(AR);
    for (const open of [true, false]) {
      const en = [...pricingFaq(open).flat(), pricingLead(open)];
      const ar = [...pricingFaq(open, t).flat(), pricingLead(open, t)];
      expect(ar.filter((s, i) => s === en[i])).toEqual([]);
      expect(ar.join(' ')).not.toMatch(/\b(the|and|your|you|trial|card)\b/i);
    }
    expect(pricingFaq(false, t)[0][1]).toBe(`${AR[PAYMENTS_CLOSED]} ${AR[CLOSED_ACCESS]}`);
    expect(pricingLead(true, t)).toContain('7');
  });
  it('the plan picker shows its text through t(), with amounts kept left-to-right', () => {
    const src = fs.readFileSync('src/app/(marketing)/pricing/calculator.tsx', 'utf8');
    expect(src).toContain('useT()');
    expect(src).toMatch(/\{t\(p\.name\)\}/);
    expect(src).toMatch(/\{t\(p\.summary\)\}/);
    expect(src).toMatch(/\{t\(i\)\}/);
    expect(src).toContain('t(PAYMENTS_CLOSED)');
    expect(src).toMatch(/ltr\(formatMoney\(total\)\)/);
  });
});
