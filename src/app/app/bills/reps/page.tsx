import type { Metadata } from 'next';
import Link from 'next/link';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { Badge, Card, EmptyState, LinkButton, Notice, PageHeader, cx } from '@/components/ui';
import { repSchedule, type BillRow } from '@/lib/bills/due';
import { todayIn } from '@/lib/time';
import { fmtDate } from '../format';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale } from '@/lib/i18n/config';

export const metadata: Metadata = { title: 'Rep schedule' };

// #221: weekday names in the page language. 2026-11-01 is a Sunday.
const weekdays = (dl: string, weekday: 'long' | 'short' | 'narrow') => [0, 1, 2, 3, 4, 5, 6].map((i) => new Date(Date.UTC(2026, 10, 1 + i)).toLocaleDateString(dl, { timeZone: 'UTC', weekday }));
/** Rep frequencies from repSchedule(); Arabic for each is checked in bills-ar.test.ts. */
export const FREQS = ['Weekly', 'Every 2 weeks', 'Every 3 weeks', 'Monthly', 'Now and then'] as const;
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const shortIn = (dl: string) => (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(dl, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

/** #114: which days each vendor's rep usually comes, worked out from invoice dates (as in the live app). */
export default async function RepSchedulePage() {
  const ctx = await getOrgContext();
  const t = await getT(), dl = dateLocale(await getLocale());
  const WD = weekdays(dl, 'long'), WS = weekdays(dl, 'short'), WN = weekdays(dl, 'narrow'), short = shortIn(dl);
  if (!can(ctx, 'bills.view')) return <Notice tone="warning">{t('You don’t have access to bills.')}</Notice>;
  const supabase = await getSupabase();
  const [{ data: bills }, { data: vendors }, { data: orgRow }] = await Promise.all([
    supabase.from('bills').select('vendor_id, bill_date, status, recurring_bill_id')
      .eq('organization_id', ctx.org.id).neq('status', 'void').order('bill_date', { ascending: false }).limit(10000),
    supabase.from('vendors').select('id, name').eq('organization_id', ctx.org.id),
    supabase.from('organizations').select('timezone').eq('id', ctx.org.id).maybeSingle(),
  ]);
  const today = todayIn(orgRow?.timezone);
  const reps = repSchedule((bills ?? []) as Pick<BillRow, 'vendor_id' | 'bill_date' | 'status' | 'recurring_bill_id'>[], new Map((vendors ?? []).map((v) => [v.id, v.name])), today);
  const todayDow = new Date(`${today}T00:00:00Z`).getUTCDay();

  return (
    <>
      <PageHeader title={t('Rep schedule')} description={t('Worked out from the dates on each vendor’s bills: the days their rep usually comes and how often. Recurring bills like rent are left out.')} />
      {reps.length === 0 ? (
        <EmptyState title={t('Not enough bills yet')} action={can(ctx, 'bills.create') ? <LinkButton href="/app/bills/new">{t('Enter a bill')}</LinkButton> : undefined}>
          {t('Each vendor needs at least 2 bills on different dates. Enter past invoices and this fills in.')}
        </EmptyState>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {ORDER.map((d) => {
              const who = reps.filter((r) => r.days.includes(d));
              return (
                <li key={d}>
                  <Card className={cx('flex flex-col gap-2 py-3', d === todayDow && 'ring-2 ring-accent')}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{WD[d]} {d === todayDow && <Badge tone="info">{t('Today')}</Badge>}</span>
                      <span className="text-sm text-muted">{who.length || ''}</span>
                    </div>
                    {who.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {who.map((r) => (
                          <Link key={r.vendorId} href={`/app/vendors?q=${encodeURIComponent(r.name)}`} className="rounded-full bg-soft px-3 py-1 text-sm font-semibold">
                            {r.name}{r.freq !== 'Weekly' && <span className="font-normal text-muted"> · {t(r.freq)}</span>}
                          </Link>
                        ))}
                      </div>
                    ) : <span className="text-sm text-muted">{t('No regular visits')}</span>}
                  </Card>
                </li>
              );
            })}
          </ul>
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-bold">{t('By vendor')}</h2>
            <ul className="flex flex-col gap-2">
              {reps.map((r) => {
                const max = Math.max(...r.counts);
                return (
                  <li key={r.vendorId}>
                    <Card className="flex flex-col gap-1.5 py-3">
                      <div className="flex items-baseline justify-between gap-2"><span className="font-bold">{r.name}</span><span className="text-sm text-muted">{t(r.freq)}</span></div>
                      <p className="flex flex-wrap gap-x-2 text-[13px] text-muted">
                        <span>{r.days.length ? t('Usually {v0}', { v0: r.days.map((d) => WS[d]).join(t(' & ')) }) : t('No set day')}</span>
                        <span>· {t('last invoice {v0}', { v0: fmtDate(r.last, dl) })}</span>
                        {r.next && <span>· {t('next likely')} <b className="text-ink">{short(r.next)}</b></span>}
                      </p>
                      <div className="flex gap-1" aria-label={ORDER.map((d) => `${WD[d]}: ${r.counts[d]}`).join(', ')} role="img">
                        {ORDER.map((d) => (
                          <i key={d} className="grid h-6 flex-1 place-items-center rounded bg-accent text-[11px] font-semibold not-italic text-on-accent"
                            style={{ opacity: r.counts[d] ? Math.max(0.25, r.counts[d] / max) : 0.08 }}>{WN[d]}</i>
                        ))}
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </>
  );
}
