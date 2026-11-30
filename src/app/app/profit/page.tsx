import type { Metadata } from 'next';
import Link from 'next/link';
import { can, getOrgContext } from '@/lib/auth/context';
import { ActionForm } from '@/components/action-form';
import { Badge, Card, Field, Input, Notice, Textarea, cx } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { formatMoney } from '@/lib/billing/plans';
import { yearSummary } from '@/lib/profit/partners';
import { ReadOnlyNotice } from '../read-only-notice';
import { Stat } from '../_dashboard/tiles';
import { ProfitTabs } from './tabs';
import { loadProfitYear } from './_data';
import { importProfit, saveProfitMonth } from './actions';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale, tn } from '@/lib/i18n/config';

export const metadata: Metadata = { title: 'Profit' };
const money0 = (c: number) => formatMoney(Math.round(c / 100) * 100).replace(/\.00$/, '');
const monIn = (dl: string) => (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(dl, { timeZone: 'UTC', month: 'short' });

/** #104 Profit by month (owner's formula), with manual months and bulk import. */
export default async function ProfitPage({ searchParams }: PageProps<'/app/profit'>) {
  const ctx = await getOrgContext();
  const t = await getT(), lang = await getLocale(), mon = monIn(dateLocale(lang));
  if (!can(ctx, 'profit.view')) return <Notice tone="warning">{t('You don’t have access to profit.')}</Notice>;
  const sp = await searchParams;
  const thisYear = new Date().getUTCFullYear();
  const year = typeof sp.y === 'string' && /^\d{4}$/.test(sp.y) && +sp.y >= 2000 && +sp.y <= thisYear ? +sp.y : thisYear;
  const { today, months, canBills, canPay } = await loadProfitYear(ctx, year);
  const sum = yearSummary(months);
  const cur = months.find((m) => m.ym === today.slice(0, 7));
  const projectedYear = year === +today.slice(0, 4) && sum.average !== null ? sum.average * 12 : null;
  const manage = can(ctx, 'org.manage') && ctx.access.canWrite;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[26px] font-extrabold tracking-[-.02em]">{t('Profit')}</h1>
        <span className="flex items-center gap-1 text-sm">
          <Link href={`/app/profit?y=${year - 1}`} className="rounded-full bg-card px-3 py-1.5 font-semibold shadow-[var(--shadow-card)]" aria-label={t('Previous year')}><span className="rtl-flip inline-block">‹</span> {year - 1}</Link>
          <b className="px-2">{year}</b>
          {year < thisYear && <Link href={`/app/profit?y=${year + 1}`} className="rounded-full bg-card px-3 py-1.5 font-semibold shadow-[var(--shadow-card)]" aria-label={t('Next year')}>{year + 1} <span className="rtl-flip inline-block">›</span></Link>}
        </span>
      </div>
      <ProfitTabs active="/app/profit" />
      <ReadOnlyNotice show={can(ctx, 'org.manage') && !ctx.access.canWrite} />
      {(!canBills || !canPay) && <Notice>{t(!canBills && !canPay ? 'Some parts are left out because you can’t see bills or payroll.' : !canBills ? 'Some parts are left out because you can’t see bills.' : 'Some parts are left out because you can’t see payroll.')}</Notice>}
      {sum.months === 0 ? (
        <Card><h2 className="text-lg font-bold">{t('No profit to show for {v0} yet', { v0: year })}</h2><p className="mt-1 text-muted">{t('Profit appears once sales are recorded for a month (or you enter a month by hand below).')}</p></Card>
      ) : <Stat hero block="sunset" label={t('{v0} profit so far', { v0: year })} value={money0(sum.total)}
        sub={<>{tn(t, lang, sum.months, '{n} month', '{n} months')} · {t('average {v0} a month', { v0: sum.average === null ? '—' : money0(sum.average) })}{sum.margin !== null ? ` · ${t('{v0}% of sales', { v0: sum.margin.toFixed(1) })}` : ''}{projectedYear !== null ? <><br />{t('On pace for {v0} this year', { v0: money0(projectedYear) })}</> : null}</>} />}
      {cur && <p className="text-sm text-muted">{t(cur.projected ? '{v0} is projected: sales on pace and payroll as scheduled.' : '{v0} is entered by hand.', { v0: mon(cur.ym) })}</p>}

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-[14.5px]">
          <thead className="text-start text-xs uppercase tracking-[.06em] text-muted rtl:normal-case rtl:tracking-normal">
            <tr><th className="px-4 py-2.5">{t('Month')}</th><th className="px-2 text-end">{t('Sales + tax')}</th><th className="px-2 text-end">{t('Bills')}</th><th className="px-2 text-end">{t('Payroll')}</th><th className="px-2 text-end">{t('Other stores')}</th><th className="px-4 text-end">{t('Profit')}</th></tr>
          </thead>
          <tbody>
            {months.length === 0 ? <tr><td colSpan={6} className="px-4 py-3 text-muted">{t('No months yet.')}</td></tr> : [...months].reverse().map((m) => (
              <tr key={m.ym} className="border-t border-line">
                <td className="px-4 py-2 font-semibold">{mon(m.ym)} {m.projected && <Badge>{t('On pace')}</Badge>}{m.manual !== null && <Badge tone="info">{t('By hand')}</Badge>}</td>
                <td className="num px-2 text-end">{m.sales === null ? '—' : money0(m.sales + m.tax)}</td>
                <td className="num px-2 text-end">{money0(m.bills)}</td>
                <td className="num px-2 text-end">{money0(m.payroll)}</td>
                <td className="num px-2 text-end">{m.balancesIn || m.balancesOut ? `${m.balancesIn - m.balancesOut >= 0 ? '+' : '−'}${money0(Math.abs(m.balancesIn - m.balancesOut))}` : '—'}</td>
                <td className={cx('num px-4 text-end font-bold', m.profit !== null && m.profit < 0 && 'text-late')}>{m.profit === null ? '—' : money0(m.profit)}{m.manual !== null && m.formula !== null ? <span className="block text-xs font-normal text-muted">{t('formula {v0}', { v0: money0(m.formula) })}</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="text-sm text-muted">{t('Profit = sales + tax + what other stores owe you − bills due that month − what you owe other stores − payroll. It’s cash-basis: stock you buy counts in the month its bill is due, so it isn’t the same as the Profit & loss in your books.')}{can(ctx, 'accounting.view') ? <> <Link href="/app/accounting/profit-loss" className="font-semibold text-accent-strong">{t('See Profit & loss')}</Link></> : null}</p>

      {manage && (
        <div className="grid gap-3 md:grid-cols-2">
          <Card>
            <h2 className="text-lg font-bold">{t('Enter a month by hand')}</h2>
            <p className="mt-1 text-sm text-muted">{t('For months your accountant closed. Leave profit blank to go back to the formula.')}</p>
            <ActionForm action={saveProfitMonth} className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label={t('Month')} htmlFor="pm-month"><Input id="pm-month" name="month" type="month" max={today.slice(0, 7)} required /></Field>
              <Field label={t('Profit')} htmlFor="pm-profit"><Input id="pm-profit" name="profit" inputMode="decimal" className="num" placeholder="12500.00" /></Field>
              <div className="sm:col-span-2"><Field label={t('Note (optional)')} htmlFor="pm-note"><Input id="pm-note" name="note" maxLength={300} /></Field></div>
              <div><SubmitButton>{t('Save month')}</SubmitButton></div>
            </ActionForm>
          </Card>
          <Card>
            <h2 className="text-lg font-bold">{t('Import profit by month')}</h2>
            <p className="mt-1 text-sm text-muted">{t('A CSV with Month and Profit columns (Note optional). The column names stay in English. Nothing is saved if any line has a problem.')}</p>
            <ActionForm action={importProfit} className="mt-3 flex flex-col gap-3">
              <Field label={t('CSV file')} htmlFor="pi-file"><Input id="pi-file" name="file" type="file" accept=".csv,text/csv,text/plain" /></Field>
              <Field label={t('Or paste it')} htmlFor="pi-text"><Textarea id="pi-text" name="text" rows={3} placeholder={'Month,Profit\nOct 2026,12500.00'} /></Field>
              <div><SubmitButton>{t('Import')}</SubmitButton></div>
            </ActionForm>
          </Card>
        </div>
      )}
    </>
  );
}
