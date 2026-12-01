import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { ActionForm } from '@/components/action-form';
import { SubmitButton } from '@/components/submit-button';
import { Block, Card, Eyebrow, Input, LinkButton, cx } from '@/components/ui';
import { formatMoney } from '@/lib/billing/plans';
import {
  budgetFor, forecast, monthItems, totals, ymAdd,
  type BillRow, type Budget, type DueItem, type Kind, type TemplateRow,
} from '@/lib/bills/due';
import { setBillBudget } from './actions';
import { DueCalendar, PaidBox } from './due-client';
import { dateLocale, makeT, tn, type Locale, type T } from '@/lib/i18n/config';

// #221: month and day names follow the language (Arabic words, Western digits).
const labels = (dl: string) => ({
  ymLabel: (ym: string, short = false) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(dl, { timeZone: 'UTC', month: short ? 'short' : 'long', year: 'numeric' }),
  monLabel: (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(dl, { timeZone: 'UTC', month: 'short' }),
  dayLabel: (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(dl, { timeZone: 'UTC', month: 'short', day: 'numeric' }),
});
const money0 = (c: number) => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const moneyShort = (c: number) => (c >= 100_000 ? `$${(c / 100_000).toFixed(1)}k` : money0(c));
const KIND_L = { all: 'All', order: 'Orders', bill: 'Bills' } as const;
const FILTER_L = { all: 'All', unpaid: 'Unpaid', paid: 'Paid' } as const;

export interface DueViewProps {
  ym: string; curYm: string; today: string; K: Kind | 'all'; F: 'all' | 'unpaid' | 'paid';
  bills: BillRow[]; templates: TemplateRow[]; vendorName: Map<string, string>; budgets: Budget[];
  canCreate: boolean; canPay: boolean; canBudget: boolean;
  /** False for store-limited members: the budget is business-wide (#135). */
  showBudget: boolean;
  vendorKind?: Map<string, Kind>;
  /** The page's t() and language (#221); English when left out. */
  t?: T; lang?: Locale;
}

/** The Due view, copied from the RetailNexa app's month view (#101). Rendering only; the page loads the data. */
export function DueView({ ym, curYm, today, K, F, bills, templates, vendorName, budgets, canCreate, canPay, canBudget: canBudgetIn, showBudget, vendorKind, t = makeT(null), lang = 'en' }: DueViewProps) {
  const { ymLabel, monLabel, dayLabel } = labels(dateLocale(lang));
  const canBudget = canBudgetIn && showBudget;
  const href = (o: { m?: string; k?: string; f?: string }) => {
    const q = new URLSearchParams();
    const m = o.m ?? ym, k = o.k ?? K, f = o.f ?? F;
    if (m !== curYm) q.set('m', m);
    if (k !== 'all') q.set('k', k);
    if (f !== 'all') q.set('f', f);
    const s = q.toString();
    return s ? `/app/bills?${s}` : '/app/bills';
  };
  const allItems = monthItems(ym, bills, templates, vendorName, today, vendorKind);
  const items = K === 'all' ? allItems : allItems.filter((i) => i.kind === K);
  const tot = totals(items);
  const budget = K === 'all' && showBudget ? budgetFor(ym, budgets) : null;
  const scale = Math.max(budget?.cents ?? 0, tot.total) || 1;
  const after = budget ? budget.cents - tot.total : null;
  const pastAndDone = ym < curYm && tot.left === 0;
  const kindCount = (k: Kind | 'all') => { const l = k === 'all' ? allItems : allItems.filter((i) => i.kind === k); return { n: l.length, left: totals(l).left }; };

  const nx = ymAdd(ym, 1);
  const f15 = monthItems(nx, bills, templates, vendorName, today, vendorKind).filter((i) => +i.dueDate.slice(8) <= 15);
  const f15t = totals(f15), f15orders = f15.filter((i) => i.kind === 'order').length;
  const fc = forecast(ym, 6, bills, templates, vendorName, showBudget ? budgets : [], today, vendorKind);
  const fmax = Math.max(1, ...fc.map((x) => Math.max(x.total, x.budget ?? 0)));

  // A recurring bill with no vendor has the fallback detail 'Recurring' from monthItems(); that word is ours, a vendor name isn't.
  // Use the flag, not the text, so a vendor actually named "Recurring" keeps its name (audit on #228).
  const det = (i: DueItem) => (i.noVendor ? t('Recurring') : i.detail);
  const shown = items.filter((i) => (F === 'unpaid' ? i.leftCents > 0 : F === 'paid' ? i.leftCents === 0 : true));
  const row = (i: DueItem) => (
    <li key={i.id} className="flex items-center gap-3 rounded-[14px] bg-card px-3.5 py-3 shadow-[var(--shadow-card)]">
      {i.stage === 'open' && i.billId && canPay ? <PaidBox billId={i.billId} name={i.name} idemKey={randomUUID()} />
        : <span aria-hidden className={cx('grid size-6 shrink-0 place-items-center rounded-md border-2 text-xs', i.stage === 'paid' ? 'border-paid bg-paid text-white' : 'border-line')}>{i.stage === 'paid' ? '✓' : ''}</span>}
      <Link href={i.billId ? `/app/bills/${i.billId}` : '/app/bills/recurring'} className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate font-semibold">{i.name}</span>
          <span className={cx('num shrink-0 font-semibold', i.stage === 'paid' && 'text-muted')}>{i.stage === 'paid' ? formatMoney(i.amountCents) : formatMoney(i.leftCents)}</span>
        </span>
        <span className="flex flex-wrap gap-x-2 text-[13px] text-muted">
          <span className={cx(i.dot === 'late' && 'font-semibold text-late', i.dot === 'soon' && 'font-semibold text-soon')}>
            {t(i.stage === 'paid' ? 'Paid {v0}' : i.dot === 'late' ? 'Late {v0}' : 'Due {v0}', { v0: dayLabel(i.dueDate) })}
          </span>
          <span>· {det(i)}</span>
          {i.stage === 'draft' && <span>· {t('Draft, needs approval')}</span>}
          {i.stage === 'scheduled' && <span>· {t('Recurring, not created yet')}</span>}
          {i.stage === 'open' && i.paidCents > 0 && <span>· {t('{v0} paid', { v0: formatMoney(i.paidCents) })}</span>}
        </span>
      </Link>
    </li>
  );
  const group = (k: Kind, list: DueItem[]) => (
    <div key={k} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <Eyebrow>{t(k === 'order' ? 'Orders · vendor invoices' : 'Bills · rent, utilities, services')}</Eyebrow>
        <span className="num text-[13px] text-muted">{t('{v0} left of {v1}', { v0: money0(totals(list).left), v1: money0(totals(list).total) })}</span>
      </div>
      {list.length ? <ul className="flex flex-col gap-2">{list.map(row)}</ul>
        : <p className="rounded-[14px] bg-card p-4 text-center text-sm text-muted">{t(k === 'order' ? (F === 'all' ? 'No orders this month.' : F === 'paid' ? 'No orders paid.' : 'No orders unpaid.') : (F === 'all' ? 'No bills this month.' : F === 'paid' ? 'No bills paid.' : 'No bills unpaid.'))}</p>}
    </div>
  );

  return (
    <>
      {/* Month bar */}
      <nav aria-label={t('Month')} className="flex items-center justify-between gap-2">
        <Link href={href({ m: ymAdd(ym, -1) })} aria-label={t('Previous month')} className="grid size-10 place-items-center rounded-full bg-card text-lg shadow-[var(--shadow-card)]"><span className="rtl-flip inline-block">‹</span></Link>
        <div className="text-center">
          <h1 className="text-[22px] font-bold tracking-tight">{ymLabel(ym)}</h1>
          {ym !== curYm && <Link href={href({ m: curYm })} className="text-sm font-semibold text-accent-strong">{t('Back to this month')}</Link>}
        </div>
        <Link href={href({ m: ymAdd(ym, 1) })} aria-label={t('Next month')} className="grid size-10 place-items-center rounded-full bg-card text-lg shadow-[var(--shadow-card)]"><span className="rtl-flip inline-block">›</span></Link>
      </nav>

      {/* Orders / Bills */}
      <nav aria-label={t('Show')} className="grid grid-cols-3 gap-1 rounded-[14px] bg-card p-1 shadow-[var(--shadow-card)]">
        {(['all', 'order', 'bill'] as const).map((k) => {
          const c = kindCount(k);
          return (
            <Link key={k} href={href({ k })} aria-current={K === k ? 'page' : undefined}
              className={cx('flex min-w-0 flex-col items-center rounded-[10px] px-1.5 py-2', K === k ? 'bg-accent text-on-accent' : 'text-ink hover:bg-soft')}>
              <b className="text-sm">{t(KIND_L[k])}</b>
              <span className={cx('num max-w-full truncate text-[11px]', K === k ? 'text-white/90' : 'text-muted')}>{t('{v0} · {v1} left', { v0: c.n, v1: money0(c.left) })}</span>
            </Link>
          );
        })}
      </nav>

      {/* Left to pay */}
      <Block tone="blue" className="flex flex-col gap-3 p-[18px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[.08em]">{t(pastAndDone ? 'Total spent' : 'Left to pay')}</span>
          {tot.late > 0 && <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-late">{t('{v0} overdue', { v0: tot.late })}</span>}
        </div>
        <p className="num text-[36px] font-medium leading-none tracking-[-.02em] max-[421px]:text-[31px]">{formatMoney(pastAndDone ? tot.total : tot.left)}</p>
        <div className="grid grid-cols-3 gap-2">
          <div><p className="num text-lg font-semibold">{formatMoney(tot.total)}</p><p className="text-xs opacity-90">{K === 'order' ? tn(t, lang, tot.count, '1 order due', '{n} orders due') : K === 'bill' ? tn(t, lang, tot.count, '1 bill due', '{n} bills due') : tn(t, lang, tot.count, '1 item due', '{n} items due')}</p></div>
          <div><p className="num text-lg font-semibold">{formatMoney(tot.paid)}</p><p className="text-xs opacity-90">{t('Paid')}</p></div>
          <div><p className="num text-lg font-semibold">{budget ? formatMoney(budget.cents) : '—'}</p><p className="text-xs opacity-90">{t('Budget')}</p></div>
        </div>
        <div role="img" aria-label={budget ? t('Paid {v0}, unpaid {v1}, budget {v2}', { v0: formatMoney(tot.paid), v1: formatMoney(tot.left), v2: formatMoney(budget.cents) }) : t('Paid {v0}, unpaid {v1}', { v0: formatMoney(tot.paid), v1: formatMoney(tot.left) })}
          className="relative mt-1 flex h-2.5 rounded-md bg-white/25">
          <span className="h-full rounded-s-md bg-white" style={{ width: `${(tot.paid / scale) * 100}%` }} />
          <span className={cx('h-full bg-white/55', !tot.paid && 'rounded-s-md')} style={{ width: `${(tot.left / scale) * 100}%` }} />
          {budget && <i className="absolute -top-1 -bottom-1 w-0.5 bg-[#1d1d40]" style={{ insetInlineStart: `calc(${Math.min(100, (budget.cents / scale) * 100)}% - 1px)` }} />}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-white" />{t('Paid')}</span>
          <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-white/55" />{t('Still to pay')}</span>
          {budget && <span className="flex items-center gap-1.5"><i className="h-2.5 w-0.5 bg-[#1d1d40]" />{t('Budget')}</span>}
        </div>
        {K !== 'all' ? (
          <p className="text-sm opacity-90">{t(K === 'order' ? 'Vendor orders and invoices only' : 'Rent, utilities, insurance and other bills only')} · <Link href={href({ k: 'all' })} className="font-semibold underline">{t('show all')}</Link></p>
        ) : !showBudget ? (
          <p className="text-sm opacity-90">{t('Bills for the stores you work in. The monthly budget covers the whole business, so only owners and admins see it.')}</p>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-white/40 pt-3 text-sm">
            <span>{after === null ? t('No budget set for this month') : after >= 0 ? <><b className="num">{formatMoney(after)}</b> {t('under budget after all bills')}</> : <><b className="num">{formatMoney(-after)}</b> {t('over budget')}</>}{budget && !budget.own && <span className="block text-xs opacity-90">{t('Your every-month budget')}</span>}</span>
            {canBudget && (
              <details className="group">
                <summary className="cursor-pointer list-none rounded-full bg-white/20 px-3.5 py-1.5 font-semibold hover:bg-white/30">{t(budget ? 'Edit budget' : 'Set budget')}</summary>
                <ActionForm action={setBillBudget} className="mt-3 flex flex-col gap-2 rounded-xl bg-card p-3 text-ink">
                  <input type="hidden" name="month" value={ym} />
                  <label htmlFor="bg-amt" className="text-sm font-semibold">{t('Budget for {v0}', { v0: ymLabel(ym) })}</label>
                  <Input id="bg-amt" name="amount" inputMode="decimal" className="num" placeholder="4500.00" defaultValue={budget ? (budget.cents / 100).toFixed(2) : ''} />
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="every_month" defaultChecked={!budget || !budget.own} className="size-4 accent-[#3f63de]" /> {t('Use this for every month without its own budget')}</label>
                  <p className="text-xs text-muted">{t('Leave the amount empty to remove the budget.')}</p>
                  <SubmitButton size="sm" className="self-start" pendingText={t('Saving…')}>{t('Save budget')}</SubmitButton>
                </ActionForm>
              </details>
            )}
          </div>
        )}
      </Block>

      {/* First 15 days of next month */}
      <Card>
        <details>
          <summary className="flex cursor-pointer list-none flex-col gap-1">
            <span className="flex items-center justify-between gap-2"><Eyebrow>{t('{v0} 1–15 · all expenses', { v0: monLabel(nx) })}</Eyebrow><span className="text-sm text-muted">{tn(t, lang, f15.length, '1 item', '{n} items')} <span className="rtl-flip inline-block">›</span></span></span>
            <span className="flex flex-wrap items-baseline gap-x-3"><b className="num text-xl">{formatMoney(f15t.total)}</b><span className="text-sm text-muted">{f15t.left < f15t.total ? `${t('{v0} still to pay', { v0: formatMoney(f15t.left) })} · ` : ''}{tn(t, lang, f15orders, '1 order', '{n} orders')}, {tn(t, lang, f15.length - f15orders, '1 bill', '{n} bills')}</span></span>
          </summary>
          {f15.length ? (
            <ul className="mt-3 flex flex-col divide-y divide-line">
              {f15.map((i) => (
                <li key={i.id}><Link href={i.billId ? `/app/bills/${i.billId}` : '/app/bills/recurring'} className="grid grid-cols-[4rem_1fr_auto] gap-2 py-2 text-[14px]">
                  <span className="text-muted">{dayLabel(i.dueDate)}</span>
                  <span className="truncate">{i.name}{i.kind === 'order' && <span className="text-muted"> · {t('order')}</span>}</span>
                  <b className={cx('num', i.leftCents === 0 && 'text-muted')}>{i.leftCents === 0 ? t('Paid') : formatMoney(i.leftCents)}</b>
                </Link></li>
              ))}
            </ul>
          ) : <p className="mt-2 text-sm text-muted">{t('Nothing due yet.')}</p>}
          <Link href={href({ m: nx })} className="mt-2 inline-block text-sm font-semibold text-accent-strong">{t('Open {v0}', { v0: ymLabel(nx, true) })}</Link>
        </details>
      </Card>

      {/* Calendar */}
      <Card className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-muted">{t('Tap a day to see its bills')}</span>
          <span className="flex gap-3 text-xs text-muted">
            <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-late" />{t('Late')}</span>
            <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-soon" />{t('Soon')}</span>
            <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-accent" />{t('Upcoming')}</span>
            <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-paid" />{t('Paid')}</span>
          </span>
        </div>
        <DueCalendar ym={ym} today={today} showKind={K === 'all'} canAdd={canCreate}
          items={items.map((i) => ({ id: i.id, billId: i.billId, name: i.name, detail: det(i), dueDate: i.dueDate, amountCents: i.amountCents, leftCents: i.leftCents, dot: i.dot, stage: i.stage, kind: i.kind }))} />
      </Card>

      {/* List */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t(K === 'order' ? 'Orders this month' : K === 'bill' ? 'Bills this month' : 'Due this month')}</h2>
          <nav aria-label={t('Filter')} className="flex gap-1 rounded-full bg-soft p-1">
            {(['all', 'unpaid', 'paid'] as const).map((f) => (
              <Link key={f} href={href({ f })} aria-current={F === f ? 'page' : undefined}
                className={cx('rounded-full px-3 py-1 text-sm font-semibold', F === f ? 'bg-card text-ink shadow-[var(--shadow-card)]' : 'text-muted hover:text-ink')}>{t(FILTER_L[f])}</Link>
            ))}
          </nav>
        </div>
        {items.length === 0 ? (
          <Card className="flex flex-col items-center gap-2 text-center">
            <strong>{ym < curYm ? t('No bills recorded for {v0}', { v0: ymLabel(ym) }) : t('Nothing due this month')}</strong>
            {canCreate && <LinkButton href="/app/bills/new" size="sm">{t('Enter a bill')}</LinkButton>}
          </Card>
        ) : K === 'all' ? (
          <>{group('order', shown.filter((i) => i.kind === 'order'))}{group('bill', shown.filter((i) => i.kind === 'bill'))}</>
        ) : shown.length ? <ul className="flex flex-col gap-2">{shown.map(row)}</ul>
          : <p className="rounded-[14px] bg-card p-4 text-center text-sm text-muted">{t(F === 'paid' ? 'Nothing paid this month.' : 'Nothing unpaid this month.')}</p>}
        {canPay && <p className="text-xs text-muted">{t('The check box pays what’s left from the bank today. To pay by cash, part of a bill, or on another date, open the bill.')}</p>}
      </section>

      {/* Six-month forecast */}
      <Card className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-2"><h2 className="text-lg font-bold">{t('Six-month forecast')}</h2><span className="text-sm text-muted">{t(showBudget ? 'Bills due vs. budget' : 'Bills due')}</span></div>
        <ul className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-x-3 gap-y-2.5">
          {fc.map((x) => (
            <li key={x.ym} className="contents">
              <Link href={href({ m: x.ym })} className="text-sm font-semibold">{ymLabel(x.ym, true)}</Link>
              <span className="relative h-3 overflow-hidden rounded bg-soft" role="img" aria-label={x.budget !== null ? t('{v0} due, budget {v1}', { v0: formatMoney(x.total), v1: formatMoney(x.budget) }) : t('{v0} due', { v0: formatMoney(x.total) })}>
                <span className={cx('absolute inset-y-0 start-0 rounded', x.budget !== null && x.total > x.budget ? 'bg-late' : 'bg-accent')} style={{ width: `${(x.total / fmax) * 100}%` }} />
                {x.budget !== null && <b className="absolute inset-y-0 w-0.5 bg-ink" style={{ insetInlineStart: `calc(${(x.budget / fmax) * 100}% - 1px)` }} />}
              </span>
              <span className="num text-sm">{moneyShort(x.total)}{x.budget !== null ? ` / ${moneyShort(x.budget)}` : ''}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">{t('Includes recurring bills that haven’t been created yet.')}</p>
      </Card>

      <div className="flex flex-wrap gap-2">
        <LinkButton href="/app/bills/list" variant="secondary">{t('All bills')}</LinkButton>
        <LinkButton href="/app/bills/aging" variant="secondary">{t('What you owe by age')}</LinkButton>
        {canCreate && <LinkButton href="/app/bills/new">{t('Enter a bill')}</LinkButton>}
      </div>
    </>
  );
}
