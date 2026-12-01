import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { makeT } from './config';
import { plainT } from './testing';
import { TABS, TYPE_LABEL } from '@/app/app/accounting/nav';
import { PERIODS } from '@/lib/accounting/periods';
import { balanceSheet, incomeStatement, type LedgerRow } from '@/lib/accounting/statements';
import { cashFlow, type BalanceRow } from '@/lib/accounting/cash-flow';

const PAGES = ['page.tsx', 'nav.tsx', 'statement-ui.tsx', 'sales-tax/page.tsx', 'journal/page.tsx', 'balance-sheet/page.tsx', 'profit-loss/page.tsx', 'cash-flow/page.tsx', 'trial-balance/page.tsx'].map((f) => `src/app/app/accounting/${f}`);
// The standard chart of accounts every business starts with (supabase/migrations/20261110000100_ledger.sql).
const STANDARD = ['Cash on hand', 'Bank account', 'Card payments in transit', 'Accounts receivable', 'Inventory', 'Accounts payable', 'Sales tax payable', 'Payroll liabilities',
  'Customer credits', "Owner's equity", 'Owner draws / distributions', 'Retained earnings', 'Sales', 'Discounts and returns', 'Other income', 'Cost of goods sold',
  'Inventory shrink and adjustments', 'Payroll', 'Rent', 'Utilities', 'Card processing fees', 'Other operating expenses', 'Interest expense', 'Other expenses', 'Income taxes'];

/** #221 batch 11: Accounting. */
describe('Arabic: Accounting', () => {
  it('tabs, account types and periods chosen in code have Arabic', () => {
    const keys = [...TABS.map((t) => t.label), ...Object.values(TYPE_LABEL), ...PERIODS.map((p) => p.label)];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('every standard account name has Arabic, and the seed still uses these names', () => {
    expect(STANDARD.filter((k) => !(k in AR))).toEqual([]);
    const seed = fs.readFileSync('supabase/migrations/20261110000100_ledger.sql', 'utf8');
    // The exact seeded name, SQL-quoted and followed by its column comma, so a shorter key ("Owner") can't pass on a substring (QA on #244).
    for (const n of STANDARD) expect(seed, n).toContain(`'${n.replace(/'/g, "''")}',`);
  });
  it('statement section titles and built-in lines have Arabic', () => {
    const rows: LedgerRow[] = [
      { id: 'a', code: '1000', name: 'Cash on hand', type: 'asset', role: 'cash_on_hand', net: 500 },
      { id: 'r', code: '4000', name: 'Sales', type: 'revenue', role: null, net: -500 },
    ];
    const p = incomeStatement(rows), b = balanceSheet(rows);
    const titles = [p.revenue, p.otherIncome, p.cogs, p.operatingExpenses, p.otherExpenses, b.assets, b.liabilities, b.equity].map((s) => s.title);
    expect(titles.filter((k) => !(k in AR))).toEqual([]);
    const builtIn = b.equity.lines.filter((l) => !l.code).map((l) => l.name);
    expect(builtIn).toEqual(['Net income to date']);
    expect(builtIn.filter((k) => !(k in AR))).toEqual([]);
  });
  it('cash flow working-capital lines rebuild in Arabic; English labels are unchanged', () => {
    const start: BalanceRow[] = [{ id: 'inv', code: '1200', name: 'Inventory', type: 'asset', role: 'inventory', balance: 0 }];
    const end: BalanceRow[] = [{ id: 'inv', code: '1200', name: 'Inventory', type: 'asset', role: 'inventory', balance: 300 }];
    const l = cashFlow(start, end).operating.find((x) => x.id === 'inv')!;
    expect(l).toMatchObject({ label: 'Increase in inventory', move: 'Increase', account: 'Inventory' });
    const t = plainT(makeT(AR));
    expect(t(`${l.move} in {v0}`, { v0: t(l.account!) })).toBe('زيادة في المخزون');
    for (const k of ['Increase in {v0}', 'Decrease in {v0}', 'Owner draws', 'Owner contributions', 'Net income', 'Operating activities', 'Investing activities', 'Financing activities']) expect(k in AR, k).toBe(true);
  });
  it('Accounting pages build no English dates and no RTL-hostile uppercase on Arabic headings', () => {
    for (const f of PAGES) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/toLocaleDateString\('en-US'/);
    for (const f of ['src/app/app/accounting/statement-ui.tsx', 'src/app/app/accounting/cash-flow/page.tsx']) expect(fs.readFileSync(f, 'utf8'), f).toContain('rtl:normal-case rtl:tracking-normal');
  });
});
