import { notFound } from 'next/navigation';
import { can, getOrgContext, getSupabase, type OrgContext } from '@/lib/auth/context';
import { pageAll } from '@/lib/page-all';
import { todayIn } from '@/lib/time';
import type { InvoiceRow, PaymentRow } from '@/lib/wholesale/ledger';

/** Wholesale pages are for Wholesale and Both accounts; a Retail account gets a 404. */
export async function wsContext(): Promise<OrgContext & { today: string }> {
  const ctx = await getOrgContext();
  if (ctx.org.businessType === 'retail') notFound();
  const { data } = await (await getSupabase()).from('organizations').select('timezone').eq('id', ctx.org.id).maybeSingle();
  return { ...ctx, today: todayIn(data?.timezone) };
}

/** Mirrors private.ws_cost_visible: who may see item and order cost (#182). Everyone else gets cost_cents = null. */
export function canSeeCost(ctx: OrgContext) {
  return can(ctx, 'wholesale.catalog.manage') || can(ctx, 'inventory.manage') || can(ctx, 'profit.view') || can(ctx, 'wholesale.receivables.view');
}

export interface Tier { id: string; name: string; pct: number; sort: number }
export interface Customer {
  id: string; rep_id: string | null; name: string; contact: string | null; email: string | null; phone: string | null; address: string | null; ship_address: string | null;
  terms: number; tier_id: string | null; credit_limit_cents: number | null; tax_exempt: boolean; resale_cert: string | null; cert_expiry: string | null;
  auto_email: boolean; on_hold: boolean; notes: string | null; is_active: boolean;
}
export interface Item {
  id: string; name: string; sku: string | null; upc: string | null; brand: string | null; category: string | null; subcategory: string | null; vendor: string | null; bin: string | null;
  image_path: string | null; barcode_image_path: string | null; sort_order: number;
  unit: string | null; /** null unless the caller may see cost (item_costs RPC). */ cost_cents: number | null; price_cents: number; case_pack: number | null; reorder_at: number | null; reorder_qty: number | null; qty: number; is_active: boolean;
}
export interface Settings {
  default_terms: number; tax_rate: number; inv_prefix: string; next_inv: number; so_prefix: string; next_so: number; markup: number; pay_instructions: string | null;
  catalog_view: 'list' | 'grid'; grid_size: 's' | 'm' | 'l'; grid_images: boolean;
}
export interface Order {
  id: string; rep_id: string | null; kind: 'quote' | 'order'; number: string; customer_id: string; order_date: string; need_by: string | null; valid_until: string | null; customer_po: string | null;
  status: string; discount_cents: number; shipping_cents: number; tax_rate: number; subtotal_cents: number; tax_cents: number; total_cents: number;
  notes: string | null; invoice_id: string | null;
}
export interface Invoice extends InvoiceRow { order_id: string | null; terms: number; customer_po: string | null; shipping_cents: number; tax_rate: number; tax_cents: number; notes: string | null; void_reason: string | null }
export interface ExpectedPayment { id: string; customer_id: string; due_date: string; amount_cents: number; method: string; check_no: string | null; bank: string | null; note: string | null; status: string; received_on: string | null }

export const DEFAULT_SETTINGS: Settings = { default_terms: 30, tax_rate: 0, inv_prefix: 'INV-', next_inv: 1001, so_prefix: 'SO-', next_so: 1, markup: 40, pay_instructions: null, catalog_view: 'list', grid_size: 'm', grid_images: true };

const CUSTOMER_COLS = 'id, rep_id, name, contact, email, phone, address, ship_address, terms, tier_id, credit_limit_cents, tax_exempt, resale_cert, cert_expiry, auto_email, on_hold, notes, is_active';
const ITEM_COLS = 'id, name, sku, upc, brand, category, subcategory, image_path, barcode_image_path, sort_order, vendor, bin, unit, price_cents, case_pack, reorder_at, reorder_qty, qty, is_active';
const ORDER_COLS = 'id, rep_id, kind, number, customer_id, order_date, need_by, valid_until, customer_po, status, discount_cents, shipping_cents, tax_rate, subtotal_cents, tax_cents, total_cents, notes, invoice_id';
const INVOICE_COLS = 'id, number, customer_id, order_id, invoice_date, terms, due_date, customer_po, discount_cents, shipping_cents, tax_rate, subtotal_cents, cost_cents, tax_cents, total_cents, notes, voided_at, void_reason';
const PAYMENT_COLS = 'id, invoice_id, paid_on, amount_cents, method, check_no, bank, deposit_date, expected_payment_id';

const num = <T extends object>(rows: T[], keys: (keyof T)[]) => rows.map((r) => { const o = { ...r }; for (const k of keys) if (o[k] != null) (o[k] as unknown) = Number(o[k]); return o; });

export async function loadSettings(org: string): Promise<Settings> {
  const { data } = await (await getSupabase()).from('wholesale_settings').select('default_terms, tax_rate, inv_prefix, next_inv, so_prefix, next_so, markup, pay_instructions, catalog_view, grid_size, grid_images').eq('organization_id', org).maybeSingle();
  return data ? { ...(data as Settings), tax_rate: Number(data.tax_rate), markup: Number(data.markup) } : DEFAULT_SETTINGS;
}

export async function loadTiers(org: string): Promise<Tier[]> {
  const { data, error } = await (await getSupabase()).from('price_tiers').select('id, name, pct, sort').eq('organization_id', org).order('sort');
  if (error) throw error;
  return num((data ?? []) as Tier[], ['pct']);
}

export async function loadCustomers(org: string) {
  const sb = await getSupabase();
  const rows = await pageAll<Customer>((a, b) => sb.from('customers').select(CUSTOMER_COLS).eq('organization_id', org).order('name').order('id').range(a, b));
  return Object.assign(num(rows, ['credit_limit_cents']), { truncated: rows.truncated });
}

export async function loadItems(org: string) {
  const sb = await getSupabase();
  // Cost is not readable from the table (#182); item_costs() returns rows only to people who may see cost.
  const [rows, costs] = await Promise.all([
    pageAll<Omit<Item, 'cost_cents'>>((a, b) => sb.from('items').select(ITEM_COLS).eq('organization_id', org).order('name').order('id').range(a, b)),
    pageAll<{ id: string; cost_cents: number }>((a, b) => sb.rpc('item_costs', { p_org: org }).order('id').range(a, b)),
  ]);
  const cost = new Map(costs.map((c) => [c.id, Number(c.cost_cents)]));
  const items: Item[] = rows.map((r) => ({ ...r, cost_cents: cost.get(r.id) ?? null }));
  return Object.assign(num(items, ['price_cents', 'qty', 'reorder_at', 'reorder_qty']), { truncated: rows.truncated || costs.truncated });
}

export async function loadOrders(org: string, opts: { open?: boolean } = {}) {
  const sb = await getSupabase();
  const rows = await pageAll<Order>((a, b) => {
    let q = sb.from('sales_orders').select(ORDER_COLS).eq('organization_id', org);
    if (opts.open) q = q.in('status', ['open', 'picking', 'ready']);
    return q.order('order_date', { ascending: false }).order('id').range(a, b);
  });
  return Object.assign(num(rows, ['discount_cents', 'shipping_cents', 'tax_rate', 'subtotal_cents', 'tax_cents', 'total_cents']), { truncated: rows.truncated });
}

/** Lines of open (not invoiced or cancelled) orders: the stock they hold. */
export async function loadOpenLines(org: string) {
  const sb = await getSupabase();
  const rows = await pageAll<{ item_id: string | null; qty: number; order_id: string; picked: boolean }>((a, b) =>
    sb.from('sales_order_lines').select('item_id, qty, order_id, picked, sales_orders!inner(status, kind)').eq('organization_id', org)
      .in('sales_orders.status', ['open', 'picking', 'ready']).eq('sales_orders.kind', 'order').order('id').range(a, b));
  return Object.assign(rows.map((r) => ({ item_id: r.item_id, qty: Number(r.qty), order_id: r.order_id, picked: r.picked })), { truncated: rows.truncated });
}

export async function loadReceivables(org: string) {
  const sb = await getSupabase();
  const [inv, pay] = await Promise.all([
    pageAll<Invoice>((a, b) => sb.from('customer_invoices').select(INVOICE_COLS).eq('organization_id', org).order('invoice_date', { ascending: false }).order('id').range(a, b)),
    pageAll<PaymentRow>((a, b) => sb.from('customer_payments').select(PAYMENT_COLS).eq('organization_id', org).order('paid_on', { ascending: false }).order('id').range(a, b)),
  ]);
  return {
    invoices: num(inv, ['discount_cents', 'shipping_cents', 'tax_rate', 'subtotal_cents', 'tax_cents', 'total_cents']),
    payments: num(pay, ['amount_cents']),
    truncated: inv.truncated || pay.truncated,
  };
}

export async function loadExpected(org: string) {
  const sb = await getSupabase();
  const rows = await pageAll<ExpectedPayment>((a, b) => sb.from('expected_payments').select('id, customer_id, due_date, amount_cents, method, check_no, bank, note, status, received_on').eq('organization_id', org).order('due_date').order('id').range(a, b));
  return Object.assign(num(rows, ['amount_cents']), { truncated: rows.truncated });
}

/** Quantity invoiced per item over the last 90 days ("most popular"). */
export async function loadPopularity(org: string): Promise<Map<string, number>> {
  const { data, error } = await (await getSupabase()).rpc('item_popularity', { p_org: org, p_days: 90 });
  if (error) throw error;
  return new Map(((data ?? []) as { item_id: string; qty: number }[]).map((r) => [r.item_id, Number(r.qty)]));
}

/** Short-lived links to files in the private item-images bucket (10 minutes). */
export async function signItemImagePaths(entries: { key: string; path: string }[]): Promise<Map<string, string>> {
  const list = entries.slice(0, 1000);
  if (!list.length) return new Map();
  const { data } = await (await getSupabase()).storage.from('item-images').createSignedUrls(list.map((e) => e.path), 600);
  const byPath = new Map((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl]));
  return new Map(list.flatMap((e) => (byPath.has(e.path) ? [[e.key, byPath.get(e.path)!] as [string, string]] : [])));
}

/** Short-lived links to item photos in the private bucket (10 minutes). */
export async function itemImageUrls(items: { id: string; image_path: string | null }[]): Promise<Map<string, string>> {
  return signItemImagePaths(items.filter((i) => i.image_path).map((i) => ({ key: i.id, path: i.image_path! })));
}

export interface Rep {
  id: string; name: string; email: string | null; phone: string | null; user_id: string | null; rate_pct: number; basis: 'sales' | 'profit';
  earn_on: 'invoiced' | 'paid'; monthly_target_cents: number | null; is_active: boolean; notes: string | null;
}
export interface RepSummary {
  rep_id: string; name: string; is_active: boolean; rate_pct: number; basis: string; earn_on: string; monthly_target_cents: number | null;
  invoiced_sales_cents: number; invoiced_profit_cents: number; earned_cents: number; paid_out_cents: number;
  earned_to_date_cents: number; paid_to_date_cents: number; balance_cents: number;
}

/** Reps with their commission terms: every rep for the owner, your own for a rep, none for anyone else (#192). */
export async function loadReps(org: string): Promise<Rep[]> {
  const { data, error } = await (await getSupabase()).rpc('sales_rep_details', { p_org: org });
  if (error) throw error;
  return num((data ?? []) as Rep[], ['rate_pct', 'monthly_target_cents']);
}

/** Rep names only (no rates or money), for picking a rep on a customer or order. */
export async function loadRepNames(org: string): Promise<{ id: string; name: string; is_active: boolean }[]> {
  const { data, error } = await (await getSupabase()).from('sales_reps').select('id, name, is_active').eq('organization_id', org).order('name');
  if (error) throw error;
  return data ?? [];
}

/** Commission per rep for a period, plus running balance (worked out in the database). */
export async function loadCommission(org: string, from: string, to: string): Promise<RepSummary[]> {
  const { data, error } = await (await getSupabase()).rpc('rep_commission_summary', { p_org: org, p_from: from, p_to: to });
  if (error) throw error;
  return num((data ?? []) as RepSummary[], ['rate_pct', 'monthly_target_cents', 'invoiced_sales_cents', 'invoiced_profit_cents', 'earned_cents', 'paid_out_cents', 'earned_to_date_cents', 'paid_to_date_cents', 'balance_cents']);
}
