'use client';
import { useActionState, useMemo, useState } from 'react';
import { initialActionState } from '@/lib/actions';
import { Button, Field, FormMessage, Input, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { formatMoney } from '@/lib/billing/plans';
import { parseDollarsToCents } from '@/lib/money';
import { useT } from '@/lib/i18n/client';
import { createBill } from '../actions';

type Option = { id: string; label: string };
type Vendor = Option & { terms: number };
type Line = { key: number; account: string; amount: string; description: string };

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function BillForm({ vendors, accounts, locations, today, initialDue }: { vendors: Vendor[]; accounts: Option[]; locations: Option[]; today: string; initialDue?: string }) {
  const t = useT();
  const [state, action] = useActionState(createBill, initialActionState);
  const [vendorId, setVendorId] = useState('');
  const [billDate, setBillDate] = useState(initialDue && initialDue < today ? initialDue : today);
  const [due, setDue] = useState(initialDue ?? '');
  const [lines, setLines] = useState<Line[]>([{ key: 0, account: '', amount: '', description: '' }]);
  const vendor = vendors.find((v) => v.id === vendorId);
  const suggestedDue = vendor && billDate ? addDays(billDate, vendor.terms) : '';
  const total = useMemo(() => lines.reduce((a, l) => a + (parseDollarsToCents(l.amount) ?? 0), 0), [lines]);
  const err = state.fieldErrors ?? {};
  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Vendor')} htmlFor="vendor_id" error={err.vendor_id}>
          <Select id="vendor_id" name="vendor_id" value={vendorId} onChange={(e) => setVendorId(e.target.value)} required>
            <option value="">{t('Choose…')}</option>
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </Select>
        </Field>
        <Field label={t('Vendor invoice number')} htmlFor="bill_number" error={err.bill_number}>
          <Input id="bill_number" name="bill_number" required maxLength={60} />
        </Field>
        <Field label={t('Bill date')} htmlFor="bill_date" error={err.bill_date}>
          <Input id="bill_date" name="bill_date" type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} required />
        </Field>
        <Field label={t('Due date')} htmlFor="due_date" error={err.due_date} hint={suggestedDue && !due ? t('Net {v0}: leave blank for {v1}.', { v0: vendor?.terms ?? 0, v1: suggestedDue }) : undefined}>
          <Input id="due_date" name="due_date" type="date" value={due} min={billDate} onChange={(e) => setDue(e.target.value)} />
        </Field>
        {locations.length > 1 && (
          <Field label={t('Location')} htmlFor="location_id">
            <Select id="location_id" name="location_id" defaultValue=""><option value="">{t('Whole business')}</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</Select>
          </Field>
        )}
        <Field label={t('Memo')} htmlFor="memo"><Input id="memo" name="memo" maxLength={500} /></Field>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">{t('Lines')}</legend>
        {lines.map((l, i) => (
          <div key={l.key} className="grid gap-2 sm:grid-cols-[1.2fr_1.5fr_8rem_auto]">
            <Select name="line_account" aria-label={t('Line {v0} account', { v0: i + 1 })} value={l.account} onChange={(e) => update(l.key, { account: e.target.value })}>
              <option value="">{t('Account…')}</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </Select>
            <Input name="line_description" aria-label={t('Line {v0} description', { v0: i + 1 })} placeholder={t('Description')} maxLength={300}
              value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} />
            <Input name="line_amount" aria-label={t('Line {v0} amount', { v0: i + 1 })} inputMode="decimal" placeholder="0.00" className="num w-full text-end"
              value={l.amount} onChange={(e) => update(l.key, { amount: e.target.value })} />
            <Button type="button" variant="ghost" size="sm" disabled={lines.length === 1} aria-label={t('Remove line {v0}', { v0: i + 1 })}
              onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>{t('Remove')}</Button>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3">
          <Button type="button" variant="secondary" size="sm" disabled={lines.length >= 100}
            onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((x) => x.key)) + 1, account: '', amount: '', description: '' }])}>{t('Add line')}</Button>
          <p className="font-semibold">{t('Total')} <span className="num ms-2">{formatMoney(total)}</span></p>
        </div>
      </fieldset>

      <FormMessage state={state} />
      <SubmitButton className="self-start" pendingText={t('Saving…')}>{t('Save as draft')}</SubmitButton>
    </form>
  );
}
