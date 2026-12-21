import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { AR } from '@/lib/i18n/ar';
import { makeT } from '@/lib/i18n/config';
import { computeAccess } from './access';
import { TRIAL_OFFER } from './copy';
import { PLANS } from './plans';
import { PricingCalculator } from '@/app/(marketing)/pricing/calculator';
import PricingPage from '@/app/(marketing)/pricing/page';
import Home from '@/app/(marketing)/page';
import BillingTerms from '@/app/(marketing)/legal/billing/page';

// #79 owner's pricing decision: the first month is free, then $99.99/month, one plan.
const OFFER = '30 days free, then $99.99/month';
const STRIPE = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_PLAN', 'STRIPE_PRICE_EXTRA_LOCATION'];
const saved = Object.fromEntries(STRIPE.map((k) => [k, process.env[k]]));
afterEach(() => { for (const k of STRIPE) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
const setOpen = (open: boolean) => { for (const k of STRIPE) { if (open) process.env[k] = k === 'STRIPE_SECRET_KEY' ? 'sk_test_x' : 'x'; else delete process.env[k]; } };
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/<!-- -->/g, '');

describe('pricing copy: "30 days free, then $99.99/month" (#79)', () => {
  it('the offer is built from TRIAL_DAYS and PLAN_MONTHLY_CENTS and has its Arabic', () => {
    expect(TRIAL_OFFER).toBe(OFFER);
    expect(makeT(AR)(TRIAL_OFFER)).toBe('30 يومًا مجانًا، ثم 99.99 دولارًا شهريًا');
  });

  it('the trial banner for a business with no plan states the offer, in English and Arabic', () => {
    const msg = computeAccess({ orgStatus: 'active', subscription: null, now: new Date('2026-12-02T12:00:00Z') }).notice!.message;
    expect(msg).toBe(`Add a payment method to start your free trial: ${OFFER}.`);
    expect(makeT(AR)(msg)).toContain('30 يومًا مجانًا، ثم 99.99 دولارًا شهريًا');
  });

  it('the plan lists have Arabic for the included store and the extra-location price', () => {
    expect(makeT(AR)(PLANS.retail.includes[0])).not.toBe(PLANS.retail.includes[0]);
    expect(makeT(AR)(PLANS.retail.includes[1])).not.toBe(PLANS.retail.includes[1]);
  });

  it('pricing, home and subscription terms show the offer when payments are open', () => {
    setOpen(true);
    expect(html(createElement(PricingCalculator, { paymentsOpen: true }))).toContain(OFFER);
    expect(html(createElement(PricingPage))).toContain(OFFER);
    expect(html(createElement(Home))).toContain(OFFER);
    const terms = html(createElement(BillingTerms));
    expect(terms).toContain('one 30-day free trial, not one per business');
    expect(terms).toContain('$99.99');
    expect(terms).toContain('$49.99');
  });

  it('no trial or card promise anywhere while payments are closed (#198)', () => {
    setOpen(false);
    for (const page of [html(createElement(PricingCalculator, { paymentsOpen: false })), html(createElement(PricingPage)), html(createElement(Home))]) {
      expect(page).not.toContain(OFFER);
      expect(page).not.toMatch(/30-day|days free|start (a |your )?free trial|add a card|\$0 today|first payment/i);
      expect(page).toContain('$99.99');
      expect(page).toContain('$49.99');
    }
  });

  it('no old price or one-week trial wording is left in the app', () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) && !p.includes(`${path.sep}demo${path.sep}`)) {
          const s = fs.readFileSync(p, 'utf8');
          if (/7-day|seven-day|\$?129\.99|\$?149\.99|\b12999\b|\b14999\b/i.test(s)) hits.push(path.relative(process.cwd(), p));
        }
      }
    };
    walk(path.join(process.cwd(), 'src'));
    expect(hits).toEqual([]);
  });
});
