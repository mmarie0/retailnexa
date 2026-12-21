'use client';
import { useActionState, useState } from 'react';
import { Badge, Button, Card, FormMessage, LinkButton } from '@/components/ui';
import { useT } from '@/lib/i18n/client';
import { applyCatalogWorkbook, previewCatalogWorkbook, type CatalogWorkbookState } from '../../actions';

const START: CatalogWorkbookState = { ok: false, message: null };

/** Download the editable catalog workbook, preview a re-upload, then apply. */
export function CatalogForm({ seeCustomers }: { seeCustomers: boolean }) {
  const t = useT();
  const [previewState, preview, previewBusy] = useActionState(previewCatalogWorkbook, START);
  const [applyState, apply, applyBusy] = useActionState(applyCatalogWorkbook, START);
  const [file, setFile] = useState<File | null>(null);
  const [tooBig, setTooBig] = useState(false);
  const state = applyState.applied || applyState.preview ? applyState : previewState;
  const previewData = state.preview;

  const withFile = (action: (fd: FormData) => void) => (fd: FormData) => {
    if (file) fd.set('file', file);
    action(fd);
  };

  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-bold">{t('Export Excel')}</h2>
      <p className="text-sm text-muted">{seeCustomers
        ? t('Download the full catalog workbook: every product with its id, cost and price in dollars, plus customers. Edit it offline and re-upload it here.')
        : t('Download the full catalog workbook: every product with its id, cost and price in dollars. Edit it offline and re-upload it here.')}</p>
      <div className="flex flex-wrap gap-2">
        <LinkButton href="/app/wholesale/inventory/xlsx?catalog=1" prefetch={false}>{t('Export Excel')}</LinkButton>
      </div>

      <h2 className="text-lg font-bold">{t('Re-upload Excel')}</h2>
      <p className="text-sm text-muted">{t('Keep each product’s id. Blank ids are matched by SKU, or create a new product. Missing rows are not deleted. Stock on hand is not changed.')}</p>
      <form action={withFile(preview)} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-[15px] font-semibold">
          {t('File')}
          <input type="file" name="file" required accept=".xlsx,.xlsm,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setTooBig((f?.size ?? 0) > 4 * 1024 * 1024); }}
            className="text-sm font-normal" />
        </label>
        {tooBig && <p className="text-sm font-semibold text-late">{t('That file is too big. Split it into files under 4 MB (about 5,000 products each).')}</p>}
        <div><Button type="submit" disabled={previewBusy || tooBig || !file}>{previewBusy ? t('Checking…') : t('Preview changes')}</Button></div>
      </form>

      {previewData && (
        <div className="flex flex-col gap-3">
          <dl className="grid grid-cols-2 gap-2 text-center text-sm sm:grid-cols-4">
            {([
              ['Updated', previewData.items.update],
              ['New', previewData.items.create],
              ['Unchanged', previewData.items.unchanged],
              ['Left as they are', previewData.items.missing],
            ] as [string, number][]).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-soft px-2 py-2"><dt className="text-xs text-muted">{t(k)}</dt><dd className="num text-lg font-bold">{v}</dd></div>
            ))}
          </dl>
          {seeCustomers && previewData.customers.rows.length > 0 && (
            <p className="text-sm text-muted">{t('Customers: {v0} updated, {v1} new, {v2} unchanged.', { v0: previewData.customers.update, v1: previewData.customers.create, v2: previewData.customers.unchanged })}</p>
          )}
          {previewData.items.rows.some((r) => r.qtyIgnored) && (
            <p className="text-sm text-muted">{t('Some qty values differ from stock on hand. Those quantities will not be changed.')}</p>
          )}
          {!!previewData.problems.length && (
            <div>
              <h3 className="font-bold">{t('Rows to check')}</h3>
              <ul className="mt-1 flex max-h-80 flex-col gap-1 overflow-y-auto text-sm">
                {previewData.problems.map((p, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="num w-28 flex-none text-muted">{p.sheet} {t('Row {v0}', { v0: p.line })}</span>
                    <Badge tone="danger">{t('Not imported')}</Badge>
                    <span>{t(p.message, p.vars)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!applyState.applied && previewData.problems.length === 0 && (previewData.items.update + previewData.items.create + previewData.customers.update + previewData.customers.create) > 0 && (
            <form action={withFile(apply)} className="flex flex-col gap-3">
              <label className="flex items-start gap-2 text-[15px]">
                <input type="checkbox" name="confirm" value="yes" required className="mt-1 size-4 accent-[#3f63de]" />
                {t('I understand matching products will be overwritten with the values in this file.')}
              </label>
              <div><Button type="submit" disabled={applyBusy || !file}>{applyBusy ? t('Applying…') : t('Apply catalog changes')}</Button></div>
            </form>
          )}
        </div>
      )}
      <FormMessage state={state} />
    </Card>
  );
}
