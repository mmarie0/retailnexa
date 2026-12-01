import type { Metadata } from 'next';
import Link from 'next/link';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { Card, Input, LinkButton, Notice, PageHeader, buttonClass, cx } from '@/components/ui';
import { formatMoney } from '@/lib/billing/plans';
import { PERIODS, periodRange, type PeriodKey } from '@/lib/accounting/periods';
import { todayIn } from '@/lib/time';
import { AccountingTabs } from '../nav';

import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale } from '@/lib/i18n/config';

export const metadata: Metadata = { title: 'Sales tax' };
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const fmtIn = (loc: string) => (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(loc, { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });

export default async function SalesTaxPage({ searchParams }: PageProps<'/app/accounting/sales-tax'>) {
  const ctx = await getOrgContext();
  const t = await getT(), fmt = fmtIn(dateLocale(await getLocale()));
  if (!can(ctx, 'accounting.view')) return <Notice tone="warning">{t('Only owners, admins and accountants can see the books.')}</Notice>;
  const sp = await searchParams;
  const supabase = await getSupabase();
  const { data: orgRow } = await supabase.from('organizations').select('timezone').eq('id', ctx.org.id).maybeSingle();
  const today = todayIn(orgRow?.timezone);
  const preset = (PERIODS.find((p) => p.key === sp.period)?.key ?? 'last_month') as PeriodKey;
  const custom = isDate(sp.from) && isDate(sp.to) && sp.from <= sp.to;
  const range = custom ? { from: sp.from as string, to: sp.to as string } : periodRange(preset, today);
  const { data, error } = await supabase.rpc('sales_tax_summary', { p_org: ctx.org.id, p_from: range.from, p_to: range.to });
  if (error) return <Notice tone="danger">{t('The sales tax summary couldn’t be loaded. Try again.')}</Notice>;
  const s = ((data ?? [])[0] ?? { opening_cents: 0, collected_cents: 0, paid_cents: 0, closing_cents: 0 }) as Record<string, number>;
  const row = (label: string, cents: number, strong = false) => (
    <tr className={cx('border-t border-line', strong && 'font-bold')}><td className="px-5 py-2.5">{label}</td><td className="num px-5 text-end">{formatMoney(Number(cents))}</td></tr>
  );

  return (
    <>
      <PageHeader title={t('Sales tax')} description={t('{v0} – {v1}. Tax collected on recorded sales and payments made to the state.', { v0: fmt(range.from), v1: fmt(range.to) })}
        actions={can(ctx, 'accounting.post') && ctx.access.canWrite ? <LinkButton href="/app/deposits" variant="secondary">{t('Record a payment')}</LinkButton> : undefined} />
      <AccountingTabs active="/app/accounting/sales-tax" />
      <div className="flex flex-wrap items-end gap-3">
        <nav aria-label={t('Period')} className="pill-row gap-1 self-start rounded-full bg-soft p-1">
          {PERIODS.map((x) => (
            <Link key={x.key} href={`/app/accounting/sales-tax?period=${x.key}`} aria-current={!custom && preset === x.key ? 'page' : undefined}
              className={cx('rounded-full px-3 py-1.5 text-sm font-semibold', !custom && preset === x.key ? 'bg-card text-ink shadow-[var(--shadow-card)]' : 'text-muted hover:text-ink')}>{t(x.label)}</Link>
          ))}
        </nav>
        <form className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm font-semibold">{t('From')}<Input type="date" name="from" defaultValue={range.from} className="w-auto" /></label>
          <label className="flex flex-col gap-1 text-sm font-semibold">{t('To')}<Input type="date" name="to" defaultValue={range.to} className="w-auto" /></label>
          <button className={buttonClass('secondary')}>{t('Show')}</button>
        </form>
      </div>
      <Card className="max-w-xl p-0">
        <table className="w-full text-[15px]">
          <caption className="sr-only">{t('Sales tax summary')}</caption>
          <tbody>
            {row(t('Owed on {v0}', { v0: fmt(range.from) }), s.opening_cents)}
            {row(t('+ Collected on sales'), s.collected_cents)}
            {row(t('− Paid to the state'), s.paid_cents)}
            {row(t('Owed on {v0}', { v0: fmt(range.to) }), s.closing_cents, true)}
          </tbody>
        </table>
      </Card>
      {Number(s.closing_cents) < 0 && <Notice tone="warning">{t('Payments are more than the tax collected. Check for a payment entered twice or sales not yet recorded.')}</Notice>}
      <p className="text-sm text-muted">{t('Based on sales recorded in RetailNexa (accrual). Check the amounts against your state return before filing; RetailNexa doesn’t file for you.')}</p>
    </>
  );
}
