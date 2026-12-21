'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { can, getOrgContext, getSupabase, type OrgContext } from '@/lib/auth/context';
import type { Permission } from '@/lib/auth/permissions';
import { fail, failFrom, ok, type ActionState } from '@/lib/actions';
import { parseDollarsToCents } from '@/lib/money';
import { ADJUST_REASONS } from '@/lib/wholesale/ledger';
import { getT } from '@/lib/i18n/server';
import { randomUUID } from 'node:crypto';
import { parseCsv } from '@/lib/sales/csv';
import { ItemXlsxTooLarge, ItemXlsxTooManyRows, readItemXlsx } from '@/lib/import/item-xlsx';
import { readCatalogXlsx } from '@/lib/import/catalog-xlsx';
import { ImportFileError, MAX_IMPORT_ROWS, parseItemSheet, toRpcRow } from '@/lib/wholesale/item-import';
import {
  CatalogFileError, MAX_CATALOG_FILE_BYTES, isCatalogWorkbook, parseCatalogWorkbook, previewCatalog,
  toCustomerRpcRow, toItemRpcRow, type CatalogPreview,
} from '@/lib/wholesale/catalog-workbook';
import { loadCustomers, loadItems, loadTiers } from './_data';
import { PhotoFetchError, fetchPhoto, lookupUpc } from '@/lib/wholesale/upc-lookup';
import { LOOKUPS_PER_BUSINESS_PER_DAY, LOOKUPS_PER_DAY, LOOKUPS_PER_MINUTE, PHOTO_FETCHES_PER_10_MIN } from '@/lib/wholesale/lookup-pace';
import { findPhotos } from '@/lib/wholesale/photo-lookup';
import { acceptedBarcode, itemPhotoPath, PHOTO_MAX_BYTES } from '@/lib/wholesale/item-photo';
import { sniffImage } from '@/lib/wholesale/upc-lookup';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit } from '@/lib/request';

const READ_ONLY = 'Your account is read-only right now, so changes can’t be saved. Check the billing page.';
const NOT_WS = 'Wholesale features are for Wholesale accounts.';
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optDate = date.or(z.literal('')).default('').transform((v) => v || null);
const uuid = z.string().uuid();
const optUuid = uuid.or(z.literal('')).default('').transform((v) => v || null);
const text = (max: number) => z.string().max(max).default('');
const done = () => { revalidatePath('/app/wholesale', 'layout'); revalidatePath('/app'); };

type Ctx = OrgContext;
async function guard(perm: Permission): Promise<Ctx | ActionState> {
  const t = await getT();
  const ctx = await getOrgContext();
  if (ctx.org.businessType === 'retail') return fail(NOT_WS);
  if (!can(ctx, perm)) return fail(t('You don’t have permission to do that.'));
  if (!ctx.access.canWrite) return fail(READ_ONLY);
  return ctx;
}
const isState = (x: Ctx | ActionState): x is ActionState => 'ok' in x;

/** Optional money field: '' → null, bad → undefined (an error). */
function money(v: FormDataEntryValue | null): number | null | undefined {
  const s = String(v ?? '').trim();
  if (!s) return null;
  return parseDollarsToCents(s) ?? undefined;
}
const fields = (form: FormData) => Object.fromEntries([...form.keys()].map((k) => [k, form.getAll(k).at(-1)]));

// ---------------------------------------------------------------- settings
export async function saveSettings(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    const f = z.object({
      default_terms: z.coerce.number().int().min(0).max(365), tax_rate: z.coerce.number().min(0).max(30), markup: z.coerce.number().min(0).max(1000),
      inv_prefix: text(10), next_inv: z.coerce.number().int().min(1).max(999999999), so_prefix: text(10), next_so: z.coerce.number().int().min(1).max(999999999),
      pay_instructions: text(500),
    }).safeParse(fields(form));
    if (!f.success) return fail(t('Check the highlighted fields.'), Object.fromEntries(f.error.issues.map((i) => [String(i.path[0]), 'Check this value'])));
    const { error } = await (await getSupabase()).rpc('save_wholesale_settings', { p_org: ctx.org.id, p: f.data });
    if (error) throw error;
    done();
    return ok(t('Saved.'));
  } catch (e) { return failFrom(e); }
}

export async function saveTiers(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    const ids = form.getAll('tier_id').map(String), names = form.getAll('tier_name').map(String), pcts = form.getAll('tier_pct').map(String);
    const tiers = names.map((n, i) => ({ id: ids[i] || null, name: n.trim(), pct: Number(pcts[i] || 0) })).filter((t) => t.name);
    if (!tiers.length) return fail(t('Keep at least one price tier.'));
    if (tiers.some((t) => !Number.isFinite(t.pct) || t.pct < 0 || t.pct > 90)) return fail(t('Each discount is 0 to 90 percent.'));
    const { error } = await (await getSupabase()).rpc('save_price_tiers', { p_org: ctx.org.id, p: tiers });
    if (error) throw error;
    done();
    return ok(t('Price tiers saved.'));
  } catch (e) { return failFrom(e); }
}

// ---------------------------------------------------------------- customers
export async function saveCustomer(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.customers.manage'); if (isState(ctx)) return ctx;
    const f = z.object({
      id: optUuid, name: z.string().trim().min(1, t('Enter the business name')).max(120), contact: text(80), email: z.string().trim().max(200).email(t('Check the email')).or(z.literal('')).default(''),
      phone: text(40), address: text(300), ship_address: text(300), terms: z.coerce.number().int().min(0).max(365), tier_id: optUuid,
      resale_cert: text(60), cert_expiry: optDate, notes: text(1000),
    }).safeParse(fields(form));
    if (!f.success) return fail(t('Check the highlighted fields.'), Object.fromEntries(f.error.issues.map((i) => [String(i.path[0]), i.message])));
    const limit = money(form.get('credit_limit'));
    if (limit === undefined) return fail(t('Credit limit looks like 5000.00.'), { credit_limit: 'Enter an amount' });
    const { id, ...v } = f.data;
    const flag = (k: string) => form.getAll(k).includes('true');
    const { data, error } = await (await getSupabase()).rpc('save_customer', {
      p_org: ctx.org.id, p_id: id,
      p: { ...v, credit_limit_cents: limit, tax_exempt: flag('tax_exempt'), auto_email: flag('auto_email'), on_hold: flag('on_hold'), active: form.get('active') === null ? true : flag('active') },
    });
    if (error) throw error;
    done();
    if (!id && form.get('then') === 'open') redirect(`/app/wholesale/customers/${data as string}`);
    return ok(id ? 'Saved.' : `Added ${v.name}.`);
  } catch (e) { return failFrom(e); }
}

export async function deleteCustomer(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.customers.manage'); if (isState(ctx)) return ctx;
    const id = uuid.safeParse(form.get('id'));
    if (!id.success) return fail(t('That customer wasn’t found.'));
    const { data, error } = await (await getSupabase()).rpc('delete_customer', { p_org: ctx.org.id, p_id: id.data });
    if (error) throw error;
    done();
    if (data === 'deleted') redirect('/app/wholesale/customers');
    return ok(t('This customer has orders or invoices, so they were made inactive instead.'));
  } catch (e) { return failFrom(e); }
}

// ---------------------------------------------------------------- items
export async function saveItem(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    const f = z.object({
      id: optUuid, name: z.string().trim().min(1, t('Enter the item name')).max(160), sku: text(60), upc: text(40), brand: text(60), category: text(60), subcategory: text(60),
      vendor: text(120), bin: text(30), unit: text(20),
      case_pack: z.coerce.number().int().min(1).max(100000).or(z.literal('')).default(''),
      reorder_at: z.coerce.number().min(0).max(100000000).or(z.literal('')).default(''),
      reorder_qty: z.coerce.number().min(0).max(100000000).or(z.literal('')).default(''),
      qty: z.coerce.number().min(0).max(100000000).or(z.literal('')).default(''),
    }).safeParse(fields(form));
    if (!f.success) return fail(t('Check the highlighted fields.'), Object.fromEntries(f.error.issues.map((i) => [String(i.path[0]), i.message])));
    const cost = money(form.get('cost')), price = money(form.get('price'));
    if (cost === undefined) return fail(t('Cost looks like 2.50.'), { cost: 'Enter an amount' });
    if (price === undefined) return fail(t('Price looks like 4.50.'), { price: 'Enter an amount' });
    const { id, ...v } = f.data;
    const blank = (x: number | '') => (x === '' ? null : x);
    const { data, error } = await (await getSupabase()).rpc('save_item', {
      p_org: ctx.org.id, p_id: id,
      p: { ...v, case_pack: blank(v.case_pack), reorder_at: blank(v.reorder_at), reorder_qty: blank(v.reorder_qty), qty: blank(v.qty), cost_cents: cost ?? 0, price_cents: price ?? 0,
           active: form.get('active') === null ? true : form.getAll('active').includes('true') },
    });
    if (error) throw error;
    done();
    return { ...ok(id ? 'Saved.' : `Added ${v.name}.`), data: { id: String(data), token: randomUUID() } };
  } catch (e) { return failFrom(e); }
}

export async function adjustStock(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('inventory.manage'); if (isState(ctx)) return ctx;
    const f = z.object({ item_id: uuid, qty: z.coerce.number().refine((n) => n !== 0 && Math.abs(n) <= 100000000, 'Enter how many'), reason: z.enum(ADJUST_REASONS) }).safeParse(fields(form));
    if (!f.success) return fail(t('Enter how many to add (use a minus to remove) and pick a reason.'));
    const { data, error } = await (await getSupabase()).rpc('adjust_stock', { p_org: ctx.org.id, p_item: f.data.item_id, p_qty: f.data.qty, p_reason: f.data.reason });
    if (error) throw error;
    done();
    return ok(`Updated. On hand is now ${Number(data)}.`);
  } catch (e) { return failFrom(e); }
}

/**
 * #187: delete a photo nobody points at any more (replaced, removed, or its item deleted). The storage
 * policy only allows it for catalog managers and only once no item uses it. Best effort: the photo change
 * already succeeded, so a failed cleanup is logged, not shown.
 */
async function removeItemPhoto(sb: Awaited<ReturnType<typeof getSupabase>>, old: string | null, current: string | null) {
  if (!old || old === current) return;
  const { error } = await sb.storage.from('item-images').remove([old]);
  if (error) console.error('[item photo cleanup]', error.message);
}

export async function deleteItem(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    const id = uuid.safeParse(form.get('id'));
    if (!id.success) return fail(t('That item wasn’t found.'));
    const sb = await getSupabase();
    const { data: before } = await sb.from('items').select('image_path, barcode_image_path').eq('organization_id', ctx.org.id).eq('id', id.data).maybeSingle();
    const { data, error } = await sb.rpc('delete_item', { p_org: ctx.org.id, p_id: id.data });
    if (error) throw error;
    if (data === 'deleted') {
      await removeItemPhoto(sb, before?.image_path ?? null, null);
      if (before?.barcode_image_path && before.barcode_image_path !== before.image_path) await removeItemPhoto(sb, before.barcode_image_path, null);
    }
    done();
    return ok(data === 'deleted' ? 'Deleted.' : 'This item is on orders or invoices, so it was made inactive instead.');
  } catch (e) { return failFrom(e); }
}

// ---------------------------------------------------------------- orders
const lineSchema = z.object({
  item_id: uuid.nullable().optional(), name: z.string().max(160).optional(), sku: z.string().max(60).optional(),
  qty: z.number().positive().max(100000000), price_cents: z.number().int().min(0).max(10000000000), cost_cents: z.number().int().min(0).max(10000000000).optional(),
});
const linesFrom = (raw: FormDataEntryValue | null) => {
  try { return z.array(lineSchema).min(1).max(300).safeParse(JSON.parse(String(raw ?? '[]'))); } catch { return { success: false as const }; }
};

/** Save a quote or sales order from the order screen (lines come as JSON from the cart). */
export async function saveOrder(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  let id: string | null = null;
  try {
    const ctx = await guard('wholesale.orders.create'); if (isState(ctx)) return ctx;
    const f = z.object({
      id: optUuid, kind: z.enum(['quote', 'order']).default('order'), customer_id: uuid, order_date: optDate, need_by: optDate, valid_until: optDate,
      customer_po: text(60), notes: text(1000), tax_rate: z.coerce.number().min(0).max(30).or(z.literal('')).default(''),
    }).safeParse(fields(form));
    if (!f.success) return fail(f.error.issues.some((i) => i.path[0] === 'customer_id') ? 'Choose the customer.' : 'Check the order details.');
    const lines = linesFrom(form.get('lines'));
    if (!lines.success) return fail(t('Add at least one item with a quantity.'));
    const disc = money(form.get('discount')), ship = money(form.get('shipping'));
    if (disc === undefined || ship === undefined) return fail(t('Discount and shipping look like 10.00.'));
    const { id: existing, tax_rate, ...v } = f.data;
    const { data, error } = await (await getSupabase()).rpc('save_sales_order', {
      p_org: ctx.org.id, p_id: existing,
      p: { ...v, tax_rate: tax_rate === '' ? null : tax_rate, discount_cents: disc ?? 0, shipping_cents: ship ?? 0, lines: lines.data },
    });
    if (error) throw error;
    id = data as string;
    done();
  } catch (e) { return failFrom(e); }
  redirect(`/app/wholesale/orders/${id}`);
}

export async function setOrderStatus(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.orders.create'); if (isState(ctx)) return ctx;
    const f = z.object({ id: uuid, status: z.enum(['order', 'picking', 'ready', 'cancelled']) }).safeParse(fields(form));
    if (!f.success) return fail(t('That change isn’t allowed.'));
    const { error } = await (await getSupabase()).rpc('set_order_status', { p_org: ctx.org.id, p_id: f.data.id, p_status: f.data.status });
    if (error) throw error;
    done();
    return ok({ order: 'Now a sales order.', picking: 'Picking started.', ready: 'Marked ready to ship.', cancelled: 'Cancelled.' }[f.data.status]);
  } catch (e) { return failFrom(e); }
}

export async function setPicked(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.orders.create'); if (isState(ctx)) return ctx;
    const id = uuid.safeParse(form.get('line_id'));
    if (!id.success) return fail(t('That line wasn’t found.'));
    const { error } = await (await getSupabase()).rpc('set_line_picked', { p_org: ctx.org.id, p_line: id.data, p_picked: form.get('picked') === 'true' });
    if (error) throw error;
    done();
    return ok(t('Saved.'));
  } catch (e) { return failFrom(e); }
}

// ---------------------------------------------------------------- invoices
export async function invoiceOrder(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  let id: string | null = null;
  try {
    const ctx = await guard('wholesale.receivables.manage'); if (isState(ctx)) return ctx;
    const f = z.object({ order_id: uuid, invoice_date: optDate }).safeParse(fields(form));
    if (!f.success) return fail(t('Pick the invoice date.'));
    const { data, error } = await (await getSupabase()).rpc('invoice_order', { p_org: ctx.org.id, p_order: f.data.order_id, p_date: f.data.invoice_date });
    if (error) throw error;
    id = data as string;
    done();
  } catch (e) { return failFrom(e); }
  redirect(`/app/wholesale/invoices/${id}`);
}

export async function createInvoice(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  let id: string | null = null;
  try {
    const ctx = await guard('wholesale.receivables.manage'); if (isState(ctx)) return ctx;
    const f = z.object({
      customer_id: uuid, invoice_date: optDate, terms: z.coerce.number().int().min(0).max(365).or(z.literal('')).default(''), customer_po: text(60), notes: text(1000),
      tax_rate: z.coerce.number().min(0).max(30).or(z.literal('')).default(''),
    }).safeParse(fields(form));
    if (!f.success) return fail(f.error.issues.some((i) => i.path[0] === 'customer_id') ? 'Choose the customer.' : 'Check the invoice details.');
    const lines = linesFrom(form.get('lines'));
    if (!lines.success) return fail(t('Add at least one line with a quantity.'));
    const disc = money(form.get('discount')), ship = money(form.get('shipping'));
    if (disc === undefined || ship === undefined) return fail(t('Discount and shipping look like 10.00.'));
    const v = f.data;
    const { data, error } = await (await getSupabase()).rpc('create_customer_invoice', {
      p_org: ctx.org.id,
      p: { ...v, terms: v.terms === '' ? null : v.terms, tax_rate: v.tax_rate === '' ? null : v.tax_rate, discount_cents: disc ?? 0, shipping_cents: ship ?? 0, lines: lines.data },
    });
    if (error) throw error;
    id = data as string;
    done();
  } catch (e) { return failFrom(e); }
  redirect(`/app/wholesale/invoices/${id}`);
}

export async function voidInvoice(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.receivables.manage'); if (isState(ctx)) return ctx;
    const id = uuid.safeParse(form.get('id'));
    if (!id.success) return fail(t('That invoice wasn’t found.'));
    const { error } = await (await getSupabase()).rpc('void_customer_invoice', { p_org: ctx.org.id, p_id: id.data, p_reason: String(form.get('reason') ?? '').slice(0, 200) || null });
    if (error) throw error;
    done();
    return ok(t('Voided. The stock is back on hand and its order is open again.'));
  } catch (e) { return failFrom(e); }
}

// ---------------------------------------------------------------- payments
export async function recordPayment(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.receivables.manage'); if (isState(ctx)) return ctx;
    const f = z.object({ invoice_id: uuid, paid_on: date, method: z.enum(['check', 'cash', 'ach', 'zelle', 'card', 'other']), check_no: text(30), bank: text(60), deposit_date: optDate }).safeParse(fields(form));
    if (!f.success) return fail(t('Enter the date and how they paid.'));
    const amount = money(form.get('amount'));
    if (!amount) return fail(t('Amount looks like 250.00.'), { amount: 'Enter an amount' });
    const v = f.data;
    const { error } = await (await getSupabase()).rpc('record_customer_payment', {
      p_org: ctx.org.id, p_invoice: v.invoice_id, p_paid_on: v.paid_on, p_amount_cents: amount, p_method: v.method, p_check_no: v.check_no || null, p_bank: v.bank || null, p_deposit_date: v.deposit_date,
    });
    if (error) throw error;
    done();
    return ok(t('Payment recorded.'));
  } catch (e) { return failFrom(e); }
}

export async function deletePayment(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.receivables.manage'); if (isState(ctx)) return ctx;
    const id = uuid.safeParse(form.get('id'));
    if (!id.success) return fail(t('That payment wasn’t found.'));
    const { error } = await (await getSupabase()).rpc('delete_customer_payment', { p_org: ctx.org.id, p_id: id.data });
    if (error) throw error;
    done();
    return ok(t('Payment removed.'));
  } catch (e) { return failFrom(e); }
}

export async function markDeposited(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.receivables.manage'); if (isState(ctx)) return ctx;
    const ids = form.getAll('payment_id').map(String).filter((s) => uuid.safeParse(s).success);
    const d = date.safeParse(form.get('deposit_date'));
    if (!ids.length) return fail(t('Tick the checks and cash you took to the bank.'));
    if (!d.success) return fail(t('Pick the deposit date.'));
    const { data, error } = await (await getSupabase()).rpc('mark_payments_deposited', { p_org: ctx.org.id, p_ids: ids, p_date: d.data });
    if (error) throw error;
    done();
    return ok(`${Number(data)} payment${Number(data) === 1 ? '' : 's'} marked deposited.`);
  } catch (e) { return failFrom(e); }
}

/** Undo a deposit (#183): the payment, or every part of a plan receipt, goes back to "not deposited yet". */
export async function undoDeposit(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.receivables.manage'); if (isState(ctx)) return ctx;
    const id = uuid.safeParse(form.get('id'));
    if (!id.success) return fail(t('That payment wasn’t found.'));
    const { error } = await (await getSupabase()).rpc('unmark_payment_deposited', { p_org: ctx.org.id, p_id: id.data });
    if (error) throw error;
    done();
    return ok(t('Deposit undone.'));
  } catch (e) { return failFrom(e); }
}

/** Payment plan: the browser sends the dated payments (split evenly or typed in). */
export async function addPlan(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.receivables.manage'); if (isState(ctx)) return ctx;
    const cust = uuid.safeParse(form.get('customer_id'));
    if (!cust.success) return fail(t('Choose the customer.'));
    const dates = form.getAll('due_date').map(String), amounts = form.getAll('amount').map(String), checks = form.getAll('check_no').map(String);
    const method = z.enum(['check', 'cash', 'ach', 'zelle', 'card', 'other']).catch('check').parse(form.get('method'));
    const rows = [];
    for (let i = 0; i < dates.length; i++) {
      if (!dates[i] && !amounts[i]) continue;
      const cents = parseDollarsToCents(amounts[i]);
      if (!date.safeParse(dates[i]).success || !cents) return fail(`Payment ${i + 1} needs a date and an amount.`);
      rows.push({ due_date: dates[i], amount_cents: cents, method, check_no: checks[i] || null, bank: String(form.get('bank') ?? '') || null, note: String(form.get('note') ?? '').slice(0, 200) || null });
    }
    if (!rows.length) return fail(t('Add at least one payment.'));
    const { error } = await (await getSupabase()).rpc('add_expected_payments', { p_org: ctx.org.id, p_customer: cust.data, p: rows });
    if (error) throw error;
    done();
    return ok(`Added ${rows.length} expected payment${rows.length === 1 ? '' : 's'}.`);
  } catch (e) { return failFrom(e); }
}

export async function cancelExpected(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.receivables.manage'); if (isState(ctx)) return ctx;
    const id = uuid.safeParse(form.get('id'));
    if (!id.success) return fail(t('That payment wasn’t found.'));
    const { error } = await (await getSupabase()).rpc('cancel_expected_payment', { p_org: ctx.org.id, p_id: id.data });
    if (error) throw error;
    done();
    return ok(t('Removed from the schedule.'));
  } catch (e) { return failFrom(e); }
}

export async function receiveExpected(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.receivables.manage'); if (isState(ctx)) return ctx;
    const f = z.object({ id: uuid, received_on: date, method: z.enum(['check', 'cash', 'ach', 'zelle', 'card', 'other']).or(z.literal('')).default(''), check_no: text(30), deposit_date: optDate }).safeParse(fields(form));
    if (!f.success) return fail(t('Enter the day it came in.'));
    const amount = money(form.get('amount'));
    if (amount === undefined || amount === 0) return fail(t('Amount looks like 250.00.'), { amount: 'Enter an amount' });
    const v = f.data;
    const { data, error } = await (await getSupabase()).rpc('receive_expected_payment', {
      p_org: ctx.org.id, p_id: v.id, p_received_on: v.received_on, p_amount_cents: amount, p_method: v.method || null, p_check_no: v.check_no || null, p_deposit_date: v.deposit_date,
    });
    if (error) throw error;
    done();
    return ok(`Received and applied to ${Number(data)} invoice${Number(data) === 1 ? '' : 's'}, oldest first.`);
  } catch (e) { return failFrom(e); }
}

// ---------------------------------------------------------------- catalog look
export async function saveLayout(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    const f = z.object({ view: z.enum(['list', 'grid']), size: z.enum(['s', 'm', 'l']).default('m') }).safeParse(fields(form));
    if (!f.success) return fail(t('Pick list or grid.'));
    const { error } = await (await getSupabase()).rpc('save_catalog_layout', { p_org: ctx.org.id, p: { ...f.data, images: form.getAll('images').includes('true') } });
    if (error) throw error;
    done();
    return ok(t('Saved. The order screen now opens this way for everyone.'));
  } catch (e) { return failFrom(e); }
}

/** Save the drag-and-drop order (item ids, first to last). */
export async function saveItemOrder(ids: string[]): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    const list = z.array(uuid).min(1).max(5000).safeParse(ids);
    if (!list.success) return fail(t('Nothing to save.'));
    const { error } = await (await getSupabase()).rpc('set_item_order', { p_org: ctx.org.id, p_ids: list.data });
    if (error) throw error;
    done();
    return ok(t('Order saved.'));
  } catch (e) { return failFrom(e); }
}

/**
 * Read back an uploaded object and refuse anything that is not a real JPEG, PNG or WebP.
 * A file that fails is removed so a bad upload is not left in the bucket.
 */
async function rejectBadPhoto(sb: Awaited<ReturnType<typeof getSupabase>>, path: string): Promise<string | null> {
  const { data, error } = await sb.storage.from('item-images').download(path);
  if (error || !data) return 'Upload the photo first.';
  if (data.size > PHOTO_MAX_BYTES) {
    await sb.storage.from('item-images').remove([path]);
    return 'Photos can be up to 3 MB.';
  }
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (!sniffImage(bytes)) {
    await sb.storage.from('item-images').remove([path]);
    return 'Use a JPEG, PNG or WebP photo.';
  }
  return null;
}

/** After the browser uploads a photo to item-images, point the item at it (or clear it with path null). */
export async function setItemImage(itemId: string, path: string | null): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    if (!uuid.safeParse(itemId).success || (path !== null && !itemPhotoPath(ctx.org.id, itemId, path))) return fail(t('That photo doesn’t belong to this item.'));
    const sb = await getSupabase();
    if (path) {
      const bad = await rejectBadPhoto(sb, path);
      if (bad) return fail(bad);
    }
    const { data: before } = await sb.from('items').select('image_path, barcode_image_path').eq('organization_id', ctx.org.id).eq('id', itemId).maybeSingle();
    const { error } = await sb.rpc('set_item_image', { p_org: ctx.org.id, p_item: itemId, p_path: path });
    if (error) throw error;
    if (before?.image_path && before.image_path !== before.barcode_image_path) await removeItemPhoto(sb, before.image_path, path);
    done();
    return ok(path ? 'Photo saved.' : 'Photo removed.');
  } catch (e) { return failFrom(e); }
}

/** After the browser uploads a barcode photo, store the path and, when given, the confirmed UPC. */
export async function setItemBarcodeImage(itemId: string, path: string | null, upc?: string | null): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    if (!uuid.safeParse(itemId).success || (path !== null && !itemPhotoPath(ctx.org.id, itemId, path))) return fail(t('That photo doesn’t belong to this item.'));
    const code = upc == null || upc === '' ? null : acceptedBarcode(upc);
    if (upc != null && upc !== '' && !code) return fail('UPC should be 6 to 14 digits.');
    const sb = await getSupabase();
    if (path) {
      const bad = await rejectBadPhoto(sb, path);
      if (bad) return fail(bad);
    }
    const { data: before } = await sb.from('items').select('image_path, barcode_image_path').eq('organization_id', ctx.org.id).eq('id', itemId).maybeSingle();
    const { error } = await sb.rpc('set_item_barcode_image', { p_org: ctx.org.id, p_item: itemId, p_path: path, p_upc: code });
    if (error) throw error;
    if (before?.barcode_image_path && before.barcode_image_path !== before.image_path) await removeItemPhoto(sb, before.barcode_image_path, path);
    done();
    return ok(path ? 'Barcode saved.' : 'Barcode photo removed.');
  } catch (e) { return failFrom(e); }
}

// ---------------------------------------------------------------- sales reps and commission
export async function saveRep(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('commissions.manage'); if (isState(ctx)) return ctx;
    const f = z.object({
      id: optUuid, name: z.string().trim().min(1, t('Enter the rep’s name')).max(120), email: z.string().trim().max(200).email(t('Check the email')).or(z.literal('')).default(''),
      phone: text(40), user_id: optUuid, rate_pct: z.coerce.number().min(0, '0 to 100').max(100, '0 to 100'), basis: z.enum(['sales', 'profit']), earn_on: z.enum(['invoiced', 'paid']),
      notes: text(1000),
    }).safeParse(fields(form));
    if (!f.success) return fail(t('Check the highlighted fields.'), Object.fromEntries(f.error.issues.map((i) => [String(i.path[0]), i.message])));
    const target = money(form.get('monthly_target'));
    if (target === undefined) return fail(t('Target looks like 10000.00.'), { monthly_target: 'Enter an amount' });
    const { id, ...v } = f.data;
    const { error } = await (await getSupabase()).rpc('save_sales_rep', {
      p_org: ctx.org.id, p_id: id, p: { ...v, monthly_target_cents: target, active: form.get('active') === null ? true : form.getAll('active').includes('true') },
    });
    if (error) throw error;
    done();
    return ok(id ? 'Saved.' : `Added ${v.name}.`);
  } catch (e) { return failFrom(e); }
}

export async function setCustomerRep(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.customers.manage'); if (isState(ctx)) return ctx;
    const f = z.object({ customer_id: uuid, rep_id: optUuid }).safeParse(fields(form));
    if (!f.success) return fail(t('Pick a rep.'));
    const { error } = await (await getSupabase()).rpc('set_customer_rep', { p_org: ctx.org.id, p_customer: f.data.customer_id, p_rep: f.data.rep_id });
    if (error) throw error;
    done();
    return ok(f.data.rep_id ? 'Rep saved. Their new orders are credited to this rep.' : 'No rep for this customer now.');
  } catch (e) { return failFrom(e); }
}

export async function setOrderRep(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.orders.view'); if (isState(ctx)) return ctx;
    if (!can(ctx, 'commissions.manage') && !can(ctx, 'wholesale.customers.manage')) return fail(t('Only managers can change who gets credit.'));
    const f = z.object({ order_id: uuid, rep_id: optUuid }).safeParse(fields(form));
    if (!f.success) return fail(t('Pick a rep.'));
    const { error } = await (await getSupabase()).rpc('set_order_rep', { p_org: ctx.org.id, p_order: f.data.order_id, p_rep: f.data.rep_id });
    if (error) throw error;
    done();
    return ok(t('Credit saved.'));
  } catch (e) { return failFrom(e); }
}

export async function recordPayout(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('commissions.manage'); if (isState(ctx)) return ctx;
    const f = z.object({ rep_id: uuid, paid_on: date, method: z.enum(['check', 'cash', 'ach', 'zelle', 'payroll', 'other']), reference: text(60), note: text(300), idempotency_key: uuid }).safeParse(fields(form));
    if (!f.success) return fail(t('Pick the rep, the date and how you paid.'));
    if (form.get('confirm') !== 'yes') return fail(t('Tick the box to confirm you paid this amount.'), { confirm: t('Confirm the payout') });
    const amount = money(form.get('amount'));
    if (!amount) return fail(t('Amount looks like 250.00.'), { amount: 'Enter an amount' });
    const v = f.data;
    const { error } = await (await getSupabase()).rpc('record_commission_payout', {
      p_org: ctx.org.id, p_rep: v.rep_id, p_paid_on: v.paid_on, p_amount_cents: amount, p_method: v.method, p_reference: v.reference || null, p_note: v.note || null, p_idempotency_key: v.idempotency_key,
    });
    if (error) throw error;
    done();
    return ok(t('Payout recorded.'));
  } catch (e) { return failFrom(e); }
}

export async function voidPayout(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('commissions.manage'); if (isState(ctx)) return ctx;
    const f = z.object({ id: uuid, reason: z.string().trim().min(1, t('Say why')).max(200) }).safeParse(fields(form));
    if (!f.success) return fail(t('Say why this payout is being voided.'));
    const { error } = await (await getSupabase()).rpc('void_commission_payout', { p_org: ctx.org.id, p_id: f.data.id, p_reason: f.data.reason });
    if (error) throw error;
    done();
    return ok(t('Payout voided. It stays on the list, crossed out.'));
  } catch (e) { return failFrom(e); }
}

// ---------------------------------------------------------------- product import (Excel) and photo suggestions
export interface ImportResult extends ActionState {
  added?: number; updated?: number; skipped?: number;
  problems?: { line: number; message: string; vars?: Record<string, string | number>; kind: 'error' | 'skipped' }[];
  ignored?: string[];
}
const MAX_IMPORT_BYTES = 900 * 1024;
/** Row messages from import_items, as shown (and translated); anything unexpected gets a plain fallback. */
const DB_ROW_MESSAGES = [
  'Already in your products', 'No product with this UPC or item number', 'Another product already has this item number', 'New products need a name',
  'The name can’t be blank', 'The UPC needs digits', 'The UPC can only have digits', 'Cost must be zero or more', 'Price must be zero or more',
  'More than one of your products has this UPC; fix those first', 'This item number belongs to a product with a different UPC',
];
function dbRowMessage(m: string): string {
  const s = (m.charAt(0).toUpperCase() + m.slice(1)).replace(/'/g, '’');
  return DB_ROW_MESSAGES.includes(s) ? s : 'This row couldn’t be saved';
}

/** Upload an .xlsx or .csv of products and add new ones, update existing ones, or both. */
export async function importItems(_p: ImportResult, form: FormData): Promise<ImportResult> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    if (!(await rateLimit(`ws-import:org:${ctx.org.id}`, 30, 3600))) return fail(t('Too many imports in the last hour. Wait a while and try again.'));
    const mode = z.enum(['add', 'update', 'both']).safeParse(form.get('mode'));
    if (!mode.success) return fail(t('Pick what the import should do.'));
    if (mode.data !== 'add' && form.get('confirm') !== 'yes') return fail(t('Tick the box to confirm existing products will be updated.'));
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) return fail(t('Choose an Excel or CSV file.'));
    if (file.size > MAX_IMPORT_BYTES) return fail(t('That file is too big. Split it into files under 900 KB (about 5,000 products each).'));
    const name = file.name.toLowerCase();
    let sheet: string[][];
    try {
      if (name.endsWith('.csv') || name.endsWith('.txt')) {
        sheet = parseCsv(await file.text());
      } else if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) {
        // Counts the bytes the zip really inflates to before reading it (zip-bomb guard, #129).
        sheet = await readItemXlsx(await file.arrayBuffer());
      } else {
        return fail(t('Use an .xlsx or .csv file. In Excel, choose File › Save As › Excel Workbook.'));
      }
    } catch (e) {
      if (e instanceof ItemXlsxTooLarge) return fail(t('That workbook unpacks to more than 20 MB. Split it or save it as CSV.'));
      if (e instanceof ItemXlsxTooManyRows) return fail(t('This sheet has more than {v0} rows. Import up to {v1} products at a time.', { v0: e.maxRows.toLocaleString('en-US'), v1: MAX_IMPORT_ROWS.toLocaleString('en-US') }));
      return fail(t('That file couldn’t be read. Save it again as an Excel Workbook (.xlsx) and retry.'));
    }
    let parsed;
    try { parsed = parseItemSheet(sheet); } catch (e) {
      if (e instanceof ImportFileError) return fail(t(e.message, e.vars));
      throw e;
    }
    const fileProblems = parsed.problems.map((p) => ({ ...p, kind: 'error' as const }));
    if (!parsed.rows.length) return { ...fail(t('No products to import. Check the rows below.')), problems: fileProblems, ignored: parsed.ignored };
    const { data, error } = await (await getSupabase()).rpc('import_items', { p_org: ctx.org.id, p_mode: mode.data, p_rows: parsed.rows.map(toRpcRow) });
    if (error) throw error;
    const r = data as { added: number; updated: number; skipped: number; problems: { line: number; message: string; kind: 'error' | 'skipped' }[] };
    done();
    const problems = [...fileProblems, ...r.problems.map((x) => ({ ...x, message: dbRowMessage(x.message) }))].sort((a, b) => a.line - b.line);
    return {
      ...ok(t('Import finished: {v0} added, {v1} updated, {v2} skipped.', { v0: r.added, v1: r.updated, v2: r.skipped + fileProblems.length })),
      added: r.added, updated: r.updated, skipped: r.skipped + fileProblems.length, problems, ignored: parsed.ignored,
    };
  } catch (e) { return failFrom(e); }
}

export interface CatalogWorkbookState extends ActionState {
  preview?: CatalogPreview;
  applied?: { items: { added: number; updated: number; unchanged: number; skipped: number }; customers: { added: number; updated: number; unchanged: number; skipped: number } };
}

const CATALOG_DB_MESSAGES = [
  'That id is not a product in this business', 'That id is not a customer in this business',
  'Another product already has this item number', 'New products need a name', 'New customers need a business name',
  'The name can’t be blank', 'The UPC needs digits', 'The UPC can only have digits',
  'Cost must be zero or more', 'Price must be zero or more', 'More than one of your products has this SKU; fix those first',
  'Pick one of your price tiers', 'That email doesn’t look right', 'Terms are 0 to 365 days',
];
function catalogDbMessage(m: string): string {
  const s = (m.charAt(0).toUpperCase() + m.slice(1)).replace(/'/g, '’');
  return CATALOG_DB_MESSAGES.includes(s) ? s : 'This row couldn’t be saved';
}

async function readCatalogUpload(file: File): Promise<{ name: string; rows: string[][] }[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) return [{ name: 'Items', rows: parseCsv(await file.text()) }];
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) return readCatalogXlsx(await file.arrayBuffer());
  throw new CatalogFileError('Use an .xlsx or .csv file. In Excel, choose File › Save As › Excel Workbook.');
}

async function catalogFromFile(ctx: Ctx, file: File) {
  const sheets = await readCatalogUpload(file);
  if (!isCatalogWorkbook(sheets) && !sheets.some((s) => s.name.toLowerCase() === 'items')) {
    throw new CatalogFileError('Couldn’t find an Items sheet. Download the catalog workbook and edit that file.');
  }
  const [items, customers, tiers] = await Promise.all([
    loadItems(ctx.org.id),
    can(ctx, 'wholesale.customers.manage') ? loadCustomers(ctx.org.id) : Promise.resolve([]),
    loadTiers(ctx.org.id),
  ]);
  const parsed = parseCatalogWorkbook(sheets, tiers);
  if (parsed.hasCustomers && !can(ctx, 'wholesale.customers.manage')) {
    throw new CatalogFileError('You don’t have permission to change customers.');
  }
  const preview = previewCatalog(parsed, items, customers);
  return { parsed, preview, customersAllowed: can(ctx, 'wholesale.customers.manage') };
}

/** Read a catalog workbook and show the diff. Nothing is written. */
export async function previewCatalogWorkbook(_p: CatalogWorkbookState, form: FormData): Promise<CatalogWorkbookState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) return fail(t('Choose an Excel or CSV file.'));
    if (file.size > MAX_CATALOG_FILE_BYTES) return fail(t('That file is too big. Split it into files under 4 MB (about 5,000 products each).'));
    try {
      const { preview } = await catalogFromFile(ctx, file);
      return { ok: true, message: t('Review the changes below, then apply them.'), preview };
    } catch (e) {
      if (e instanceof ItemXlsxTooLarge) return fail(t('That workbook unpacks to more than 20 MB. Split it or save it as CSV.'));
      if (e instanceof ItemXlsxTooManyRows) return fail(t('This sheet has more than {v0} rows. Import up to {v1} products at a time.', { v0: e.maxRows.toLocaleString('en-US'), v1: '5,000' }));
      if (e instanceof CatalogFileError) return fail(t(e.message, e.vars));
      return fail(t('That file couldn’t be read. Save it again as an Excel Workbook (.xlsx) and retry.'));
    }
  } catch (e) { return failFrom(e); }
}

/** Apply a previewed catalog workbook. Re-reads the file; never trusts the browser’s diff. */
export async function applyCatalogWorkbook(_p: CatalogWorkbookState, form: FormData): Promise<CatalogWorkbookState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    if (!(await rateLimit(`ws-import:org:${ctx.org.id}`, 30, 3600))) return fail(t('Too many imports in the last hour. Wait a while and try again.'));
    if (form.get('confirm') !== 'yes') return fail(t('Tick the box to confirm the catalog changes will be applied.'));
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) return fail(t('Choose an Excel or CSV file.'));
    if (file.size > MAX_CATALOG_FILE_BYTES) return fail(t('That file is too big. Split it into files under 4 MB (about 5,000 products each).'));
    let parsed, preview, customersAllowed;
    try {
      ({ parsed, preview, customersAllowed } = await catalogFromFile(ctx, file));
    } catch (e) {
      if (e instanceof ItemXlsxTooLarge) return fail(t('That workbook unpacks to more than 20 MB. Split it or save it as CSV.'));
      if (e instanceof ItemXlsxTooManyRows) return fail(t('This sheet has more than {v0} rows. Import up to {v1} products at a time.', { v0: e.maxRows.toLocaleString('en-US'), v1: '5,000' }));
      if (e instanceof CatalogFileError) return fail(t(e.message, e.vars));
      return fail(t('That file couldn’t be read. Save it again as an Excel Workbook (.xlsx) and retry.'));
    }
    if (preview.problems.length) {
      return { ...fail(t('Fix the rows below before applying.')), preview };
    }
    if (!parsed.items.length && !parsed.customers.length) return { ...fail(t('No products to import. Check the rows below.')), preview };
    const { data, error } = await (await getSupabase()).rpc('apply_catalog_workbook', {
      p_org: ctx.org.id,
      p_items: parsed.items.map(toItemRpcRow),
      p_customers: customersAllowed && parsed.hasCustomers ? parsed.customers.map(toCustomerRpcRow) : null,
    });
    if (error) throw error;
    const r = data as CatalogWorkbookState['applied'] & { problems: { sheet: string; line: number; message: string; kind: string }[] };
    done();
    const problems = (r?.problems ?? []).map((p) => ({ sheet: p.sheet, line: p.line, message: catalogDbMessage(p.message) }));
    return {
      ...ok(t('Catalog updated: {v0} products changed, {v1} added.', { v0: r!.items.updated, v1: r!.items.added })),
      applied: r!,
      preview: { ...preview, problems },
    };
  } catch (e) { return failFrom(e); }
}

export interface PhotoLookupState extends ActionState { looked?: number; found?: number; left?: number; limit?: boolean; retryAt?: number; wait?: number; cached?: boolean }

/**
 * Looks up the next product waiting for a photo search: one per call. The page
 * calls this at most every 12 seconds (see lookup-pace.ts). Calls that reach
 * UPCitemdb are paced at 5 a minute per business and 5 a minute and 100 a day
 * for the whole app, because the free plan's 6/min and 100/day are per server
 * address. Results are recorded by barcode with the server key (photo-lookup.ts)
 * and the business copies them with its own session.
 */
export async function lookupPhotos(): Promise<PhotoLookupState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    const sb = await getSupabase();
    const pendingLeft = async () => (await sb.from('items').select('id', { count: 'exact', head: true }).eq('organization_id', ctx.org.id).eq('image_review', 'pending')
      .is('image_path', null).not('upc', 'is', null)).count ?? 0;
    const { data, error } = await sb.from('items').select('id, upc').eq('organization_id', ctx.org.id).eq('image_review', 'pending')
      .is('image_path', null).not('upc', 'is', null).order('created_at').limit(1);
    if (error) throw error;
    const it = data?.[0];
    if (!it) return { ...ok(t('Looked up {v0} products.', { v0: 0 })), looked: 0, found: 0, left: 0 };

    // Server key only for the barcode record (public catalogue data, no business id); see SECURITY_RULES.md.
    const admin = createAdminClient();
    const res = await findPhotos(it.upc!, {
      cached: async (upc) => {
        const { data: rows, error: e } = await admin.rpc('get_upc_lookup', { p_upc: upc });
        if (e) throw e;
        const row = (rows as { urls: string[]; age_seconds: number }[] | null)?.[0];
        return row ? { urls: row.urls ?? [], ageSeconds: Number(row.age_seconds) } : null;
      },
      record: async (upc, urls) => {
        const { error: e } = await admin.rpc('record_upc_lookup', { p_upc: upc, p_urls: urls });
        if (e) throw e;
      },
      gate: async () => {
        if (!(await rateLimit(`upc-lookup:org:${ctx.org.id}`, LOOKUPS_PER_MINUTE, 60))) return { ok: false, wait: 15 };
        if (!(await rateLimit('upc-lookup:global', LOOKUPS_PER_MINUTE, 60))) return { ok: false, wait: 15 };
        // Day counters last, so they count only calls that go ahead: a fair share per business, then the app-wide quota.
        if (!(await rateLimit(`upc-lookup:org-day:${ctx.org.id}`, LOOKUPS_PER_BUSINESS_PER_DAY, 86_400))) return { ok: false, daily: true };
        if (!(await rateLimit('upc-lookup:global-day', LOOKUPS_PER_DAY, 86_400))) return { ok: false, daily: true };
        return { ok: true };
      },
      lookup: (upc) => lookupUpc(upc),
    });
    if (res.status === 'wait') return { ok: true, message: null, looked: 0, found: 0, left: await pendingLeft(), wait: res.wait };
    if (res.status === 'limit') {
      return { ...fail(t('The free photo lookup has reached its limit for now. Try again later, or upload photos yourself.')), looked: 0, found: 0, left: await pendingLeft(), limit: true, retryAt: res.retryAt };
    }
    let looked = 0, found = 0;
    // "unusable": no digits to look up; the save marks it "no photo found" and the queue moves on.
    if (res.status === 'recorded' || res.status === 'unusable') { // an error leaves it pending, tried again next time
      const { error: e2 } = await sb.rpc('save_image_suggestions', { p_org: ctx.org.id, p_item: it.id });
      if (e2) throw e2;
      looked = 1; if (res.status === 'recorded' && res.found) found = 1;
      done();
    }
    return { ...ok(t('Looked up {v0} products.', { v0: looked })), looked, found, left: await pendingLeft(), cached: res.status === 'unusable' || (res.status === 'recorded' && res.cached) };
  } catch (e) { return failFrom(e); }
}

/** Copies an approved suggestion into the business's private photo storage and uses it. */
export async function approvePhoto(itemId: string, index: number): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    if (!uuid.safeParse(itemId).success) return fail(t('That item wasn’t found.'));
    if (!(await rateLimit(`ws-photo-fetch:org:${ctx.org.id}`, PHOTO_FETCHES_PER_10_MIN, 600))) return fail(t('Too many photos at once. Wait a few minutes and try again.'));
    const sb = await getSupabase();
    const { data: it } = await sb.from('items').select('image_path, image_suggestions').eq('organization_id', ctx.org.id).eq('id', itemId).maybeSingle();
    if (!it) return fail(t('That item wasn’t found.'));
    // Only a link the lookup stored for this item; the browser only says which one.
    const url = Number.isInteger(index) && index >= 0 ? (it.image_suggestions as string[] | null)?.[index] : undefined;
    if (!url) return fail(t('Pick one of the suggested photos.'));
    let photo;
    try { photo = await fetchPhoto(url); } catch (e) {
      if (e instanceof PhotoFetchError) return fail(t(e.message));
      throw e;
    }
    const path = `${ctx.org.id}/${itemId}/${randomUUID()}.${photo.ext}`;
    const { error: up } = await sb.storage.from('item-images').upload(path, photo.bytes, { contentType: photo.type, upsert: false });
    if (up) return fail(t('The photo couldn’t be saved. Try again, or upload it yourself.'));
    const { error } = await sb.rpc('set_item_image', { p_org: ctx.org.id, p_item: itemId, p_path: path });
    if (error) throw error;
    await removeItemPhoto(sb, it.image_path ?? null, path);
    done();
    return ok(t('Photo saved.'));
  } catch (e) { return failFrom(e); }
}

/** Skip a product's suggestions, or search again. */
export async function setPhotoReview(itemId: string, status: 'done' | 'pending'): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    if (!uuid.safeParse(itemId).success || !['done', 'pending'].includes(status)) return fail(t('That item wasn’t found.'));
    const { error } = await (await getSupabase()).rpc('set_image_review', { p_org: ctx.org.id, p_item: itemId, p_status: status });
    if (error) throw error;
    done();
    return ok(status === 'done' ? t('Skipped.') : t('It will be looked up again.'));
  } catch (e) { return failFrom(e); }
}

/** Queue products that have a UPC and no photo but were never searched (added before imports, or by hand). */
export async function queuePhotoLookups(): Promise<ActionState> {
  const t = await getT();
  try {
    const ctx = await guard('wholesale.catalog.manage'); if (isState(ctx)) return ctx;
    const { data, error } = await (await getSupabase()).rpc('queue_photo_lookups', { p_org: ctx.org.id });
    if (error) throw error;
    done();
    return ok(t('{v0} products added to the photo search.', { v0: Number(data ?? 0) }));
  } catch (e) { return failFrom(e); }
}
