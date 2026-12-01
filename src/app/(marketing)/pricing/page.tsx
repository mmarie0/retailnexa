import type { Metadata } from 'next';
import Link from 'next/link';
import { PageIntro } from '@/components/marketing/feature-grid';
import { PricingCalculator } from './calculator';
import { formatMoney, INCLUDED_STORES, PLAN_MONTHLY_CENTS, TRIAL_DAYS } from '@/lib/billing/plans';
import { PAYMENTS_CLOSED, paymentsOpen } from '@/lib/billing/open';
import { TRIAL_OFFER } from '@/lib/billing/copy';

export const metadata: Metadata = { title: 'Pricing' };

const FAQ = [
  ['Why do you need my card for a free trial?', `It lets your account keep running without interruption when the trial ends. You are not charged during the ${TRIAL_DAYS} days, and you can cancel any time before the first payment.`],
  ['What happens if I cancel?', 'You keep access until the end of the period you paid for. After that your account becomes read-only: your records are kept and you can export them or reactivate whenever you like.'],
  ['Can I run retail and wholesale on one account?', `Yes. Choose both and they share one set of books and one team, for the same ${formatMoney(PLAN_MONTHLY_CENTS)} a month.`],
  ['Do more stores cost more?', `No. The plan includes up to ${INCLUDED_STORES} store locations at no extra charge.`],
  ['Who handles my card details?', 'Stripe. Card numbers go straight to Stripe and never touch RetailNexa’s servers.'],
];

export default function PricingPage() {
  const open = paymentsOpen();
  return (
    <>
      <PageIntro title="One simple plan">
        <p>{open ? `Retail, wholesale or both, one price: ${TRIAL_OFFER}.` : `Retail, wholesale or both, one price: ${formatMoney(PLAN_MONTHLY_CENTS)}/month. ${PAYMENTS_CLOSED}`}</p>
      </PageIntro>
      <section className="mx-auto max-w-6xl px-4"><PricingCalculator paymentsOpen={open} /></section>
      <section className="mx-auto max-w-3xl px-4 pt-20">
        <h2 className="text-2xl font-extrabold">Questions about billing</h2>
        <dl className="mt-6 divide-y divide-line border-y border-line">
          {FAQ.filter(([q]) => open || !q.includes('free trial')).map(([q, a]) => (
            <div key={q} className="py-5"><dt className="font-bold">{q}</dt><dd className="mt-1 text-muted">{a}</dd></div>
          ))}
        </dl>
        <p className="mt-6 text-muted">Full details are in the <Link href="/legal/billing" className="font-semibold text-accent-strong underline">subscription terms</Link>.</p>
      </section>
    </>
  );
}
