import Link from 'next/link';
import { CLOSED_ACCESS, PAYMENTS_CLOSED, paymentsOpen } from '@/lib/billing/open';
import { buttonClass } from '@/components/ui';
import { ScreenshotFrame } from '@/components/marketing/screenshot-frame';
import { ScreenshotGallery } from '@/components/marketing/screenshot-gallery';
import { BOOKS_SHOTS, RETAIL_OVERVIEW, RETAIL_SHOTS, WHOLESALE_SHOTS } from '@/components/marketing/screenshots';
import { EXTRA_LOCATION_CENTS, formatMoney, PLAN_MONTHLY_CENTS, TRIAL_DAYS } from '@/lib/billing/plans';
import { TRIAL_OFFER } from '@/lib/billing/copy';

export const revalidate = 86400;

const SECTIONS = [
  { title: 'For retail stores', body: 'Register reports, bills, vendors, bank matching, staff schedules and payroll records, profit and partners.', href: '/solutions/retail', label: 'Retail screens', shots: RETAIL_SHOTS },
  { title: 'For wholesale', body: 'Products and stock, customer price tiers and credit, orders with case packs, picking and invoicing, sales reps and commissions, plus bills and bookkeeping. A customer ordering portal is coming soon.', href: '/solutions/wholesale', label: 'Wholesale screens', shots: WHOLESALE_SHOTS },
  { title: 'For the books', body: 'Double-entry accounting underneath it all, so your profit and loss actually reconciles.', href: '/solutions/accounting', label: 'Accounting screens', shots: BOOKS_SHOTS },
];

export default function Home() {
  const open = paymentsOpen();
  return (
    <>
      <section className="mx-auto max-w-6xl px-4 pb-16 pt-12 sm:pt-20">
        <div className="max-w-3xl">
          <h1 className="text-[42px] font-extrabold leading-[1.02] sm:text-[64px]">Know where your business stands before you lock up.</h1>
          <p className="mt-6 max-w-xl text-lg text-muted">
            Sales, vendor bills, bank reconciliation and the books for independent stores and wholesale distributors. One login for every location.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className={buttonClass('primary', 'lg')}>{open ? `Start ${TRIAL_DAYS}-day free trial` : 'Create your account'}</Link>
            <Link href="/demo" className={buttonClass('secondary', 'lg')}>Try the live demo</Link>
          </div>
          <p className="mt-4 text-sm text-muted">{open ? `${TRIAL_OFFER}. Card required to start. You pay nothing today and can cancel before the trial ends.` : PAYMENTS_CLOSED}</p>
        </div>
        <div className="mt-12">
          <ScreenshotFrame shot={RETAIL_OVERVIEW} priority />
          <p className="mt-3 text-sm text-muted">{RETAIL_OVERVIEW.caption} Business names and figures shown are illustrative.</p>
        </div>
      </section>

      <section className="bg-indigo text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-16 px-4 py-16">
          {SECTIONS.map((c) => (
            <div key={c.href} className="border-t-2 border-white/40 pt-4">
              <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
                <div>
                  <h2 className="text-2xl font-bold">{c.title}</h2>
                  <p className="mt-2 max-w-3xl text-white/80">{c.body}</p>
                </div>
                <Link href={c.href} className="font-semibold underline underline-offset-4 hover:text-white/80">Learn more</Link>
              </div>
              <div className="mt-6">
                <ScreenshotGallery shots={c.shots} label={c.label} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20">
        <h2 className="text-3xl font-extrabold">{open ? 'How the free trial works' : 'How to get started'}</h2>
        <ol className="mt-8 grid gap-8 md:grid-cols-3">
          {(open ? [
            ['Create your account', 'Tell us your business name, whether you run retail, wholesale or both, and your first location.'],
            ['Add a payment method', `Stripe holds your card securely. Nothing is charged for ${TRIAL_DAYS} days, then it’s ${formatMoney(PLAN_MONTHLY_CENTS)}/month, plus ${formatMoney(EXTRA_LOCATION_CENTS)}/month for each store location after the first.`],
            ['Decide by day ' + TRIAL_DAYS, 'Keep going and your plan starts automatically, or cancel from the billing page in two clicks.'],
          ] : [
            ['Create your account', 'Tell us your business name, whether you run retail, wholesale or both, and your first location.'],
            ['Look around', 'Try the live demo with made-up data to see every screen before you commit.'],
            ['Choose a plan when payments open', `${PAYMENTS_CLOSED} ${CLOSED_ACCESS}`],
          ]).map(([t, b], i) => (
            <li key={t} className="flex gap-4">
              <span className="num flex size-10 flex-none items-center justify-center rounded-full bg-accent-soft font-extrabold text-indigo">{i + 1}</span>
              <div><h3 className="text-lg font-bold">{t}</h3><p className="mt-1 text-muted">{b}</p></div>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-6xl px-4">
        <div className="flex flex-col gap-6 rounded-[22px] bg-card p-8 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-extrabold">{open ? `One plan: ${TRIAL_OFFER}.` : `One plan: ${formatMoney(PLAN_MONTHLY_CENTS)}/month.`}</h2>
            <p className="mt-1 text-muted">{`Retail, wholesale or both. 1 store location included. Each additional store location is ${formatMoney(EXTRA_LOCATION_CENTS)}/month.`}</p>
          </div>
          <Link href="/pricing" className={buttonClass('primary', 'lg')}>See pricing</Link>
        </div>
      </section>
    </>
  );
}
