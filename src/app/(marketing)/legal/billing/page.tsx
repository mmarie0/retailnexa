import type { Metadata } from 'next';
import { LegalPage } from '@/components/marketing/legal-page';
import { EXTRA_LOCATION_CENTS, formatMoney, PLAN_MONTHLY_CENTS, TRIAL_DAYS } from '@/lib/billing/plans';
import { PAST_DUE_GRACE_DAYS } from '@/lib/billing/access';
import { CLOSED_ACCESS, PAYMENTS_CLOSED, paymentsOpen } from '@/lib/billing/open';

export const metadata: Metadata = { title: 'Subscription terms' };

export default function BillingTerms() {
  const open = paymentsOpen();
  return (
    <LegalPage title="Subscription and free trial terms" updated="December 21, 2026" sections={[
      ...(open ? [] : [{ heading: 'Payments aren’t open yet', body: [
        `${PAYMENTS_CLOSED} ${CLOSED_ACCESS} The terms below apply once paid plans open.`,
      ] }]),
      { heading: 'Free trial', body: [
        `Each account owner gets one ${TRIAL_DAYS}-day free trial, not one per business. A valid payment method is required to start it. We do not charge the subscription fee when you sign up.`,
        `When the trial ends, your subscription starts automatically and the first monthly payment of ${formatMoney(PLAN_MONTHLY_CENTS)} is charged to your payment method, unless you cancel before the trial ends. If no payment method is on file when the trial ends, the subscription is canceled and your account becomes read-only.`,
      ] },
      { heading: 'Billing', body: [
        `There is one plan for retail, wholesale or both at ${formatMoney(PLAN_MONTHLY_CENTS)} per month. It includes 1 store location. Each additional store location is ${formatMoney(EXTRA_LOCATION_CENTS)} per month. It is billed monthly in advance through Stripe, our payment processor. Prices exclude applicable taxes.`,
        'Card details are collected and stored by Stripe. RetailNexa never receives or stores full card numbers.',
        `If a payment fails, Stripe will retry it. You keep full access for ${PAST_DUE_GRACE_DAYS} days after a failed payment; after that your account becomes read-only until payment succeeds.`,
      ] },
      { heading: 'Cancelling', body: [
        'Owners can cancel at any time from the billing page. Cancellation takes effect at the end of the current billing period, and you keep access until then. Fees already paid are not refunded except where required by law.',
        'Cancelling does not delete your records. After your subscription ends your account is read-only, and you can export your data or reactivate at any time.',
      ] },
      { heading: 'Data retention after cancellation', body: [
        'We keep the records of a cancelled account for at least 12 months after the subscription ends. Before any deletion we will contact the account owner. You can ask us to delete your data sooner by contacting support.',
      ] },
    ]} />
  );
}
