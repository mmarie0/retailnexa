'use client';
import { useMemo, useState, useTransition } from 'react';
import { Button, Field, Notice, Select, cx } from '@/components/ui';
import { formatMoney } from '@/lib/billing/plans';
import { parseCsv } from '@/lib/sales/csv';
import { SALES_FIELDS, guessMapping, rowsToSalesDays, type Mapping, type SalesDayRow, type SalesField } from '@/lib/sales/import';
import { looksLikeVelaSummary, parseVelaSummary } from '@/lib/sales/vela';
import { importSalesDays, type ImportResult } from '../actions';
import { useLocale, useT } from '@/lib/i18n/client';
import { tn } from '@/lib/i18n/config';

/** Messages this importer shows in English before t() (#221). */
export const IMPORTER_ERRORS = ['A file is larger than 2 MB. Export a shorter date range.', 'The same day appears in two files; only the first is used.', 'Choose one CSV at a time, or several Vela “Sales Summary” exports.', 'That file has no data rows. Export it as CSV with a header row.'] as const;

type Loc = { id: string; label: string };
const MAX_BYTES = 2_000_000;

export function SalesImporter({ locations, timeZone }: { locations: Loc[]; timeZone?: string }) {
  const t = useT(), lang = useLocale();
  const reg = (r: string) => (r === 'All registers' ? t(r) : r);
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  // Vela "Sales Summary" exports: one day per file, several files at once (#39).
  const [vela, setVela] = useState<{ names: string; days: SalesDayRow[]; problems: { file: string; message: string }[] } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [source, setSource] = useState<'vela' | 'csv'>('vela');
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();

  const headers = file?.rows[0] ?? [];
  const preview = useMemo(() => (file ? rowsToSalesDays(file.rows.slice(1), mapping, 2, { timeZone }) : null), [file, mapping, timeZone]);
  const missing = SALES_FIELDS.filter((f) => f.required && mapping[f.key] === undefined);
  const noTender = mapping.cash === undefined && mapping.card === undefined && mapping.credit === undefined;

  async function onFiles(list: FileList | null) {
    setResult(null); setReadError(null); setFile(null); setVela(null);
    const files = Array.from(list ?? []);
    if (!files.length) return;
    if (files.some((f) => f.size > MAX_BYTES)) return setReadError(IMPORTER_ERRORS[0]);
    const texts = await Promise.all(files.map((f) => f.text()));
    if (texts.some(looksLikeVelaSummary)) {
      const days: SalesDayRow[] = [];
      const problems: { file: string; message: string }[] = [];
      texts.forEach((text, i) => {
        const r = parseVelaSummary(text, { timeZone, line: i + 1 });
        r.errors.forEach((message) => problems.push({ file: files[i].name, message }));
        r.warnings.forEach((message) => problems.push({ file: files[i].name, message: `Note: ${message}` }));
        if (r.day) days.push(r.day);
      });
      const seen = new Set<string>();
      const unique = days.filter((d) => {
        if (seen.has(d.businessDate)) { problems.push({ file: d.businessDate, message: IMPORTER_ERRORS[1] }); return false; }
        seen.add(d.businessDate); return true;
      });
      setSource('vela');
      setVela({ names: files.map((f) => f.name).join(', ').slice(0, 200), days: unique.sort((a, b) => a.businessDate.localeCompare(b.businessDate)), problems });
      return;
    }
    if (files.length > 1) return setReadError(IMPORTER_ERRORS[2]);
    const f = files[0];
    const rows = parseCsv(texts[0]);
    if (rows.length < 2) return setReadError(IMPORTER_ERRORS[3]);
    setFile({ name: f.name, rows });
    setMapping(guessMapping(rows[0]));
  }

  function submitVela() {
    if (!vela) return;
    start(async () => {
      setResult(await importSalesDays({ locationId, source: 'vela', filename: vela.names, rows: vela.days }));
    });
  }

  function submit() {
    if (!preview || !file) return;
    start(async () => {
      setResult(await importSalesDays({ locationId, source, filename: file.name, rows: preview.days }));
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('CSV file')} htmlFor="file" hint={t('One row per register per day.')}>
          <input id="file" type="file" multiple accept=".csv,.txt,.xls,.htm,.html,text/csv" onChange={(e) => onFiles(e.target.files)}
            className="text-[15px] file:me-3 file:rounded-full file:border-0 file:bg-accent-soft file:px-3 file:py-1.5 file:font-semibold file:text-indigo" />
        </Field>
        <Field label={t('Store')} htmlFor="loc">
          <Select id="loc" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </Select>
        </Field>
        <Field label={t('Exported from')} htmlFor="src">
          <Select id="src" value={source} onChange={(e) => setSource(e.target.value as 'vela' | 'csv')}>
            <option value="vela">{t('Vela POS')}</option><option value="csv">{t('Other / spreadsheet')}</option>
          </Select>
        </Field>
      </div>
      {readError && <Notice tone="danger">{t(readError)}</Notice>}

      {vela && (
        <div className="flex flex-col gap-3">
          <p className="text-[15px]">{tn(t, lang, vela.days.length, 'Vela Sales Summary: {n} day ready, recorded as the whole store (“All registers”).', 'Vela Sales Summary: {n} days ready, recorded as the whole store (“All registers”).')}</p>
          {vela.problems.length > 0 && (
            <ul className="max-h-40 overflow-auto rounded-xl bg-soon-soft px-4 py-2 text-sm text-soon">
              {vela.problems.map((p, i) => <li key={i}><strong>{p.file}:</strong> {t(p.message)}</li>)}
            </ul>
          )}
          {vela.days.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-soft text-start text-muted"><tr>
                  <th className="px-3 py-2">{t('Date')}</th><th className="px-3 text-end">{t('Gross')}</th><th className="px-3 text-end">{t('Discounts + returns')}</th>
                  <th className="px-3 text-end">{t('Tax')}</th><th className="px-3 text-end">{t('Cash')}</th><th className="px-3 text-end">{t('Card')}</th><th className="px-3 text-end">{t('Credit')}</th><th className="px-3 text-end">{t('Txns')}</th>
                </tr></thead>
                <tbody>
                  {vela.days.map((d) => (
                    <tr key={d.businessDate} className="border-t border-line">
                      <td className="px-3 py-1.5">{d.businessDate}</td>
                      {[d.grossCents, d.discountsCents, d.taxCents, d.cashCents, d.cardCents, d.creditCents].map((c, i) => <td key={i} className="num px-3 text-end">{formatMoney(c)}</td>)}
                      <td className="num px-3 text-end">{d.transactions ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Button type="button" className="self-start" disabled={pending || !vela.days.length || !locationId} aria-busy={pending} onClick={submitVela}>
            {pending ? t('Importing…') : tn(t, lang, vela.days.length, 'Import {n} day', 'Import {n} days')}
          </Button>
        </div>
      )}

      {file && (
        <>
          <fieldset className="rounded-xl border border-line p-4">
            <legend className="px-1 text-sm font-semibold">{t('Match your columns')}</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {SALES_FIELDS.map((f) => (
                <Field key={f.key} label={f.required ? t(f.label) : t('{v0} (optional)', { v0: t(f.label) })} htmlFor={`map-${f.key}`}>
                  <Select id={`map-${f.key}`} value={mapping[f.key] ?? ''}
                    onChange={(e) => setMapping((m) => ({ ...m, [f.key as SalesField]: e.target.value === '' ? undefined : Number(e.target.value) }))}>
                    <option value="">{t('— not in file —')}</option>
                    {headers.map((h, i) => <option key={i} value={i}>{h || t('Column {v0}', { v0: i + 1 })}</option>)}
                  </Select>
                </Field>
              ))}
            </div>
          </fieldset>

          {missing.length > 0 || noTender ? (
            <Notice tone="warning">{t('Match {v0}.', { v0: [...missing.map((f) => t(f.label)), ...(noTender ? [t('at least one payment column (cash, card or store credit)')] : [])].join(t(', ')) })}</Notice>
          ) : preview && (
            <>
              <p className="text-[15px]">{tn(t, lang, preview.days.length, '{n} day ready.', '{n} days ready.')}
                {preview.errors.length > 0 && <> <strong className="text-late">{tn(t, lang, preview.errors.length, '{n} row has problems and won’t be imported.', '{n} rows have problems and won’t be imported.')}</strong></>}</p>
              {preview.errors.length > 0 && (
                <ul className="max-h-40 overflow-auto rounded-xl bg-late-soft px-4 py-2 text-sm text-late">
                  {preview.errors.slice(0, 50).map((e) => <li key={e.line}>{t('Line {v0}: {v1}', { v0: e.line, v1: t(e.message) })}</li>)}
                </ul>
              )}
              {preview.days.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-line">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead className="bg-soft text-start text-muted"><tr>
                      <th className="px-3 py-2">{t('Date')}</th><th className="px-3">{t('Register')}</th><th className="px-3 text-end">{t('Gross')}</th><th className="px-3 text-end">{t('Discounts')}</th>
                      <th className="px-3 text-end">{t('Tax')}</th><th className="px-3 text-end">{t('Cash')}</th><th className="px-3 text-end">{t('Card')}</th><th className="px-3 text-end">{t('Credit')}</th>
                    </tr></thead>
                    <tbody>
                      {preview.days.slice(0, 20).map((d) => (
                        <tr key={d.line} className="border-t border-line">
                          <td className="px-3 py-1.5">{d.businessDate}</td><td className="px-3">{reg(d.register)}</td>
                          {[d.grossCents, d.discountsCents, d.taxCents, d.cashCents, d.cardCents, d.creditCents].map((c, i) =>
                            <td key={i} className="num px-3 text-end">{formatMoney(c)}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.days.length > 20 && <p className="px-3 py-2 text-sm text-muted">{t('…and {v0} more.', { v0: preview.days.length - 20 })}</p>}
                </div>
              )}
              <Button type="button" className="self-start" disabled={pending || !preview.days.length || !locationId} aria-busy={pending} onClick={submit}>
                {pending ? t('Importing…') : tn(t, lang, preview.days.length, 'Import {n} day', 'Import {n} days')}
              </Button>
            </>
          )}
        </>
      )}

      {result && (
        <div className={cx('rounded-xl px-4 py-3 text-[15px]', result.ok && !result.failed.length ? 'bg-paid-soft text-paid' : 'bg-soon-soft text-soon')} role="status">
          <p className="font-semibold">{result.recorded > 0 || result.failed.length
            ? (result.failed.length
              ? t('{v0}; {v1} skipped.', { v0: tn(t, lang, result.recorded, 'Recorded {n} day', 'Recorded {n} days'), v1: result.failed.length })
              : tn(t, lang, result.recorded, 'Recorded {n} day and posted it to the books.', 'Recorded {n} days and posted them to the books.'))
            : t(result.message)}</p>
          {result.failed.length > 0 && <ul className="mt-1 text-sm">{result.failed.slice(0, 50).map((f) => <li key={f.line}>{t('Line {v0}: {v1}', { v0: f.line, v1: t(f.message) })}</li>)}</ul>}
        </div>
      )}
    </div>
  );
}
