/** One sentence used wherever a trial or card would otherwise be promised while payments are closed (#198). Safe for client components. */
export const PAYMENTS_CLOSED = 'Paid plans and free trials aren’t open yet. Nothing is charged until you choose a plan.';

/** The overview's getting-started billing step (#198): no trial promise while payments are closed; a waived business counts as done. */
export function billingStepLabel(paymentsOpen: boolean): string {
  return paymentsOpen ? 'Choose a plan and start your trial' : 'Check your billing status';
}
