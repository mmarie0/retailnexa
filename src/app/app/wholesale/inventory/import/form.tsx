'use client';
import { useActionState, useState } from 'react';
import { Badge, Button, Card, FormMessage, LinkButton } from '@/components/ui';
import { useT } from '@/lib/i18n/client';
import { importItems, type ImportResult } from '../../actions';

const START: ImportResult = { ok: false, message: null };

/** Upload form: file, what to do with it, confirmation when existing products change, then the results. */
export function ImportForm() {
  const t = useT();
  const [state, run, busy] = useActionState(importItems, START);
  const [mode, setMode] = useState<'both' | 'add' | 'update'>('both');
  const [tooBig, setTooBig] = useState(false);
  const modes: [typeof mode, string, string][] = [
    ['both', 'Add new and update existing', 'New UPCs or item numbers become new products; ones you already have are updated.'],
    ['add', 'Add new only', 'Products you already have are left alone.'],
    ['update', 'Update existing only', 'Changes prices and details of products you have; nothing new is added.'],
  ];
  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-bold">{t('Import from Excel')}</h2>
      <div className="text-sm text-muted">
        <p>{t('Use an .xlsx or .csv file with a heading row. Columns it reads:')} <strong className="text-ink">{t('UPC, Name, Cost, Price, Item number, Vendor, Brand')}</strong>{t(' (also Category and Subcategory).')}</p>
        <p className="mt-1">{t('Products are matched by UPC first, then item number. Blank cells keep what’s already saved. Stock on hand isn’t changed.')}</p>
      </div>
      <form action={run} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-[15px] font-semibold">
          {t('File')}
          <input type="file" name="file" required accept=".xlsx,.xlsm,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={(e) => setTooBig((e.target.files?.[0]?.size ?? 0) > 900 * 1024)} className="text-sm font-normal" />
        </label>
        {tooBig && <p className="text-sm font-semibold text-late">{t('That file is too big. Split it into files under 900 KB (about 5,000 products each).')}</p>}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[15px] font-semibold">{t('What should the import do?')}</legend>
          {modes.map(([k, label, hint]) => (
            <label key={k} className="flex items-start gap-2 rounded-xl bg-soft px-3 py-2">
              <input type="radio" name="mode" value={k} checked={mode === k} onChange={() => setMode(k)} className="mt-1 size-4 accent-[#3f63de]" />
              <span><span className="font-semibold">{t(label)}</span><span className="block text-sm text-muted">{t(hint)}</span></span>
            </label>
          ))}
        </fieldset>
        {mode !== 'add' && (
          <label className="flex items-start gap-2 text-[15px]">
            <input type="checkbox" name="confirm" value="yes" required className="mt-1 size-4 accent-[#3f63de]" />
            {t('I understand matching products will be overwritten with the values in this file.')}
          </label>
        )}
        <div><Button type="submit" disabled={busy || tooBig}>{busy ? t('Importing…') : t('Import products')}</Button></div>
        <FormMessage state={state} />
      </form>
      {state.ok && (
        <div className="flex flex-col gap-2">
          <dl className="grid grid-cols-3 gap-2 text-center text-sm">
            {([['Added', state.added], ['Updated', state.updated], ['Skipped', state.skipped]] as [string, number | undefined][]).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-soft px-2 py-2"><dt className="text-xs text-muted">{t(k)}</dt><dd className="num text-lg font-bold">{v ?? 0}</dd></div>
            ))}
          </dl>
          {(state.added ?? 0) + (state.updated ?? 0) > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <LinkButton href="/app/wholesale/inventory/photos" variant="secondary" size="sm">{t('Find product photos by UPC')}</LinkButton>
              <LinkButton href="/app/wholesale/inventory" variant="secondary" size="sm">{t('See products')}</LinkButton>
            </div>
          )}
        </div>
      )}
      {!!state.ignored?.length && <p className="text-sm text-muted">{t('Columns not imported: {v0}', { v0: state.ignored.join(', ') })}</p>}
      {!!state.problems?.length && (
        <div>
          <h3 className="font-bold">{t('Rows to check')}</h3>
          <ul className="mt-1 flex max-h-80 flex-col gap-1 overflow-y-auto text-sm">
            {state.problems.map((p, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="num w-16 flex-none text-muted">{t('Row {v0}', { v0: p.line })}</span>
                <Badge tone={p.kind === 'error' ? 'danger' : 'neutral'}>{p.kind === 'error' ? t('Not imported') : t('Skipped')}</Badge>
                <span>{t(p.message, p.vars)}</span>
              </li>
            ))}
          </ul>
          {state.problems.length >= 200 && <p className="text-sm text-muted">{t('Showing the first 200.')}</p>}
        </div>
      )}
    </Card>
  );
}
