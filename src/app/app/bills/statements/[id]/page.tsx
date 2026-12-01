import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { ActionForm } from '@/components/action-form';
import { Badge, Card, Eyebrow, Field, Notice, Select, cx } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { formatMoney } from '@/lib/billing/plans';
import { ltr } from '@/lib/i18n/config';
import { matchStatement, notOnStatement, type BillLite, type LineStatus, type StatementLine } from '@/lib/bills/statements';
import { fmtDate } from '../../format';
import { Stat } from '../../../_dashboard/tiles';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale, tn } from '@/lib/i18n/config';
import { addMissingBills, deleteStatement, setLine } from '../actions';

export const metadata: Metadata = { title: 'Vendor statement' };
export const STATUS: Record<LineStatus, [Parameters<typeof Badge>[0]['tone'], string]> = {
  matched: ['good', 'Matched'], amount_differs: ['warning', 'Amount differs'], missing: ['danger', 'No bill'], credit: ['neutral', 'Credit / payment'], set_aside: ['neutral', 'Set aside'],
};

/** #110 One statement matched against the vendor's bills. */
export default async function StatementPage({ params }: PageProps<'/app/bills/statements/[id]'>) {
  const { id } = await params;
  const ctx = await getOrgContext();
  const t = await getT(), lang = await getLocale(), dl = dateLocale(lang);
  if (!can(ctx, 'bills.view')) return <Notice tone="warning">{t('You don’t have access to bills.')}</Notice>;
  const sb = await getSupabase();
  const { data: stmt } = await sb.from('vendor_statements').select('id, vendor_id, statement_date, note').eq('organization_id', ctx.org.id).eq('id', id).maybeSingle();
  if (!stmt) notFound();
  const [{ data: vendor }, { data: rows }, { data: bills }, { data: accounts }] = await Promise.all([
    sb.from('vendors').select('name, default_account_id').eq('id', stmt.vendor_id).maybeSingle(),
    sb.from('vendor_statement_lines').select('id, line_date, reference, description, amount_cents, bill_id, dismissed').eq('statement_id', id).order('line_date').order('id').limit(500),
    sb.from('bills').select('id, bill_number, bill_date, total_cents, status').eq('organization_id', ctx.org.id).eq('vendor_id', stmt.vendor_id).order('bill_date', { ascending: false }).limit(1000),
    sb.rpc('bill_account_options', { p_org: ctx.org.id }),
  ]);
  const lines = (rows ?? []) as StatementLine[];
  const all = (bills ?? []) as BillLite[];
  const r = matchStatement(lines, all);
  const dates = lines.map((l) => l.line_date).filter(Boolean).sort() as string[];
  const extra = notOnStatement(r.lines, all, dates[0] ?? null, stmt.statement_date as string);
  const canEdit = can(ctx, 'bills.create') && ctx.access.canWrite;
  const accts = (accounts ?? []) as { id: string; code: string; name: string }[];
  const openBills = all.filter((b) => b.status !== 'void');

  return (
    <>
      <Link href="/app/bills/statements" className="text-sm font-semibold text-accent-strong"><span className="inline-block rtl:-scale-x-100">‹</span> {t('Vendor statements')}</Link>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-[24px] font-extrabold tracking-tight">{vendor?.name ?? t('Vendor')} · {fmtDate(stmt.statement_date as string, dl)}</h1>
        {stmt.note && <span className="text-sm text-muted">{stmt.note}</span>}
      </div>
      <div className="grid grid-cols-3 gap-3 max-[520px]:grid-cols-1">
        <Stat block="blue" label={t('Statement total')} value={formatMoney(r.totals.statement)} sub={tn(t, lang, lines.length, '1 line', '{n} lines')} />
        <Stat label={t('No bill')} value={String(r.missing.length)} tone={r.missing.length ? 'late' : undefined} sub={r.missing.length ? t('{v0} not in your bills', { v0: formatMoney(r.totals.missing) }) : t('Every invoice is in')} />
        <Stat label={t('Amounts differ')} value={String(r.differs.length)} sub={r.differs.length ? t('Check these with the vendor') : t('All match')} />
      </div>

      {canEdit && r.missing.some((m) => m.amount_cents > 0) && (
        <Card>
          <h2 className="text-lg font-bold">{t('Add the missing invoices as bills')}</h2>
          <p className="mt-1 text-sm text-muted">{t('Each becomes a draft bill for {v0} with the statement’s invoice number, date and amount, due by the vendor’s terms. You approve them as usual.', { v0: vendor?.name ?? t('this vendor') })}</p>
          <ActionForm action={addMissingBills} className="mt-3 flex flex-wrap items-end gap-3">
            <input type="hidden" name="statement_id" value={id} />
            {r.missing.filter((m) => m.amount_cents > 0).map((m) => <input key={m.id} type="hidden" name="line_id" value={m.id} />)}
            <Field label={t('Account')} htmlFor="mb-acct"><Select id="mb-acct" name="account_id" defaultValue={(vendor?.default_account_id as string | null) ?? ''} required><option value="">{t('Choose…')}</option>{accts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</Select></Field>
            <SubmitButton>{t('Add all {v0}', { v0: r.missing.filter((m) => m.amount_cents > 0).length })}</SubmitButton>
          </ActionForm>
        </Card>
      )}

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-[14.5px]">
          <thead className="text-start text-xs uppercase tracking-[.06em] text-muted rtl:normal-case rtl:tracking-normal"><tr><th className="px-4 py-2.5">{t('Date')}</th><th className="px-2">{t('Invoice #')}</th><th className="px-2 text-end">{t('Statement')}</th><th className="px-2">{t('Your bill')}</th><th className="px-4">{t('Status')}</th></tr></thead>
          <tbody>
            {r.lines.map((m) => (
              <tr key={m.id} className={cx('border-t border-line align-top', m.status === 'missing' && 'bg-late/5')}>
                <td className="px-4 py-2">{m.line_date ? fmtDate(m.line_date, dl) : '—'}</td>
                <td className="px-2">{m.reference ?? '—'}{m.description ? <span className="block text-xs text-muted">{m.description}</span> : null}</td>
                <td className="num px-2 text-end">{formatMoney(m.amount_cents)}</td>
                <td className="px-2">{m.bill ? <Link href={`/app/bills/${m.bill.id}`} className="font-semibold text-accent-strong">#{m.bill.bill_number}</Link> : '—'}{m.bill ? <span className="num block text-xs text-muted">{formatMoney(Number(m.bill.total_cents))}{m.how === 'amount' ? ` · ${t('matched by amount')}` : m.how === 'linked' ? ` · ${t('picked by hand')}` : ''}</span> : null}</td>
                <td className="px-4">
                  <Badge tone={STATUS[m.status][0]}>{t(STATUS[m.status][1])}</Badge>
                  {canEdit && (
                    <details className="mt-1 text-sm">
                      <summary className="cursor-pointer text-muted">{t('Change')}</summary>
                      <ActionForm action={setLine} className="mt-1 flex flex-col gap-1.5">
                        <input type="hidden" name="statement_id" value={id} /><input type="hidden" name="line_id" value={m.id} />
                        <Select name="bill_id" aria-label={t('Bill for this line')} defaultValue={m.bill_id ?? ''}><option value="">{t('No bill picked (match automatically)')}</option>{openBills.slice(0, 300).map((b) => <option key={b.id} value={b.id}>#{b.bill_number} · {fmtDate(b.bill_date, dl)} · {ltr(formatMoney(Number(b.total_cents)))}</option>)}</Select>
                        <label className="flex items-center gap-1.5"><input type="checkbox" name="dismissed" value="true" defaultChecked={m.dismissed} className="size-4 accent-[#3f63de]" />{t('Set aside (no bill needed)')}</label>
                        <SubmitButton size="sm" variant="secondary">{t('Save')}</SubmitButton>
                      </ActionForm>
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {extra.length > 0 && (
        <Card>
          <Eyebrow>{t('In your bills but not on this statement')}</Eyebrow>
          <ul className="mt-2 flex flex-col divide-y divide-line text-[15px]">
            {extra.slice(0, 50).map((b) => <li key={b.id} className="flex justify-between gap-2 py-1.5"><Link href={`/app/bills/${b.id}`} className="text-accent-strong">#{b.bill_number} · {fmtDate(b.bill_date, dl)}</Link><span className="num">{formatMoney(Number(b.total_cents))}</span></li>)}
          </ul>
          <p className="mt-2 text-sm text-muted">{t('These may already be paid, or entered twice. Ask the vendor if unsure.')}</p>
        </Card>
      )}
      {canEdit && (
        <ActionForm action={deleteStatement}><input type="hidden" name="id" value={id} /><SubmitButton variant="ghost" size="sm">{t('Remove this statement')}</SubmitButton></ActionForm>
      )}
    </>
  );
}
