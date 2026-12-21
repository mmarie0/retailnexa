import { formatMoney, PLAN_MONTHLY_CENTS, TRIAL_DAYS } from './plans';

/** The offer, said the same way everywhere while payments are open (#79): "30 days free, then $99.99/month". Safe for client components. */
export const TRIAL_OFFER = `${TRIAL_DAYS} days free, then ${formatMoney(PLAN_MONTHLY_CENTS)}/month`;

/** One sentence used wherever a trial or card would otherwise be promised while payments are closed (#198). Safe for client components. */
export const PAYMENTS_CLOSED = 'Paid plans and free trials aren’t open yet. Nothing is charged until you choose a plan.';

/** What a new business can actually do while payments are closed (#79 launch checklist): only its billing page, unless support waives billing. Safe for client components. */
export const CLOSED_ACCESS = 'Until then, a new business can only see its billing page, unless RetailNexa support turns on access for it. Contact us to ask.';

/** The overview's getting-started billing step (#198): no trial promise while payments are closed; a waived business counts as done. */
export function billingStepLabel(paymentsOpen: boolean): string {
  return paymentsOpen ? 'Choose a plan and start your trial' : 'Check your billing status';
}

/** The billing page's start-plan button (QA S3 on #249): no card or trial promise on a button that can't be pressed while payments are closed. */
export function checkoutButtonLabel(paymentsOpen: boolean, trialEligible: boolean): string {
  if (!paymentsOpen) return 'Plans aren’t open yet';
  return trialEligible ? 'Add card and start free trial' : 'Continue to payment';
}
