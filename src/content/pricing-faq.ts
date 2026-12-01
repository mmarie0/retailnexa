import { CLOSED_ACCESS, PAYMENTS_CLOSED } from '@/lib/billing/copy';
import { TRIAL_DAYS } from '@/lib/billing/plans';
import { makeT, type T } from '@/lib/i18n/config';

const EN = makeT(null);

/**
 * Pricing-page questions (#79 launch checklist). While payments are closed nobody is asked for a card,
 * so the trial and card answers are left out and the closed answer says what a new business can do today.
 * Every phrase goes through t() so it has Arabic (#221); English is the default.
 */
export function pricingFaq(paymentsOpen: boolean, t: T = EN): [question: string, answer: string][] {
  const always: [string, string][] = [
    [t('Can I run retail and wholesale on one account?'), t('Yes. Choose both and they share one set of books and one team.')],
  ];
  if (!paymentsOpen) {
    return [
      [t('When can I start a plan?'), `${t(PAYMENTS_CLOSED)} ${t(CLOSED_ACCESS)}`],
      ...always,
    ];
  }
  return [
    [t('Why do you need my card for a free trial?'), t('It lets your account keep running without interruption when the trial ends. You are not charged during the {v0} days, and you can cancel any time before the first payment.', { v0: TRIAL_DAYS })],
    [t('Is there a free trial for every business?'), t('No. Each owner gets one free trial, on their first plan. A business you add later starts paying when you choose its plan.')],
    [t('What happens if I cancel?'), t('You keep access until the end of the period you paid for. After that your account becomes read-only: your records are kept and you can export them or reactivate whenever you like.')],
    ...always,
    [t('Who handles my card details?'), t('Stripe. Card numbers go straight to Stripe and never touch RetailNexa’s servers.')],
  ];
}

/** The pricing page's opening line. */
export function pricingLead(paymentsOpen: boolean, t: T = EN): string {
  return paymentsOpen
    ? t('Pick retail, wholesale or both. Your first plan starts with a {v0}-day free trial, one per owner.', { v0: TRIAL_DAYS })
    : `${t('Pick retail, wholesale or both.')} ${t(PAYMENTS_CLOSED)}`;
}
