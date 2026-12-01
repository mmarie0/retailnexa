import { CLOSED_ACCESS, PAYMENTS_CLOSED, TRIAL_OFFER } from '@/lib/billing/copy';
import { formatMoney, INCLUDED_STORES, PLAN_MONTHLY_CENTS, TRIAL_DAYS } from '@/lib/billing/plans';

/**
 * Pricing-page questions (#79 launch checklist). While payments are closed nobody is asked for a card,
 * so the trial and card answers are left out and the closed answer says what a new business can do today.
 */
export function pricingFaq(paymentsOpen: boolean): [question: string, answer: string][] {
  const always: [string, string][] = [
    ['Can I run retail and wholesale on one account?', `Yes. Choose both and they share one set of books and one team, for the same ${formatMoney(PLAN_MONTHLY_CENTS)} a month.`],
    ['Do more stores cost more?', `No. With Retail (on its own or with Wholesale), the plan includes up to ${INCLUDED_STORES} store locations at no extra charge. Wholesale on its own doesn’t include store locations.`],
  ];
  if (!paymentsOpen) {
    return [
      ['When can I start a plan?', `${PAYMENTS_CLOSED} ${CLOSED_ACCESS}`],
      ...always,
    ];
  }
  return [
    ['Why do you need my card for a free trial?', `It lets your account keep running without interruption when the trial ends. You are not charged during the ${TRIAL_DAYS} days, and you can cancel any time before the first payment.`],
    ['Is there a free trial for every business?', 'No. Each owner gets one free trial, on their first plan. A business you add later starts paying when you choose its plan.'],
    ['What happens if I cancel?', 'You keep access until the end of the period you paid for. After that your account becomes read-only: your records are kept and you can export them or reactivate whenever you like.'],
    ...always,
    ['Who handles my card details?', 'Stripe. Card numbers go straight to Stripe and never touch RetailNexa’s servers.'],
  ];
}

/** The pricing page's opening line. */
export function pricingLead(paymentsOpen: boolean): string {
  return paymentsOpen
    ? `Retail, wholesale or both, one price: ${TRIAL_OFFER}. The free trial is one per owner, on their first plan.`
    : `Retail, wholesale or both, one price: ${formatMoney(PLAN_MONTHLY_CENTS)}/month. ${PAYMENTS_CLOSED}`;
}
