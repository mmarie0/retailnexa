import type { Metadata } from 'next';
import Link from 'next/link';
import { getOrgContext, getSupabase } from '@/lib/auth/context';
import { Card, Eyebrow, PageHeader } from '@/components/ui';
import { TILES, cleanLayout } from '@/lib/dashboard/overview';
import { getT } from '@/lib/i18n/server';
import { StepButton } from './step-button';

export const metadata: Metadata = { title: 'Customize Overview' };

/** #108: choose and order the boxes on your Overview. Saved for you only, in this business. */
export default async function CustomizePage() {
  const ctx = await getOrgContext();
  const t = await getT();
  const { data } = await (await getSupabase()).from('overview_layouts').select('layout').eq('organization_id', ctx.org.id).eq('user_id', ctx.user.id).maybeSingle();
  const cur = cleanLayout(data?.layout ?? null);
  const name = new Map(TILES.map((x) => [x.id as string, { ...x, name: t(x.name) }]));
  const avail = TILES.filter((x) => !cur.includes(x.id));
  return (
    <>
      <PageHeader title={t('Customize Overview')} description={t('Pick the boxes on your Overview and their order. Only you see this layout. Boxes you don’t have access to stay hidden.')} />
      <Eyebrow>{t('On your Overview (top to bottom)')}</Eyebrow>
      <Card className="flex flex-col divide-y divide-line p-0">
        {cur.length ? cur.map((id, i) => (
          <div key={id} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <span className="min-w-0 font-semibold">{name.get(id)!.name}</span>
            <span className="flex shrink-0 gap-1">
              <StepButton op="up" id={id} label={t('Move {v0} up', { v0: name.get(id)!.name })} disabled={i === 0}>↑</StepButton>
              <StepButton op="down" id={id} label={t('Move {v0} down', { v0: name.get(id)!.name })} disabled={i === cur.length - 1}>↓</StepButton>
              <StepButton op="remove" id={id} label={t('Remove {v0}', { v0: name.get(id)!.name })}>✕</StepButton>
            </span>
          </div>
        )) : <p className="px-4 py-3 text-muted">{t('Nothing yet. Add boxes below.')}</p>}
      </Card>
      <Eyebrow>{t('Add a box')}</Eyebrow>
      <Card className="flex flex-col divide-y divide-line p-0">
        {avail.length ? avail.map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <span className="flex min-w-0 flex-col"><span className="font-semibold">{t(x.name)}</span><span className="text-sm text-muted">{t(x.note)}</span></span>
            <StepButton op="add" id={x.id} label={t('Add {v0}', { v0: t(x.name) })} wide>+ {t('Add')}</StepButton>
          </div>
        )) : <p className="px-4 py-3 text-muted">{t('Every box is already on your Overview.')}</p>}
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StepButton op="reset" id="" label={t('Reset to the standard layout')} wide>{t('Reset to standard')}</StepButton>
        <Link href="/app" className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper">{t('Done')}</Link>
      </div>
      <p className="text-sm text-muted">{t('Half-size boxes (Projected payroll, Projected profit) sit side by side when they’re next to each other. Cash boxes aren’t offered.')}</p>
    </>
  );
}
