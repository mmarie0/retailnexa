import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeAccess } from './access';
import { CLOSED_ACCESS, PAYMENTS_CLOSED, TRIAL_OFFER, billingStepLabel, checkoutButtonLabel } from './copy';
import { paymentsOpen } from './open';
import { EXTRA_LOCATION_CENTS, formatMoney, TRIAL_DAYS } from './plans';
import { helpArticles } from '@/content/help';
import { pricingFaq, pricingLead } from '@/content/pricing-faq';
import { AR } from '@/lib/i18n/ar';

// #198: while Stripe isn't connected, nothing may promise a trial, a card checkout or a charge date.
const STRIPE = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_PLAN', 'STRIPE_PRICE_EXTRA_LOCATION'];
const OLD_PRICES = ['STRIPE_PRICE_RETAIL', 'STRIPE_PRICE_RETAIL_EXTRA_LOCATION', 'STRIPE_PRICE_WHOLESALE'];
const saved = Object.fromEntries([...STRIPE, ...OLD_PRICES].map((k) => [k, process.env[k]]));
afterEach(() => { for (const k of [...STRIPE, ...OLD_PRICES]) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
const PROMISE = /trial ends|add a card|first payment|day \d+|\d+-day|nothing is charged for/i;

describe('payments open or closed (#198)', () => {
  it('the billing page button promises no card or trial while payments are closed (QA S3 on #249)', () => {
    for (const eligible of [true, false]) {
      const label = checkoutButtonLabel(false, eligible);
      expect(label).not.toMatch(/card|trial|payment/i);
      expect(label in AR).toBe(true);
    }
    expect(checkoutButtonLabel(true, true)).toBe('Add card and start free trial');
    expect(checkoutButtonLabel(true, false)).toBe('Continue to payment');
    const src = fs.readFileSync('src/app/app/billing/billing-forms.tsx', 'utf8');
    expect(src).toContain('checkoutButtonLabel(paymentsReady, trialEligible)');
  });

  it('payments are open only when every Stripe setting is present', () => {
    for (const k of STRIPE) delete process.env[k];
    expect(paymentsOpen()).toBe(false);
    for (const k of STRIPE) process.env[k] = 'x';
    expect(paymentsOpen()).toBe(true);
    delete process.env.STRIPE_PRICE_PLAN;
    expect(paymentsOpen()).toBe(false);
    for (const k of STRIPE) process.env[k] = 'x';
    delete process.env.STRIPE_PRICE_EXTRA_LOCATION;
    expect(paymentsOpen()).toBe(false);
  });

  it('the old per-product prices neither open payments nor are needed (one plan, STRIPE_PRICE_PLAN)', () => {
    for (const k of STRIPE) process.env[k] = 'x';
    for (const k of OLD_PRICES) delete process.env[k];
    expect(paymentsOpen()).toBe(true);
    delete process.env.STRIPE_PRICE_PLAN;
    for (const k of OLD_PRICES) process.env[k] = 'x';
    expect(paymentsOpen()).toBe(false);
  });

  it('a business with no subscription is not told to start a trial while payments are closed', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const closed = computeAccess({ orgStatus: 'active', subscription: null, now, paymentsOpen: false });
    expect(closed.state).toBe('billing_only');
    expect(closed.notice?.message).not.toMatch(/trial\.|payment method/i);
    expect(closed.notice?.message).toMatch(/aren’t connected yet.*Nothing is charged/);
    // Open (and the default) states the offer.
    expect(computeAccess({ orgStatus: 'active', subscription: null, now }).notice?.message).toBe(`Add a payment method to start your free trial: ${TRIAL_OFFER}.`);
  });

  it('help articles promise no trial or card checkout while payments are closed', () => {
    const closed = helpArticles(false);
    const text = closed.flatMap((a) => [a.title, a.summary, ...a.body]).join('\n');
    expect(text).not.toMatch(PROMISE);
    expect(text).toContain(PAYMENTS_CLOSED);
    // Open: the trial article uses the real trial length.
    expect(helpArticles(true).find((a) => a.slug === 'start-your-trial')!.body.join(' ')).toContain(`${TRIAL_DAYS}-day trial`);
    expect(helpArticles(true).find((a) => a.slug === 'start-your-trial')!.body.join(' ')).toContain(TRIAL_OFFER);
    expect(text).not.toContain(TRIAL_OFFER);
    expect(closed.map((a) => a.slug)).toEqual(helpArticles(true).map((a) => a.slug));
  });

  it('no screen hard-codes the trial length; it comes from TRIAL_DAYS', () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name) && !/\.test\.|i18n\/ar\.ts$/.test(p)) {
          const s = fs.readFileSync(p, 'utf8');
          if (/\b\d+-day (free )?trial|charged for \d+ days|\d+ days after a failed payment/i.test(s)) hits.push(path.relative(process.cwd(), p));
        }
      }
    };
    walk(path.join(process.cwd(), 'src'));
    expect(hits).toEqual([]);
  });

  it('the overview checklist promises no trial while payments are closed', () => {
    expect(billingStepLabel(false)).not.toMatch(/trial/i);
    expect(billingStepLabel(true)).toBe('Choose a plan and start your trial');
    const page = fs.readFileSync(path.join(process.cwd(), 'src/app/app/page.tsx'), 'utf8');
    expect(page).not.toContain("'Choose a plan and start your trial'");
  });

  it('while payments are closed, sign-up screens say a new business only sees its billing page (launch checklist, #79)', () => {
    expect(computeAccess({ orgStatus: 'active', subscription: null, now: new Date(), paymentsOpen: false }).canUseApp).toBe(false);
    for (const f of ['src/app/(marketing)/page.tsx', 'src/app/(auth)/signup/page.tsx', 'src/app/onboarding/page.tsx', 'src/content/help.ts', 'src/content/pricing-faq.ts', 'src/app/(marketing)/legal/billing/page.tsx']) {
      expect(fs.readFileSync(path.join(process.cwd(), f), 'utf8'), f).toContain('CLOSED_ACCESS');
    }
    expect(helpArticles(false).find((a) => a.slug === 'start-your-trial')!.body.join(' ')).toContain(CLOSED_ACCESS);
    expect(AR[CLOSED_ACCESS]).toBeTruthy();
    expect(AR[PAYMENTS_CLOSED]).toBeTruthy();
  });

  it('pricing questions promise no card or trial while payments are closed, and the trial is one per owner when open', () => {
    const closed = pricingFaq(false).flat().join('\n') + pricingLead(false);
    expect(closed).not.toMatch(PROMISE);
    expect(closed).not.toMatch(/card|trial ends|cancel/i);
    expect(closed).toContain(CLOSED_ACCESS);
    const open = pricingFaq(true).flat().join('\n') + pricingLead(true);
    expect(open).not.toMatch(/every plan starts with/i);
    expect(pricingLead(true)).toContain(TRIAL_OFFER); // #79: 30 days free, then $99.99/month
    expect(pricingLead(true)).toMatch(/free trial is one per owner/);
  });
  it('store-count answers: 1 location included, then $49.99/month, for any business type', () => {
    const answer = `The plan includes 1 store location. Each additional store location is ${formatMoney(EXTRA_LOCATION_CENTS)} per month.`;
    for (const open of [true, false]) {
      expect(pricingFaq(open).find(([q]) => q === 'Do more stores cost more?')?.[1]).toBe(answer);
    }
    const help = helpArticles(true).find((a) => a.slug === 'locations')!.body.join(' ');
    expect(help).toContain(`Each additional store location is ${formatMoney(EXTRA_LOCATION_CENTS)} a month`);
    expect(help).not.toMatch(/up to 50|no extra charge/);
  });
});
