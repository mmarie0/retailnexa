import type { Metadata } from 'next';
import Link from 'next/link';
import { can, getOrgContext } from '@/lib/auth/context';
import { isPermission } from '@/lib/auth/permissions';
import { Card, PageHeader } from '@/components/ui';
import { APP_HELP } from '@/content/app-help';
import { getT } from '@/lib/i18n/server';

export const metadata: Metadata = { title: 'Help' };

/** #116 In-app help for the business features this person can use. */
export default async function AppHelpPage() {
  const ctx = await getOrgContext();
  const t = await getT();
  const entries = APP_HELP.filter((h) => !h.perm || (isPermission(h.perm) && can(ctx, h.perm)));
  return (
    <>
      <PageHeader title={t('Help')} description={t('What each part of RetailNexa does, and how to use it.')} />
      <Card>
        <h2 className="text-lg font-bold">{t('Start here')}</h2>
        <ol className="mt-2 list-decimal ps-5 text-[15px]">
          <li>{t('Import today’s sales report or enter your bills.')}</li>
          <li>{t('Set each vendor’s credit terms so due dates fill in.')}</li>
          <li>{t('Add your team and your monthly fixed costs.')}</li>
        </ol>
      </Card>
      <ul className="flex flex-col gap-2">
        {entries.map((h) => (
          <li key={h.id}>
            <details id={`help-${h.id}`} className="rounded-[16px] bg-card shadow-[var(--shadow-card)] [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
                <span><span className="block font-semibold">{t(h.title)}</span><span className="text-sm text-muted">{t(h.what)}</span></span>
                <span aria-hidden className="rtl-flip inline-block text-muted">›</span>
              </summary>
              <div className="flex flex-col gap-2 px-4 pb-4">
                <ol className="list-decimal ps-5 text-[15px]">{h.steps.map((s) => <li key={s} className="py-0.5">{t(s)}</li>)}</ol>
                {h.tip && <p className="text-sm text-muted">{t(h.tip)}</p>}
                <Link href={h.href} className="self-start rounded-full bg-soft px-3.5 py-1.5 text-sm font-semibold text-accent-strong">{t('Take me there')} <span aria-hidden className="rtl-flip inline-block">›</span></Link>
              </div>
            </details>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">{t('Still stuck?')} <Link href="/contact" className="font-semibold text-accent-strong">{t('Contact us')}</Link></p>
    </>
  );
}
