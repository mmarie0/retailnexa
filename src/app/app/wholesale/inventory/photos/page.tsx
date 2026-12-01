import type { Metadata } from 'next';
import Link from 'next/link';
import { can, getSupabase } from '@/lib/auth/context';
import { EmptyState, Notice, PageHeader } from '@/components/ui';
import { getT } from '@/lib/i18n/server';
import { ReadOnlyNotice } from '../../../read-only-notice';
import { wsContext } from '../../_data';
import { PhotoReview, type ReviewItem } from './review';

export const metadata: Metadata = { title: 'Product photos' };

/** Photos found online by UPC, waiting for the owner to approve, replace or skip. */
export default async function PhotosPage() {
  const t = await getT();
  const ctx = await wsContext();
  if (!can(ctx, 'wholesale.catalog.manage')) return <Notice tone="warning">{t('Only people who manage products can review photos.')}</Notice>;
  const sb = await getSupabase();
  const { data, error } = await sb.from('items').select('id, name, upc, brand, image_review, image_suggestions')
    .eq('organization_id', ctx.org.id).is('image_path', null).not('upc', 'is', null).in('image_review', ['pending', 'ready', 'none'])
    .order('name').limit(500);
  if (error) throw error;
  const items: ReviewItem[] = (data ?? []).map((r) => ({
    id: r.id, name: r.name, upc: r.upc!, brand: r.brand, status: r.image_review as ReviewItem['status'], count: (r.image_suggestions as string[] | null)?.length ?? 0,
  }));
  // Products with a UPC and no photo that were never queued (added before this feature, or by hand).
  const { count: unqueued } = await sb.from('items').select('id', { count: 'exact', head: true })
    .eq('organization_id', ctx.org.id).is('image_path', null).not('upc', 'is', null).is('image_review', null);
  return (
    <>
      <PageHeader title={t('Product photos')} description={t('We look up each UPC online and suggest photos. Pick one, upload your own, or skip.')} />
      <p className="text-sm"><Link href="/app/wholesale/inventory" className="font-semibold text-accent-strong"><span aria-hidden="true" className="inline-block rtl:-scale-x-100">←</span> {t('Products & inventory')}</Link></p>
      <ReadOnlyNotice show={!ctx.access.canWrite} />
      {items.length === 0 && !unqueued ? (
        <EmptyState title={t('Nothing to review')}>{t('Products with a UPC and no photo show up here after an import.')}</EmptyState>
      ) : (
        <PhotoReview org={ctx.org.id} items={items} unqueued={unqueued ?? 0} canWrite={ctx.access.canWrite} />
      )}
    </>
  );
}
