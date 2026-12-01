import type { Metadata } from 'next';
import Link from 'next/link';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { Card, Eyebrow, Notice, PageHeader } from '@/components/ui';
import { Stat } from '../../_dashboard/tiles';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale, tn, type T } from '@/lib/i18n/config';

export const metadata: Metadata = { title: 'Storage' };
export const GROUPS: { title: string; rows: [string, string][] }[] = [
  { title: 'Bills', rows: [['bills', 'Bills'], ['bill_payments', 'Bill payments'], ['vendors', 'Vendors'], ['recurring_bills', 'Fixed costs'], ['invoice_files', 'Invoice files'], ['vendor_statements', 'Vendor statements'], ['location_balances', 'Location balances']] },
  { title: 'Sales', rows: [['sales_days', 'Daily sales entries'], ['sales_months', 'Monthly reports'], ['category_sales', 'Category lines']] },
  { title: 'Books & bank', rows: [['journal_entries', 'Journal entries'], ['bank_lines', 'Bank statement lines'], ['distributions', 'Partner distributions']] },
  { title: 'Staff & upkeep', rows: [['employees', 'Employees'], ['shifts', 'Schedule shifts'], ['pay_runs', 'Pay runs'], ['maintenance_tasks', 'Maintenance tasks']] },
  { title: 'History', rows: [['audit_logs', 'Change history entries']] },
];
// File sizes in the page language (#246 QA S4): the unit goes through t(), the number stays Western digits.
const mb = (b: number, t: T) => (b < 1024 * 1024
  ? t('{v0} KB', { v0: Math.max(0, Math.round(b / 1024)) })
  : t('{v0} MB', { v0: (b / 1024 / 1024).toFixed(1) }));
const num = (n: number, loc: string) => n.toLocaleString(loc);

/** #116 Storage overview: what this business keeps in RetailNexa. */
export default async function StoragePage() {
  const ctx = await getOrgContext();
  const t = await getT(), lang = await getLocale(), loc = dateLocale(lang);
  if (!can(ctx, 'org.manage')) return <Notice tone="warning">{t('Only owners and admins can see storage.')}</Notice>;
  const { data, error } = await (await getSupabase()).rpc('storage_overview', { p_org: ctx.org.id });
  if (error) throw error;
  const n = (k: string) => Number((data as Record<string, number> | null)?.[k] ?? 0);
  const records = GROUPS.flatMap((g) => g.rows).reduce((a, [k]) => a + n(k), 0);
  return (
    <>
      <PageHeader title={t('Storage')} description={t('What your business keeps in RetailNexa. There’s no storage limit to manage; this is here so you can see it.')} />
      <div className="grid grid-cols-2 gap-3">
        <Stat block="blue" label={t('Records')} value={num(records, loc)} sub={t('Across everything below')} />
        <Stat label={t('Invoice files')} value={mb(n('invoice_bytes'), t)} sub={tn(t, lang, n('invoice_files'), '1 file', '{n} files')} />
      </div>
      {GROUPS.map((g) => (
        <Card key={g.title}>
          <Eyebrow>{t(g.title)}</Eyebrow>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-1.5 text-[15px]">
            {g.rows.map(([k, label]) => <div key={k} className="contents"><dt className="text-muted">{t(label)}</dt><dd className="num text-end font-medium">{num(n(k), loc)}</dd></div>)}
          </dl>
        </Card>
      ))}
      {can(ctx, 'data.export') && <p className="text-sm text-muted">{t('Want a copy?')} <Link href="/app/settings/export" className="font-semibold text-accent-strong">{t('Export your data')}</Link>.</p>}
    </>
  );
}
