import type { Metadata } from 'next';
import Link from 'next/link';
import { SignupForm } from '../forms';
import { TRIAL_DAYS } from '@/lib/billing/plans';
import { CLOSED_ACCESS, PAYMENTS_CLOSED, paymentsOpen } from '@/lib/billing/open';
import { TRIAL_OFFER } from '@/lib/billing/copy';
import { getT } from '@/lib/i18n/server';

export const metadata: Metadata = { title: 'Sign up' };

export default async function SignupPage({ searchParams }: PageProps<'/signup'>) {
  const t = await getT();
  const sp = await searchParams;
  // Carry a plan chosen on the pricing page through to onboarding/billing.
  const plan = new URLSearchParams();
  for (const k of ['retail', 'wholesale']) if (typeof sp[k] === 'string') plan.set(k, sp[k] as string);
  if (typeof sp.locations === 'string' && /^\d{1,2}$/.test(sp.locations)) plan.set('locations', sp.locations);
  const next = `/onboarding${plan.size ? `?${plan}` : ''}`;
  return (
    <>
      <h1 className="text-2xl font-extrabold">{paymentsOpen() ? t('Start your {v0}-day free trial', { v0: TRIAL_DAYS }) : t('Create your account')}</h1>
      <p className="mt-1 text-muted">{paymentsOpen() ? t(TRIAL_OFFER) : <>{t(PAYMENTS_CLOSED)} {t(CLOSED_ACCESS)}</>}</p>
      <p className="mb-6 mt-1 text-muted">{t('Already have an account?')} <Link href="/login" className="font-semibold text-accent-strong">{t('Log in')}</Link></p>
      <SignupForm next={next} />
    </>
  );
}
