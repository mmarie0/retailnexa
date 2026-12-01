import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { makeT } from './config';
import { plainT } from './testing';
import { DESC } from '@/app/app/bills/more/page';
import { visibleMore } from '@/app/app/nav';
import { FREQS } from '@/app/app/bills/reps/page';
import { FREQ } from '@/app/app/bills/recurring/page';
import { QUICK_FIXED } from '@/lib/bills/due';
import { PAY_METHODS, SORTS } from '@/app/app/vendors/page';
import { UPLOAD_ERRORS } from '@/app/app/bills/invoices/uploader';
import { LABEL as AGING_LABEL } from '@/app/app/bills/aging/page';
import { STATUS as BALANCE_STATUS } from '@/app/app/bills/balances/page';
import { DIRECTION_LABEL, METHODS } from '@/lib/bills/balances';
import { STATUS as BANK_STATUS } from '@/app/app/bank/page';
import { TABS as BANK_TABS } from '@/app/app/bank/tabs';
import { ROW_ERRORS, rowError } from '@/app/app/bank/statement-importer';
import { BANK_FIELDS } from '@/lib/bank/import';
import { ltr, tn } from './config';
import { parseLines as parseLinesAr } from '@/lib/bills/balances';
import { FILTERS as LIST_FILTERS } from '@/app/app/bills/list/page';
import { STATUS_LABEL as BILL_STATUS } from '@/app/app/bills/format';
import { SOURCE_LABEL as BILL_SOURCE } from '@/app/app/bills/[id]/page';
import { STATUS as STMT_STATUS } from '@/app/app/bills/statements/[id]/page';
import { HELP as MOVE_HELP, KIND_LABEL as MOVE_KIND } from '@/app/app/deposits/movement-form';

// #221 batch 2: Bills text chosen in code (t(a ? 'x' : 'y'), lookup tables) is out of reach of the t('…') scan.
const BUILT_IN_CODE = [
  'Paid {v0}', 'Late {v0}', 'Due {v0}', 'Orders · vendor invoices', 'Bills · rent, utilities, services',
  'No orders this month.', 'No orders paid.', 'No orders unpaid.', 'No bills this month.', 'No bills paid.', 'No bills unpaid.',
  'Total spent', 'Left to pay', 'Vendor orders and invoices only', 'Rent, utilities, insurance and other bills only',
  'Edit budget', 'Set budget', 'Orders this month', 'Bills this month', 'Due this month', 'Nothing paid this month.', 'Nothing unpaid this month.',
  'Bills due vs. budget', 'Bills due', 'Paid {v0}, unpaid {v1}, budget {v2}', 'Paid {v0}, unpaid {v1}', '{v0} due, budget {v1}', '{v0} due',
  'All', 'Orders', 'Bills', 'Unpaid', 'Paid', 'order', 'bill', '1 day with sales',
  '1 item due', '1 order due', '1 bill due', '1 item', '1 order', '1 bill',
];

describe('Bills in Arabic (#221 batch 2)', () => {
  it('text built in code has Arabic', () => {
    expect(BUILT_IN_CODE.filter((k) => !(k in AR))).toEqual([]);
  });
  it('every Bills → More name and description has Arabic', () => {
    const keys = [...visibleMore(() => true).map((p) => p.label), ...Object.values(DESC)];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('every rep visit frequency has Arabic (batch 3)', () => {
    expect(FREQS.filter((k) => !(k in AR))).toEqual([]);
    expect('1 line' in AR).toBe(true);
  });
  it('recurring bills: frequencies, quick fixed costs and labels chosen in code have Arabic (batch 4)', () => {
    const keys = [...Object.values(FREQ), ...QUICK_FIXED, 'Next bill date', 'First bill date', 'Add another fixed cost', 'Add the bills that never change', '1 recurring bill is due.'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('invoices: text chosen in code has Arabic (batch 4)', () => {
    expect(['Review', 'Edit details', 'Upload photos or PDFs of your vendor invoices above.', 'Someone with upload rights can add invoices.', '1 invoice'].filter((k) => !(k in AR))).toEqual([]);
  });
  it('vendors: payment methods, sort labels and text chosen in code have Arabic (batch 5)', () => {
    const keys = [...Object.values(PAY_METHODS), ...SORTS.map(([, l]) => l), 'Add your first supplier below.', 'An owner or admin can add vendors.', 'Payment method not set', 'No contact details on file.', 'Rep schedule: which days each vendor comes', '1 vendor'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('invoice uploader: its own errors and the upload action’s messages have Arabic (batch 5)', () => {
    const fromAction = [...fs.readFileSync('src/app/app/bills/invoices/actions.ts', 'utf8').matchAll(/message: '([^']+)'/g)].map((m) => m[1]);
    expect(fromAction.length).toBeGreaterThanOrEqual(2);
    const keys = [...UPLOAD_ERRORS, ...fromAction, 'Uploaded', 'Uploading…', 'Waiting', 'Upload invoices', 'Your account is read-only right now, so changes can’t be saved. Check the billing page.'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('aging buckets and location balances: labels from lookup tables and text chosen in code have Arabic (batch 6)', () => {
    const keys = [...Object.values(AGING_LABEL), ...Object.values(BALANCE_STATUS).map(([, l]) => l), ...Object.values(DIRECTION_LABEL), ...Object.values(METHODS),
      'owed to you, net', 'you owe, net', '(even)', 'Nothing matches', 'No location balances yet', 'Mark collected', 'Record a payment', 'Vendor'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('deposits: kinds, help text, labels chosen in code and the action’s messages have Arabic (batch 7)', () => {
    const src = fs.readFileSync('src/app/app/deposits/actions.ts', 'utf8');
    const fromAction = [...src.matchAll(/fail\('([^']+)'/g), ...src.matchAll(/: '([A-Z][^']+)' \}/g), ...src.matchAll(/regex\([^,]+, '([^']+)'\)/g)].map((m) => m[1]);
    expect(fromAction.length).toBeGreaterThanOrEqual(6);
    const keys = [...Object.values(MOVE_KIND), ...Object.values(MOVE_HELP), ...fromAction, 'Card sales settled', 'Amount', 'Taken from', 'Put into'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('location balances: every action message, field error and line-parse error has Arabic (audit Low 7291459540)', () => {
    const src = fs.readFileSync('src/app/app/bills/balances/actions.ts', 'utf8');
    const fromAction = [...[...src.matchAll(/(?:fail|ok|min\(1,)\s*\(?'([^']+)'/g), ...src.matchAll(/: '([A-Z][^']+)' \}/g)].map((m) => m[1]),
      ...[...src.matchAll(/\? '([A-Z][^']+)' : '([A-Z][^']+)'/g)].flatMap((m) => [m[1], m[2]])];
    expect(fromAction).toEqual(expect.arrayContaining(['Balance added.', 'Payment recorded.', 'Must add up to the amount', 'After the date', 'Who is it with?']));
    expect(fromAction.filter((k) => !(k in AR))).toEqual([]);
    const t = plainT(makeT(AR));
    expect(parseLinesAr('just words', (x) => Number(x) || null, t).error).toBe('السطر 1: اكتب الوصف ثم المبلغ (مثل «باروكات 120.00»).');
    expect(parseLinesAr(Array(51).fill('Wigs 1').join('\n'), (x) => Number(x) || null, t).error).toBe(AR['Up to 50 lines.']);
  });
  it('location balances: "Mark collected" and the Open filter don’t reuse words with another meaning', () => {
    expect(AR['Mark collected']).not.toMatch(/تعليم/);
    expect(fs.readFileSync('src/app/app/bills/balances/page.tsx', 'utf8')).toContain(`<option value="open">{t('Not settled')}</option>`);
  });
  it('bank: tabs, statuses, import columns, row errors and action messages have Arabic (batch 7)', () => {
    const src = fs.readFileSync('src/app/app/bank/actions.ts', 'utf8');
    const fromAction = [...src.matchAll(/(?:fail|done|min\(1,|max\(2000,)\s*\(?'([^']+)'/g)].map((m) => m[1]);
    expect(fromAction.length).toBeGreaterThanOrEqual(8);
    const keys = [...BANK_TABS.map((x) => x.label), ...Object.values(BANK_STATUS).map((x) => x.label), ...BANK_FIELDS.map((f) => f.label), ...ROW_ERRORS, ...fromAction,
      'That file is larger than 3 MB. Export a shorter date range.', 'That file has no data rows.', 'No bank payments this month', 'No checks this month', 'Outstanding 1 day', 'No fee yet', 'All accounted for', 'Imported 1 line', 'Import 1 line', '1 day apart', 'Money in from…', 'Money out for…'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('bank: a row error with a value keeps the value and translates the words', () => {
    const t = plainT(makeT(AR));
    expect(rowError(t, '“13/45/2026” is not a date')).toBe('«13/45/2026» ليس تاريخًا');
    expect(rowError(t, 'amount is zero')).toBe(AR['amount is zero']);
  });
  it('invoices: review/discard messages have Arabic, and the file link says "Open file", not the status word "Open" (audit on #229)', () => {
    const src = fs.readFileSync('src/app/app/bills/invoices/actions.ts', 'utf8');
    const msgs = [...src.matchAll(/(?:ok|fail)\('([^']+)'/g), ...src.matchAll(/\? '([^']+)' : '([^']+)'/g)].flatMap((m) => m.slice(1));
    expect(msgs.length).toBeGreaterThanOrEqual(5);
    expect(msgs.filter((k) => !(k in AR))).toEqual([]);
    const page = fs.readFileSync('src/app/app/bills/invoices/page.tsx', 'utf8');
    expect(page).toContain("t('Open file')");
    expect(page).not.toContain("t('Open')");
  });
  it('Due dates and month names follow the language, not a fixed en-US', () => {
    for (const f of ['src/app/app/bills/due-view.tsx', 'src/app/app/bills/due-client.tsx', 'src/app/app/bills/reps/page.tsx', 'src/app/app/bills/statements/page.tsx', 'src/app/app/bills/recurring/page.tsx', 'src/app/app/bills/invoices/page.tsx', 'src/app/app/vendors/page.tsx', 'src/app/app/bills/balances/page.tsx', 'src/app/app/deposits/page.tsx', 'src/app/app/bank/page.tsx', 'src/app/app/bank/checks/page.tsx', 'src/app/app/bank/card-deposits/page.tsx'])
      expect(fs.readFileSync(f, 'utf8').match(/toLocaleDateString\('en-US'/g), f).toBeNull();
  });
  it('Due bars place budget markers from the inline start, so they mirror in Arabic (audit on #227)', () => {
    const src = fs.readFileSync('src/app/app/bills/due-view.tsx', 'utf8');
    expect(src).not.toMatch(/style=\{\{\s*(left|right):/);
    expect(src.match(/insetInlineStart:/g)?.length).toBe(2);
  });
  it('the "Recurring" fallback for a recurring bill with no vendor is translated', () => {
    const src = fs.readFileSync('src/app/app/bills/due-view.tsx', 'utf8');
    expect(src).toContain("t('Recurring')");
    // The fallback is chosen by the noVendor flag, never by matching the display text (audit on #228).
    expect(src).toContain('i.noVendor');
    expect(src).not.toMatch(/detail === 'Recurring'/);
    expect('Recurring' in AR).toBe(true);
  });
  it('“Bill” reads as plain فاتورة', () => {
    expect(AR['Bill']).toBe('فاتورة');
  });
  it('vendor messages and payment terms are Arabic (#232 audit Lows)', () => {
    const t = plainT(makeT(AR)), net = (n: number) => tn(t, 'ar', n, 'Net {n}', 'Net {n}');
    expect([net(0), net(1), net(7), net(30)]).toEqual(['الدفع خلال 0 يوم', 'الدفع خلال يوم واحد', 'الدفع خلال 7 أيام', 'الدفع خلال 30 يومًا']);
    expect(tn(makeT(null), 'en', 30, 'Net {n}', 'Net {n}')).toBe('Net 30');
    expect('You already have a vendor with that name.' in AR && 'Added {v0}.' in AR).toBe(true);
    expect(fs.readFileSync('src/app/app/bills/actions.ts', 'utf8')).not.toMatch(/ok\(`Added \$\{/);
  });
  it('Vendors calendar label keeps “(.ics)” left-to-right, and Invoices search gets its own row on phones (QA S4s)', () => {
    expect(fs.readFileSync('src/app/app/vendors/page.tsx', 'utf8')).toContain('<bdi dir="ltr">');
    expect(fs.readFileSync('src/app/app/bills/invoices/page.tsx', 'utf8')).toMatch(/id="inv-q"[^>]*basis-full sm:basis-auto/);
  });
  it('All bills, Enter a bill and bill detail: filters, payment sources, statuses and every bill action message have Arabic (batch 13)', () => {
    const src = fs.readFileSync('src/app/app/bills/actions.ts', 'utf8');
    const msgs = [...src.matchAll(/(?:fail|ok|getT\(\)\))\('([^']+)'/g)].map((m) => m[1]);
    expect(msgs.length).toBeGreaterThanOrEqual(25);
    expect(src).not.toMatch(/(?:fail|ok)\(`/);
    const keys = [...LIST_FILTERS.map((f) => f.label), ...Object.values(BILL_STATUS), ...Object.values(BILL_SOURCE), ...Object.values(STMT_STATUS).map(([, l]) => l), ...msgs];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
    expect(fs.readFileSync('src/app/app/bills/list/page.tsx', 'utf8')).not.toContain("t('Open')");
  });
  it('every Eyebrow drops letter-spacing and uppercase in RTL, since spacing breaks Arabic letter joining (audit Low on #233)', () => {
    expect(fs.readFileSync('src/components/ui.tsx', 'utf8')).toMatch(/function Eyebrow[\s\S]{0,200}rtl:normal-case rtl:tracking-normal/);
  });
  it('Bank, Profit, Accounting and Bill status tabs stay on one row and scroll at 390px instead of wrapping a label (QA Lows on #234, #236)', () => {
    const css = fs.readFileSync('src/app/globals.css', 'utf8');
    expect(css).toMatch(/\.pill-row \{[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto;/);
    expect(css).toMatch(/\.pill-row > \* \{[^}]*white-space: nowrap;/);
    for (const f of ['src/app/app/bank/tabs.tsx', 'src/app/app/profit/tabs.tsx', 'src/app/app/accounting/nav.tsx', 'src/app/app/bills/list/page.tsx']) {
      const nav = fs.readFileSync(f, 'utf8').match(/<nav [^>]*className="([^"]+)"/)![1];
      expect(nav, f).toContain('pill-row');
      expect(nav, f).not.toContain('flex-wrap');
    }
  });
  it('Profit: Calculator amounts stay in one LTR piece inside Arabic text, and the Report picker has a clear label (QA Lows on #236)', () => {
    const t = plainT(makeT(AR));
    expect(t('You’re {v0} short of what’s set aside.', { v0: ltr('$0.00') })).toContain('\u2066$0.00\u2069');
    const calc = fs.readFileSync('src/app/app/profit/calculator/page.tsx', 'utf8');
    expect(calc).toContain('v1: ltr(formatMoney(nextMonthEarlyBills))');
    expect(calc).toContain('{ v0: ltr(formatMoney(sched)), v1: ltr(formatMoney(paid.cents)) }');
    expect(fs.readFileSync('src/app/app/profit/report/page.tsx', 'utf8')).toContain("label={t('Report for')}");
    expect(AR['Report for'].length).toBeGreaterThan(4);
  });
});
