'use client';
import { useActionState, useState } from 'react';
import { initialActionState, type ActionState } from '@/lib/actions';
import { FormMessage, cx, buttonClass } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { EXTRA_LOCATION_CENTS, formatMoney, INCLUDED_STORES, MAX_EXTRA_LOCATIONS, monthlyTotalCents, normalizeSelection, PLANS, TRIAL_DAYS } from '@/lib/billing/plans';
import { checkoutButtonLabel, TRIAL_OFFER } from '@/lib/billing/copy';
import { cancelSubscription, changeExtraLocations, openPortal, resumeSubscription, startCheckout } from './actions';
import { useT } from '@/lib/i18n/client';

export function PlanPicker({ defaults, trialEligible, paymentsReady = true }: { defaults: { retail: boolean; wholesale: boolean; locations: number }; trialEligible: boolean; paymentsReady?: boolean }) {
  const t = useT();
  const [state, action] = useActionState(startCheckout, initialActionState);
  const [retail, setRetail] = useState(defaults.retail);
  const [wholesale, setWholesale] = useState(defaults.wholesale);
  const [locations, setLocations] = useState(defaults.locations);
  const total = monthlyTotalCents(normalizeSelection({ retail, wholesale, extraLocations: locations - 1 }));
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {(['retail', 'wholesale'] as const).map((k) => {
          const on = k === 'retail' ? retail : wholesale;
          return (
            <label key={k} className={cx('flex cursor-pointer gap-3 rounded-xl border-2 p-4', on ? 'border-accent-strong bg-accent-soft' : 'border-line')}>
              <input type="checkbox" name={k} checked={on} onChange={(e) => (k === 'retail' ? setRetail : setWholesale)(e.target.checked)} className="mt-1 size-4 accent-[#3f63de]" />
              <span>
                <span className="block font-bold">{t(PLANS[k].name)}</span>
                <span className="text-sm text-muted">{t(PLANS[k].summary)}</span>
              </span>
            </label>
          );
        })}
      </div>
      <label className="flex flex-wrap items-center gap-3 text-[15px]">
        <span className="font-semibold">{t('Store locations')}</span>
        <input name="locations" type="number" min={INCLUDED_STORES} max={MAX_EXTRA_LOCATIONS + INCLUDED_STORES} value={locations}
          onChange={(e) => setLocations(Math.min(MAX_EXTRA_LOCATIONS + INCLUDED_STORES, Math.max(INCLUDED_STORES, Number(e.target.value) || INCLUDED_STORES)))}
          className="w-24 rounded-lg border border-line bg-card px-3 py-2" />
      </label>
      <div className="rounded-xl bg-soft p-4">
        <p className="num text-2xl font-extrabold">{formatMoney(total)}<span className="text-base font-medium text-muted"> {t('/month + tax')}</span></p>
        <p className="mt-1 text-sm text-muted">{t('1 store location is included. Each additional store location is {v0}/month.', { v0: formatMoney(EXTRA_LOCATION_CENTS) })}</p>
        <p className="mt-1 text-sm text-muted">
          {!paymentsReady
            ? t('Prices once payments open. You can’t start a plan here yet.')
            : trialEligible
            ? t('{v0}. You pay $0 today. Your first payment is taken when your {v1}-day trial ends unless you cancel first.', { v0: t(TRIAL_OFFER), v1: TRIAL_DAYS })
            : t('Your first payment is taken today. The free trial is available once per owner.')}
        </p>
      </div>
      <FormMessage state={state} />
      {state.data?.trialReserved === '1' && (
        <label className="flex items-center gap-2 text-[15px]">
          <input type="checkbox" name="skip_trial" className="size-4 accent-[#3f63de]" />
          {t('Pay now without the free trial')}
        </label>
      )}
      <SubmitButton disabled={!paymentsReady || (!retail && !wholesale)} pendingText={t('Opening secure checkout…')} className="self-start">
        {t(checkoutButtonLabel(paymentsReady, trialEligible))}
      </SubmitButton>
      <p className="text-sm text-muted">{t('Card details are entered on Stripe’s secure page and never reach RetailNexa.')}</p>
    </form>
  );
}

function SimpleAction({ action, label, pending, variant = 'secondary' }: { action: (s: ActionState) => Promise<ActionState>; label: string; pending: string; variant?: 'secondary' | 'danger' | 'primary' }) {
  const [state, run] = useActionState(action, initialActionState);
  return (
    <form action={run} className="flex flex-col gap-2">
      <SubmitButton variant={variant} pendingText={pending}>{label}</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function ExtraLocationsForm({ extraLocations }: { extraLocations: number }) {
  const t = useT();
  const [state, action] = useActionState(changeExtraLocations, initialActionState);
  const [locations, setLocations] = useState(INCLUDED_STORES + extraLocations);
  return (
    <form action={action} className="flex flex-col gap-3 border-t border-line pt-4">
      <label className="flex flex-wrap items-center gap-3 text-[15px]">
        <span className="font-semibold">{t('Store locations')}</span>
        <input name="locations" type="number" min={INCLUDED_STORES} max={MAX_EXTRA_LOCATIONS + INCLUDED_STORES} value={locations}
          onChange={(e) => setLocations(Math.min(MAX_EXTRA_LOCATIONS + INCLUDED_STORES, Math.max(INCLUDED_STORES, Number(e.target.value) || INCLUDED_STORES)))}
          className="w-24 rounded-lg border border-line bg-card px-3 py-2" />
      </label>
      <p className="text-sm text-muted">{t('Changes are billed on your next invoice.')}</p>
      <SubmitButton variant="secondary" pendingText={t('Updating store locations…')} className="self-start">{t('Update store locations')}</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function PortalButton() {
  const t = useT();
  return <SimpleAction action={() => openPortal()} label={t('Manage payment method and invoices')} pending={t('Opening Stripe…')} />;
}

export function CancelControls({ cancelScheduled, endsLabel }: { cancelScheduled: boolean; endsLabel: string }) {
  const [confirming, setConfirming] = useState(false);
  const t = useT();
  if (cancelScheduled) return <SimpleAction action={resumeSubscription} label={t('Resume subscription')} pending={t('Resuming…')} variant="primary" />;
  if (!confirming) return <button className={buttonClass('danger')} onClick={() => setConfirming(true)}>{t('Cancel subscription')}</button>;
  return (
    <div className="rounded-xl border border-late-soft p-4">
      <p className="font-semibold">{t('Cancel at the end of the current period ({v0})?', { v0: endsLabel })}</p>
      <p className="mt-1 text-sm text-muted">{t('You keep full access until then. Afterwards your records stay available read-only and can be exported or reactivated.')}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <SimpleAction action={cancelSubscription} label={t('Yes, cancel')} pending={t('Cancelling…')} variant="danger" />
        <button className={buttonClass('ghost')} onClick={() => setConfirming(false)}>{t('Keep my subscription')}</button>
      </div>
    </div>
  );
}
