import type { Metadata } from 'next';
import { can, getOrgContext } from '@/lib/auth/context';
import { Card, Notice, PageHeader, buttonClass } from '@/components/ui';
import { getT } from '@/lib/i18n/server';

export const metadata: Metadata = { title: 'Export data' };

export default async function ExportPage() {
  const ctx = await getOrgContext();
  const t = await getT();
  if (!can(ctx, 'data.export')) return <Notice tone="warning">{t('Only owners, admins and accountants can export data.')}</Notice>;
  return (
    <>
      <PageHeader title={t('Export data')} description={t('Download your business records. Exports stay available even after a subscription ends.')} />
      <Card className="max-w-2xl">
        <p>{t('The export is a JSON file with your business profile, locations, team and roles, subscription history and audit log; sales by day, month and category; vendors, bills, payments, recurring bills, budgets, vendor statements and location balances; the ledger and bank imports; a list of uploaded invoice files; staff, schedules and payroll; profit partners and distributions; maintenance; and wholesale products, stock moves, customers, orders, invoices, payments, sales reps and commissions. Each part is included only if your role can see it, and invoice files themselves are downloaded in the app.')}</p>
        <a href="/app/export" className={`${buttonClass('primary')} mt-4`} download>{t('Download export')}</a>
      </Card>
    </>
  );
}
