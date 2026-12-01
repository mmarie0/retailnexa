import type { Metadata } from 'next';
import Link from 'next/link';
import { pageAll } from '@/lib/page-all';
import { can, getOrgContext } from '@/lib/auth/context';
import { ActionForm } from '@/components/action-form';
import { SubmitButton } from '@/components/submit-button';
import { Badge, Card, EmptyState, Field, Input, Notice, PageHeader, Select, Textarea, cx } from '@/components/ui';
import { formatMoney } from '@/lib/billing/plans';
import { PAY_METHOD_LABEL, TAX_TYPE_LABEL, activeOn, laborMonth, monthRange, shiftHours, t12, weeklyCost, type Employee, type Pay } from '@/lib/staff/payroll';
import { Stat } from '../_dashboard/tiles';
import { ReadOnlyNotice } from '../read-only-notice';
import { loadStaff } from './_data';
import { saveEmployee } from './actions';
import { WeekFields } from './week-fields';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale, tn, weekdayName, type T } from '@/lib/i18n/config';

export const metadata: Metadata = { title: 'Employees' };

function EmployeeFields({ t, e, pay, stores, payEdit }: { t: T; e?: Employee; pay?: Pay; stores: { id: string; name: string }[]; payEdit: boolean }) {
  const p = e?.id ?? 'new';
  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name="id" value={e?.id ?? ''} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Name')} htmlFor={`${p}-name`}><Input id={`${p}-name`} name="name" defaultValue={e?.name} required maxLength={100} autoComplete="off" /></Field>
        <Field label={t('Role')} htmlFor={`${p}-role`}><Input id={`${p}-role`} name="role_title" defaultValue={e?.role_title ?? ''} maxLength={60} placeholder={t('Cashier, Manager…')} /></Field>
        {stores.length > 1 && (
          <Field label={t('Store')} htmlFor={`${p}-loc`}>
            <Select id={`${p}-loc`} name="location_id" defaultValue={e?.location_id ?? ''}><option value="">{t('Whole business')}</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
          </Field>
        )}
        <Field label={t('Start date')} htmlFor={`${p}-start`}><Input id={`${p}-start`} name="start_date" type="date" defaultValue={e?.start_date ?? ''} /></Field>
        <Field label={t('End date')} htmlFor={`${p}-end`} hint={t('Fill this in when someone leaves; their history stays.')}><Input id={`${p}-end`} name="end_date" type="date" defaultValue={e?.end_date ?? ''} /></Field>
      </div>
      {payEdit && (
        <fieldset className="grid gap-3 rounded-xl bg-soft p-3 sm:grid-cols-3">
          <legend className="px-1 text-sm font-semibold">{t('Pay')}</legend>
          <Field label={t('Pay type')} htmlFor={`${p}-type`}><Select id={`${p}-type`} name="pay_type" defaultValue={pay?.pay_type ?? 'hourly'}><option value="hourly">{t('Hourly')}</option><option value="salary">{t('Salary (per year)')}</option></Select></Field>
          <Field label={t('Rate')} htmlFor={`${p}-rate`} hint={t('Per hour, or per year for salary.')}><Input id={`${p}-rate`} name="rate" inputMode="decimal" className="num" defaultValue={pay ? (pay.rate_cents / 100).toFixed(2) : ''} placeholder="15.00" /></Field>
          <Field label={t('Employer taxes & benefits %')} htmlFor={`${p}-burden`}><Input id={`${p}-burden`} name="burden_pct" type="number" step="0.1" min={0} max={100} defaultValue={pay?.burden_pct ?? 10} /></Field>
          <Field label={t('Usual hours per week')} htmlFor={`${p}-hours`} hint={t('Only used when there’s no weekly schedule.')}><Input id={`${p}-hours`} name="weekly_hours" type="number" step="0.5" min={0} max={168} defaultValue={pay?.weekly_hours ?? ''} /></Field>
          <Field label={t('Tax type')} htmlFor={`${p}-tax`}><Select id={`${p}-tax`} name="tax_type" defaultValue={pay?.tax_type ?? ''}><option value="">{t('Not set')}</option>{Object.entries(TAX_TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</Select></Field>
          <Field label={t('Paid by')} htmlFor={`${p}-method`}><Select id={`${p}-method`} name="pay_method" defaultValue={pay?.pay_method ?? ''}><option value="">{t('Not set')}</option>{Object.entries(PAY_METHOD_LABEL).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</Select></Field>
        </fieldset>
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-semibold">{t('Regular weekly schedule')}</legend>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="use_regular" defaultChecked={!!e?.regular || !e} className="size-4 accent-[#3f63de]" /> {t('Works the same days every week (repeats until you change a single week in Schedule)')}</label>
        <WeekFields prefix="reg" days={e?.regular ?? [null, { in: '09:00', out: '17:00', lunch: 30 }, { in: '09:00', out: '17:00', lunch: 30 }, { in: '09:00', out: '17:00', lunch: 30 }, { in: '09:00', out: '17:00', lunch: 30 }, { in: '09:00', out: '17:00', lunch: 30 }, null]} />
      </fieldset>
      <Field label={t('Notes')} htmlFor={`${p}-notes`}><Textarea id={`${p}-notes`} name="notes" defaultValue={e?.notes ?? ''} maxLength={1000} className="min-h-16" /></Field>
      {e && (
        <label className="flex items-center gap-2 text-[15px]">
          <input type="hidden" name="active" value="false" />
          <input type="checkbox" name="active" value="true" defaultChecked={e.is_active} className="size-4 accent-[#3f63de]" /> {t('Current employee')}
        </label>
      )}
      {!e && <input type="hidden" name="active" value="true" />}
    </div>
  );
}

/** #102 Employees, as in the RetailNexa app: payroll tiles, current and former employees. */
export default async function EmployeesPage() {
  const ctx = await getOrgContext();
  const t = await getT(), lang = await getLocale(), loc = dateLocale(lang);
  if (!(['employees.view', 'schedule.view', 'payroll.view'] as const).some((p) => can(ctx, p))) return <Notice tone="warning">{t('Staff pages are for owners and managers.')}</Notice>;
  const s = await loadStaff(ctx, monthRange);
  const cur = s.today.slice(0, 7);
  const editable = can(ctx, 'employees.manage') && ctx.access.canWrite;
  const payEdit = can(ctx, 'payroll.manage') && ctx.access.canWrite;
  const current = s.employees.filter((e) => e.is_active && (!e.end_date || e.end_date >= s.today));
  const former = s.employees.filter((e) => !current.includes(e));
  const weekly = current.reduce((a, e) => a + weeklyCost(e, s.pays.get(e.id), s.rules), 0);
  let labor: ReturnType<typeof laborMonth> | null = null;
  if (s.seePay && can(ctx, 'sales.view')) {
    const data = await pageAll<{ business_date: string; gross_sales_cents: number }>((a, b) => s.supabase.from('sales_days').select('business_date, gross_sales_cents').eq('organization_id', ctx.org.id).is('voided_at', null)
      .gte('business_date', `${cur}-01`).lte('business_date', s.today).order('business_date').order('id').range(a, b));
    const sales = new Map<string, number>();
    for (const r of data ?? []) sales.set(r.business_date, (sales.get(r.business_date) ?? 0) + Number(r.gross_sales_cents));
    labor = laborMonth(cur, s.today, sales, s.employees, s.pays, s.idx, s.rules);
  }
  const daysInMonth = new Date(Date.UTC(+cur.slice(0, 4), +cur.slice(5, 7), 0)).getUTCDate();
  const monthly = current.reduce((a, e) => a + Math.round((weeklyCost(e, s.pays.get(e.id), s.rules) / 7) * daysInMonth), 0);
  const storeName = new Map(s.stores.map((x) => [x.id, x.name]));

  const row = (e: Employee) => {
    const pay = s.pays.get(e.id);
    const days = (e.regular ?? []).map((r, i) => (r ? `${weekdayName(loc, i, 'short')} ${t12(r.in, lang)}–${t12(r.out, lang)}` : null)).filter(Boolean);
    const hours = e.regular ? e.regular.reduce((a, r) => a + shiftHours(r, s.rules.paid_lunch), 0) : pay?.weekly_hours ?? null;
    return (
      <li key={e.id}>
        <Card className="py-3">
          <details>
            <summary className="flex cursor-pointer list-none flex-col gap-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="font-bold">{e.name}{e.role_title && <span className="font-normal text-muted"> · {e.role_title}</span>}</span>
                {s.seePay && pay ? <span className="num font-semibold">{formatMoney(weeklyCost(e, pay, s.rules))}<span className="text-sm font-normal text-muted">{t('/wk')}</span></span> : !activeOn(e, s.today) && <Badge>{t('Former')}</Badge>}
              </span>
              <span className="flex flex-wrap gap-x-2 text-[13px] text-muted">
                {s.seePay && pay && <span>{pay.pay_type === 'salary' ? t('Salary {v0}/yr', { v0: formatMoney(pay.rate_cents) }) : t('{v0}/hr', { v0: formatMoney(pay.rate_cents) })}</span>}
                {hours !== null && <span>· {t('{v0} hrs/wk', { v0: Number(hours).toFixed(1) })}</span>}
                {s.seePay && pay?.pay_method && <span>· {t(PAY_METHOD_LABEL[pay.pay_method])}</span>}
                {s.stores.length > 1 && <span>· {e.location_id ? storeName.get(e.location_id) ?? t('Store') : t('Whole business')}</span>}
                {days.length > 0 && <span>· {days.join(', ')}</span>}
              </span>
            </summary>
            {editable ? (
              <ActionForm action={saveEmployee} className="mt-4 flex flex-col gap-3">
                <EmployeeFields t={t} e={e} pay={pay} stores={s.stores} payEdit={payEdit} />
                <SubmitButton className="self-start" variant="secondary" pendingText={t('Saving…')}>{t('Save')}</SubmitButton>
              </ActionForm>
            ) : <p className="mt-3 text-sm text-muted">{e.notes ?? t('No notes.')}</p>}
          </details>
        </Card>
      </li>
    );
  };

  return (
    <>
      <PageHeader title={t('Employees')} description={t('Everyone who works for you, their pay and their usual week. Labor cost uses each person’s schedule, pay rate and employer taxes.')} />
      <ReadOnlyNotice show={can(ctx, 'employees.manage') && !ctx.access.canWrite} />
      {s.seePay && current.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <Stat block="blue" label={t('Weekly payroll')} value={formatMoney(weekly)} sub={t('All employees, incl. taxes')} />
          <Stat block="indigo" label={t('Monthly payroll')} value={formatMoney(monthly)} sub={t('Estimated for this month')} />
          {labor && <Stat label={t('Labor % of sales')} value={labor.pct === null ? '—' : `${labor.pct.toFixed(1)}%`} tone={labor.pct !== null && labor.pct > s.rules.labor_target_pct ? 'late' : undefined}
            sub={<Link href="/app/staff/labor" className="font-semibold text-accent-strong">{t('Target {v0}%', { v0: s.rules.labor_target_pct })} <span className="inline-block rtl:-scale-x-100">›</span></Link>} />}
        </div>
      )}
      {s.employees.length === 0 ? (
        <EmptyState title={t('Add your team')}>{t('Enter each employee’s pay rate and usual week. RetailNexa estimates labor cost and compares it with your sales.')}</EmptyState>
      ) : (
        <>
          <ul className="flex flex-col gap-2">{current.map(row)}</ul>
          {s.seePay && current.length > 0 && (
            <p className={cx('flex justify-between rounded-[14px] bg-card px-4 py-3 text-[15px] font-semibold shadow-[var(--shadow-card)]')}>
              <span>{t('Total · {v0}', { v0: tn(t, lang, current.length, '1 employee', '{n} employees') })}</span><span className="num">{t('{v0}/wk · {v1}/mo', { v0: formatMoney(weekly), v1: formatMoney(monthly) })}</span>
            </p>
          )}
          {former.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-[15px] font-bold text-muted">{t('Former employees')}</h2>
              <ul className="flex flex-col gap-2">{former.map(row)}</ul>
            </section>
          )}
        </>
      )}
      {editable && (
        <Card id="add">
          <h2 className="mb-4 text-lg font-bold">{t('Add an employee')}</h2>
          <ActionForm action={saveEmployee} className="flex flex-col gap-4">
            <EmployeeFields t={t} stores={s.stores} payEdit={payEdit} />
            <SubmitButton className="self-start" pendingText={t('Adding…')}>{t('Add employee')}</SubmitButton>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
