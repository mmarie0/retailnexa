import { NextResponse } from 'next/server';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { AUDIT_PAGES, COMMISSION_PERMS, COST_PERMS, EXPORTS_PER_USER_PER_10_MIN, EXPORT_SECTIONS, SECTION_PAGES, allowedSection, exportNote, keysetColumn, pagedCosts } from '@/lib/export/sections';
import { jsonObject, jsonRows, toByteStream, type ExportPart, type RowsOptions, type StreamOutcome } from '@/lib/export/stream';
import { rateLimit } from '@/lib/request';

// A big business's export takes a while to read; the response streams, so it isn't held to the 4.5 MB cap (#264).
export const maxDuration = 300;

/**
 * Tenant data export. Reads with the user's own client (RLS applies), so the
 * export can never include another tenant's rows.
 *
 * #264: the file is streamed section by section, 1,000 rows at a time, so a 50,000-item catalog downloads instead
 * of failing Vercel's 4.5 MB limit for non-streamed responses. Whether any section was cut off is only known once it
 * has been read, so `truncated` and `note` come at the end of the file.
 */
export async function GET(req: Request) {
  const ctx = await getOrgContext();
  if (!can(ctx, 'data.export') || !ctx.access.canExport) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const org = ctx.org.id;
  // #265 L3: an export can stream for up to 5 minutes, so one person can't start a pile of them at once. Back to the
  // export page, which explains (in the person's language) instead of downloading an error as a file.
  if (!(await rateLimit(`export:user:${ctx.user.id}`, EXPORTS_PER_USER_PER_10_MIN, 600))) {
    return NextResponse.redirect(new URL('/app/settings/export?busy=1', req.url), 303);
  }
  const supabase = await getSupabase();
  const has = (p: Parameters<typeof can>[1]) => can(ctx, p);

  // Small reads first, so a failure here is still a plain 500 before any of the file is sent.
  const [organization, locations, memberships, subscription, subscriptionEvents] = await Promise.all([
    supabase.from('organizations').select('id, name, legal_name, business_type, timezone, currency, phone, website, created_at').eq('id', org).single(),
    supabase.from('locations').select('*').eq('organization_id', org),
    supabase.from('memberships').select('id, user_id, role, status, created_at').eq('organization_id', org),
    supabase.from('subscriptions').select('status, products, extra_locations, trial_start, trial_end, current_period_start, current_period_end, cancel_at_period_end, canceled_at, ended_at').eq('organization_id', org).maybeSingle(),
    supabase.from('subscription_events').select('kind, from_status, to_status, created_at').eq('organization_id', org).order('created_at'),
  ]);
  for (const r of [organization, locations, memberships, subscription, subscriptionEvents]) if (r.error) return NextResponse.json({ error: 'export failed' }, { status: 500 });
  const ids = (memberships.data ?? []).map((m) => m.user_id);
  const { data: profiles } = ids.length ? await supabase.from('profiles').select('id, email, full_name').in('id', ids) : { data: [] };

  // Sections that hit the row limit; the file names them so a partial export never looks complete (#263).
  const truncated: Record<string, true> = {};

  // One section: null when the role can't see it, otherwise every row in pages (the API returns at most 1,000 per read).
  const section = (key: string, table: string, columns: string, order: string | string[], allowed: boolean, extra: Partial<RowsOptions> = {}): ExportPart => {
    if (!allowed) return { key, value: null };
    const orders = Array.isArray(order) ? order : [order];
    // #265 L2: keyset paging on the one unique sort column (`> last id`), so rows added, removed or renamed during a
    // long export can't make a later page skip or repeat a row. Only the small key-less tables use offset.
    const keyCol = keysetColumn(columns, orders);
    return {
      key,
      rows: () => jsonRows(({ from, to, after }) => {
        let q = supabase.from(table).select(columns).eq('organization_id', org);
        for (const o of orders) q = q.order(o);
        if (!keyCol) return q.range(from, to);
        if (after) q = q.gt(keyCol, after[keyCol] as string);
        return q.limit(to - from + 1);
      }, { maxPages: SECTION_PAGES, onTruncated: () => { truncated[key] = true; }, ...extra }),
    };
  };

  async function* parts(): AsyncGenerator<ExportPart> {
    yield { key: 'format', value: 'retailnexa-export' };
    yield { key: 'version', value: 3 };
    yield { key: 'exported_at', value: new Date().toISOString() };
    yield { key: 'organization', value: organization.data };
    yield { key: 'locations', value: locations.data };
    yield { key: 'team', value: (memberships.data ?? []).map((m) => ({ ...m, ...(profiles ?? []).find((p) => p.id === m.user_id) })) };
    yield { key: 'subscription', value: subscription.data };
    yield { key: 'subscription_events', value: subscriptionEvents.data };
    yield can(ctx, 'audit.view')
      ? {
        key: 'audit_log',
        // id is an identity column, so id order is the order the entries were written; keyset on it (#265).
        rows: () => jsonRows(({ from, to, after }) => {
          let q = supabase.from('audit_logs').select('id, created_at, actor_user_id, actor_type, action, target_type, target_id, metadata').eq('organization_id', org).order('id');
          if (after) q = q.gt('id', after.id as number);
          return q.limit(to - from + 1);
        }, { maxPages: AUDIT_PAGES, onTruncated: () => { truncated.audit_log = true; } }),
      }
      : { key: 'audit_log', value: [] };

    // Financial records (#48). Each section only for people allowed to see it; RLS still applies.
    const books = can(ctx, 'accounting.view');
    yield section('chart_of_accounts', 'accounts', 'id, code, name, type, role, is_active, is_system, created_at', 'id', books);
    yield section('accounting_periods', 'accounting_periods', 'id, closed_through, closed_by, closed_at, note', 'id', books);
    yield section('journal_entries', 'journal_entries', 'id, entry_date, memo, source_type, source_id, location_id, reverses_entry_id, posted_by, posted_by_system, created_at', 'id', books);
    let debits = 0;
    let credits = 0;
    yield section('journal_lines', 'journal_lines', 'id, entry_id, account_id, debit_cents, credit_cents, memo', 'id', books, {
      onRow: (l) => { debits += Number(l.debit_cents); credits += Number(l.credit_cents); },
    });
    yield { key: 'journal_totals', value: books ? { debit_cents: debits, credit_cents: credits, balanced: debits === credits } : null };
    yield section('vendors', 'vendors', 'id, name, contact_name, email, phone, payment_terms_days, default_account_id, notes, is_active, created_at', 'id', has('vendors.view'));
    yield section('bills', 'bills', 'id, vendor_id, location_id, bill_number, bill_date, due_date, memo, status, total_cents, paid_cents, journal_entry_id, approved_at, voided_at, void_reason, created_at', 'id', has('bills.view'));
    yield section('bill_lines', 'bill_lines', 'id, bill_id, account_id, description, amount_cents', 'id', has('bills.view'));
    yield section('bill_payments', 'bill_payments', 'id, bill_id, paid_on, amount_cents, source, reference, journal_entry_id, created_at', 'id', has('bills.view'));
    yield section('sales_days', 'sales_days', 'id, location_id, register, business_date, gross_sales_cents, discounts_cents, sales_tax_cents, cash_cents, card_cents, customer_credit_cents, transaction_count, source, import_batch_id, journal_entry_id, voided_at, void_reason, created_at', 'id', has('sales.view'));
    yield section('sales_day_categories', 'sales_day_categories', 'id, sales_day_id, category, net_sales_cents, quantity', 'id', has('sales.view'));
    yield section('sales_import_batches', 'sales_import_batches', 'id, source, filename, row_count, created_at', 'id', has('sales.view'));
    yield section('bill_payment_voids', 'bill_payment_voids', 'payment_id, reversal_entry_id, reason, voided_by, voided_at', 'payment_id', has('bills.view'));
    yield section('bank_import_batches', 'bank_import_batches', 'id, filename, inserted_count, duplicate_count, created_at', 'id', has('bank.view'));
    yield section('bank_lines', 'bank_lines', 'id, batch_id, posted_on, description, amount_cents, status, journal_entry_id, note, resolved_at, created_at', 'id', has('bank.view'));
    yield section('recurring_bills', 'recurring_bills', 'id, vendor_id, location_id, name, lines, frequency, day_of_month, next_date, end_date, due_days, is_active, created_at', 'id', has('bills.view'));

    // D5: the rest of the business — wholesale, staff and payroll, partners, balances, statements, invoice files, budgets, maintenance.
    // Cost isn't a granted column on items or orders; it comes from item_costs()/order_costs() for people allowed to
    // see it, read in full (paged by id) just before the section and added to each row as it's written.
    const costs = allowedSection({ perms: COST_PERMS }, has);
    for (const s of EXPORT_SECTIONS) {
      const allowed = allowedSection(s, has);
      const rpc = s.key === 'items' ? 'item_costs' : s.key === 'sales_orders' ? 'order_costs' : null;
      if (rpc && allowed && costs) {
        const c = await pagedCosts((after, limit) => {
          const q = supabase.rpc(rpc, { p_org: org }).order('id');
          return (after ? q.gt('id', after) : q).limit(limit);
        });
        if (c.truncated) truncated[`${s.key}.cost_cents`] = true;
        yield section(s.key, s.table, s.columns, s.order, true, { map: c.add });
      } else yield section(s.key, s.table, s.columns, s.order, allowed);
    }

    // Rep records with rates: everyone's for the owner (or a granted member), your own as a rep, nobody else's.
    if (allowedSection({ perms: COMMISSION_PERMS }, has)) {
      const reps = await supabase.rpc('sales_rep_details', { p_org: org });
      if (reps.error) throw reps.error;
      yield { key: 'sales_reps', value: reps.data };
    } else yield { key: 'sales_reps', value: null };

    yield { key: 'truncated', value: truncated };
    yield { key: 'note', value: exportNote(Object.keys(truncated)) };
  }

  // #265 L1: logged when the download starts and again when it ends, so a cancelled or failed download isn't
  // recorded as a finished export. The end row says how it ended and which sections were cut off.
  const audit = (action: string, metadata: Record<string, unknown>) =>
    createAdminClient().from('audit_logs').insert({ organization_id: org, actor_user_id: ctx.user.id, actor_type: 'user', action, metadata });
  await audit('data.export_started', { format: 'json', streamed: true });
  const started = Date.now();
  console.info('[export] started', { org, user: ctx.user.id });
  const onEnd = async (end: StreamOutcome) => {
    const meta = { format: 'json', streamed: true, ok: end.outcome === 'complete', outcome: end.outcome, bytes: end.bytes, seconds: Math.round((Date.now() - started) / 1000), truncated: Object.keys(truncated).sort() };
    if (end.outcome === 'failed') console.error('[export] failed', { org, user: ctx.user.id, ...meta }, end.error);
    else console.info('[export] ended', { org, user: ctx.user.id, ...meta });
    const { error } = await audit('data.exported', meta);
    if (error) console.error('[export] could not write the end audit row', org, error);
  };

  const safeName = ctx.org.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40) || 'business';
  // If a read fails part-way the stream errors, so the browser reports a failed download rather than saving half a file.
  const body = toByteStream(jsonObject(parts()), onEnd);
  return new Response(body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="retailnexa-${safeName}-${new Date().toISOString().slice(0, 10)}.json"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
