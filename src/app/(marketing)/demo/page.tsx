import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/action-form';
import { SubmitButton } from '@/components/submit-button';
import { Card, Notice, buttonClass } from '@/components/ui';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';
import { paymentsOpen } from '@/lib/billing/open';
import { DEMO_MINUTES, isSandboxUser } from '@/lib/demo/session';
import { startDemo } from './actions';

export const metadata: Metadata = { title: 'Live demo', description: 'Open your own demo business in the real RetailNexa portal. Made-up data, no signup, resets when you leave.' };
// Making a demo business takes a few seconds to fill (one or two hundred database calls).
export const maxDuration = 60;

export default async function DemoPage({ searchParams }: { searchParams: Promise<{ ended?: string }> }) {
  const { ended } = await searchParams;
  let user: { email?: string; app_metadata?: Record<string, unknown> } | null = null;
  if (isSupabaseConfigured()) user = (await (await createClient()).auth.getUser()).data.user;
  const inDemo = isSandboxUser(user);

  const endedNote = {
    left: 'Your demo has ended and everything in it was deleted.',
    closed: 'Your last demo ended when you closed your browser, so everything in it was deleted.',
    expired: `Your demo reached its ${DEMO_MINUTES / 60}-hour limit and was deleted.`,
    error: 'We couldn’t start a new demo. Please try again.',
  }[ended ?? ''];

  const demos = [
    {
      type: 'retail', title: 'Retail store', button: 'Open the retail demo',
      text: 'A beauty supply store with six weeks of daily sales, vendor bills to approve and pay, staff and store upkeep.',
    },
    {
      type: 'wholesale', title: 'Wholesale distributor', button: 'Open the wholesale demo',
      text: 'A beauty distributor with customers and price tiers, products and stock, quotes and orders being picked, invoices and payments.',
    },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-10">
      <h1 className="text-[36px] font-extrabold leading-tight sm:text-[44px]">Try the real RetailNexa</h1>
      <p className="mt-3 max-w-3xl text-lg text-muted">
        Open your own demo business in the real portal, filled with made-up records. Click anything: record sales, pay bills, build orders. Nothing you do is kept. Your demo resets when you leave or close your browser, and ends after {DEMO_MINUTES / 60} hours at the latest. No signup needed.
      </p>

      <div className="mt-6 flex flex-col gap-3">
        {endedNote && <Notice tone={ended === 'error' ? 'warning' : 'info'}>{endedNote}</Notice>}
        {inDemo ? (
          <Notice tone="info" action={<Link href="/app" className={buttonClass('primary', 'sm')}>Back to your demo</Link>}>
            You have a demo open. Opening another one deletes it and starts fresh.
          </Notice>
        ) : user ? (
          <Notice tone="warning">You’re signed in as {user.email}. Opening the demo signs you out of your account first.</Notice>
        ) : null}
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {demos.map((d) => (
          <Card key={d.type} className="flex flex-col gap-3 p-6">
            <h2 className="text-xl font-extrabold">{d.title}</h2>
            <p className="flex-1 text-muted">{d.text}</p>
            <ActionForm action={startDemo} quiet className="flex flex-col gap-2">
              <input type="hidden" name="type" value={d.type} />
              <SubmitButton size="lg" pendingText="Setting up your demo… (about 20 seconds)">{d.button}</SubmitButton>
            </ActionForm>
          </Card>
        ))}
      </div>

      <p className="mt-8 text-sm text-muted">
        Every name and number in the demo is made up. Paying, inviting people and photo search are turned off.{' '}
        <Link href="/signup" className="font-semibold text-accent-strong">{paymentsOpen() ? 'Start your free trial' : 'Create your account'}</Link>
        {' · '}
        <Link href="/request-demo" className="font-semibold text-accent-strong">Request a guided demo</Link>
      </p>
    </div>
  );
}
