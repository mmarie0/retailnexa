'use client';
import Link from 'next/link';
import { useState } from 'react';
import { buttonClass, cx } from '@/components/ui';
import { EXTRA_LOCATION_CENTS, formatMoney, INCLUDED_STORES, MAX_EXTRA_LOCATIONS, monthlyTotalCents, normalizeSelection, PLAN_MONTHLY_CENTS, PLANS, TRIAL_DAYS } from '@/lib/billing/plans';
import { PAYMENTS_CLOSED, TRIAL_OFFER } from '@/lib/billing/copy';

/** One plan for Retail, Wholesale or Both (#79): pick what you run, the price is the same. */
export function PricingCalculator({ paymentsOpen = true }: { paymentsOpen?: boolean }) {
  const [retail, setRetail] = useState(true);
  const [wholesale, setWholesale] = useState(false);
  const [locations, setLocations] = useState(INCLUDED_STORES);
  const none = !retail && !wholesale;
  const total = monthlyTotalCents(normalizeSelection({ retail, wholesale, extraLocations: locations - INCLUDED_STORES })) || PLAN_MONTHLY_CENTS;
  const params = new URLSearchParams({ retail: String(retail), wholesale: String(wholesale), locations: String(locations) });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1fr_0.9fr]">
      {(['retail', 'wholesale'] as const).map((k) => {
        const p = PLANS[k];
        const on = k === 'retail' ? retail : wholesale;
        return (
          <div key={k} className={cx('flex flex-col rounded-[22px] border-2 bg-card p-6', on ? 'border-accent-strong' : 'border-line')}>
            <label className="flex cursor-pointer items-start justify-between gap-4">
              <span>
                <span className="block text-2xl font-extrabold">{p.name}</span>
                <span className="mt-1 block text-muted">{p.summary}</span>
              </span>
              <input type="checkbox" className="mt-2 size-5 accent-[#3f63de]" checked={on} onChange={(e) => (k === 'retail' ? setRetail : setWholesale)(e.target.checked)} aria-label={`Include ${p.name}`} />
            </label>
            <ul className="mt-5 space-y-2">
              {p.includes.map((i) => {
                const soon = i.endsWith('(coming soon)');
                return <li key={i} className={soon ? 'flex gap-2 text-muted' : 'flex gap-2'}><span aria-hidden="true" className={soon ? 'text-muted' : 'text-paid'}>{soon ? '○' : '✓'}</span>{i}</li>;
              })}
            </ul>
          </div>
        );
      })}
      <div className="flex flex-col rounded-[22px] bg-indigo p-6 text-white">
        <p className="text-lg font-bold">One plan, one price</p>
        <p className="mt-1 text-sm text-white/85">Retail, Wholesale or both: the same monthly price.</p>
        <label className="mt-5 block text-sm">
          Store locations
          <input type="number" min={INCLUDED_STORES} max={MAX_EXTRA_LOCATIONS + INCLUDED_STORES} value={locations}
            onChange={(e) => setLocations(Math.min(MAX_EXTRA_LOCATIONS + INCLUDED_STORES, Math.max(INCLUDED_STORES, Number(e.target.value) || INCLUDED_STORES)))}
            className="mt-1 block w-24 rounded-lg border border-white/30 bg-white/10 px-3 py-2" aria-label="Store locations" />
        </label>
        <p className="mt-2 text-sm text-white/85">1 store location included. Each additional store location is {formatMoney(EXTRA_LOCATION_CENTS)}/month.</p>
        <p className="num mt-6 text-5xl font-extrabold">{formatMoney(total)}</p>
        <p className="mt-1 text-white/85">{paymentsOpen ? TRIAL_OFFER : 'per month'}</p>
        <p className="mt-4 text-sm text-white/85">
          {paymentsOpen
            ? `You add a card to start, and pay $0 today. Your first payment of ${formatMoney(total)} is taken on day ${TRIAL_DAYS + 1} unless you cancel before then.`
            : PAYMENTS_CLOSED}{' '}Prices exclude any applicable sales tax.
        </p>
        <Link href={`/signup?${params}`} aria-disabled={none}
          className={cx(buttonClass('secondary', 'lg'), 'mt-auto', none && 'pointer-events-none opacity-50')}>
          {paymentsOpen ? 'Start free trial' : 'Create your account'}
        </Link>
      </div>
    </div>
  );
}
