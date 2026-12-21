import { describe, expect, it } from 'vitest';
import { ACCOUNTING_FEATURES, PLATFORM_FEATURES, RETAIL_FEATURES, WHOLESALE_FEATURES } from './features';
import { PLANS, SHIPPED_PLAN_FEATURES } from '@/lib/billing/plans';

const ALL = [...RETAIL_FEATURES, ...WHOLESALE_FEATURES, ...ACCOUNTING_FEATURES, ...PLATFORM_FEATURES];
const byTitle = (title: string) => ALL.find((f) => f.title === title);

describe('marketing feature claims (#79 honest wording)', () => {
  it('titles are unique', () => {
    expect(new Set(ALL.map((f) => f.title)).size).toBe(ALL.length);
  });

  it('does not claim per-warehouse stock: items have one on-hand count today', () => {
    expect(byTitle('Multiple warehouses')?.status).toBe('in_development');
  });

  it('multiple stores says totals are business-wide, not "separately or combined"', () => {
    const f = byTitle('Multiple stores');
    expect(f?.body).not.toMatch(/separately or combined/i);
    expect(f?.body).toMatch(/whole business/i);
  });

  it('features not built yet stay in development', () => {
    for (const t of ['Barcode labels', 'Vendor price history', 'Customer statements', 'Ordering portal', 'Warehouse operations']) {
      expect(byTitle(t)?.status, t).toBe('in_development');
    }
  });

  it('does not advertise the Ask-a-question AI box the owner excluded for launch (#79 PM)', () => {
    expect(byTitle('Ask Rivascale')).toBeUndefined();
    for (const f of ALL) expect(`${f.title} ${f.body}`, f.title).not.toMatch(/ask retailnexa|ask rivascale|plain english/i);
  });

  it('wholesale plan lists built features as included and keeps the rest as coming soon', () => {
    const inc = PLANS.wholesale.includes;
    const shipped = inc.filter((i) => SHIPPED_PLAN_FEATURES.has(i));
    expect(shipped).toEqual(expect.arrayContaining(['Sales rep logins and commissions', 'Customer price tiers, payment terms and credit limits']));
    expect(inc.filter((i) => /coming soon/i.test(i))).toEqual(expect.arrayContaining(['Branded ordering portal for your customers (coming soon)']));
    expect(PLANS.wholesale.summary).not.toMatch(/bookkeeping today/i);
  });
});
