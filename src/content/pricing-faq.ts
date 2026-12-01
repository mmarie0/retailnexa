import { CLOSED_ACCESS, PAYMENTS_CLOSED } from '@/lib/billing/copy';
import { TRIAL_DAYS } from '@/lib/billing/plans';

/**
 * Pricing-page questions (#79 launch checklist). While payments are closed nobody is asked for a card,
 * so the trial and card answers are left out and the closed answer says what a new business can do today.
 */
export function pricingFaq(paymentsOpen: boolean): [question: string, answer: string][] {
  const always: [string, string][] = [
    ['Can I run retail and wholesale on one account?', 'Yes. Choose both and they share one set of books and one team.'],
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
    ? `Pick retail, wholesale or both. Your first plan starts with a ${TRIAL_DAYS}-day free trial, one per owner.`
    : `Pick retail, wholesale or both. ${PAYMENTS_CLOSED}`;
}
