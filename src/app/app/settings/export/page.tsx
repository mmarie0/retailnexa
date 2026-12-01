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
        <p>{t('The export is a JSON file containing your business profile, locations, team members and roles, subscription history and audit log, plus your sales days, vendors, bills and payments (including recurring bill templates), the ledger (accounts and journal entries) and bank statement imports. As new modules ship, such as inventory, their records are added too.')}</p>
        <a href="/app/export" className={`${buttonClass('primary')} mt-4`} download>{t('Download export')}</a>
      </Card>
    </>
  );
}
