import type { Metadata } from 'next';
import Link from 'next/link';
import { can } from '@/lib/auth/context';
import { Card, LinkButton, Notice, PageHeader } from '@/components/ui';
import { getT } from '@/lib/i18n/server';
import { ReadOnlyNotice } from '../../../read-only-notice';
import { canSeeCost, wsContext } from '../../_data';
import { ImportForm } from './form';
import { CatalogForm } from './catalog-form';

export const metadata: Metadata = { title: 'Import and export products' };

/** Bulk add or update products from Excel, and download them all. */
export default async function ImportPage() {
  const t = await getT();
  const ctx = await wsContext();
  const manage = can(ctx, 'wholesale.catalog.manage');
  if (!manage && !can(ctx, 'inventory.view')) return <Notice tone="warning">{t('You don’t have access to inventory.')}</Notice>;
  return (
    <>
      <PageHeader title={t('Import and export products')} description={t('Add or update many products at once from an Excel file, or download all of them.')} />
      <p className="text-sm"><Link href="/app/wholesale/inventory" className="font-semibold text-accent-strong"><span aria-hidden="true" className="inline-block rtl:-scale-x-100">←</span> {t('Products & inventory')}</Link></p>
      <Card className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">{t('Export to Excel')}</h2>
        <p className="text-muted">{canSeeCost(ctx)
          ? t('Every product with UPC, name, cost, price, item number, vendor, brand, category and subcategory. Edit it and import it back to update prices.')
          : t('Every product with UPC, name, price, item number, vendor, brand, category and subcategory.')}</p>
        <div className="flex flex-wrap gap-2">
          <LinkButton href="/app/wholesale/inventory/xlsx" prefetch={false}>{t('Download all products')}</LinkButton>
          <LinkButton href="/app/wholesale/inventory/xlsx?template=1" prefetch={false} variant="secondary">{t('Download a blank template')}</LinkButton>
        </div>
      </Card>
      {manage && (
        <>
          <ReadOnlyNotice show={!ctx.access.canWrite} />
          {ctx.access.canWrite && <CatalogForm seeCustomers={can(ctx, 'wholesale.customers.manage')} />}
          {ctx.access.canWrite && <ImportForm />}
        </>
      )}
    </>
  );
}
