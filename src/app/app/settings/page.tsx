import type { Metadata } from 'next';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { ActionForm } from '@/components/action-form';
import { Card, Field, Input, PageHeader, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { US_TIMEZONES } from '@/lib/timezones';
import { getT } from '@/lib/i18n/server';
import { updateOrganization } from './actions';

export const metadata: Metadata = { title: 'Business profile' };
/** Stored business_type → the words shown (#221). */
export const BUSINESS_TYPE: Record<string, string> = { retail: 'Retail', wholesale: 'Wholesale', both: 'Retail and wholesale' };

export default async function ProfilePage() {
  const ctx = await getOrgContext();
  const t = await getT();
  const supabase = await getSupabase();
  const { data: org } = await supabase.from('organizations').select('name, legal_name, phone, website, timezone, business_type, created_at').eq('id', ctx.org.id).single();
  const editable = can(ctx, 'org.manage') && ctx.access.canWrite;
  if (!org) return null;
  return (
    <>
      <PageHeader title={t('Business profile')} description={t('How your business appears on invoices, statements and in RetailNexa.')} />
      <Card className="max-w-2xl">
        <ActionForm action={updateOrganization} className="flex flex-col gap-4">
          <fieldset disabled={!editable} className="contents">
            <Field label={t('Business name')} htmlFor="name"><Input id="name" name="name" defaultValue={org.name} required /></Field>
            <Field label={t('Legal name (optional)')} htmlFor="legal_name"><Input id="legal_name" name="legal_name" defaultValue={org.legal_name ?? ''} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('Phone')} htmlFor="phone"><Input id="phone" name="phone" type="tel" defaultValue={org.phone ?? ''} /></Field>
              <Field label={t('Website')} htmlFor="website"><Input id="website" name="website" defaultValue={org.website ?? ''} /></Field>
            </div>
            <Field label={t('Time zone')} htmlFor="timezone" hint={t('Used for “today” on the dashboard and for day-end cutoffs.')}>
              <Select id="timezone" name="timezone" defaultValue={org.timezone}>
                {US_TIMEZONES.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
              </Select>
            </Field>
            <p className="text-sm text-muted">{t('Business type:')} <strong className="text-ink">{t(BUSINESS_TYPE[org.business_type] ?? org.business_type)}</strong>. {t('It changes when you change your plan.')}</p>
            {editable && <SubmitButton className="self-start" pendingText={t('Saving…')}>{t('Save changes')}</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Card>
    </>
  );
}
