import type { Metadata } from 'next';
import Link from 'next/link';
import { PageIntro } from '@/components/marketing/feature-grid';
import { PricingCalculator } from './calculator';
import { paymentsOpen } from '@/lib/billing/open';
import { pricingFaq, pricingLead } from '@/content/pricing-faq';

export const metadata: Metadata = { title: 'Pricing' };

export default function PricingPage() {
  const open = paymentsOpen();
  return (
    <>
      <PageIntro title="Simple monthly pricing">
        <p>{pricingLead(open)}</p>
      </PageIntro>
      <section className="mx-auto max-w-6xl px-4"><PricingCalculator paymentsOpen={open} /></section>
      <section className="mx-auto max-w-3xl px-4 pt-20">
        <h2 className="text-2xl font-extrabold">Questions about billing</h2>
        <dl className="mt-6 divide-y divide-line border-y border-line">
          {pricingFaq(open).map(([q, a]) => (
            <div key={q} className="py-5"><dt className="font-bold">{q}</dt><dd className="mt-1 text-muted">{a}</dd></div>
          ))}
        </dl>
        <p className="mt-6 text-muted">Full details are in the <Link href="/legal/billing" className="font-semibold text-accent-strong underline">subscription terms</Link>.</p>
      </section>
    </>
  );
}
