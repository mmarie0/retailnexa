import type { Permission } from '@/lib/auth/permissions';

/**
 * D5: every tenant table that holds the business's own records, as an export section.
 *
 * The export reads with the signed-in user's client, so RLS and column grants still decide every row and column.
 * `perms` is the permission gate (any one of them is enough) and mirrors the table's RLS select policy, so a role
 * that RLS would give nothing gets `null` ("your role can't see this") instead of an empty list.
 * `columns` lists only columns granted to `authenticated` (tests/db/export-sections.test.ts runs every section as
 * each exporting role). Cost columns that aren't granted come from item_costs() / order_costs() instead.
 *
 * Not exported on purpose: Stripe ids and checkout state (billing_accounts), invitation tokens, import keys,
 * per-user dashboard layouts and menu order, platform/admin tables and file contents (invoice files are listed with their
 * storage path; the files stay downloadable in the app).
 */
export type ExportSection = {
  /** Key in the export JSON. */
  key: string;
  table: string;
  columns: string;
  /**
   * Sort columns. Normally one unique column that is also selected (usually `id`): the section is then read with
   * keyset paging (`> last key`), so rows changing during a long export can't make it skip or repeat a row (#265).
   * The few tables without a one-column key (team links, one-row settings) are small and read by offset.
   */
  order: string[];
  perms: readonly Permission[];
};

const sec = (key: string, table: string, columns: string, order: string[], perms: readonly Permission[]): ExportSection =>
  ({ key, table, columns: columns.replace(/\s+/g, ' ').trim(), order, perms });

// Matches private.ws_cost_visible(): who may see item and order cost.
export const COST_PERMS: readonly Permission[] = ['wholesale.catalog.manage', 'inventory.manage', 'profit.view', 'wholesale.receivables.view'];
// Commission sections. RLS (private.commission_admin / private.own_rep) gives everyone's rows to commissions.manage
// (the owner, or a member the owner granted it) and only their own to a rep; admins, managers and accountants get none.
export const COMMISSION_PERMS: readonly Permission[] = ['commissions.manage', 'commissions.view'];

const BILLS: readonly Permission[] = ['bills.view'];
const SALES: readonly Permission[] = ['sales.view'];
const PAYROLL: readonly Permission[] = ['payroll.view'];
const STAFF: readonly Permission[] = ['employees.view', 'schedule.view', 'payroll.view'];
const PARTNERS: readonly Permission[] = ['profit.view'];
const RECEIVABLES: readonly Permission[] = ['wholesale.receivables.view'];
const ORDERS: readonly Permission[] = ['wholesale.orders.view'];

export const EXPORT_SECTIONS: readonly ExportSection[] = [
  // Team
  sec('member_locations', 'member_locations', 'membership_id, location_id, created_at', ['membership_id', 'location_id'], ['members.view']),
  sec('member_permission_overrides', 'member_permission_overrides', 'membership_id, permission, granted, set_by, created_at', ['membership_id', 'permission'], ['members.view']),

  // Retail sales by month and category
  sec('sales_months', 'sales_months', 'id, location_id, month, sales_cents, gross_cents, tax_cents, cash_cents, card_cents, store_card_cents, points_cents, transactions, note, source, created_at, updated_at', ['id'], SALES),
  sec('category_sales', 'category_sales', 'id, location_id, month, category, sales_cents, quantity, created_at', ['id'], SALES),

  // Bills side: budgets, location balances, vendor statements, invoice files (a list, not the files)
  sec('bill_budgets', 'bill_budgets', 'id, month, amount_cents, created_at, updated_at', ['id'], BILLS),
  sec('location_balances', 'location_balances', 'id, direction, location_id, other_party, entry_date, due_date, count_month, amount_cents, lines, reference, note, created_at, updated_at', ['id'], BILLS),
  sec('location_balance_payments', 'location_balance_payments', 'id, balance_id, paid_on, amount_cents, method, reference, created_at', ['id'], BILLS),
  sec('vendor_statements', 'vendor_statements', 'id, vendor_id, statement_date, note, created_at', ['id'], BILLS),
  sec('vendor_statement_lines', 'vendor_statement_lines', 'id, statement_id, line_date, reference, description, amount_cents, bill_id, dismissed', ['id'], BILLS),
  sec('invoice_files', 'invoice_files', 'id, location_id, vendor_id, bill_id, storage_path, file_name, mime_type, size_bytes, status, invoice_number, invoice_date, amount_cents, note, uploaded_by, reviewed_by, reviewed_at, created_at, updated_at', ['id'], ['invoices.view']),

  // Maintenance
  sec('maintenance_tasks', 'maintenance_tasks', 'id, location_id, name, area, every_n, every_unit, last_done, vendor, notes, is_active, created_at, updated_at', ['id'], ['maintenance.view', 'tasks.view']),
  sec('maintenance_log', 'maintenance_log', 'id, task_id, done_on, cost_cents, note, done_by, created_at', ['id'], ['maintenance.view', 'tasks.view']),

  // Staff and payroll
  sec('employees', 'employees', 'id, location_id, name, role_title, start_date, end_date, is_active, regular, notes, created_at, updated_at', ['id'], STAFF),
  sec('shifts', 'shifts', 'id, employee_id, work_date, off, start_time, end_time, lunch_min, actual_in, actual_out, updated_at', ['id'], ['schedule.view', 'payroll.view']),
  sec('staff_settings', 'staff_settings', 'paid_lunch, overtime, overtime_after_hours, overtime_multiplier, pay_week_start, pay_every_weeks, labor_target_pct, updated_at', ['organization_id'], STAFF),
  sec('employee_pay', 'employee_pay', 'employee_id, pay_type, rate_cents, weekly_hours, burden_pct, tax_type, pay_method, updated_at', ['employee_id'], PAYROLL),
  sec('pay_runs', 'pay_runs', 'id, pay_date, period_start, period_end, note, created_at, voided_at', ['id'], PAYROLL),
  sec('pay_run_lines', 'pay_run_lines', 'id, run_id, employee_id, pay_type, hours, overtime_hours, rate_cents, regular_cents, overtime_cents, bonus_cents, gross_cents, advance_cents, net_cents, employer_tax_cents, pay_method', ['id'], PAYROLL),
  sec('employee_advances', 'employee_advances', 'id, employee_id, advance_date, amount_cents, note, repaid_run_id, created_at', ['id'], PAYROLL),

  // Profit partners and distributions
  sec('profit_months', 'profit_months', 'id, month, profit_cents, note, created_at, updated_at', ['id'], PARTNERS),
  sec('partners', 'partners', 'id, name, pct, is_active, sort, created_at, updated_at', ['id'], PARTNERS),
  sec('distributions', 'distributions', 'id, month, dist_date, total_cents, note, created_at', ['id'], PARTNERS),
  sec('distribution_shares', 'distribution_shares', 'id, distribution_id, partner_id, pct, share_cents', ['id'], PARTNERS),
  sec('distribution_payments', 'distribution_payments', 'id, share_id, paid_on, amount_cents, method, reference, created_at', ['id'], PARTNERS),

  // Wholesale. Item and order cost are added separately (COST_PERMS); rep records come from sales_rep_details().
  sec('wholesale_settings', 'wholesale_settings', 'default_terms, tax_rate, inv_prefix, next_inv, so_prefix, next_so, markup, pay_instructions, catalog_view, grid_size, grid_images, updated_at', ['organization_id'], [...ORDERS, 'wholesale.catalog.manage', ...RECEIVABLES]),
  sec('items', 'items', 'id, name, sku, upc, brand, category, subcategory, vendor, bin, unit, price_cents, case_pack, reorder_at, reorder_qty, qty, is_active, image_path, sort_order, created_at, updated_at', ['id'], ['inventory.view', ...ORDERS, 'wholesale.catalog.manage']),
  sec('stock_moves', 'stock_moves', 'id, item_id, qty, reason, note, invoice_id, created_by, created_at', ['id'], ['inventory.view', 'inventory.manage']),
  sec('price_tiers', 'price_tiers', 'id, name, pct, sort', ['id'], [...ORDERS, 'wholesale.catalog.manage', 'wholesale.customers.manage']),
  sec('customers', 'customers', 'id, name, contact, email, phone, address, ship_address, terms, tier_id, credit_limit_cents, tax_exempt, resale_cert, cert_expiry, auto_email, on_hold, notes, is_active, rep_id, created_at, updated_at', ['id'], [...ORDERS, 'wholesale.customers.manage', ...RECEIVABLES]),
  sec('sales_orders', 'sales_orders', 'id, kind, number, customer_id, order_date, need_by, valid_until, customer_po, status, discount_cents, shipping_cents, tax_rate, subtotal_cents, tax_cents, total_cents, notes, invoice_id, rep_id, created_at, updated_at', ['id'], ORDERS),
  sec('sales_order_lines', 'sales_order_lines', 'id, order_id, line_no, item_id, sku, name, qty, price_cents, picked', ['id'], ORDERS),
  sec('customer_invoices', 'customer_invoices', 'id, number, customer_id, order_id, invoice_date, terms, due_date, customer_po, discount_cents, shipping_cents, tax_rate, subtotal_cents, cost_cents, tax_cents, total_cents, notes, voided_at, void_reason, rep_id, created_at', ['id'], RECEIVABLES),
  sec('customer_invoice_lines', 'customer_invoice_lines', 'id, invoice_id, line_no, item_id, sku, name, qty, price_cents, cost_cents', ['id'], RECEIVABLES),
  sec('customer_payments', 'customer_payments', 'id, invoice_id, paid_on, amount_cents, method, check_no, bank, deposit_date, expected_payment_id, created_at', ['id'], RECEIVABLES),
  sec('expected_payments', 'expected_payments', 'id, customer_id, due_date, amount_cents, method, check_no, bank, note, status, received_on, created_at', ['id'], RECEIVABLES),
  // Commission: the rep records themselves (with rates) come from sales_rep_details(), which has the same rule.
  sec('sales_rep_terms', 'sales_rep_terms', 'id, rep_id, effective_from, rate_pct, basis, earn_on, created_at', ['id'], COMMISSION_PERMS),
  sec('commission_payouts', 'commission_payouts', 'id, rep_id, paid_on, amount_cents, method, reference, note, voided_at, void_reason, created_at', ['id'], COMMISSION_PERMS),
];

/** True when the section can be read with keyset paging: one sort column, and it's in the selected columns. */
export const keysetColumn = (columns: string, order: readonly string[]): string | null =>
  order.length === 1 && columns.split(',').map((c) => c.trim()).includes(order[0]) ? order[0] : null;

export const allowedSection = (s: { perms: readonly Permission[] }, has: (p: Permission) => boolean) => s.perms.some(has);

type CostRow = { id: unknown; cost_cents: number | string | null };
const costMap = (costs: CostRow[] | null) => new Map((costs ?? []).map((c) => [String(c.id), c.cost_cents == null ? null : Number(c.cost_cents)]));

/** Adds cost_cents from item_costs() / order_costs() to the rows that have one; rows without a visible cost get null. */
export function withCost<T extends { id: unknown }>(rows: T[], costs: CostRow[] | null): (T & { cost_cents: number | null })[] {
  const byId = costMap(costs);
  return rows.map((r) => ({ ...r, cost_cents: byId.get(String(r.id)) ?? null }));
}

/** Pages read per section (1,000 rows each), and for the audit log. Past these the file says the section is cut off (#263). */
export const SECTION_PAGES = 200;

/** Exports one person may start in 10 minutes (#265 L3). Each one can stream for up to 5 minutes. */
export const EXPORTS_PER_USER_PER_10_MIN = 3;
export const AUDIT_PAGES = 10;

/** Reads up to `limit` cost rows with id greater than `after` (all from the start when null), in id order. */
type CostReader = (after: string | null, limit: number) => PromiseLike<{ data: unknown; error: unknown }>;

/**
 * Cost for every row: item_costs() / order_costs() return at most 1,000 rows per call like any read, so they are
 * paged by id (keyset, #265); a single call left every row past the first 1,000 with a null cost (Auditor #262).
 * For the streamed export (#264) every cost is read first and added to each row as it's written, so the rows
 * themselves are never held in memory. Costs are two small fields per row.
 */
export async function pagedCosts(read: CostReader): Promise<{ add: <T extends Record<string, unknown>>(row: T) => T & { cost_cents: number | null }; truncated: boolean }> {
  const costs: CostRow[] = [];
  let after: string | null = null;
  let truncated = false;
  for (let p = 0; ; p++) {
    if (p === SECTION_PAGES) {
      // Same cut-off rule as pageAll(): only cut off if another row exists (#263).
      const { data, error } = await read(after, 1);
      if (error) throw error;
      truncated = ((data ?? []) as CostRow[]).length > 0;
      break;
    }
    const { data, error } = await read(after, 1000);
    if (error) throw error;
    const rows = (data ?? []) as CostRow[];
    costs.push(...rows);
    if (rows.length < 1000) break;
    after = String(rows[rows.length - 1].id);
  }
  const byId = costMap(costs);
  return { add: (row) => ({ ...row, cost_cents: byId.get(String(row.id)) ?? null }), truncated };
}

const BASE_NOTE = 'Amounts are integer cents. Sections are null when your role cannot see them. Invoice files are listed with their storage path; download the files themselves in the app.';

/** The file's note; names any section that hit the row limit so a partial file never looks complete (#263). */
export function exportNote(truncated: readonly string[]): string {
  if (!truncated.length) return BASE_NOTE;
  return `${BASE_NOTE} INCOMPLETE: these sections reached the export's row limit and are cut off: ${[...truncated].sort().join(', ')}. They are also listed under "truncated".`;
}
