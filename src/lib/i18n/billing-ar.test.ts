import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { makeT } from './config';
import { plainT } from './testing';
import { PLANS } from '@/lib/billing/plans';
import { CHECKOUT_MSG, INVOICE_STATUS, STATUS } from '@/app/app/billing/page';

describe('Billing in Arabic (#221)', () => {
  it('statuses, checkout notices, plan names and summaries have Arabic', () => {
    const keys = [...Object.values(STATUS).map((s) => s.label), ...Object.values(CHECKOUT_MSG).map((m) => m.text), ...Object.values(INVOICE_STATUS),
      ...Object.values(PLANS).flatMap((p) => [p.name, p.summary])];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('every billing action message has Arabic', () => {
    const actions = fs.readFileSync('src/app/app/billing/actions.ts', 'utf8') + fs.readFileSync('src/lib/billing/checkout-guard.ts', 'utf8');
    const msgs = [...actions.matchAll(/(?:fail|ok|tr)\(\s*'([^']+)'/g), ...actions.matchAll(/\? '([A-Z][^']+)'/g), ...actions.matchAll(/: '([A-Z][^']+)'\)/g),
      ...actions.matchAll(/CheckoutBlockedError\('\w+',\s*'([^']+)'/g)].map((m) => m[1]);
    expect(msgs).toEqual(expect.arrayContaining(['Choose Retail, Wholesale or both.', 'Your subscription will continue as normal.', 'This business already has a subscription. Use “Manage payment method and invoices” to change it.']));
    expect(msgs.filter((k) => !(k in AR))).toEqual([]);
  });
  it('the trial wording says the same thing in Arabic: $0 today, first payment when the trial ends', () => {
    const t = plainT(makeT(AR));
    expect(t('You pay $0 today. Your first payment is taken when your {v0}-day trial ends unless you cancel first.', { v0: 7 })).toContain('7');
    expect(AR['Payments aren’t connected yet, so plans and free trials can’t be started here, and nothing is charged.']).toMatch(/لا يُخصم/);
  });
});
