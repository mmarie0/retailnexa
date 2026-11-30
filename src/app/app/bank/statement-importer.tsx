'use client';
import { useMemo, useState, useTransition } from 'react';
import { Button, Field, FormMessage, Notice, Select } from '@/components/ui';
import { formatMoney } from '@/lib/billing/plans';
import { parseCsv } from '@/lib/sales/csv';
import { BANK_FIELDS, guessBankMapping, rowsToBankLines, type BankField, type BankMapping } from '@/lib/bank/import';
import { importBankStatement } from './actions';
import { useLocale, useT } from '@/lib/i18n/client';
import { tn, type T } from '@/lib/i18n/config';

/** Row errors from rowsToBankLines() arrive in English (#221). */
export function rowError(t: T, m: string): string {
  const notDate = /^“(.*)” is not a date$/.exec(m);
  return notDate ? t('“{v0}” is not a date', { v0: notDate[1] }) : t(m);
}
export const ROW_ERRORS = ['no description', 'amount is not a number', 'amount is zero', '“{v0}” is not a date'] as const;

export function StatementImporter() {
  const t = useT(), lang = useLocale();
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<BankMapping>({});
  const [flip, setFlip] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; message: string | null }>({ ok: false, message: null });
  const [pending, start] = useTransition();
  const preview = useMemo(() => (file ? rowsToBankLines(file.rows.slice(1), mapping, { flipSign: flip }) : null), [file, mapping, flip]);
  const ready = mapping.date !== undefined && mapping.description !== undefined && (mapping.amount !== undefined || mapping.moneyIn !== undefined || mapping.moneyOut !== undefined);
  const totals = preview ? preview.lines.reduce((a, l) => (l.amountCents > 0 ? { ...a, in: a.in + l.amountCents } : { ...a, out: a.out - l.amountCents }), { in: 0, out: 0 }) : null;

  async function onFile(f?: File) {
    setMsg({ ok: false, message: null }); setFile(null);
    if (!f) return;
    if (f.size > 3_000_000) return setMsg({ ok: false, message: 'That file is larger than 3 MB. Export a shorter date range.' }); // translated by FormMessage
    const rows = parseCsv(await f.text());
    if (rows.length < 2) return setMsg({ ok: false, message: 'That file has no data rows.' });
    setFile({ name: f.name, rows }); setMapping(guessBankMapping(rows[0]));
  }

  return (
    <div className="flex flex-col gap-4">
      <Field label={t('Bank statement (CSV)')} htmlFor="bank-file" hint={t('From your bank’s website: download transactions as CSV.')}>
        <input id="bank-file" type="file" accept=".csv,.txt,text/csv" onChange={(e) => onFile(e.target.files?.[0])}
          className="text-[15px] file:me-3 file:rounded-full file:border-0 file:bg-accent-soft file:px-3 file:py-1.5 file:font-semibold file:text-indigo" />
      </Field>
      {file && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {BANK_FIELDS.map((f) => (
              <Field key={f.key} label={f.required ? t(f.label) : t('{v0} (optional)', { v0: t(f.label) })} htmlFor={`bm-${f.key}`}>
                <Select id={`bm-${f.key}`} value={mapping[f.key] ?? ''} onChange={(e) => setMapping((m) => ({ ...m, [f.key as BankField]: e.target.value === '' ? undefined : Number(e.target.value) }))}>
                  <option value="">{t('— not in file —')}</option>
                  {file.rows[0].map((h, i) => <option key={i} value={i}>{h || t('Column {v0}', { v0: i + 1 })}</option>)}
                </Select>
              </Field>
            ))}
          </div>
          <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" checked={flip} onChange={(e) => setFlip(e.target.checked)} className="size-4 accent-[#3f63de]" />
            {t('My bank shows money out as positive numbers (flip signs)')}</label>
          {!ready ? <Notice tone="warning">{t('Match the date, description and an amount column.')}</Notice> : preview && totals && (
            <>
              <p className="text-[15px]">{tn(t, lang, preview.lines.length, '1 line', '{n} lines')} · {t('money in')} <strong className="num">{formatMoney(totals.in)}</strong> · {t('money out')} <strong className="num">{formatMoney(totals.out)}</strong>
                {preview.errors.length > 0 && <> · <strong className="text-late">{t('{v0} skipped', { v0: preview.errors.length })}</strong></>}</p>
              {preview.errors.length > 0 && <ul className="max-h-32 overflow-auto rounded-xl bg-late-soft px-4 py-2 text-sm text-late">{preview.errors.slice(0, 30).map((e) => <li key={e.line}>{t('Line {v0}: {v1}', { v0: e.line, v1: rowError(t, e.message) })}</li>)}</ul>}
              <p className="text-sm text-muted">{t('Check a deposit shows as money in. If not, tick “flip signs”.')}</p>
              <Button type="button" className="self-start" disabled={pending || !preview.lines.length} aria-busy={pending}
                onClick={() => start(async () => {
                  const r = await importBankStatement({ filename: file.name, lines: preview.lines });
                  // The success text is built here from the counts so it can be translated (#221).
                  const message = r.ok && r.inserted !== undefined
                    ? `${tn(t, lang, r.inserted, 'Imported 1 line', 'Imported {n} lines')}${r.duplicates ? t('; skipped {v0} already imported', { v0: r.duplicates }) : ''}.`
                    : r.message;
                  setMsg({ ok: r.ok, message }); if (r.ok) setFile(null);
                })}>{pending ? t('Importing…') : tn(t, lang, preview.lines.length, 'Import 1 line', 'Import {n} lines')}</Button>
            </>
          )}
        </>
      )}
      <FormMessage state={msg} />
    </div>
  );
}
