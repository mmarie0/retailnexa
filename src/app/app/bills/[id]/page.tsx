import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { ActionForm } from '@/components/action-form';
import { Badge, Card, Field, Input, Notice, PageHeader, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { formatMoney } from '@/lib/billing/plans';
import { centsToInput } from '@/lib/money';
import { todayIn } from '@/lib/time';
import { approveBill, recordBillPayment, voidBill, voidBillPayment } from '../actions';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale, tn } from '@/lib/i18n/config';
import { STATUS_LABEL, STATUS_TONE, daysOverdue, fmtDate, type BillStatus } from '../format';

export const metadata: Metadata = { title: 'Bill' };

export const SOURCE_LABEL: Record<string, string> = { bank: 'Bank account', cash_on_hand: 'Cash on hand' };

export default async function BillPage({ params }: PageProps<'/app/bills/[id]'>) {
  const ctx = await getOrgContext();
  const t = await getT(), lang = await getLocale(), dl = dateLocale(lang);
  if (!can(ctx, 'bills.view')) return <Notice tone="warning">{t('You don’t have access to bills.')}</Notice>;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await getSupabase();
  const { data: bill } = await supabase.from('bills')
    .select('id, vendor_id, location_id, bill_number, bill_date, due_date, memo, status, total_cents, paid_cents, journal_entry_id, approved_at, void_reason')
    .eq('organization_id', ctx.org.id).eq('id', id).maybeSingle();
  if (!bill) notFound();
  const [{ data: vendor }, { data: lines }, { data: payments }, { data: accounts }, { data: orgRow }, { data: voids }, { data: store }] = await Promise.all([
    supabase.from('vendors').select('name').eq('id', bill.vendor_id).maybeSingle(),
    supabase.from('bill_lines').select('id, account_id, description, amount_cents').eq('bill_id', id).order('id'),
    supabase.from('bill_payments').select('id, paid_on, amount_cents, source, reference').eq('bill_id', id).order('paid_on'),
    supabase.rpc('bill_account_options', { p_org: ctx.org.id }),
    supabase.from('organizations').select('timezone').eq('id', ctx.org.id).maybeSingle(),
    supabase.from('bill_payment_voids').select('payment_id, reason').eq('organization_id', ctx.org.id),
    bill.location_id ? supabase.from('locations').select('name').eq('id', bill.location_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const voided = new Map((voids ?? []).map((v) => [v.payment_id, v.reason]));
  const acct = new Map(((accounts ?? []) as { id: string; code: string; name: string }[]).map((a) => [a.id, a]));
  const status = bill.status as BillStatus;
  const total = Number(bill.total_cents);
  const open = total - Number(bill.paid_cents);
  const today = todayIn(orgRow?.timezone);
  const late = status === 'approved' ? daysOverdue(bill.due_date, today) : 0;
  const writable = ctx.access.canWrite;
  const canApprove = can(ctx, 'bills.approve') && writable;
  const canPay = can(ctx, 'bills.pay') && writable;

  return (
    <>
      <PageHeader title={`${vendor?.name ?? t('Vendor')} · ${bill.bill_number}`}
        description={t('Billed {v0} · due {v1}', { v0: fmtDate(bill.bill_date, dl), v1: fmtDate(bill.due_date, dl) })}
        actions={<Link href="/app/bills/list" className="font-semibold text-accent-strong">{t('All bills')}</Link>} />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[status]}>{t(STATUS_LABEL[status])}</Badge>
        <Badge>{store?.name ?? t('Whole business')}</Badge>
        {late > 0 && <Badge tone="danger">{tn(t, lang, late, '1 day overdue', '{n} days overdue')}</Badge>}
        {bill.journal_entry_id && can(ctx, 'accounting.view') && <Link href="/app/accounting/journal" className="text-sm font-semibold text-accent-strong">{t('Posted to the journal')}</Link>}
      </div>
      {status === 'void' && bill.void_reason && <Notice tone="warning">{t('Voided: {v0}', { v0: bill.void_reason })}</Notice>}
      {bill.memo && <p className="text-muted">{bill.memo}</p>}

      <Card className="p-0">
        <table className="w-full text-[15px]">
          <thead className="text-start text-sm text-muted"><tr><th className="px-5 py-3 font-semibold">{t('Account')}</th><th className="px-3 font-semibold">{t('Description')}</th><th className="px-5 text-end font-semibold">{t('Amount')}</th></tr></thead>
          <tbody>
            {(lines ?? []).map((l) => {
              const a = acct.get(l.account_id);
              return (
                <tr key={l.id} className="border-t border-line">
                  <td className="px-5 py-2"><span className="num me-2 text-muted">{a?.code}</span>{a?.name ?? t('Account')}</td>
                  <td className="px-3 text-muted">{l.description}</td>
                  <td className="num px-5 text-end">{formatMoney(Number(l.amount_cents))}</td>
                </tr>
              );
            })}
            <tr className="border-t border-line font-bold"><td className="px-5 py-2.5" colSpan={2}>{t('Total')}</td><td className="num px-5 text-end">{formatMoney(total)}</td></tr>
            {Number(bill.paid_cents) > 0 && <tr className="border-t border-line"><td className="px-5 py-2" colSpan={2}>{t('Still owed')}</td><td className="num px-5 text-end font-semibold">{formatMoney(open)}</td></tr>}
          </tbody>
        </table>
      </Card>

      {(payments ?? []).length > 0 && (
        <Card>
          <h2 className="mb-3 text-lg font-bold">{t('Payments')}</h2>
          <ul className="divide-y divide-line">
            {(payments ?? []).map((p) => (
              <li key={p.id} className="py-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className={voided.has(p.id) ? 'text-muted line-through' : ''}>{fmtDate(p.paid_on, dl)} · {t(SOURCE_LABEL[p.source] ?? p.source)}{p.reference ? ` · ${p.reference}` : ''}</span>
                  <span className="flex items-center gap-2">{voided.has(p.id) && <Badge tone="warning">{t('Voided')}</Badge>}<span className="num font-semibold">{formatMoney(Number(p.amount_cents))}</span></span>
                </div>
                {voided.has(p.id) && <p className="text-sm text-muted">{t('Voided: {v0}', { v0: voided.get(p.id) ?? '' })}</p>}
                {!voided.has(p.id) && canPay && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-sm font-semibold text-late">{t('Void this payment')}</summary>
                    <ActionForm action={voidBillPayment} className="mt-2 flex flex-wrap items-end gap-2">
                      <input type="hidden" name="payment" value={p.id} /><input type="hidden" name="bill" value={bill.id} />
                      <Field label={t('Reason')} htmlFor={`vp-${p.id}`}><Input id={`vp-${p.id}`} name="reason" required minLength={3} maxLength={500} className="w-72" /></Field>
                      <SubmitButton size="sm" variant="danger" pendingText={t('Voiding…')}>{t('Void payment')}</SubmitButton>
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {status === 'draft' && canApprove && (
        <Card>
          <h2 className="text-lg font-bold">{t('Approve')}</h2>
          <p className="mt-1 text-muted">{t('Posts {v0} to the books (expenses or inventory up, accounts payable up), dated {v1}.', { v0: formatMoney(total), v1: fmtDate(bill.bill_date, dl) })}</p>
          <ActionForm action={approveBill} className="mt-3 flex flex-col gap-3">
            <input type="hidden" name="id" value={bill.id} />
            <SubmitButton className="self-start" pendingText={t('Approving…')}>{t('Approve bill')}</SubmitButton>
          </ActionForm>
        </Card>
      )}
      {status === 'draft' && !canApprove && <Notice tone="info">{t('Waiting for an owner, admin or accountant to approve.')}</Notice>}

      {status === 'approved' && canPay && (
        <Card>
          <h2 className="mb-3 text-lg font-bold">{t('Record a payment')}</h2>
          {/* Remount after each payment so the next one gets a fresh one-time key (#46). */}
          <ActionForm key={`pay-${bill.paid_cents}`} action={recordBillPayment} className="flex flex-col gap-3">
            <input type="hidden" name="id" value={bill.id} />
            <input type="hidden" name="idempotency_key" value={randomUUID()} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('Amount')} htmlFor="amount"><Input id="amount" name="amount" inputMode="decimal" defaultValue={centsToInput(open)} className="num w-full" required /></Field>
              <Field label={t('Payment date')} htmlFor="paid_on"><Input id="paid_on" name="paid_on" type="date" defaultValue={today} min={bill.bill_date} required /></Field>
              <Field label={t('Paid from')} htmlFor="source">
                <Select id="source" name="source" defaultValue="bank">{Object.entries(SOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</Select>
              </Field>
              <Field label={t('Reference')} htmlFor="reference" hint={t('Check number or transfer ID (optional).')}><Input id="reference" name="reference" maxLength={100} /></Field>
            </div>
            <SubmitButton className="self-start" pendingText={t('Recording…')}>{t('Record payment')}</SubmitButton>
          </ActionForm>
        </Card>
      )}

      {(status === 'draft' || (status === 'approved' && Number(bill.paid_cents) === 0)) && canApprove && (
        <Card>
          <details>
            <summary className="cursor-pointer font-semibold text-late">{t('Void this bill')}</summary>
            <p className="mt-2 text-muted">{status === 'approved' ? t('A reversing entry will be posted so the books net to zero.') : t('The draft is kept for the record but marked void.')}</p>
            <ActionForm action={voidBill} className="mt-3 flex flex-col gap-3">
              <input type="hidden" name="id" value={bill.id} />
              <Field label={t('Reason')} htmlFor="reason"><Input id="reason" name="reason" required minLength={3} maxLength={500} /></Field>
              <SubmitButton className="self-start" variant="danger" pendingText={t('Voiding…')}>{t('Void bill')}</SubmitButton>
            </ActionForm>
          </details>
        </Card>
      )}
    </>
  );
}
