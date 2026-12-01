import type { Metadata } from 'next';
import { can, getOrgContext } from '@/lib/auth/context';
import { Card, Notice, PageHeader, buttonClass } from '@/components/ui';
import { getT } from '@/lib/i18n/server';

export const metadata: Metadata = { title: 'Export data' };

export default async function ExportPage({ searchParams }: { searchParams: Promise<{ busy?: string }> }) {
  const ctx = await getOrgContext();
  const { busy } = await searchParams;
  const t = await getT();
  if (!can(ctx, 'data.export')) return <Notice tone="warning">{t('Only owners, admins and accountants can export data.')}</Notice>;
  return (
    <>
      <PageHeader title={t('Export data')} description={t('Download your business records. Exports stay available even after a subscription ends.')} />
      {busy ? <div className="mb-4 max-w-2xl"><Notice tone="warning">{t('You started several exports in the last few minutes. Wait a few minutes, then download again.')}</Notice></div> : null}
      <Card className="max-w-2xl">
        <p>{t('The export is a JSON file with your business profile, locations, team and roles, subscription history and audit log; sales by day, month and category; vendors, bills, payments, recurring bills, budgets, vendor statements and location balances; the ledger and bank imports; a list of uploaded invoice files; staff, schedules and payroll; profit partners and distributions; maintenance; and wholesale products, stock moves, customers, orders, invoices, payments, sales reps and commissions. Each part is included only if your role can see it, and invoice files themselves are downloaded in the app.')}</p>
        {/* No `download` attribute: the file still downloads (the route sends content-disposition: attachment), and if
            the export is busy the browser follows the redirect back here and shows the notice (#265). Not <Link>: it's a
            route handler, which must not be prefetched or loaded client-side. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/app/export" className={`${buttonClass('primary')} mt-4`}>{t('Download export')}</a>
      </Card>
    </>
  );
}
