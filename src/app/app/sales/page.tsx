import type { Metadata } from 'next';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { ActionForm } from '@/components/action-form';
import { Badge, Card, EmptyState, Field, Input, LinkButton, Notice, PageHeader } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { formatMoney } from '@/lib/billing/plans';
import { fmtDate } from '../bills/format';
import { voidSalesDay } from './actions';
import { ReadOnlyNotice } from '../read-only-notice';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale, tn } from '@/lib/i18n/config';

export const metadata: Metadata = { title: 'Sales' };

const SOURCE: Record<string, string> = { manual: 'Entered', csv: 'Imported', vela: 'Vela POS' };

export default async function SalesPage({ searchParams }: PageProps<'/app/sales'>) {
  const ctx = await getOrgContext();
  const t = await getT(), lang = await getLocale(), dl = dateLocale(lang), fd = (d: string) => fmtDate(d, dl);
  if (!can(ctx, 'sales.view')) return <Notice tone="warning">{t('You don’t have access to sales.')}</Notice>;
  const sp = await searchParams;
  // Real calendar dates only: Date.parse accepts 2026-02-30 and rolls it over, so round-trip it (#163).
  const ok = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2000-01-01' && v <= '2100-12-31' && !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v ? v : null);
  const badRange = (sp.from && !ok(sp.from)) || (sp.to && !ok(sp.to));
  // Date-range lookup (#103): any period, up to 1,000 rows; without a range, the latest 120.
  let from = ok(sp.from), to = ok(sp.to);
  if (from && to && from > to) [from, to] = [to, from];
  const supabase = await getSupabase();
  let q = supabase.from('sales_days')
    .select('id, location_id, register, business_date, gross_sales_cents, discounts_cents, sales_tax_cents, cash_cents, card_cents, customer_credit_cents, source, voided_at, void_reason')
    .eq('organization_id', ctx.org.id);
  if (from) q = q.gte('business_date', from);
  if (to) q = q.lte('business_date', to);
  const limit = from || to ? 1000 : 120;
  const [{ data }, { data: locs }] = await Promise.all([
    q.order('business_date', { ascending: false }).order('register').limit(limit + 1),
    supabase.from('locations').select('id, name').eq('organization_id', ctx.org.id),
  ]);
  const more = (data ?? []).length > limit;
  const days = (data ?? []).slice(0, limit);
  const live = days.filter((d) => !d.voided_at);
  const rangeNet = live.reduce((a, r) => a + Number(r.gross_sales_cents) - Number(r.discounts_cents), 0);
  const locName = new Map((locs ?? []).map((l) => [l.id, l.name]));
  const canAdd = can(ctx, 'sales.import') && ctx.access.canWrite;
  const canVoid = can(ctx, 'sales.edit') && ctx.access.canWrite;
  const byDate = new Map<string, typeof days>();
  for (const d of days) byDate.set(d.business_date, [...(byDate.get(d.business_date) ?? []), d]);

  return (
    <>
      <PageHeader title={t('Sales')} description={t('End-of-day totals by register. Net sales exclude sales tax.')}
        actions={canAdd ? <LinkButton href="/app/sales/import">{t('Add sales')}</LinkButton> : undefined} />
      <ReadOnlyNotice show={can(ctx, 'sales.import') && !ctx.access.canWrite} />
      <form action="/app/sales" className="flex flex-wrap items-end gap-2" role="search" aria-label={t('Look up a date range')}>
        <Field label={t('From')} htmlFor="s-from"><Input id="s-from" name="from" type="date" defaultValue={from ?? ''} /></Field>
        <Field label={t('To')} htmlFor="s-to"><Input id="s-to" name="to" type="date" defaultValue={to ?? ''} /></Field>
        <SubmitButton variant="secondary">{t('Look up')}</SubmitButton>
        {(from || to) && <LinkButton href="/app/sales" variant="ghost">{t('Latest days')}</LinkButton>}
      </form>
      {badRange && <Notice tone="warning">{t('That isn’t a real date, so it was left out of the lookup. Pick dates from the calendar.')}</Notice>}
      {(from || to) && days.length > 0 && (
        <p className="rounded-[14px] bg-card px-4 py-3 text-[15px] shadow-[var(--shadow-card)]">
          {from ? fd(from) : t('Start')} – {to ? fd(to) : t('today')}: <b className="num">{formatMoney(rangeNet)}</b> {tn(t, lang, new Set(live.map((d) => d.business_date)).size, 'net sales on {n} day', 'net sales on {n} days')}{more && ` ${t('(first 1,000 rows; narrow the range for the rest)')}`}
        </p>
      )}
      {days.length === 0 ? (
        <EmptyState title={t(from || to ? 'No sales in that range' : 'No sales recorded yet')}>{canAdd ? t('Import your POS daily report or enter a day by hand.') : null}</EmptyState>
      ) : [...byDate.entries()].map(([date, rows]) => {
        const live = rows.filter((r) => !r.voided_at);
        const net = live.reduce((a, r) => a + Number(r.gross_sales_cents) - Number(r.discounts_cents), 0);
        return (
          <Card key={date} className="p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
              <h2 className="font-bold">{fd(date)}</h2>
              <p className="text-sm text-muted">{t('Net sales')} <span className="num ms-1 font-semibold text-ink">{formatMoney(net)}</span></p>
            </div>
            <ul className="mt-2 divide-y divide-line">
              {rows.map((r) => (
                <li key={r.id} className="px-5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={r.voided_at ? 'text-muted line-through' : ''}>{locName.get(r.location_id) ?? t('Store')} · {r.register === 'All registers' ? t('All registers') : r.register}</span>
                    <span className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge>{SOURCE[r.source] ? t(SOURCE[r.source]) : r.source}</Badge>
                      {r.voided_at && <Badge tone="warning">{t('Void')}</Badge>}
                      <span className="text-muted">{t('tax {v0} · cash {v1} · card {v2}', { v0: formatMoney(Number(r.sales_tax_cents)), v1: formatMoney(Number(r.cash_cents)), v2: formatMoney(Number(r.card_cents)) })}</span>
                      <span className="num font-semibold">{formatMoney(Number(r.gross_sales_cents) - Number(r.discounts_cents))}</span>
                    </span>
                  </div>
                  {r.voided_at && r.void_reason && <p className="mt-1 text-sm text-muted">{t('Voided: {v0}', { v0: r.void_reason })}</p>}
                  {!r.voided_at && canVoid && (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-sm font-semibold text-late">{t('Void to correct')}</summary>
                      <ActionForm action={voidSalesDay} className="mt-2 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="id" value={r.id} />
                        <Field label={t('Reason')} htmlFor={`reason-${r.id}`}><Input id={`reason-${r.id}`} name="reason" required minLength={3} maxLength={500} className="w-72" /></Field>
                        <SubmitButton size="sm" variant="danger" pendingText={t('Voiding…')}>{t('Void day')}</SubmitButton>
                      </ActionForm>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </>
  );
}
